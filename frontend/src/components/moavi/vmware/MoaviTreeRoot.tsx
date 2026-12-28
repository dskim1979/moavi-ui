'use client'

// MOAVI 인벤토리 트리의 뿌리 — 'MOAVI' 한 줄 아래 Proxmox VE · VMware vSphere · XCP-ng · Hyper-V · Nutanix AHV 를 나란히
//  MoaviRootHeader: 맨 위 'MOAVI' 줄 (전체 종류·호스트·VM 수, 경보 점, 접기) — 누르면 전체 요약(MoaviHvSummary)
//  MoaviMigrationsRow: 'MOAVI' 안의 '이관·복제 현황' 줄 (원래 맨 아래 '이전(MIGRATIONS)' 묶음 자리) — 누르면 이관 대시보드
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/vmware/ 로 복사합니다. 수정은 moavi/overlay 에서.

import useSWR from 'swr'
import { Box, Card, Typography, alpha, useTheme } from '@mui/material'

import { useKo } from './MoaviVmwareParts'
import { HV_KINDS, HV_META, hostState, pct, useVmwareAll, usageColor, type HvKind, type VmwConn } from './vmwareModel'

const fetchJson = async (url: string) => {
  const r = await fetch(url)
  if (!r.ok) throw new Error(String(r.status))
  return r.json()
}

const TXT = {
  ko: {
    kinds: (n: number) => `${n}종`, hosts: (n: number) => `호스트 ${n}대`, vms: (n: number) => `VM ${n}개`, migrations: '이관·복제 현황',
    inProgress: (n: number) => `진행 ${n}`, replicas: (n: number) => `복제 ${n}`,
    title: 'MOAVI 전체', sub: '등록된 모든 하이퍼바이저를 한 곳에서', running: '실행 중', alarms: '경보', cpu: 'CPU', mem: '메모리', none: '등록된 연결 없음', unreachable: (n: number) => `연결 실패 ${n}`,
    clusters: (c: number, n: number) => `클러스터 ${c}개 · 노드 ${n}대`,
    offline: (n: number) => `오프라인 ${n}대`, down: (n: number) => `응답 없음 ${n}대`, ok: '정상',
  },
  en: {
    kinds: (n: number) => `${n} kinds`, hosts: (n: number) => `${n} hosts`, vms: (n: number) => `${n} VMs`, migrations: 'Migrations & replicas',
    inProgress: (n: number) => `${n} running`, replicas: (n: number) => `${n} replicas`,
    title: 'MOAVI overview', sub: 'Every registered hypervisor in one place', running: 'running', alarms: 'Alarms', cpu: 'CPU', mem: 'Memory', none: 'No connection', unreachable: (n: number) => `${n} unreachable`,
    clusters: (c: number, n: number) => `${c} clusters · ${n} nodes`,
    offline: (n: number) => `${n} offline`, down: (n: number) => `${n} down`, ok: 'OK',
  },
}
const useL = () => TXT[useKo() ? 'ko' : 'en']

type Agg = { kind: HvKind; conns: number; failed: number; hosts: number; hostsDown: number; vms: number; on: number; alarms: number; red: number; cpuUsed: number; cpuTotal: number; memUsed: number; memTotal: number }

/** 하이퍼바이저 종류별 합계 */
export function aggregateByKind(conns: VmwConn[]): Agg[] {
  return HV_KINDS.map(kind => {
    const mine = conns.filter(c => (c.type ?? 'vmware') === kind)
    const a: Agg = { kind, conns: mine.length, failed: 0, hosts: 0, hostsDown: 0, vms: 0, on: 0, alarms: 0, red: 0, cpuUsed: 0, cpuTotal: 0, memUsed: 0, memTotal: 0 }
    for (const c of mine) {
      const m = c.monitor
      if (!m) { a.failed++; continue }
      a.hosts += m.hosts.length
      a.hostsDown += m.hosts.filter(h => hostState(h) === 'crit').length
      a.vms += m.vms.length
      a.on += m.vms.filter(v => v.power === 'poweredOn').length
      a.alarms += m.alarms.length
      a.red += m.alarms.filter(x => x.status === 'red').length
      for (const h of m.hosts) if (h.connection === 'connected' && !h.maintenance) { a.cpuUsed += h.cpuUsedMhz; a.cpuTotal += h.cpuTotalMhz; a.memUsed += h.memUsedBytes; a.memTotal += h.memTotalBytes }
    }
    return a
  }).filter(a => a.conns > 0)
}

