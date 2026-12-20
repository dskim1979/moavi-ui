'use client'

// MOAVI VMware ESXi 호스트 화면 — Proxmox 노드 요약과 같은 자리 (CPU·메모리·데이터스토어 카드, 정보, 경보, 이 호스트의 VM)
//  인벤토리 트리에서 VMware 호스트(exthost:<연결>:<호스트 mor>)를 누르면 나옴. 보기 전용 — 조작 버튼 없음
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/vmware/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { hvKindName } from '@/lib/moavi/hv/kindName'
import { Box, Card, Chip, CircularProgress, Typography } from '@mui/material'

import { AlarmList, connectionText, DatastoreList, ReadOnlyChip, SectionCard, UsageCard, useKo, useT, VmTable } from './MoaviVmwareParts'
import { alarmsOfHost, datastoresOfHost, fmtBytes, fmtUptime, HOST_STATE_COLOR, HV_META, hostState, kindOf, pct, useVmwareAll, vmsOnHost, VMW_BLUE } from './vmwareModel'

export default function MoaviVmwareHostView({ connId, hostMor, onOpenVm }: { connId: string; hostMor: string; onOpenVm?: (connId: string, vmMor: string) => void }) {
  const L = useT()
  const ko = useKo()
  const { conns, loading } = useVmwareAll()
  const conn = conns.find(c => c.id === connId)
  const m = conn?.monitor
  const h = m?.hosts.find(x => x.mor === hostMor || x.name === hostMor)

  if (loading && !conn) return <Box sx={{ p: 4, display: 'flex', gap: 1.5, alignItems: 'center', color: 'text.secondary' }}><CircularProgress size={16} />{L.loading}</Box>
  if (!m || !h) return <Box sx={{ p: 4, color: 'text.secondary' }} data-testid='vmw-host-missing'>{conn?.error ? `${L.failed}: ${conn.error}` : L.failed}</Box>

  const st = hostState(h)
  const ct = connectionText(h, L)
  const vms = vmsOnHost(m, h.mor)
  const ds = datastoresOfHost(m, h.mor)
  const alarms = alarmsOfHost(m, h.mor)
  const dsCap = ds.reduce((s, d) => s + d.capacity, 0), dsFree = ds.reduce((s, d) => s + d.free, 0)
  const worstDs = [...ds].sort((a, b) => a.free / (a.capacity || 1) - b.free / (b.capacity || 1))[0]
  const up = h.connection === 'connected' && !h.maintenance

  return (
    <Box data-testid='vmw-host-view' sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
        <Box sx={{ position: 'relative', display: 'inline-flex' }}>
          <i className='ri-server-line' style={{ fontSize: 20, color: VMW_BLUE }} />
          <Box sx={{ position: 'absolute', right: -3, bottom: -1, width: 9, height: 9, borderRadius: '50%', bgcolor: HOST_STATE_COLOR[st], border: '1.5px solid', borderColor: 'background.paper' }} />
        </Box>
        <Typography sx={{ fontSize: 17, fontWeight: 700 }}>{h.name}</Typography>
        {alarms.length > 0 && <Chip size='small' label={`${L.alarms} ${alarms.length}`} sx={{ height: 22, fontSize: 11, bgcolor: alarms.some(a => a.status === 'red') ? '#FCEBEB' : '#FAEEDA', color: alarms.some(a => a.status === 'red') ? '#791F1F' : '#633806' }} />}
        {h.product && <Chip size='small' variant='outlined' label={h.product.replace(/^VMware /, '').replace(/ build-\d+$/, '')} sx={{ height: 22, fontSize: 11 }} />}
        <Box sx={{ ml: 'auto', display: 'flex', alignItems: 'center', gap: 1 }}>
          <Typography sx={{ fontSize: 11, color: 'text.secondary' }}>{conn!.name}</Typography>
          <ReadOnlyChip />
        </Box>
      </Box>

      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: 'repeat(3, minmax(0, 1fr))' }, gap: 1.5 }}>
        <UsageCard icon='ri-cpu-line' label={L.cpu} value={up ? pct(h.cpuUsedMhz, h.cpuTotalMhz) : 0} sub={L.cores(h.cores, h.cores ? (h.cpuTotalMhz / h.cores / 1000).toFixed(1) : '0')} />
        <UsageCard icon='ri-ram-line' label={L.mem} value={up ? pct(h.memUsedBytes, h.memTotalBytes) : 0} sub={`${fmtBytes(h.memUsedBytes)} / ${fmtBytes(h.memTotalBytes)}`} />
        <UsageCard icon='ri-database-2-line' label={L.ds} value={pct(dsCap - dsFree, dsCap)} sub={worstDs ? `${worstDs.name} · ${L.free(fmtBytes(worstDs.free))}` : L.noDs} />
      </Box>

      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: 'minmax(0,1fr) minmax(0,1fr)' }, gap: 1.5 }}>
        <Card variant='outlined' sx={{ borderRadius: 2, p: 1.5 }}>
          <Typography sx={{ fontSize: 12, fontWeight: 700, mb: 1 }}>{L.info}</Typography>
          {[
            [L.status, <Box component='span' key='s' sx={{ color: ct.color }}>{ct.text}</Box>],
            [L.model, [h.vendor, h.model].filter(Boolean).join(' ') || '-'],
            [L.uptime, fmtUptime(h.uptimeS, ko)],
            [L.belongs, [kindOf(conn) === 'vmware' ? (m.isVcenter ? 'vCenter' : 'ESXi') : (hvKindName(conn) === 'Citrix XenServer' ? 'Citrix XenServer' : HV_META[kindOf(conn)].title), h.cluster ?? (m.isVcenter ? L.standalone : null)].filter(Boolean).join(' · ')],
          ].map(([k, v]) => (
            <Box key={String(k)} sx={{ display: 'flex', justifyContent: 'space-between', gap: 2, py: 0.4, fontSize: 12 }}>
              <Typography sx={{ fontSize: 12, color: 'text.secondary' }}>{k}</Typography>
              <Typography component='div' noWrap sx={{ fontSize: 12 }}>{v}</Typography>
            </Box>
          ))}
        </Card>
        <SectionCard icon='ri-alarm-warning-line' title={L.alarms} right={<Typography sx={{ fontSize: 11, color: 'text.secondary' }}>{L.alarmsHint}</Typography>}>
          <AlarmList items={alarms} />
        </SectionCard>
      </Box>

      <SectionCard icon='ri-computer-line' title={`${L.vms} ${vms.length}`}>
        <VmTable vms={vms} hosts={m.hosts} onOpen={onOpenVm ? v => onOpenVm(connId, v.mor) : undefined} />
      </SectionCard>

      <SectionCard icon='ri-database-2-line' title={L.ds}>
        <DatastoreList items={ds} />
      </SectionCard>
    </Box>
  )
}
