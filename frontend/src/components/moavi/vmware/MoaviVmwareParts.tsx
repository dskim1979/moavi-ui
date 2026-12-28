'use client'

// MOAVI VMware 모니터링 — 화면 조각 (사용량 막대 · 카드 · 보기 전용 표시 · VM 표 · 데이터스토어 · 경보)
//  Proxmox 노드 화면과 같은 모양 (테두리 카드, 12px 글자)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/vmware/ 로 복사합니다. 수정은 moavi/overlay 에서.

import type { ReactNode } from 'react'

import { useLocale } from 'next-intl'
import { Box, Card, Chip, Tooltip, Typography } from '@mui/material'

import { fmtBytes, pct, usageColor, vmCpuPct, vmMemPct, VMW_BLUE, type VmwAlarm, type VmwDatastore, type VmwHost, type VmwVm } from './vmwareModel'

export const useKo = () => useLocale() !== 'en'

export const T = {
  ko: {
    readOnly: '보기 전용', readOnlyHint: 'VMware 호스트·연결 설정은 vCenter 에서 합니다. VM 은 오른쪽 클릭 메뉴로 켜고 끄고 스냅샷을 만들 수 있습니다.',
    cpu: 'CPU', mem: '메모리', ds: '데이터스토어', vms: 'VM', name: '이름', state: '상태', host: '호스트', running: '실행 중', stopped: '중지됨', suspended: '일시 정지',
    alarms: '경보', noAlarms: '걸린 경보가 없습니다', alarmsHint: '알림 화면에도 같이 표시', free: (s: string) => `남은 ${s}`, noDs: '데이터스토어가 없습니다', noVms: 'VM 이 없습니다',
    info: '정보', status: '상태', model: '모델', uptime: '가동 시간', belongs: '소속', product: '버전', connected: '연결됨', disconnected: '연결 끊김', notResponding: '응답 없음', maintenance: '유지보수 모드', cores: (n: number, ghz: string) => `${n} 코어 · ${ghz} GHz`,
    updated: (s: string) => `${s} 갱신`, loading: '하이퍼바이저에서 읽는 중…', failed: '하이퍼바이저에서 읽지 못했습니다', hosts: '호스트', usage: '호스트 사용량', standalone: '단독 호스트',
  },
  en: {
    readOnly: 'View only', readOnlyHint: 'VMware host and connection settings stay in vCenter. VMs can be powered and snapshotted from their right-click menu.',
    cpu: 'CPU', mem: 'Memory', ds: 'Datastores', vms: 'VMs', name: 'Name', state: 'State', host: 'Host', running: 'Running', stopped: 'Stopped', suspended: 'Suspended',
    alarms: 'Alarms', noAlarms: 'No triggered alarm', alarmsHint: 'Also shown on the Alerts page', free: (s: string) => `${s} free`, noDs: 'No datastore', noVms: 'No VM',
    info: 'Info', status: 'Status', model: 'Model', uptime: 'Uptime', belongs: 'Member of', product: 'Version', connected: 'Connected', disconnected: 'Disconnected', notResponding: 'Not responding', maintenance: 'Maintenance mode', cores: (n: number, ghz: string) => `${n} cores · ${ghz} GHz`,
    updated: (s: string) => `updated ${s}`, loading: 'Reading from the hypervisor…', failed: 'Could not read from the hypervisor', hosts: 'Hosts', usage: 'Host usage', standalone: 'Standalone host',
  },
}
export const useT = () => T[useKo() ? 'ko' : 'en']

export function ReadOnlyChip() {
  const L = useT()
  return (
    <Tooltip title={L.readOnlyHint}>
      <Chip size='small' icon={<i className='ri-eye-line' style={{ fontSize: 13 }} />} label={L.readOnly} sx={{ height: 22, fontSize: 11, bgcolor: 'action.hover' }} data-testid='vmw-readonly' />
    </Tooltip>
  )
}

export function UsageBar({ value, height = 6 }: { value: number; height?: number }) {
  return (
    <Box sx={{ height, borderRadius: height / 2, bgcolor: 'action.hover', overflow: 'hidden' }}>
      <Box sx={{ width: `${value}%`, height: '100%', bgcolor: usageColor(value), borderRadius: height / 2, transition: 'width .3s' }} />
    </Box>
  )
}

/** CPU · 메모리 · 데이터스토어 같은 큰 사용량 카드 */
export function UsageCard({ icon, label, value, sub }: { icon: string; label: string; value: number; sub?: ReactNode }) {
  return (
    <Card variant='outlined' sx={{ borderRadius: 2, p: 1.5 }}>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 0.75 }}>
        <Typography sx={{ fontSize: 12, color: 'text.secondary', display: 'flex', alignItems: 'center', gap: 0.5 }}><i className={icon} style={{ fontSize: 14 }} />{label}</Typography>
        <Typography sx={{ fontSize: 14, fontWeight: 700, color: value >= 85 ? 'var(--mui-palette-error-main)' : 'text.primary' }}>{value}%</Typography>
      </Box>
      <UsageBar value={value} />
      {sub && <Typography sx={{ fontSize: 11, color: 'text.secondary', mt: 0.75 }}>{sub}</Typography>}
    </Card>
  )
}

export function SectionCard({ icon, title, right, children, testId }: { icon: string; title: ReactNode; right?: ReactNode; children: ReactNode; testId?: string }) {
  return (
    <Card variant='outlined' sx={{ borderRadius: 2 }} data-testid={testId}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, px: 1.5, py: 1.1 }}>
        <i className={icon} style={{ fontSize: 15, color: VMW_BLUE }} />
        <Typography sx={{ fontSize: 12, fontWeight: 700 }}>{title}</Typography>
        <Box sx={{ ml: 'auto' }}>{right}</Box>
      </Box>
      {children}
    </Card>
  )
}

