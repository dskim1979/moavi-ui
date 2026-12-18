// MOAVI 사이트 복구 · 다른 하이퍼바이저 보호 — 복제본으로 테스트 VM 만들기 · 지우기 · 운영으로 전환
//
//  만들기: 복제본 볼륨에서 사본(저장소 스냅샷 클론 또는 전체 복사)을 떠 새 VM 으로 — 복제는 계속 돎
//    1) 새 VMID · 새 MAC 으로 VM 껍데기 (태그 moavi-test, 자동 시작 끔, 백업 제외)
//    2) 복제 패스와 겹치지 않게 잠그고 디스크마다 사본 (clone.ts)
//    3) 사본에 장애 시 켜기와 같은 게스트 변환 (VirtIO 드라이버) · 고른 IP·호스트 이름 (guest-identity.ts)
//    4) 디스크 연결 · 네트워크(끊음 / 격리 브리지 / VLAN) · (선택) 켜기
//  지우기: 우리 표시(설명)가 있는 VM 만 멈추고 디스크째 지움 → 원본 쪽 스냅샷 정리
//  운영으로 전환: 사본을 복제본에서 떼어(ZFS promote · RBD flatten) 테스트 표시·자동 삭제를 풀고 운영망으로
//    (선택) 원본 MAC 으로 되돌리기 · PVE 스냅샷이 되게 qcow2 로 옮기기 (PVE 9.3 볼륨 체인 LVM 등)
//
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/dr/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { getTenantPrisma } from '@/lib/tenant'
import { runWithBackgroundTenant } from '@/lib/tenant/background'
import { getConnectionById } from '@/lib/connections/getConnection'
import { pveFetch } from '@/lib/proxmox/client'
import { executeSSH, shellEscape } from '@/lib/ssh/exec'
import type { SshTarget } from '@/lib/ssh/node-endpoint-core'
import { getNodeSshEndpointForMigration, waitForPveTask } from '@/lib/migration/pve-tasks'
import { reserveTargetVmid } from '@/lib/migration/reserve-target-vmid'
import { releaseVmids } from '@/lib/migration/vmid-reservation'
import { nextFreeDiskName } from '@/lib/migration/pvesm-alloc'
import { pveSetVmConfig } from '@/lib/migration/pve-vm-config'
import { diskDriveOptions } from '@/lib/migration/target-overrides'
import { convertDisksToQcow2 } from '@/lib/migration/qcow2-convert'
import { neutralizeXenPvDrivers, unlockLogLine, unlockWindowsVolume, xenPvLogLine } from '@/lib/migration/xen-pv-drivers'
import { conversionNotAppliedMessage, convertGuestAtCutover } from '@/lib/migration/warm/guest-conversion'
import { unmapTargetVolumes } from '@/lib/migration/warm/finish'
import { hasReplicaCopy, mapExistingBlockVolume, replicaVmPlan, type ReplicaState } from '@/lib/migration/warm/replica'
import { replicaVolumesBusy, withReplicaVolumes } from '@/lib/migration/warm/replica-lock'

import { cleanupLeftovers, cloneReplicaDisk, detachCommand, type CloneLeftover, type CloneMethod } from './clone'
import { identityCommand, linuxIdentityScript, macOf, newMac, testNet, testNetworkFor, windowsIdentityPs1, withMac, type GuestIdentity, type TestNetwork } from './guest-identity'
import { appendTestLog, getTest, insertTest, updateTest, type DrTest } from './store'

export const DR_TEST_TAG = 'moavi-test'
/** 테스트 VM 설명 — 지우기·운영 전환은 이 표시가 있는 VM 만 건드림 */
export const drTestMarker = (testId: string) => `MOAVI site recovery test VM ${testId}`

type Level = 'info' | 'success' | 'warn' | 'error'

/** PVE VM 이름 (DNS 이름 규칙, 63자) */
export function testVmName(source: string, kind: 'test' | 'drill', when = new Date()): string {
  const base = source.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '') || 'vm'
  const stamp = `${String(when.getMonth() + 1).padStart(2, '0')}${String(when.getDate()).padStart(2, '0')}`
  const tail = `-${kind === 'drill' ? 'drill' : 'test'}-${stamp}`
  return base.slice(0, 63 - tail.length) + tail
}

