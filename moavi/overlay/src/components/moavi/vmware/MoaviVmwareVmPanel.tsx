'use client'

// MOAVI VMware VM 화면에 더하는 모니터링 — 지금 CPU·메모리 사용량, 걸린 경보, 보기 전용 표시
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/vmware/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { Box } from '@mui/material'

import { AlarmList, powerLabel, ReadOnlyChip, SectionCard, UsageCard, useKo, useT } from './MoaviVmwareParts'
import { fmtUptime, useVmwareAll, vmCpuPct, vmMemPct } from './vmwareModel'

export default function MoaviVmwareVmPanel({ connId, vmMor }: { connId: string; vmMor: string }) {
  const L = useT()
  const ko = useKo()
  const { conns } = useVmwareAll()
  const m = conns.find(c => c.id === connId)?.monitor
  const v = m?.vms.find(x => x.mor === vmMor)
  if (!m || !v) return null
  const host = m.hosts.find(h => h.mor === v.host)
  const on = v.power === 'poweredOn'
  const alarms = m.alarms.filter(a => a.entity === v.mor)
  const p = powerLabel(v.power, L)
  return (
    <Box data-testid='vmw-vm-panel' sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, mb: 1.5 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, fontSize: 12 }}>
        <Box component='span' sx={{ color: p.color, fontWeight: 600 }}>{p.text}</Box>
        {host && <Box component='span' sx={{ color: 'text.secondary' }}>· {host.name}</Box>}
        {on && <Box component='span' sx={{ color: 'text.secondary' }}>· {L.uptime} {fmtUptime(v.uptimeS, ko)}</Box>}
        <Box sx={{ ml: 'auto' }}><ReadOnlyChip /></Box>
      </Box>
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: 'repeat(2, minmax(0, 1fr))' }, gap: 1.5 }}>
        <UsageCard icon='ri-cpu-line' label={L.cpu} value={on ? vmCpuPct(v, host) : 0} sub={`vCPU ${v.vcpu}`} />
        <UsageCard icon='ri-ram-line' label={L.mem} value={on ? vmMemPct(v) : 0} sub={`${v.memUsedMb >= 1024 ? `${(v.memUsedMb / 1024).toFixed(1)} GB` : `${v.memUsedMb} MB`} / ${(v.memMb / 1024).toFixed(1)} GB`} />
      </Box>
      {alarms.length > 0 && (
        <SectionCard icon='ri-alarm-warning-line' title={`${L.alarms} ${alarms.length}`}>
          <AlarmList items={alarms} />
        </SectionCard>
      )}
    </Box>
  )
}