const ROW = { display: 'grid', alignItems: 'center', gap: 1, px: 1.5, py: 0.8, borderTop: 1, borderColor: 'divider', fontSize: 12 } as const

export function powerLabel(power: string, L: typeof T.ko) {
  return power === 'poweredOn' ? { text: L.running, color: '#1D9E75' } : power === 'suspended' ? { text: L.suspended, color: '#EF9F27' } : { text: L.stopped, color: 'text.secondary' }
}

/** VM 표 — 이름 · 상태 · CPU · 메모리 (· 호스트) */
export function VmTable({ vms, hosts, showHost, onOpen }: { vms: VmwVm[]; hosts: VmwHost[]; showHost?: boolean; onOpen?: (vm: VmwVm) => void }) {
  const L = useT()
  const hostBy = new Map(hosts.map(h => [h.mor, h]))
  const cols = showHost ? '1.5fr 0.8fr 1fr 1fr 0.9fr' : '1.5fr 0.8fr 1fr 1fr'
  if (!vms.length) return <Typography sx={{ ...ROW, color: 'text.secondary' }}>{L.noVms}</Typography>
  return (
    <Box>
      <Box sx={{ ...ROW, gridTemplateColumns: cols, color: 'text.secondary', fontSize: 11 }}>
        <span>{L.name}</span><span>{L.state}</span><span>{L.cpu}</span><span>{L.mem}</span>{showHost && <span>{L.host}</span>}
      </Box>
      {vms.map(v => {
        const on = v.power === 'poweredOn'
        const p = powerLabel(v.power, L)
        const c = vmCpuPct(v, hostBy.get(v.host)), m = vmMemPct(v)
        return (
          <Box key={v.mor} data-testid={`vmw-vm-${v.mor}`} onClick={onOpen ? () => onOpen(v) : undefined} sx={{ ...ROW, gridTemplateColumns: cols, cursor: onOpen ? 'pointer' : 'default', '&:hover': onOpen ? { bgcolor: 'action.hover' } : undefined }}>
            <Typography noWrap sx={{ fontSize: 12 }}>{v.name}</Typography>
            <Typography sx={{ fontSize: 12, color: p.color }}>{p.text}</Typography>
            {on ? <MiniBar value={c} /> : <span>-</span>}
            {on ? <MiniBar value={m} /> : <span>-</span>}
            {showHost && <Typography noWrap sx={{ fontSize: 12, color: 'text.secondary' }}>{hostBy.get(v.host)?.name ?? ''}</Typography>}
          </Box>
        )
      })}
    </Box>
  )
}

export function MiniBar({ value }: { value: number }) {
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
      <Box sx={{ width: 56 }}><UsageBar value={value} height={5} /></Box>
      <Typography sx={{ fontSize: 11.5, color: value >= 85 ? 'var(--mui-palette-error-main)' : 'text.primary' }}>{value}%</Typography>
    </Box>
  )
}

export function DatastoreList({ items }: { items: VmwDatastore[] }) {
  const L = useT()
  if (!items.length) return <Typography sx={{ ...ROW, color: 'text.secondary' }}>{L.noDs}</Typography>
  return (
    <Box>
      {items.map(d => {
        const used = pct(d.capacity - d.free, d.capacity)
        return (
          <Box key={d.mor} data-testid={`vmw-ds-${d.mor}`} sx={{ ...ROW, gridTemplateColumns: 'minmax(0,1fr) 90px auto' }}>
            <Typography noWrap sx={{ fontSize: 12 }}>{d.name}{d.type ? <Box component='span' sx={{ color: 'text.secondary', ml: 0.75, fontSize: 11 }}>{d.type}</Box> : null}</Typography>
            <UsageBar value={used} height={5} />
            <Typography sx={{ fontSize: 11.5, color: used >= 85 ? 'var(--mui-palette-error-main)' : 'text.secondary', whiteSpace: 'nowrap' }}>
              {used >= 85 ? L.free(fmtBytes(d.free)) : `${fmtBytes(d.capacity - d.free)} / ${fmtBytes(d.capacity)}`}
            </Typography>
          </Box>
        )
      })}
    </Box>
  )
}

export function AlarmList({ items, max = 8 }: { items: VmwAlarm[]; max?: number }) {
  const L = useT()
  const ko = useKo()
  if (!items.length) return <Typography sx={{ ...ROW, color: 'text.secondary' }}>{L.noAlarms}</Typography>
  return (
    <Box>
      {items.slice(0, max).map(a => {
        const c = a.status === 'red' ? '#E24B4A' : '#EF9F27'
        return (
          <Box key={a.key} data-testid='vmw-alarm' sx={{ ...ROW, gridTemplateColumns: '4px minmax(0,1fr) auto' }}>
            <Box sx={{ width: 4, height: 18, borderRadius: 1, bgcolor: c }} />
            <Typography noWrap sx={{ fontSize: 12 }}><b>{a.entityName}</b> · {a.name}</Typography>
            <Typography sx={{ fontSize: 11, color: 'text.secondary', whiteSpace: 'nowrap' }}>{a.time ? new Date(a.time).toLocaleString(ko ? 'ko-KR' : 'en-US', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : ''}</Typography>
          </Box>
        )
      })}
    </Box>
  )
}

export function connectionText(h: VmwHost, L: typeof T.ko) {
  if (h.maintenance) return { text: L.maintenance, color: '#EF9F27' }
  if (h.connection === 'connected') return { text: L.connected, color: '#1D9E75' }
  return { text: h.connection === 'notResponding' ? L.notResponding : L.disconnected, color: '#E24B4A' }
}