export type StartTestOptions = {
  tenantId: string; jobId: string; groupId?: string | null; drillId?: string | null; kind?: 'test' | 'drill'
  network: TestNetwork; identity?: GuestIdentity | null; keepHours?: number | null; start?: boolean
  copyStorage?: string | null; createdBy?: string | null
  /** 복구 지점에서 (없으면 지금 복제본에서) */
  pointId?: string | null
}

/** 테스트 VM 만들기를 시작하고 그 id 를 돌려줌 (만드는 일은 뒤에서) */
export async function startTestVm(o: StartTestOptions): Promise<string> {
  const prisma = getTenantPrisma(o.tenantId)
  const job = await prisma.migrationJob.findUnique({ where: { id: o.jobId } })
  const c = (job?.config ?? {}) as Record<string, any>
  if (!job || !hasReplicaCopy(c)) throw new Error('This replica has no finished copy yet')
  if (c.replicaFailover) throw new Error('This replica was already started on Proxmox (failover)')
  const kind = o.kind ?? 'test'
  const id = await insertTest({
    tenantId: o.tenantId, jobId: o.jobId, groupId: o.groupId ?? null, drillId: o.drillId ?? null, kind,
    vmName: testVmName(job.sourceVmName || job.sourceVmId, kind), connectionId: c.targetConnectionId, node: c.targetNode,
    network: o.network, identity: o.identity ?? null,
    expiresAt: o.keepHours ? new Date(Date.now() + o.keepHours * 3_600_000).toISOString() : null, createdBy: o.createdBy ?? null,
  })
  void runWithBackgroundTenant(o.tenantId, () => buildTestVm(id, o, job, c)).catch(err => console.error('[dr] test vm', id, err))
  return id
}

async function connAndNode(tenantId: string, c: Record<string, any>): Promise<{ pveConn: any; nodeIp: SshTarget }> {
  const pveConn = await getConnectionById(c.targetConnectionId)
  const nodeIp = await getNodeSshEndpointForMigration(getTenantPrisma(tenantId) as any, c.targetConnectionId, c.targetNode, (pveConn as any).baseUrl)
  return { pveConn, nodeIp }
}

const netIndex = (k: string) => Number(/^net(\d+)$/.exec(k)?.[1] ?? -1)

