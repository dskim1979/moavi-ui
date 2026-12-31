// Node-only startup work, loaded from instrumentation.ts behind a positive
// NEXT_RUNTIME === 'nodejs' check so the Edge bundle tree-shakes it.
// Runs once when the server process starts (both `next start` and the
// standalone start.js), after the Docker entrypoint has applied migrations.
// Replaces the dead one-shot upload-import script (M8): legacy on-disk
// uploads are imported into uploaded_assets so all HA nodes serve identical
// branding, login backgrounds and compliance PDF logos.
import path from 'node:path'

import { Agent, setGlobalDispatcher } from 'undici'

import { startAuditRetentionSweeper } from '@/lib/audit/retentionSweeper'
import { startSessionSweeper } from '@/lib/auth/sessionSweeper'
import { startHostHistorySampler } from '@/lib/platform/history'
import { backfillEmailLogos } from '@/lib/branding/emailLogo'
import { importDiskAssets } from '@/lib/branding/importDiskAssets'
import { prisma } from '@/lib/db/prisma'
import { sealLegacyPbsTokenSecrets } from '@/lib/db/vdcPbsBindings'
import { startBatchPump } from '@/lib/migration/batch-scheduler'
import { startVdcMoveReconciler } from '@/lib/vdc/move/runner'
import { resolveInstanceId, sweepOrphanedMigrationJobs } from '@/lib/migration/orphan-sweep'
import { cleanupOrphanedWarmSources } from '@/lib/migration/warm/orphan-cleanup'
import { startPortMapRefresher, startSFlowReconciler } from '@/lib/sflow/reconciler'
import { startOrchestratorAuditRelay } from '@/lib/syslog/orchestratorRelay'
import { startCatalogRefresher } from '@/lib/templates/catalogRefresher'
import { isCatalogAutoUpdateEnabled } from '@/lib/templates/catalogStore'
import { nationalConnector, startNationalMode } from '@/lib/moavi/national/mode' // MOAVI: 국가용 모드
import { startMoaviLogRing } from '@/lib/moavi/support/logRing' // MOAVI: 지원 번들용 로그 보관
import { startMoaviBmcMonitor } from '@/lib/moavi/bmc/monitor' // MOAVI: 하드웨어(BMC) 감시
import { startMoaviHvAlertRelay } from '@/lib/moavi/hv/alertRelay' // MOAVI: 다른 하이퍼바이저 경보
import { startMoaviVmHealthMonitor } from '@/lib/moavi/vmhealth/monitor' // MOAVI: VM 상태 감시
import { startKubeOutageWatch } from '@/lib/moavi/kube/outage' // MOAVI: 서버가 멈추면 영향을 받는 앱 알림
import { startMoaviBackupPrewarm } from '@/lib/moavi/backupPrewarm' // MOAVI: 백업 화면 미리 읽기
import { startVdcUsageSampler } from '@/lib/vdc/usageHistory/sampler'
import { startGpuUsageSampler } from '@/lib/gpu/billing/sampler'
import { startTlsListener } from '@/lib/tls/bootstrap'
import { startTlsReconciler } from '@/lib/tls/reconciler'

