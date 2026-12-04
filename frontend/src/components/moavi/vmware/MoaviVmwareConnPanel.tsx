'use client'

// MOAVI VMware 연결(vCenter·ESXi) 화면에 더하는 모니터링 — 호스트 사용량 · 데이터스토어 · vCenter 경보
//  원래 VMware 현황(VM 수·할당 자원·이관 현황) 위에 놓임. 호스트를 누르면 그 호스트 화면으로
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/vmware/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { Box, CircularProgress, Typography } from '@mui/material'

import { AlarmList, connectionText, DatastoreList, MiniBar, ReadOnlyChip, SectionCard, useT } from './MoaviVmwareParts'
import { HOST_STATE_COLOR, hostState, pct, useVmwareAll } from './vmwareModel'

export default function MoaviVmwareConnPanel({ connId, onOpenHost }: { connId: string; onOpenHost?: (connId: string, hostMor: string) => void }) {
  const L = useT()
  const { conns, loading } = useVmwareAll()
  const conn = conns.find(c => c.id === connId)
  const m = conn?.monitor
  if (loading && !conn) return <Box sx={{ display: 'flex', gap: 1.5, alignItems: 'center', color: 'text.secondary', fontSize: 12, mb: 1.5 }}><CircularProgress size={14} />{L.loading}</Box>
  if (!m) return conn?.error ? <Typography sx={{ fontSize: 12, color: 'error.main', mb: 1.5 }}>{L.failed}: {conn.error}</Typography> : null

  return (
    <Box data-testid='vmw-conn-panel' sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, mb: 1.5 }}>
      <Box sx={{ display: 'flex', justifyContent: 'flex-end' }}><ReadOnlyChip /></Box>
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: 'minmax(0,1.3fr) minmax(0,1fr)' }, gap: 1.5 }}>
        <SectionCard icon='ri-server-line' title={`${L.usage} · ${m.hosts.length}`}>
          {m.hosts.map(h => {
            const st = hostState(h)
            const up = h.connection === 'connected' && !h.maintenance
            return (
              <Box key={h.mor} data-testid={`vmw-host-row-${h.mor}`} onClick={onOpenHost ? () => onOpenHost(connId, h.mor) : undefined}
                sx={{ display: 'grid', gridTemplateColumns: 'minmax(90px,1fr) 1fr 1fr', gap: 1, alignItems: 'center', px: 1.5, py: 0.8, borderTop: 1, borderColor: 'divider', cursor: onOpenHost ? 'pointer' : 'default', '&:hover': { bgcolor: 'action.hover' } }}>
                <Typography noWrap sx={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 0.75 }}>
                  <Box component='span' sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: HOST_STATE_COLOR[st], flexShrink: 0 }} />{h.name}
                </Typography>
                {up ? <MiniBar value={pct(h.cpuUsedMhz, h.cpuTotalMhz)} /> : <Typography sx={{ fontSize: 12, color: connectionText(h, L).color }}>{connectionText(h, L).text}</Typography>}
                {up ? <MiniBar value={pct(h.memUsedBytes, h.memTotalBytes)} /> : <span />}
              </Box>
            )
          })}
        </SectionCard>
        <SectionCard icon='ri-database-2-line' title={L.ds}>
          <DatastoreList items={m.datastores} />
        </SectionCard>
      </Box>
      <SectionCard icon='ri-alarm-warning-line' title={`${L.alarms} ${m.alarms.length}`} right={<Typography sx={{ fontSize: 11, color: 'text.secondary' }}>{L.alarmsHint}</Typography>}>
        <AlarmList items={m.alarms} />
      </SectionCard>
    </Box>
  )
}