async function buildTestVm(id: string, o: StartTestOptions, job: any, c: Record<string, any>): Promise<void> {
  const log = (msg: string, level: Level = 'info') => appendTestLog(id, msg, level)
  const st = c.replicaState as ReplicaState
  const node = c.targetNode as string
  let pveConn: any = null, nodeIp: SshTarget = '' as any, vmid: number | null = null
  const leftovers: CloneLeftover[] = []
  const volumes: string[] = []
  const vmKey = `dr-${id}`
  try {
    ;({ pveConn, nodeIp } = await connAndNode(o.tenantId, c))
    await updateTest(id, { phase: 'create' })
    vmid = await reserveTargetVmid(pveConn, c.targetConnectionId, vmKey)
    const plan = replicaVmPlan(c, st, vmid)
    const base = plan.paramsFor(false)
    const keys = Object.keys(base.nets).sort((a, b) => netIndex(a) - netIndex(b))
    const macs: string[] = []
    for (const k of keys) macs[netIndex(k)] = newMac()
    // NIC 마다 원본 포트그룹 → 테스트 네트워크 (대응표가 아니면 모두 같은 것)
    const srcNet = (i: number): string | null => plan.xcp ? null : (plan.vmConfig?.nics?.[i]?.network ?? null)
    const netsOf = (nets: Record<string, string>) => Object.fromEntries(Object.entries(nets).map(([k, v]) => [k, testNet(v, macs[netIndex(k)] ?? newMac(), testNetworkFor(o.network, srcNet(netIndex(k))))]))
    const point = o.pointId ? (st.points ?? []).find(p => p.id === o.pointId) ?? null : null
    if (o.pointId && !point) throw new Error(`Recovery point ${o.pointId} not found (it may have been pruned)`)
    if (point) await log(`From the recovery point of ${point.at}${point.quiesced ? ' (application-consistent)' : ''}`, 'info')
    const name = testVmName(job.sourceVmName || job.sourceVmId, o.kind ?? 'test')

    // 1) VM 껍데기
    const body = new URLSearchParams({
      vmid: String(vmid), name, ostype: base.ostype, cores: String(base.cores), sockets: String(base.sockets), memory: String(base.memory),
      cpu: base.cpu, scsihw: base.scsihw, bios: base.bios, machine: base.machine, agent: base.agent, serial0: 'socket',
      tags: DR_TEST_TAG, onboot: '0', description: `${drTestMarker(id)}\nreplica of ${job.sourceVmName || job.sourceVmId} (job ${o.jobId})`,
    })
    for (const [k, v] of Object.entries(netsOf(base.nets))) body.set(k, v)
    if (base.efidisk0) body.set('efidisk0', base.efidisk0)
    if (base.tpmstate0) body.set('tpmstate0', base.tpmstate0)
    const created = await pveFetch<any>(pveConn, `/nodes/${encodeURIComponent(node)}/qemu`, { method: 'POST', body })
    if (created) await waitForPveTask(pveConn, node, String(created))
    await updateTest(id, { vmid, vmName: name, macs })
    await log(`VM ${vmid} (${name}) created on ${node} with new MAC addresses ${keys.map(k => macs[netIndex(k)]).join(', ')}`, 'success')
    const shell = await pveFetch<Record<string, any>>(pveConn, `/nodes/${encodeURIComponent(node)}/qemu/${vmid}/config`)

    // 2) 사본 — 복제 패스와 겹치지 않게
    const storageTypes = new Map<string, string>()
    for (const s of new Set([...st.disks.map(d => d.storage), ...(o.copyStorage ? [o.copyStorage] : [])])) {
      const info = await pveFetch<any>(pveConn, `/storage/${encodeURIComponent(s)}`).catch(() => null)
      storageTypes.set(s, info?.type || '')
    }
    const busy = replicaVolumesBusy(o.jobId)
    await updateTest(id, { phase: busy ? 'wait_replica' : 'clone' })
    if (busy) await log('Waiting for the running replica sync to finish before copying its volumes', 'info')
    let method: CloneMethod | null = null
    const snapName = `moavi-dr-${id.slice(0, 8)}`
    await withReplicaVolumes(o.jobId, async () => {
      await updateTest(id, { phase: 'clone' })
      for (const d of st.disks) {
        const newName = nextFreeDiskName(shell, volumes.map(v => ({ volumeId: v }) as any), vmid!)
        let last = 0
        const r = await cloneReplicaDisk({
          connectionId: c.targetConnectionId, nodeIp, srcVolumeId: d.volumeId, srcStorage: d.storage, srcStorageType: storageTypes.get(d.storage) || '',
          copyStorage: point ? null : o.copyStorage, vmid: vmid!, newName, snapName, sizeBytes: d.capacityBytes, log,
          fromPoint: point ? { method: point.method, disk: point.disks.find(x => x.volumeId === d.volumeId)!, at: point.at } : null,
          onProgress: pct => { if (Date.now() - last > 15_000) { last = Date.now(); void updateTest(id, { progress: Math.round(pct) }) } },
        })
        volumes.push(r.volumeId)
        leftovers.push(r.leftover)
        method = method && method !== r.method ? 'copy' : r.method
        await updateTest(id, { volumes, leftovers, method })
      }
    }, 'site recovery test copy')
    await updateTest(id, { progress: null })

    // 3) 게스트 변환 · IP·호스트 이름 (사본에만)
    const mapped = [] as any[]
    for (const v of volumes) mapped.push(await mapExistingBlockVolume(c.targetConnectionId, nodeIp, v))
    const devices = mapped.map(m => m.devicePath)
    let bootParams = base
    try {
      // 켜져 있는 Windows 를 복제한 사본은 NTFS 가 늘 '정상 종료 안 됨' — 사본에서만 풀어 변환·IP 바꾸기가 쓸 수 있게
      if (plan.isWindows && devices[0] && (c.convertGuest !== false || o.identity)) {
        const line = unlockLogLine(await unlockWindowsVolume({ connectionId: c.targetConnectionId, nodeIp, disk: devices[0], format: 'raw' }))
        if (line) await log(line.msg, line.level as Level)
      }
      if (c.convertGuest !== false) {
        await updateTest(id, { phase: 'convert' })
        const result = await convertGuestAtCutover({
          jobId: vmKey, connectionId: c.targetConnectionId, nodeIp, name: plan.vmConfig.name,
          firmware: plan.vmConfig.firmware === 'efi' || plan.vmConfig.firmware === 'uefi' ? 'efi' : 'bios',
          isWindows: plan.isWindows, guestOs: plan.vmConfig.guestOS, memoryMB: plan.vmConfig.memoryMB, staticIps: [],
          nics: plan.guestNics(netsOf(base.nets)), devices, log: (m, l) => log(m, l as Level), isCancelled: () => false,
        } as any)
        if (result.converted) {
          bootParams = plan.paramsFor(true)
          await log(`Guest converted${result.os ? ` (${result.os})` : ''}: VirtIO drivers installed`, 'success')
        } else {
          const n = conversionNotAppliedMessage(result)
          await log(n.msg, n.level as Level)
          bootParams = plan.inboxFallback() ?? base
        }
      }
      if (o.identity && (o.identity.hostname || o.identity.nics?.length)) {
        await updateTest(id, { phase: 'identity' })
        const script = plan.isWindows ? windowsIdentityPs1(o.identity, macs) : linuxIdentityScript(o.identity, macs)
        const r = await executeSSH(c.targetConnectionId, nodeIp, identityCommand({ devices, windows: plan.isWindows, script, workDir: `/tmp/moavi-dr-${id.slice(0, 8)}` }), 15 * 60_000)
        const ok = /rc=0\s*$/.test((r.output || '').trim())
        const what = [o.identity.hostname && `host name ${o.identity.hostname}`, ...(o.identity.nics ?? []).map(n => `NIC ${n.index}: ${n.address}/${n.prefix}`)].filter(Boolean).join(', ')
        if (ok) await log(`Guest identity set for the first boot: ${what}`, 'success')
        else {
          const tail = await executeSSH(c.targetConnectionId, nodeIp, `tail -n 5 /tmp/moavi-dr-${id.slice(0, 8)}/identity.log`).catch(() => null)
          await log(`Guest identity not set (${(tail?.output || r.output || '').trim().slice(-300)}); the test VM keeps the replica's IP and host name — its network is ${o.network.mode === 'down' ? 'down' : 'on the chosen bridge'}`, 'warn')
        }
        await executeSSH(c.targetConnectionId, nodeIp, `rm -rf /tmp/moavi-dr-${id.slice(0, 8)}`).catch(() => null)
      }
      if (plan.xcp && plan.isWindows && devices[0]) {
        const line = xenPvLogLine(await neutralizeXenPvDrivers({ connectionId: c.targetConnectionId, nodeIp, disk: devices[0], format: 'raw' } as any))
        await log(line.msg, line.level as Level)
      }
    } finally {
      await unmapTargetVolumes(c.targetConnectionId, nodeIp, mapped).catch(() => {})
    }

    // 4) 디스크 연결 · 네트워크 · 켜기
    await updateTest(id, { phase: 'attach' })
    const reconfig = new URLSearchParams()
    st.disks.forEach((d, i) => {
      const slot = bootParams.diskSlots[i] ?? (i === 0 ? bootParams.bootDiskSlot : `scsi${i}`)
      const storage = volumes[i].split(':')[0]
      reconfig.set(slot, `${volumes[i]},backup=0${diskDriveOptions({ slot, storageType: storageTypes.get(storage), scsihw: bootParams.scsihw, profile: c.diskOptions, disk: d.options } as any)}`)
    })
    reconfig.set('boot', `order=${bootParams.bootDiskSlot}`)
    reconfig.set('scsihw', bootParams.scsihw)
    for (const [k, v] of Object.entries(netsOf(bootParams.nets))) reconfig.set(k, v)
    await pveSetVmConfig(pveConn, node, vmid, reconfig)
    let started = false
    if (o.start !== false) {
      await updateTest(id, { phase: 'start' })
      try {
        const t = await pveFetch<any>(pveConn, `/nodes/${encodeURIComponent(node)}/qemu/${vmid}/status/start`, { method: 'POST' })
        if (t) await waitForPveTask(pveConn, node, String(t), 120_000)
        started = true
      } catch (e: any) {
        await log(`The test VM was made but did not start: ${e?.message || e}`, 'warn')
      }
    }
    await updateTest(id, { state: 'ready', phase: started ? 'running' : 'stopped' })
    await log(`Test VM ${vmid} ready${started ? ' and started' : ''}. The replica keeps syncing.`, 'success')
  } catch (e: any) {
    const msg = String(e?.message || e)
    await log(`Test VM failed: ${msg}`, 'error')
    if (pveConn && vmid) await destroyOurVm(pveConn, node, vmid, id).catch(() => null)
    if (nodeIp) {
      // VM 이 지우지 못한 사본(이름이 그 VM 것) 과 원본 쪽 스냅샷
      for (const v of volumes) await executeSSH(c.targetConnectionId, nodeIp, `pvesm free ${shellEscape(v)} 2>&1`).catch(() => null)
      await cleanupLeftovers(c.targetConnectionId, nodeIp, leftovers).catch(() => [])
    }
    await updateTest(id, { state: 'failed', phase: null, error: msg, progress: null, leftovers: [] })
  } finally {
    releaseVmids(vmKey)
  }
}