export async function registerNode(): Promise<void> {
  // MOAVI: 지원 번들용 웹 서버 로그 보관 — 다른 시작 작업의 로그도 담기게 가장 먼저
  try { startMoaviLogRing() } catch {}
  // undici 8 negotiates HTTP/2 through ALPN by default. Every hypervisor API we
  // call was only ever exercised over HTTP/1.1, so the process-wide dispatcher
  // behind every `request()` without an explicit one stays on h1; the explicit
  // Agents in lib/ pin `allowH2: false` themselves (see lib/http/insecure-fetch.ts).
  setGlobalDispatcher(new Agent({ allowH2: false, connect: nationalConnector() })) // MOAVI: 국가용 모드에서는 http 외부 주소로 연결하지 않음

  if (process.env.DEMO_MODE === 'true') return

  await startNationalMode() // MOAVI: 다른 시작 작업이 밖으로 통신하기 전에 (DB 를 못 읽으면 막는 쪽)

  try {
    const root = path.join(process.cwd(), 'data', 'uploads')
    const res = await importDiskAssets(root)
    if (res.imported > 0 || res.skipped > 0) {
      console.log(`[startup] disk-asset import: imported=${res.imported} skipped=${res.skipped}`)
    }
  } catch (err) {
    // Boot must never depend on this import: the assets are also served
    // from disk on node 1, and the next boot retries.
    console.error('[startup] disk-asset import failed (non-fatal):', err)
  }

  try {
    // After the disk import, so imported logos get their copy too: logos
    // uploaded before the emails carried one get the PNG copy they need.
    const created = await backfillEmailLogos()
    if (created > 0) console.log(`[startup] email logo copies created: ${created}`)
  } catch (err) {
    // Boot must never depend on this: until a copy exists the emails show
    // the brand name, and the next boot retries.
    console.error('[startup] email logo backfill failed (non-fatal):', err)
  }

  try {
    // vDC PBS token secrets written before they were encrypted are still in
    // clear in the database: encrypted in place, once.
    const sealed = await sealLegacyPbsTokenSecrets()
    if (sealed > 0) console.log(`[startup] vDC PBS token secrets encrypted: ${sealed}`)
  } catch (err) {
    // Boot must never depend on this: a plaintext row is still read as is,
    // and the next boot retries.
    console.error('[startup] vDC PBS token secret encryption failed (non-fatal):', err)
  }

  try {
    const swept = await sweepOrphanedMigrationJobs({ prisma, instanceId: resolveInstanceId() })
    if (swept.total > 0) {
      console.log(`[startup] orphaned migration jobs failed: owned=${swept.owned} foreign=${swept.foreign}`)
      // A warm run killed by the restart could not clean its source VM (warm
      // snapshot, CBT it enabled). Done in the background: it talks to vSphere
      // and boot must not wait on, or fail with, a source host.
      void cleanupOrphanedWarmSources(swept.jobIds).catch(err => console.error('[startup] warm source cleanup failed (non-fatal):', err))
    }
  } catch (err) {
    // Boot must never depend on the sweep: the rows stay non-terminal and the
    // next boot retries.
    console.error('[startup] orphaned migration sweep failed (non-fatal):', err)
  }

  try {
    // MOAVI: Proxmox 로 복제 — 재시작 전 돌던 복제를 전체 복사 없이 이어서 (조금씩 띄워서, 원본에 닿지 않으면 다음 주기에 다시)
    const { resumeReplicaJobs } = await import('@/lib/migration/warm/replica')
    const n = await resumeReplicaJobs(prisma as any, resolveInstanceId())
    if (n > 0) console.log(`[startup] replicas to resume: ${n}`)
  } catch (err) {
    console.error('[startup] replica resume failed (non-fatal):', err)
  }

  try {
    // MOAVI: 사이트 복구 · 다른 하이퍼바이저 보호 — 테스트 VM 자동 삭제 · 예약 DR 훈련 (1분마다)
    const { startDrScheduler } = await import('@/lib/moavi/dr/drill')
    await startDrScheduler()
  } catch (err) {
    console.error('[startup] site recovery scheduler failed (non-fatal):', err)
  }

  try {
    // MOAVI: 키 관리 (국가용 8.3.1) — 예전 키(SHA-256(APP_SECRET))로 잠긴 비밀값을 데이터 키(DEK)로 다시 암호화
    const { startKeyringMaintenance } = await import('@/lib/moavi/keys/reencrypt')
    startKeyringMaintenance()
  } catch (err) {
    console.error('[startup] keyring maintenance failed (non-fatal):', err)
  }

  try {
    // MOAVI: 암호 연산·키 생성 실패를 감사 기록으로 (국가용 7.1.1)
    const { startCryptoFailureAudit } = await import('@/lib/moavi/keys/cryptoAudit')
    startCryptoFailureAudit()
  } catch (err) {
    console.error('[startup] crypto failure audit failed (non-fatal):', err)
  }

  try {
    // MOAVI: 저장 공간 감시 (국가용 7.4.1·7.5.1) — 5분마다 디스크 80/90% 통보, 95% 오래된 감사기록 회전
    const { startMoaviStorageMonitor } = await import('@/lib/moavi/audit/storage')
    startMoaviStorageMonitor()
  } catch (err) {
    console.error('[startup] storage monitor failed (non-fatal):', err)
  }

  try {
    // MOAVI: 네트워크 보안 이상 트래픽 — 5분마다 판정해 알림·메일 (화면을 열지 않아도)
    const { startNetAnomalyMonitor } = await import('@/lib/moavi/netanomaly/monitor')
    startNetAnomalyMonitor()
  } catch (err) {
    console.error('[startup] network anomaly monitor failed (non-fatal):', err)
  }

  try {
    // Bounds how long a dead session row's ipAddress/userAgent survives for a
    // user who never signs in again. Runs on every HA replica; no leader
    // election needed since the purge is an idempotent deleteMany.
    startSessionSweeper()
  } catch (err) {
    // Boot must never depend on this: the rows stay in place and the next
    // boot retries starting the sweeper.
    console.error('[startup] session sweeper failed to start (non-fatal):', err)
  }

  try {
    // Applies the audit retention of the security policy, which used to be
    // saved and never read. Every replica starts it; a database lease lets
    // exactly one of them purge.
    startAuditRetentionSweeper()
  } catch (err) {
    // Boot must never depend on this: the rows stay in place and the next
    // boot retries starting the sweeper.
    console.error('[startup] audit retention sweeper failed to start (non-fatal):', err)
  }

  try {
    // OVS forgets its sFlow configuration when a node's bridges are recreated,
    // so a reboot silently stops the flow panels. Nothing used to notice.
    // Idempotent, so it runs on every replica without leader election.
    startSFlowReconciler()
    // The port maps attribute the sFlow samples to guests, so to the zones of the volume history: pushed on a timer,
    // not only when somebody opens Settings > sFlow.
    startPortMapRefresher()
  } catch (err) {
    // Boot must never depend on this: the nodes simply stay as they are and
    // the next boot retries starting the reconciler.
    console.error('[startup] sFlow reconciler failed to start (non-fatal):', err)
  }

  try {
    // vDC usage history (#902): measures every vDC at the cadence set in the
    // vDC settings, whether or not anybody opens a page. Every replica starts
    // it; a database lease lets exactly one of them sample.
    startVdcUsageSampler()
  } catch (err) {
    // Boot must never depend on this: the history simply misses the periods
    // until the next boot starts the sampler.
    console.error('[startup] vDC usage sampler failed to start (non-fatal):', err)
  }

  try {
    // Platform status: host load and memory of the last 24 hours, kept in
    // memory so the charts are already drawn when an administrator opens the
    // tab. Every replica samples its own host.
    startHostHistorySampler()
  } catch (err) {
    console.error('[startup] host history sampler failed to start (non-fatal):', err)
  }

  try {
    // GPU chargeback (#672): GPU-hours per VM and owner, Enterprise
    // (gpu_management) only. A database lease lets one replica count.
    startGpuUsageSampler()
  } catch (err) {
    console.error('[startup] GPU usage sampler failed to start (non-fatal):', err)
  }

  try {
    // Bulk migrations (roadmap#53): starts the queued jobs of every running
    // batch, so a batch carries on after this restart and without the
    // browser that launched it. Every replica starts it; a database lease
    // lets exactly one of them pump.
    startBatchPump()
  } catch (err) {
    // Boot must never depend on this: the batches stay queued and the next
    // job end, resume or boot pumps them.
    console.error('[startup] migration batch pump failed to start (non-fatal):', err)
  }

  try {
    // Moves between vDCs (#1335): resumes the moves whose follower died
    // (restart, lost replica) so the guest still joins its target vDC. Every
    // replica starts it; a database lease lets exactly one reconcile.
    startVdcMoveReconciler()
  } catch (err) {
    // Boot must never depend on this: the moves stay in the database and the
    // next boot resumes them.
    console.error('[startup] vDC move reconciler failed to start (non-fatal):', err)
  }

  try {
    // The built-in cloud image catalog is also published as JSON in the
    // public repo. One fetch a day keeps new distribution releases showing
    // up without a ProxCenter release. TEMPLATE_CATALOG_AUTO_UPDATE=false
    // (air-gapped sites) leaves only the manual button on the catalog tab.
    if (isCatalogAutoUpdateEnabled()) startCatalogRefresher()
  } catch (err) {
    // Boot must never depend on this: the embedded catalog keeps serving.
    console.error('[startup] catalog refresher failed to start (non-fatal):', err)
  }

  try {
    // MOAVI: 하드웨어(BMC) 감시 — 설정한 주기마다 BMC 를 확인해 이상 시 대시보드 알림·메일
    startMoaviBmcMonitor()
  } catch (err) {
    console.error('[startup] MOAVI BMC monitor failed to start (non-fatal):', err)
  }

  try {
    // MOAVI: 다른 하이퍼바이저 경보 — VMware·Hyper-V·Nutanix·Citrix XenServer 현황을 1분마다 엔진 경보로
    startMoaviHvAlertRelay()
  } catch (err) {
    console.error('[startup] MOAVI hypervisor alert relay failed to start (non-fatal):', err)
  }

  try {
    // MOAVI: VM 상태 감시 — 1분마다 클러스터 API 2회로 관리자 종료와 예기치 않은 종료를 구분
    startMoaviVmHealthMonitor()
  } catch (err) {
    console.error('[startup] MOAVI VM health monitor failed to start (non-fatal):', err)
  }

  try {
    // MOAVI: 물리 서버·노드 VM 이 멈추면 영향을 받는 쿠버네티스 앱을 알림
    startKubeOutageWatch()
  } catch (err) {
    console.error('[startup] MOAVI Kubernetes outage watch failed to start (non-fatal):', err)
  }

  try {
    // MOAVI: 백업 화면 미리 읽기 — 처음 여는 사람이 30일 실행 이력·전체 스냅샷 목록을 기다리지 않게
    startMoaviBackupPrewarm()
  } catch (err) {
    console.error('[startup] MOAVI backup prewarm failed to start (non-fatal):', err)
  }

  try {
    // Audit rows the Go orchestrator writes (DRS, rolling updates, drains,
    // replication, #1105) reach the syslog destinations through this relay.
    // Every replica starts it; a row lock on the cursor lets one forward.
    startOrchestratorAuditRelay()
  } catch (err) {
    // Boot must never depend on this: the rows stay in the database and the
    // next boot resumes from the cursor.
    console.error('[startup] orchestrator audit relay failed to start (non-fatal):', err)
  }

  try {
    // Opens the built-in HTTPS listener when the operator turned it on, and
    // forges the first self-signed certificate on a fresh database. A failure
    // leaves the plain HTTP listener up, which is the way back in.
    await startTlsListener()

    // Hourly: reload a certificate renewed by another replica, renew an ACME
    // one before it expires, purge spent challenges. Idempotent, and the
    // renewal itself is taken under an advisory lock.
    startTlsReconciler()
  } catch (err) {
    console.error('[startup] TLS listener failed to start (non-fatal):', err)
  }
}
