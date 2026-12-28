'use client'

// MOAVI VMware VM 화면 — VMware 처럼 상태가 먼저: 요약(사용량·VM 정보·하드웨어·경보) · 스냅샷 · Proxmox 이관(원래 이관 화면 그대로)
//  위쪽 버튼(켜기·종료·재시작·작업▾)과 트리의 오른쪽 클릭이 같은 작업 메뉴(MoaviVmwareActions)를 씀
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/vmware/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useEffect, useState, type ReactNode } from 'react'

import useSWR from 'swr'
import { Alert, Box, Button, Card, Chip, CircularProgress, Tab, Tabs, Typography } from '@mui/material'

import { ActionButton, actionEnabled, offlineOnly, useVmwareVmActions, type VmwActionTarget } from './MoaviVmwareActions'
import { ReplicaPanel } from './MoaviVmwareReplica'
import MoaviVmwareConsolePreview, { openVmwareConsole } from './MoaviVmwareConsolePreview'
import { useRBAC } from '@/contexts/RBACContext'
import { Features, useLicense } from '@/contexts/LicenseContext'
import { AlarmList, powerLabel, SectionCard, UsageCard, useKo, useT } from './MoaviVmwareParts'
import { fmtBytes, fmtUptime, kindOf, pct, useVmwareAll, vmCpuPct, vmMemPct, VMW_TAB_KEY } from './vmwareModel'

const TXT = {
  ko: { summary: '요약', snapshots: '스냅샷', replica: 'Proxmox 복제', migrate: 'Proxmox 이관', disk: '디스크', info: 'VM 정보', hw: '하드웨어', guestOs: '게스트 OS', ip: 'IP', tools: 'VMware Tools', host: '호스트', toolsOn: '실행 중', toolsOff: '실행 안 됨', disks: (n: number, s: string) => `${n}개 · 할당 ${s}`, nics: (n: number) => `${n}개`, dsList: '데이터스토어', more: '작업', take: '스냅샷 만들기', revert: '되돌리기', del: '지우기', noSnap: '스냅샷이 없습니다', current: '현재', start: '켜기', stop: '종료', restart: '재시작', snapCount: (n: number) => `${n}개`, replicaRunningTitle: '이 VM 은 Proxmox 로 복제 중입니다', replicaRunningText: '복제는 \'Proxmox 복제\' 탭에서 봅니다. 서비스를 옮기려면 그 탭의 \'이관으로 전환\' 을, 복제를 그만두고 새로 이관하려면 \'복제 끝내기\' 뒤 여기서 이관하세요.', goReplica: 'Proxmox 복제 탭으로', needEnterpriseTitle: 'Enterprise 라이선스에서 쓸 수 있습니다', needEnterpriseText: 'Proxmox 로 복제(원본을 그대로 두고 예비본·장애 시 켜기)는 Enterprise 기능입니다. 서비스를 옮기는 이관은 Standard 부터 씁니다. 라이선스는 설정 → 라이선스에서 활성화합니다.', needStandardTitle: 'Standard 이상 라이선스에서 쓸 수 있습니다', needStandardText: 'Proxmox 로 이관은 Standard·Enterprise 기능입니다. Community 는 모니터링과 VM 관리(전원·스냅샷)까지 씁니다. 라이선스는 설정 → 라이선스에서 활성화합니다.', offOnTitle: '원본 VM 이 켜져 있습니다 — 먼저 끄세요', offTitle: '오프라인 이관 — 원본 VM 을 끈 채로 진행합니다', offHyperv: 'Hyper-V 는 디스크 파일(VHDX)을 그대로 복사하므로 원본 VM 을 끄고 체크포인트가 없어야 합니다. 켜져 있으면 이관이 시작 단계에서 멈춥니다. 이관하는 동안 서비스가 중단됩니다 (켜 둔 채 예비본을 두는 복제는 VMware·Citrix XenServer 만).', offNutanix: 'Nutanix 는 디스크를 이미지로 떠서 복사합니다. 켜진 채로 뜬 사본은 전원을 갑자기 끈 것과 같아, 원본이 켜져 있으면 이관을 시작하지 않습니다. 이관하는 동안 서비스가 중단됩니다 (켜 둔 채 예비본을 두는 복제는 VMware·Citrix XenServer 만).' },
  en: { summary: 'Summary', snapshots: 'Snapshots', replica: 'Proxmox replica', migrate: 'Migrate to Proxmox', disk: 'Disk', info: 'VM info', hw: 'Hardware', guestOs: 'Guest OS', ip: 'IP', tools: 'VMware Tools', host: 'Host', toolsOn: 'Running', toolsOff: 'Not running', disks: (n: number, s: string) => `${n} · ${s} provisioned`, nics: (n: number) => `${n}`, dsList: 'Datastores', more: 'Actions', take: 'Take snapshot', revert: 'Revert', del: 'Delete', noSnap: 'No snapshot', current: 'current', start: 'Power on', stop: 'Shut down', restart: 'Restart', snapCount: (n: number) => `${n}`, replicaRunningTitle: 'This VM is being replicated to Proxmox', replicaRunningText: 'Follow it on the Proxmox replica tab. To move the service use "Turn into migration" there; to migrate afresh, end the replica first.', goReplica: 'Open the replica tab', needEnterpriseTitle: 'Needs an Enterprise license', needEnterpriseText: 'Replication to Proxmox (a standby copy with failover, the source keeps running) is an Enterprise feature. Migrating the service is available from Standard. Activate a license in Settings → License.', needStandardTitle: 'Needs a Standard or higher license', needStandardText: 'Migration to Proxmox is a Standard and Enterprise feature. Community covers monitoring and VM management (power, snapshots). Activate a license in Settings → License.', offOnTitle: 'The source VM is running — shut it down first', offTitle: 'Offline migration — the source VM stays powered off', offHyperv: 'Hyper-V disks (VHDX) are copied as files, so the VM must be off with no checkpoint; a running VM stops the migration at its start. The service is down during the copy (standby replicas are VMware and Citrix XenServer only).', offNutanix: 'Nutanix disks are copied as images; a copy of a running VM would be crash-consistent, so a running source stops the migration at its start. The service is down during the copy (standby replicas are VMware and Citrix XenServer only).' },
}