/** 우리 표시가 있는 VM 만 멈추고 디스크째 지움 — 없는 VM 은 이미 지워진 것 */
async function destroyOurVm(pveConn: any, node: string, vmid: number, testId: string): Promise<{ removed: boolean; reason?: string }> {
  const vm = `/nodes/${encodeURIComponent(node)}/qemu/${vmid}`
  let config: any
  try {
    config = await pveFetch<any>(pveConn, `${vm}/config`)
  } catch (e: any) {
    const msg = String(e?.message || e)
    return /does not exist|not found|\b404\b|500/i.test(msg) ? { removed: true } : { removed: false, reason: msg }
  }
  if (!String(config?.description ?? '').includes(drTestMarker(testId))) return { removed: false, reason: `VM ${vmid} is not this test VM any more (its description changed); remove it by hand` }
  const cur = await pveFetch<any>(pveConn, `${vm}/status/current`).catch(() => null)
  if (cur?.status && cur.status !== 'stopped') {
    const t = await pveFetch<string>(pveConn, `${vm}/status/stop`, { method: 'POST' })
    if (t) await waitForPveTask(pveConn, node, String(t))
  }
  const t = await pveFetch<string>(pveConn, `${vm}?purge=1&destroy-unreferenced-disks=1`, { method: 'DELETE' })
  if (t) await waitForPveTask(pveConn, node, String(t))
  return { removed: true }
}