export function MoaviRootHeader({ pveNodes, pveVms, collapsed, onToggle, onOpen, selected }: {
  pveNodes: number; pveVms: number; collapsed: boolean; onToggle: () => void; onOpen: () => void; selected?: boolean
}) {
  const theme = useTheme()
  const L = useL()
  const { conns } = useVmwareAll()
  const agg = aggregateByKind(conns)
  const kinds = agg.length + (pveNodes > 0 ? 1 : 0)
  const hosts = pveNodes + agg.reduce((s, a) => s + a.hosts, 0)
  const vms = pveVms + agg.reduce((s, a) => s + a.vms, 0)
  const red = agg.some(a => a.red > 0 || a.hostsDown > 0)
  return (
    <Box data-testid='moavi-tree-root' onClick={onOpen} sx={{
      display: 'flex', alignItems: 'center', gap: 1, px: 1.25, py: 0.9, cursor: 'pointer',
      bgcolor: selected ? alpha('#1668E3', 0.12) : alpha('#1668E3', theme.palette.mode === 'dark' ? 0.1 : 0.05),
      borderBottom: '1px solid', borderColor: 'divider', '&:hover': { bgcolor: alpha('#1668E3', 0.14) },
    }}>
      <Box component='span' onClick={e => { e.stopPropagation(); onToggle() }} sx={{ display: 'inline-flex', p: 0.25, mr: -0.25 }}>
        <i className={collapsed ? 'ri-add-line' : 'ri-subtract-line'} style={{ fontSize: 14, opacity: 0.7 }} />
      </Box>
      {/* MOAVI 심볼 (rebrand 가 public/images/proxcenter-logo.svg 로 넣는 moavi-symbol.svg) */}
      <img src='/images/proxcenter-logo.svg' alt='' width={16} height={16} style={{ flexShrink: 0 }} />
      <Typography variant='body2' sx={{ fontWeight: 800, letterSpacing: 0.5 }}>MOAVI</Typography>
      <Typography variant='caption' noWrap sx={{ color: 'text.secondary' }}>{L.kinds(kinds)} · {L.hosts(hosts)} · {L.vms(vms)}</Typography>
      {red && <Box component='span' sx={{ ml: 'auto', width: 8, height: 8, borderRadius: '50%', bgcolor: '#E24B4A', flexShrink: 0 }} />}
    </Box>
  )
}

export function MoaviMigrationsRow({ onOpen, selected }: { onOpen: () => void; selected?: boolean }) {
  const L = useL()
  const stats = useSWR<any>('/api/v1/migrations/stats', fetchJson, { refreshInterval: 60_000, revalidateOnFocus: false })
  const reps = useSWR<any>('/api/v1/moavi/replicas', fetchJson, { refreshInterval: 60_000, revalidateOnFocus: false })
  const activeReps = (Array.isArray(reps.data?.data) ? reps.data.data : []).filter((r: any) => !['completed', 'failed', 'cancelled'].includes(r.status)).length
  const inProgress = Object.values((stats.data?.data?.byType ?? {}) as Record<string, any>).reduce((s: number, x: any) => s + (Number(x?.inProgress) || 0), 0)
  return (
    <Box data-testid='moavi-tree-migrations' onClick={onOpen} sx={{
      display: 'flex', alignItems: 'center', gap: 0.75, pl: 1.5, pr: 1, py: 0.6, cursor: 'pointer',
      bgcolor: selected ? alpha('#1668E3', 0.12) : 'transparent', '&:hover': { bgcolor: 'action.hover' },
    }}>
      <i className='ri-swap-box-line' style={{ fontSize: 14, color: 'var(--mui-palette-primary-main)' }} />
      <Typography sx={{ fontSize: 13 }}>{L.migrations}</Typography>
      <Typography sx={{ fontSize: 11, color: 'text.secondary' }}>{L.inProgress(Math.max(0, inProgress - activeReps))} · {L.replicas(activeReps)}</Typography>
    </Box>
  )
}