const fetchJson = async (url: string) => {
  const r = await fetch(url)
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(j?.error || String(r.status))
  return j
}

export default function MoaviVmwareVmView({ connId, vmMor, migration, onOpenHost }: {
  connId: string
  vmMor: string
  /** 원래 VM 이관 화면 — 'Proxmox 이관' 탭에 그대로 */
  migration: ReactNode
  onOpenHost?: (connId: string, hostMor: string) => void
}) {
  const ko = useKo()
  const L = TXT[ko ? 'ko' : 'en']
  const P = useT()
  const [tab, setTab] = useState<'summary' | 'snapshots' | 'replica' | 'migrate'>('summary')
  useEffect(() => {
    try {
      const want = sessionStorage.getItem(VMW_TAB_KEY)
      if (want === 'migrate' || want === 'replica') { setTab(want); sessionStorage.removeItem(VMW_TAB_KEY) }
    } catch { /* 저장소 없음 */ }
  }, [vmMor])
  // 작업 표시줄의 복제 작업을 눌렀을 때 — 이미 이 VM 이 열려 있어도 그 탭으로
  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent<{ tab?: string; vmMor?: string }>).detail
      if (d?.vmMor === vmMor && (d.tab === 'replica' || d.tab === 'migrate')) setTab(d.tab)
    }
    window.addEventListener('moavi:vmw-tab', on)
    return () => window.removeEventListener('moavi:vmw-tab', on)
  }, [vmMor])
  const { conns, loading } = useVmwareAll()
  const conn = conns.find(c => c.id === connId)
  const m = conn?.monitor
  const v = m?.vms.find(x => x.mor === vmMor)
  // 이 VM 의 진행 중인 Proxmox 복제 — 있으면 'Proxmox 이관' 탭은 그 작업을 이관처럼 보여 주지 않고 복제 탭으로 안내
  const repKey = conn?.capabilities?.replica !== false ? `/api/v1/moavi/replicas?connId=${encodeURIComponent(connId)}&vmId=${encodeURIComponent(vmMor)}` : null
  const rep = useSWR<{ data: { id: string; status: string } | null }>(repKey, fetchJson, { refreshInterval: 30_000, revalidateOnFocus: false })
  const activeReplica = rep.data?.data && !['completed', 'failed', 'cancelled'].includes(rep.data.data.status) ? rep.data.data : null
  const { hasPermission } = useRBAC()
  const actions = useVmwareVmActions({ onMigrate: () => setTab('migrate'), onReplica: () => setTab('replica') })
  // MOAVI: Proxmox 로 복제·이관은 Standard 이상 (vmware_migration)
  const { hasFeature, loading: licLoading } = useLicense()
  const migLicensed = licLoading || hasFeature(Features.VMWARE_MIGRATION)
  const repLicensed = licLoading || hasFeature(Features.MOAVI_REPLICA) // 복제는 Enterprise 이상
  const needEnterprise = (
    <Alert severity='info' data-testid='vmw-need-enterprise' sx={{ fontSize: 12 }}>
      <Box sx={{ fontWeight: 700, mb: 0.25 }}>{L.needEnterpriseTitle}</Box>{L.needEnterpriseText}
    </Alert>
  )
  const needStandard = (
    <Alert severity='info' data-testid='vmw-need-standard' sx={{ fontSize: 12 }}>
      <Box sx={{ fontWeight: 700, mb: 0.25 }}>{L.needStandardTitle}</Box>{L.needStandardText}
    </Alert>
  )
  const snapKey = tab === 'snapshots' ? `/api/v1/moavi/hv/${connId}/vms/${vmMor}` : null
  const snaps = useSWR<{ data: { snapshots: Array<{ mor: string; name: string; description: string; created: string; current: boolean; depth: number }> } }>(snapKey, fetchJson, { revalidateOnFocus: false })

  // 현황을 못 읽으면 원래 이관 화면만
  if (!v || !m) {
    if (loading && !conn) return <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, color: 'text.secondary', p: 2 }}><CircularProgress size={16} />{P.loading}</Box>
    return <>{migration}</>
  }

  const host = m.hosts.find(h => h.mor === v.host)
  const on = v.power === 'poweredOn'
  const p = powerLabel(v.power, P)
  const alarms = m.alarms.filter(a => a.entity === v.mor)
  const dsNames = v.datastores.map(d => m.datastores.find(x => x.mor === d)?.name ?? d)
  const target: VmwActionTarget = { connId, vm: v, isVcenter: m.isVcenter, url: conn?.url, kind: kindOf(conn), caps: conn?.capabilities }
  const canReplica = conn?.capabilities?.replica !== false
  // 콘솔 미리보기: VMware 만 (ESXi WebMKS), 콘솔 권한이 있을 때
  const showConsole = kindOf(conn) === 'vmware' && hasPermission('vm.console')
  const kv = (k: string, val: ReactNode) => (
    <Box key={k} sx={{ display: 'flex', justifyContent: 'space-between', gap: 2, py: 0.4 }}>
      <Typography sx={{ fontSize: 12, color: 'text.secondary', flexShrink: 0 }}>{k}</Typography>
      <Typography component='div' noWrap sx={{ fontSize: 12, minWidth: 0 }}>{val}</Typography>
    </Box>
  )

  return (
    <Box data-testid='vmw-vm-view' sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, flex: 1, minHeight: 0 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
        <Chip size='small' label={p.text} sx={{ height: 22, fontSize: 11, fontWeight: 600, color: p.color === 'text.secondary' ? undefined : p.color, bgcolor: 'action.hover' }} />
        {alarms.length > 0 && <Chip size='small' label={`${P.alarms} ${alarms.length}`} sx={{ height: 22, fontSize: 11, bgcolor: '#FCEBEB', color: 'var(--mui-palette-error-main)' }} />}
        {host && <Typography sx={{ fontSize: 12, color: 'text.secondary' }}>{host.name}</Typography>}
        <Box sx={{ flex: 1 }} />
        {actions.can('powerOn') && !on && <ActionButton icon='ri-play-line' label={L.start} onClick={() => actions.ask('powerOn', target)} testId='vmw-btn-start' />}
        {actions.can('shutdownGuest') && on && <ActionButton icon='ri-shut-down-line' label={L.stop} disabled={!actionEnabled('shutdownGuest', target)} onClick={() => actions.ask('shutdownGuest', target)} testId='vmw-btn-stop' />}
        {actions.can('rebootGuest') && on && <ActionButton icon='ri-restart-line' label={L.restart} disabled={!actionEnabled('rebootGuest', target)} onClick={() => actions.ask('rebootGuest', target)} />}
        {showConsole && on && <ActionButton icon='ri-computer-line' label={ko ? '콘솔' : 'Console'} onClick={() => openVmwareConsole(connId, v.mor, v.name)} testId='vmw-btn-console' />}
        <ActionButton icon='ri-more-2-line' label={L.more} onClick={() => { const el = document.querySelector('[data-testid="vmw-btn-more"]')?.getBoundingClientRect(); actions.openAt(el ? el.left : 200, el ? el.bottom + 4 : 200, target) }} testId='vmw-btn-more' />
      </Box>

      <Tabs value={tab} onChange={(_e, t) => setTab(t)} sx={{ minHeight: 36, borderBottom: 1, borderColor: 'divider', '& .MuiTab-root': { minHeight: 36, py: 0, fontSize: 13, textTransform: 'none' } }}>
        <Tab value='summary' label={L.summary} />
        <Tab value='snapshots' label={L.snapshots} />
        {canReplica && <Tab value='replica' label={L.replica} data-testid='vmw-tab-replica' sx={{ color: 'var(--mui-palette-success-main)' }} />}
        <Tab value='migrate' label={L.migrate} data-testid='vmw-tab-migrate' />
      </Tabs>

      {tab === 'summary' && (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, overflow: 'auto', pr: 0.5 }}>
          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: 'repeat(3, minmax(0, 1fr))' }, gap: 1.5 }}>
            <UsageCard icon='ri-cpu-line' label={P.cpu} value={on ? vmCpuPct(v, host) : 0} sub={`vCPU ${v.vcpu}`} />
            <UsageCard icon='ri-ram-line' label={P.mem} value={on ? vmMemPct(v) : 0} sub={`${fmtBytes(v.memUsedMb * 1024 * 1024)} / ${fmtBytes(v.memMb * 1024 * 1024)}`} />
            <UsageCard icon='ri-hard-drive-2-line' label={L.disk} value={pct(v.committed, v.provisioned)} sub={`${fmtBytes(v.committed)} / ${fmtBytes(v.provisioned)}`} />
          </Box>
          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: showConsole ? 'repeat(3, minmax(0, 1fr))' : 'minmax(0,1fr) minmax(0,1fr)' }, gap: 1.5 }}>
            {showConsole && <MoaviVmwareConsolePreview connId={connId} vmMor={v.mor} vmName={v.name} on={on} />}
            <Card variant='outlined' sx={{ borderRadius: 2, p: 1.5 }}>
              <Typography sx={{ fontSize: 12, fontWeight: 700, mb: 0.75 }}>{L.info}</Typography>
              {kv(L.guestOs, v.guestOs || '-')}
              {kv(L.ip, v.ip || '-')}
              {kv(L.tools, <Box component='span' sx={{ color: v.tools === 'guestToolsRunning' ? 'var(--mui-palette-success-main)' : 'text.secondary' }}>{v.tools === 'guestToolsRunning' ? L.toolsOn : L.toolsOff}</Box>)}
              {kv(L.host, host ? <Box component='span' onClick={onOpenHost ? () => onOpenHost(connId, host.mor) : undefined} sx={{ color: onOpenHost ? 'primary.main' : undefined, cursor: onOpenHost ? 'pointer' : 'default' }}>{host.name}</Box> : '-')}
              {kv(P.uptime, on ? fmtUptime(v.uptimeS, ko) : '-')}
            </Card>
            <Card variant='outlined' sx={{ borderRadius: 2, p: 1.5 }}>
              <Typography sx={{ fontSize: 12, fontWeight: 700, mb: 0.75 }}>{L.hw}</Typography>
              {kv('CPU', `${v.vcpu} vCPU`)}
              {kv(P.mem, fmtBytes(v.memMb * 1024 * 1024))}
              {kv(L.disk, L.disks(v.disks, fmtBytes(v.provisioned)))}
              {kv('NIC', L.nics(v.nics))}
              {kv(L.dsList, dsNames.join(', ') || '-')}
            </Card>
          </Box>
          {alarms.length > 0 && (
            <SectionCard icon='ri-alarm-warning-line' title={`${P.alarms} ${alarms.length}`}><AlarmList items={alarms} /></SectionCard>
          )}
        </Box>
      )}

      {tab === 'snapshots' && (
        <Card variant='outlined' sx={{ borderRadius: 2 }} data-testid='vmw-snapshots'>
          <Box sx={{ display: 'flex', alignItems: 'center', px: 1.5, py: 1 }}>
            <Typography sx={{ fontSize: 12, fontWeight: 700 }}>{L.snapshots} {snaps.data ? L.snapCount(snaps.data.data.snapshots.length) : ''}</Typography>
            <Box sx={{ flex: 1 }} />
            {actions.can('snapshot') && <ActionButton icon='ri-camera-line' label={L.take} onClick={() => actions.ask('snapshot', target)} color='primary' testId='vmw-btn-snapshot' />}
          </Box>
          {snaps.isLoading && <Box sx={{ px: 1.5, pb: 1.5 }}><CircularProgress size={16} /></Box>}
          {snaps.error && <Typography sx={{ px: 1.5, pb: 1.5, fontSize: 12, color: 'error.main' }}>{String(snaps.error.message || snaps.error)}</Typography>}
          {snaps.data && !snaps.data.data.snapshots.length && <Typography sx={{ px: 1.5, pb: 1.5, fontSize: 12, color: 'text.secondary' }}>{L.noSnap}</Typography>}
          {snaps.data?.data.snapshots.map(s => (
            <Box key={s.mor} sx={{ display: 'flex', alignItems: 'center', gap: 1, px: 1.5, py: 0.8, borderTop: 1, borderColor: 'divider', pl: 1.5 + s.depth * 2 }}>
              <i className='ri-camera-line' style={{ fontSize: 14, opacity: 0.6 }} />
              <Box sx={{ minWidth: 0, flex: 1 }}>
                <Typography noWrap sx={{ fontSize: 12, fontWeight: s.current ? 700 : 400 }}>{s.name}{s.current && <Box component='span' sx={{ ml: 1, fontSize: 10, color: 'primary.main' }}>● {L.current}</Box>}</Typography>
                <Typography noWrap sx={{ fontSize: 11, color: 'text.secondary' }}>{s.created ? new Date(s.created).toLocaleString(ko ? 'ko-KR' : 'en-US') : ''}{s.description ? ` · ${s.description}` : ''}</Typography>
              </Box>
              {actions.can('revertSnapshot') && <Button size='small' onClick={() => actions.ask('revertSnapshot', target, { mor: s.mor, name: s.name })} sx={{ fontSize: 12, textTransform: 'none' }}>{L.revert}</Button>}
              {actions.can('removeSnapshot') && <Button size='small' color='error' onClick={() => actions.ask('removeSnapshot', target, { mor: s.mor, name: s.name })} sx={{ fontSize: 12, textTransform: 'none' }}>{L.del}</Button>}
            </Box>
          ))}
        </Card>
      )}

      {tab === 'replica' && canReplica && (repLicensed ? <ReplicaPanel connId={connId} vm={{ mor: v.mor, name: v.name }} /> : needEnterprise)}

      {tab === 'migrate' && (
        <Box sx={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0, gap: 1.5 }}>
          {!migLicensed && needStandard}
          {/* Hyper-V·Nutanix: 오프라인 이관만 — 원본을 꺼야 함 (켜져 있으면 엔진이 시작하지 않음) */}
          {offlineOnly(target.kind) && (
            <Alert severity={on ? 'warning' : 'info'} data-testid='vmw-offline-warning' sx={{ fontSize: 12 }}>
              <Box sx={{ fontWeight: 700, mb: 0.25 }}>{on ? L.offOnTitle : L.offTitle}</Box>
              {target.kind === 'hyperv' ? L.offHyperv : L.offNutanix}
            </Alert>
          )}
          {activeReplica ? (
            <Alert severity='info' data-testid='vmw-replica-in-migrate' sx={{ fontSize: 12 }}
              action={<Button size='small' onClick={() => setTab('replica')} sx={{ textTransform: 'none' }}>{L.goReplica}</Button>}>
              <Box sx={{ fontWeight: 700, mb: 0.25 }}>{L.replicaRunningTitle}</Box>
              {L.replicaRunningText}
            </Alert>
          ) : migration}
        </Box>
      )}

      {actions.element}
    </Box>
  )
}