/** 테스트 VM 지우기 (뒤에서) */
export async function removeTestVm(t: DrTest, reason: string): Promise<void> {
  if (t.state === 'removed' || t.state === 'promoted') return
  await updateTest(t.id, { state: 'removing', phase: 'remove' })
  await appendTestLog(t.id, `Removing the test VM (${reason})`)
  await runWithBackgroundTenant(t.tenantId, async () => {
    try {
      const pveConn = await getConnectionById(t.connectionId)
      if (t.vmid) {
        const r = await destroyOurVm(pveConn, t.node, t.vmid, t.id)
        if (!r.removed) throw new Error(r.reason)
      }
      const prisma = getTenantPrisma(t.tenantId)
      const nodeIp = await getNodeSshEndpointForMigration(prisma as any, t.connectionId, t.node, (pveConn as any).baseUrl)
      const problems = await cleanupLeftovers(t.connectionId, nodeIp, t.leftovers)
      if (problems.length) await appendTestLog(t.id, `Replica snapshots not removed: ${problems.join('; ')}`, 'warn')
      await updateTest(t.id, { state: 'removed', phase: null, leftovers: problems.length ? t.leftovers : [] })
      await appendTestLog(t.id, 'Test VM removed', 'success')
      // 감사 기록 — 사람이 지운 것은 요청 라우트도 남기지만, 자동 삭제·훈련 정리·재시작 정리는 여기서만 남음
      try {
        const { auditResource } = await import('@/lib/audit')
        await auditResource('delete', 'replication', 'dr_test', t.id, t.vmName, { vmid: t.vmid, node: t.node, reason }, 'success')
      } catch { /* 감사 기록이 없어도 지움 */ }
    } catch (e: any) {
      await updateTest(t.id, { state: 'failed', phase: null, error: `Remove failed: ${e?.message || e}` })
      await appendTestLog(t.id, `Remove failed: ${e?.message || e}`, 'error')
    }
  })
}