/** 'MOAVI' 를 눌렀을 때 — 하이퍼바이저별 요약 카드 */
export function MoaviHvSummary({ pve, onOpenMigrations }: {
  pve: { clusters: number; nodes: number; nodesDown: number; vms: number; running: number }
  onOpenMigrations?: () => void
}) {
  const L = useL()
  const { conns } = useVmwareAll()
  const agg = aggregateByKind(conns)
  const card = (key: string, title: string, logo: string, lines: Array<[string, string, string?]>, bars?: Array<[string, number]>, warn?: string | null) => (
    <Card key={key} variant='outlined' sx={{ borderRadius: 2, p: 1.75 }} data-testid={`moavi-summary-${key}`}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1 }}>
        <img src={logo} alt='' width={18} height={18} />
        <Typography sx={{ fontSize: 14, fontWeight: 700 }}>{title}</Typography>
        {warn && <Typography sx={{ ml: 'auto', fontSize: 11, color: 'var(--mui-palette-error-main)', fontWeight: 600 }}>{warn}</Typography>}
      </Box>
      {lines.map(([k, v, c]) => (
        <Box key={k} sx={{ display: 'flex', justifyContent: 'space-between', py: 0.25 }}>
          <Typography sx={{ fontSize: 12, color: 'text.secondary' }}>{k}</Typography>
          <Typography sx={{ fontSize: 12, fontWeight: 600, color: c }}>{v}</Typography>
        </Box>
      ))}
      {bars?.map(([k, v]) => (
        <Box key={k} sx={{ mt: 0.75 }}>
          <Box sx={{ display: 'flex', justifyContent: 'space-between' }}><Typography sx={{ fontSize: 11, color: 'text.secondary' }}>{k}</Typography><Typography sx={{ fontSize: 11 }}>{v}%</Typography></Box>
          <Box sx={{ height: 5, borderRadius: 3, bgcolor: 'action.hover', mt: 0.25 }}><Box sx={{ width: `${v}%`, height: 5, borderRadius: 3, bgcolor: usageColor(v) }} /></Box>
        </Box>
      ))}
    </Card>
  )
  return (
    <Box data-testid='moavi-hv-summary' sx={{ p: 2.5, display: 'flex', flexDirection: 'column', gap: 2, overflow: 'auto', height: '100%' }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
        <img src='/images/proxcenter-logo.svg' alt='' width={26} height={26} />
        <Box>
          <Typography sx={{ fontSize: 18, fontWeight: 800 }}>{L.title}</Typography>
          <Typography sx={{ fontSize: 12, color: 'text.secondary' }}>{L.sub}</Typography>
        </Box>
      </Box>
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: 'repeat(2, minmax(0,1fr))', xl: 'repeat(3, minmax(0,1fr))' }, gap: 1.5 }}>
        {pve.nodes > 0 && card('proxmox', 'Proxmox VE', '/images/proxmox-logo.svg', [
          ['', L.clusters(pve.clusters, pve.nodes)],
          [L.vms(pve.vms), `${L.running} ${pve.running}`],
        ], undefined, pve.nodesDown ? L.offline(pve.nodesDown) : null)}
        {agg.map(a => card(a.kind, HV_META[a.kind].title, HV_META[a.kind].logo, [
          [L.hosts(a.hosts), a.hostsDown ? L.down(a.hostsDown) : L.ok, a.hostsDown ? '#E24B4A' : '#1D9E75'],
          [L.vms(a.vms), `${L.running} ${a.on}`],
          [L.alarms, String(a.alarms), a.red ? '#E24B4A' : a.alarms ? '#BA7517' : undefined],
        ], a.cpuTotal ? [[L.cpu, pct(a.cpuUsed, a.cpuTotal)], [L.mem, pct(a.memUsed, a.memTotal)]] : undefined, a.failed ? L.unreachable(a.failed) : null))}
      </Box>
      {onOpenMigrations && (
        <Box onClick={onOpenMigrations} sx={{ alignSelf: 'flex-start', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 0.75, color: 'var(--mui-palette-primary-main)', fontSize: 13 }}>
          <i className='ri-swap-box-line' />{L.migrations} →
        </Box>
      )}
    </Box>
  )
}