export type PromoteOptions = {
  /** 운영 브리지 · VLAN (없으면 복제 설정의 브리지) */
  bridge?: string | null; vlan?: number | null
  /** 원본 VM 의 MAC 으로 되돌림 (원본이 꺼져 있을 때만) */
  restoreMac: boolean
  /** 새 VM 이름 (없으면 원본 이름) */
  name?: string | null
  /** PVE 스냅샷이 되게 디스크를 qcow2 로 옮김 (저장소가 받을 때 — 볼륨 체인 LVM, 디렉터리 등) */
  qcow2: boolean
  /** 자동 시작 */
  onboot: boolean
}

/** 테스트 VM 을 운영으로 전환 — 사본을 복제본에서 떼고 테스트 표시를 풂 (뒤에서) */
export async function promoteTestVm(t: DrTest, o: PromoteOptions, by: string | null): Promise<void> {
  if (t.state !== 'ready' || !t.vmid) throw new Error('Only a ready test VM can be promoted')
  await updateTest(t.id, { state: 'promoting', phase: 'detach' })
  await appendTestLog(t.id, `Promoting the test VM to production${by ? ` (by ${by})` : ''}`)
  void runWithBackgroundTenant(t.tenantId, async () => {
    const log = (m: string, l: Level = 'info') => appendTestLog(t.id, m, l)
    try {
      const prisma = getTenantPrisma(t.tenantId)
      const job = await prisma.migrationJob.findUnique({ where: { id: t.jobId } })
      const c = (job?.config ?? {}) as Record<string, any>
      const pveConn = await getConnectionById(t.connectionId)
      const nodeIp = await getNodeSshEndpointForMigration(prisma as any, t.connectionId, t.node, (pveConn as any).baseUrl)
      const vm = `/nodes/${encodeURIComponent(t.node)}/qemu/${t.vmid}`
      const config = await pveFetch<Record<string, any>>(pveConn, `${vm}/config`)
      if (!String(config.description ?? '').includes(drTestMarker(t.id))) throw new Error(`VM ${t.vmid} is not this test VM any more`)

      // 1) 복제본에서 떼기
      let leftovers = [...t.leftovers]
      for (let i = 0; i < t.volumes.length; i++) {
        const l = t.leftovers[i]
        if (!l) continue
        const p = await executeSSH(t.connectionId, nodeIp, `pvesm path ${shellEscape(t.volumes[i])} 2>&1`)
        const path = (p.output || '').trim().split('\n').pop()?.trim() || ''
        const cmd = detachCommand(l.kind === 'zfs-snap' ? 'zfs' : 'rbd', path)
        if (!cmd) continue
        await log(`${t.volumes[i]}: ${l.kind === 'zfs-snap' ? 'zfs promote' : 'rbd flatten (copies the shared blocks, may take a while)'}`)
        const r = await executeSSH(t.connectionId, nodeIp, cmd, 6 * 3_600_000)
        if (!r.success) throw new Error(`Detach of ${t.volumes[i]} failed: ${(r.output || r.error || '').trim()}`)
        if (l.kind === 'rbd-snap') {
          const left = await cleanupLeftovers(t.connectionId, nodeIp, [l])
          leftovers[i] = left.length ? l : null
        } else {
          // promote 뒤 스냅샷은 이 사본 쪽으로 옮겨 옴 — 복제본이 끝날 때 지움
          const ds = path.replace(/^\/dev\/zvol\//, '')
          leftovers[i] = { kind: 'zfs-snap', snapshot: `${ds}@${l.snapshot.split('@')[1]}` }
        }
      }
      await updateTest(t.id, { leftovers, phase: 'configure' })

      // 2) 운영 VM 으로: 이름 · 태그 · 설명 · 백업 포함 · 네트워크 · (선택) 원본 MAC
      const st = c.replicaState as ReplicaState | undefined
      const originalNets = st ? replicaVmPlan(c, st, t.vmid).paramsFor(false).nets : {}
      const set = new URLSearchParams()
      set.set('name', (o.name || job?.sourceVmName || config.name || '').toString().replace(/[^A-Za-z0-9.-]+/g, '-').slice(0, 63) || String(config.name))
      set.set('tags', '')
      set.set('onboot', o.onboot ? '1' : '0')
      set.set('description', `Promoted from the MOAVI replica of ${job?.sourceVmName || t.jobId} on ${new Date().toISOString().slice(0, 10)}`)
      for (const [k, v] of Object.entries(config)) {
        if (/^(scsi|sata|ide|virtio)\d+$/.test(k) && typeof v === 'string' && t.volumes.some(vol => v.startsWith(`${vol},`) || v === vol)) set.set(k, v.replace(/,backup=0/g, ''))
        if (/^net\d+$/.test(k) && typeof v === 'string') {
          let nv = v.split(',').filter(p => !/^link_down=/.test(p)).join(',')
          if (o.bridge) nv = [nv.split(',')[0], `bridge=${o.bridge}`, ...(o.vlan ? [`tag=${o.vlan}`] : []), ...nv.split(',').slice(1).filter(p => !/^(bridge|tag)=/.test(p))].join(',')
          const orig = originalNets[k] ? macOf(originalNets[k]) : null
          if (o.restoreMac && orig) nv = withMac(nv, orig)
          set.set(k, nv)
        }
      }
      await pveSetVmConfig(pveConn, t.node, t.vmid!, set)
      await log(`VM ${t.vmid} is now a production VM${o.bridge ? ` on ${o.bridge}${o.vlan ? ` VLAN ${o.vlan}` : ''}` : ''}${o.restoreMac ? ', with the source MAC addresses' : ''}`, 'success')

      // 3) (선택) qcow2 로 — PVE 스냅샷
      if (o.qcow2) {
        await updateTest(t.id, { phase: 'qcow2' })
        const vols = t.volumes.map(v => ({ volumeId: v, devicePath: '', attached: true, copied: true })) as any[]
        await convertDisksToQcow2({ enabled: true, conn: pveConn, node: t.node, vmid: t.vmid!, targetStorage: t.volumes[0].split(':')[0], volumes: vols, log: (m, l) => log(m, (l ?? 'info') as Level), setPhase: async () => {} } as any)
      }
      await updateTest(t.id, { state: 'promoted', phase: null, expiresAt: null })
    } catch (e: any) {
      await log(`Promotion failed: ${e?.message || e}. The test VM is unchanged where the step did not run; check it on Proxmox.`, 'error')
      await updateTest(t.id, { state: 'ready', phase: null, error: `Promotion failed: ${e?.message || e}` })
    }
  })
}

/** 테스트 VM 켜기 · 끄기(정상 종료) · 강제로 끄기 — 우리 표시가 있는 VM 만 */
export async function powerTestVm(t: DrTest, op: 'start' | 'shutdown' | 'stop'): Promise<void> {
  if (t.state !== 'ready' || !t.vmid) throw new Error('Only a ready test VM can be powered on or off')
  await runWithBackgroundTenant(t.tenantId, async () => {
    const pveConn = await getConnectionById(t.connectionId)
    const vm = `/nodes/${encodeURIComponent(t.node)}/qemu/${t.vmid}`
    const config = await pveFetch<any>(pveConn, `${vm}/config`)
    if (!String(config?.description ?? '').includes(drTestMarker(t.id))) throw new Error(`VM ${t.vmid} is not this test VM any more`)
    const task = await pveFetch<any>(pveConn, `${vm}/status/${op}`, { method: 'POST' })
    if (task) await waitForPveTask(pveConn, t.node, String(task), 180_000).catch(() => {})
    const cur = await pveFetch<any>(pveConn, `${vm}/status/current`).catch(() => null)
    await updateTest(t.id, { phase: cur?.status === 'running' ? 'running' : 'stopped' })
    await appendTestLog(t.id, `${op === 'start' ? 'Started' : op === 'shutdown' ? 'Shut down' : 'Stopped'} — now ${cur?.status ?? 'unknown'}`, 'info')
  })
}

/** 운영 전환된 사본이 남긴 ZFS 스냅샷 — 복제본을 지운 뒤에만 지워짐 (복제본이 그 스냅샷의 클론이 됨) */
export async function cleanupPromotedLeftovers(t: DrTest): Promise<void> {
  if (t.state !== 'promoted' || !t.leftovers.some(Boolean)) return
  await runWithBackgroundTenant(t.tenantId, async () => {
    const pveConn = await getConnectionById(t.connectionId)
    const nodeIp = await getNodeSshEndpointForMigration(getTenantPrisma(t.tenantId) as any, t.connectionId, t.node, (pveConn as any).baseUrl)
    const problems = await cleanupLeftovers(t.connectionId, nodeIp, t.leftovers)
    if (!problems.length) await updateTest(t.id, { leftovers: [] })
  })
}

export { getTest }
