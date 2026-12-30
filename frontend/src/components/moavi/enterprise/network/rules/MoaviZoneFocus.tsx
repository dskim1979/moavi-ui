'use client'

// MOAVI 정책 > 허용 흐름 — 오른쪽: 고른 영역 한 장
//  카드 하나: 머리(이름 · 적용됨 / 변경 대기 · 영역 고치기 · 더보기) · 상태 칩 줄(들어오기 ▾ 꺼짐 / 관찰 / 적용 | 나가기 ▾ | 구성원끼리)
//  · 이 영역으로 막힌 통신 알림 · VM 목록 (칩, 빼기, VM 넣기) · 허용 흐름 표 (방향 · 상대 · 서비스 · 상태 · 설명, 허용 흐름 추가 ▾ · 전체 보기)
//  상태 바꾸기 · 지우기 같은 쓰기는 원래 확인 창을 그대로 엶 (PolicyPanel 이 넘김). 새 요청 없음.
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/enterprise/network/rules/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { NetPanel, NetSearch, NetSelect, useNetText, netRow } from '../NetPanels'
import { useMemo, useState, type ReactNode } from 'react'

import { useLocale } from 'next-intl'

import { Box, Button, ButtonBase, IconButton, Menu, MenuItem, Typography, alpha, useTheme } from '@mui/material'

import { zoneEgress, type MicrosegSuggestion, type MicrosegFlow, type MicrosegZone, type ZoneState } from '@/lib/microseg/types'
import type { DiffKind } from '@/lib/microseg/pendingChanges'

import { MOAVI_BLUE } from '../../MoaviEnterpriseModule'
import { pulseService } from '../flowPulse'
import { useMicrosegSuggestions } from '@/lib/microseg/useMicrosegLists'
import type { ListSuggestionsParams } from '@/lib/microseg/api'

/** 지도 · 현황 · 새 허용 흐름 창과 같은 읽기 (같은 열쇠라 한 번만 읽힘) */
const PENDING_OBSERVED: ListSuggestionsParams = { status: 'pending', limit: 200 }

export type FocusMember = { key: string; name: string; pending: boolean; leaving: boolean; onRemove?: () => void }

const TEXT = {
  ko: {
    in: '들어오기', out: '나가기', members: '구성원끼리', isolateOn: '서로 막음', isolateOff: '서로 허용',
    state: { disabled: '꺼짐', off: '꺼짐', observe: '관찰', enforce: '적용' } as Record<string, string>,
    stateHint: { disabled: '막지도 기록하지도 않음', observe: '막지 않고 기록만', enforce: '허용 흐름 밖은 막음' } as Record<string, string>,
    outBlock: '나가기 막기', outReopen: '나가기 다시 관찰', edit: '영역 고치기', more: '더보기', clean: '적용됨', dirty: '변경 대기', vmList: 'VM 목록', addFlow: '허용 흐름 추가', showAll: '전체 보기', flowsTitle: '허용 흐름', drifts: '설정 불일치 보기', del: '영역 지우기',
    vms: (n: number) => `VM ${n}`, addVm: 'VM 넣기', noVm: '이 영역에 등록된 VM이 없습니다.', loadingVm: 'VM 읽는 중…',
    pending: '적용하면 들어옴', leaving: '적용하면 빠짐', remove: (n: string) => `${n} 빼기`,
    flows: '이 영역의 허용 흐름', flowsHint: '목록에 없는 통신은 방향별 설정에 따라 적용 시 차단하고 관찰 시 기록합니다.',
    addIn: '들어오는 허용 흐름', addOut: '나가는 허용 흐름',
    colDir: '방향', colPeer: '상대', colSvc: '서비스', colNote: '설명', colState: '상태',
    dirIn: '들어옴', dirOut: '나감', dirSelf: '영역 안', anyPeer: '모든 곳',
    noFlow: '허용 흐름이 없습니다. 들어오기가 적용이면 이 영역으로 오는 통신은 모두 막힙니다.',
    diff: { added: '추가 대기', changed: '변경 대기', removed: '삭제 대기' } as Record<DiffKind, string>, applied: '적용됨',
    blocked: (n: number) => `막힌(또는 막힐) 통신 ${n}종류`, openBlocked: '상세 보기', editFlow: '고치기', delFlow: '지우기',
  },
  en: {
    in: 'Inbound', out: 'Outbound', members: 'Members', isolateOn: 'isolated', isolateOff: 'may talk',
    state: { disabled: 'off', off: 'off', observe: 'observe', enforce: 'enforce' } as Record<string, string>,
    stateHint: { disabled: 'neither blocked nor logged', observe: 'logged, not blocked', enforce: 'all but the allowed flows blocked' } as Record<string, string>,
    outBlock: 'Block outbound', outReopen: 'Observe outbound again', edit: 'Edit zone', more: 'More', clean: 'applied', dirty: 'changes pending', vmList: 'VMs', addFlow: 'Add allowed flow', showAll: 'See all', flowsTitle: 'Allowed flows', drifts: 'See drifts', del: 'Delete zone',
    vms: (n: number) => `${n} VMs`, addVm: 'Add VMs', noVm: 'No VMs belong to this zone yet.', loadingVm: 'Reading VMs…',
    pending: 'joins on apply', leaving: 'leaves on apply', remove: (n: string) => `Remove ${n}`,
    flows: 'Allowed flows of this zone', flowsHint: 'For each direction, unmatched traffic is blocked in enforce mode and logged in observe mode.',
    addIn: 'Inbound allowed flow', addOut: 'Outbound allowed flow',
    colDir: 'Direction', colPeer: 'Peer', colSvc: 'Service', colNote: 'Note', colState: 'State',
    dirIn: 'in', dirOut: 'out', dirSelf: 'inside', anyPeer: 'anywhere',
    noFlow: 'No allowed flow. While inbound is enforced, everything coming to this zone is blocked.',
    diff: { added: 'to add', changed: 'to change', removed: 'to remove' } as Record<DiffKind, string>, applied: 'applied',
    blocked: (n: number) => `${n} blocked (or to be)`, openBlocked: 'Details', editFlow: 'Edit', delFlow: 'Delete',
  },
}

const STATES: ZoneState[] = ['disabled', 'observe', 'enforce']

export type ZoneFocusProps = {
  zone: MicrosegZone
  zones: readonly MicrosegZone[]
  flows: readonly MicrosegFlow[]
  members: FocusMember[] | null
  flowDiff?: ReadonlyMap<string, DiffKind>
  connectionId: string
  canWrite: boolean
  onSetState: (zone: MicrosegZone, state: ZoneState) => void
  onSetEgress: (zone: MicrosegZone, action: 'block' | 'reopen') => void
  onEdit: (zone: MicrosegZone) => void
  onDelete: (zone: MicrosegZone) => void
  onOpenDrifts: (zone: MicrosegZone) => void
  onOpenBlocked: (zone: MicrosegZone) => void
  onAssign: (zone: MicrosegZone) => void
  onAddFlow: (initial: { src_zone_id?: string; dst_zone_id?: string }) => void
  onEditFlow: (flow: MicrosegFlow) => void
  onDeleteFlow: (flow: MicrosegFlow) => void
  /** 왼쪽에서 '모든 허용 흐름'을 고른 것과 같음 */
  onShowAll?: () => void
  pendingPanel?: ReactNode
  renderActions?: (s: MicrosegSuggestion, source: string, reload: () => Promise<unknown>) => ReactNode
}

export default function MoaviZoneFocus(p: ZoneFocusProps) {
  const { zone: z } = p
  const theme = useTheme()
  const dark = theme.palette.mode === 'dark'
  const L = TEXT[useLocale() !== 'ko' ? 'en' : 'ko']
  const [menu, setMenu] = useState<HTMLElement | null>(null)
  const [stateMenu, setStateMenu] = useState<HTMLElement | null>(null)
  const [outMenu, setOutMenu] = useState<HTMLElement | null>(null)
  const [addMenu, setAddMenu] = useState<HTMLElement | null>(null)
  const pending = useMicrosegSuggestions(p.connectionId, PENDING_OBSERVED)
  // 이 영역으로 들어오다 막힌(또는 적용하면 막힐) 통신: 서비스 종류 수
  const blocked = useMemo(() => new Set((pending.data ?? []).filter(s => s.dst_zone_id === z.id && (s.direction ?? 'in') === 'in').map(s => `${s.src_zone_id || s.src_ip}>${s.proto}/${s.dport}`)).size, [pending.data, z.id])
  const tr = useNetText()
  const [query, setQuery] = useState('')
  const [direction, setDirection] = useState('')
  const [status, setStatus] = useState('')
  const recommendations = (pending.data ?? []).filter(s => s.dst_zone_id === z.id && (s.direction ?? 'in') === 'in')
    .sort((a,b) => b.hits - a.hits)
  const out = zoneEgress(z)
  const color = z.color || MOAVI_BLUE
  const tone = (v: string) => (v === 'enforce' ? theme.palette.success : v === 'observe' ? theme.palette.warning : null)
  const zoneName = (id: string) => p.zones.find(x => x.id === id)?.name ?? id
  const mine = p.flows.filter(f => f.src_zone_id === z.id || f.dst_zone_id === z.id)
    .map(f => {
      const self = f.src_zone_id === z.id && f.dst_zone_id === z.id
      const inbound = !self && f.dst_zone_id === z.id
      const peer = self ? z.name : inbound ? (f.src_zone_id ? zoneName(f.src_zone_id) : f.src_cidr || L.anyPeer) : (f.dst_zone_id ? zoneName(f.dst_zone_id) : f.dst_cidr || L.anyPeer)
      const peerZone = self ? z : p.zones.find(x => x.id === (inbound ? f.src_zone_id : f.dst_zone_id))
      return { f, dir: self ? 'self' : inbound ? 'in' : 'out', peer, peerColor: peerZone?.color }
    })
    .sort((a, b) => (a.dir === b.dir ? a.peer.localeCompare(b.peer) : a.dir === 'in' ? -1 : b.dir === 'in' ? 1 : a.dir === 'self' ? 1 : -1))

  // 이 영역에 적용 안 된 것: 허용 흐름 변경 또는 들고 날 VM
  const visible = mine.filter(({ f, peer, dir }) =>
    (!direction || dir === direction) &&
    (!status || (p.flowDiff?.has(f.id) ? 'pending' : 'applied') === status) &&
    [peer, z.name, pulseService(f.proto, f.dport), f.dport, f.comment].join(' ').toLowerCase().includes(query.toLowerCase().trim()))
  const dirty = mine.some(m => p.flowDiff?.has(m.f.id)) || (p.members ?? []).some(m => m.pending || m.leaving)
  const chip = (v: string, text: string) => {
    const t = tone(v)
    return { px: 1, py: 0.2, borderRadius: '3px', fontSize: 12.5, fontWeight: 600, color: t ? t[dark ? 'light' : 'dark'] : 'text.secondary', bgcolor: t ? alpha(t.main, 0.14) : 'action.hover', text }
  }
  const stateChip = (label: string, v: string, text: string, onOpen?: (el: HTMLElement) => void, testid?: string) => {
    const c = chip(v, text)
    const body = <>{c.text}{onOpen && <i className='ri-arrow-down-s-line' style={{ fontSize: 14, marginLeft: 2 }} />}</>
    const sx = { px: c.px, py: c.py, borderRadius: c.borderRadius, fontSize: c.fontSize, fontWeight: c.fontWeight, color: c.color, bgcolor: c.bgcolor, display: 'inline-flex', alignItems: 'center' } as const
    return (
      <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75 }}>
        <Typography component='span' sx={{ fontSize: 13, color: 'text.secondary' }}>{label}</Typography>
        {onOpen
          ? <ButtonBase data-testid={testid} aria-haspopup='menu' aria-label={`${label} ${text}`} disabled={!p.canWrite} onClick={e => onOpen(e.currentTarget)} sx={sx}>{body}</ButtonBase>
          : <Box component='span' data-testid={testid} sx={sx}>{body}</Box>}
      </Box>
    )
  }
  const sep = <Box sx={{ width: '1px', height: 16, bgcolor: 'divider' }} />
  // 업무 화면 패널 셋(영역 · VM · 허용 흐름)을 따로: 진한 회색 테두리, 연회색 머리 줄
  const line = 'divider'
  const headBg = 'action.hover'
  // 고른 영역의 색으로 패널 셋을 묶음: 왼쪽 굵은 색 띠 + 머리 줄 옅은 영역 색 바탕
  const zoneTint = alpha(color, dark ? 0.2 : 0.1)
  const panel = { border: 1, borderColor: line, borderLeft: `4px solid ${color}`, borderRadius: '3px', bgcolor: 'background.paper', overflow: 'hidden' } as const
  const head = { display: 'flex', alignItems: 'center', gap: 1, px: 1.5, minHeight: 50, py: '4px', flexWrap: 'wrap', bgcolor: zoneTint, borderBottom: 1, borderColor: line } as const
  const headTitle = (t: string, n: number | string) => <Typography sx={{ fontWeight: 600, fontSize: 14, flex: '1 0 max-content' }}>{t} <Box component='span' sx={{ color: 'text.secondary', fontWeight: 400, ml: 0.5 }}>{n}</Box></Typography>

  return (
    <Box data-testid='moavi-zone-focus' sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
      {/* 영역 패널: 이름 · 적용 여부 · 고치기 · 더보기, 그 아래 상태 줄 */}
      <Box data-testid='moavi-zone-panel' sx={panel}>
        <Box sx={{ ...head, gap: 1.25, bgcolor: alpha(color, dark ? 0.26 : 0.16) }}>
          <Box sx={{ width: 11, height: 11, borderRadius: '50%', bgcolor: color, boxShadow: `0 0 0 2px ${dark ? 'rgba(0,0,0,0.3)' : '#fff'}` }} />
          <Typography sx={{ fontSize: 15, fontWeight: 700, minWidth: 0, overflowWrap: 'anywhere' }}>{z.name}</Typography>
          <Box component='span' data-testid='moavi-zone-applied' sx={{ px: 1, py: 0.25, borderRadius: '3px', fontSize: 12.5, fontWeight: 600, color: dirty ? (dark ? 'warning.light' : 'warning.dark') : (dark ? 'success.light' : 'success.dark'), bgcolor: alpha(dirty ? theme.palette.warning.main : theme.palette.success.main, 0.14) }}>{dirty ? L.dirty : L.clean}</Box>
          <Box sx={{ flex: 1 }} />
          <Button size='small' variant='outlined' disabled={!p.canWrite} onClick={() => p.onEdit(z)} startIcon={<i className='ri-edit-line' />} sx={{ textTransform: 'none', borderRadius: '3px', height: 28 }}>{L.edit}</Button>
          <Button size='small' variant='outlined' color='inherit' aria-label={L.more} onClick={e => setMenu(e.currentTarget)} endIcon={<i className='ri-arrow-down-s-line' />} sx={{ textTransform: 'none', borderRadius: '3px', height: 28, borderColor: 'divider' }}>{L.more}</Button>
          <Menu anchorEl={menu} open={!!menu} onClose={() => setMenu(null)}>
            <MenuItem onClick={() => { setMenu(null); p.onOpenDrifts(z) }}>{L.drifts}</MenuItem>
            <MenuItem disabled={!p.canWrite} onClick={() => { setMenu(null); p.onDelete(z) }} sx={{ color: 'error.main' }}>{L.del}</MenuItem>
          </Menu>
        </Box>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, px: 1.5, py: 1, flexWrap: 'wrap' }}>
          {stateChip(L.in, z.state, L.state[z.state] ?? z.state, el => setStateMenu(el), 'moavi-zone-in')}
          {sep}
          {stateChip(L.out, out, L.state[out], out === 'observe' || out === 'enforce' ? el => setOutMenu(el) : undefined, 'moavi-zone-out')}
          {sep}
          {stateChip(L.members, z.isolate_members ? 'enforce' : 'off', z.isolate_members ? L.isolateOn : L.isolateOff)}
          {/* 막힌(또는 막힐) 통신: 따로 줄을 두지 않고 이 줄 오른쪽에 */}
          {blocked > 0 && (
            <ButtonBase data-testid='moavi-zone-blocked' onClick={() => p.onOpenBlocked(z)} sx={{ ml: 'auto', gap: 0.75, px: 1.25, py: 0.4, borderRadius: '3px', border: 1, borderColor: alpha(theme.palette.error.main, 0.35), bgcolor: alpha(theme.palette.error.main, dark ? 0.16 : 0.07), color: dark ? 'error.light' : 'error.dark', fontSize: 12.5, fontWeight: 600 }}>
              <i className='ri-error-warning-fill' style={{ fontSize: 15 }} />{L.blocked(blocked)}
              <Box component='span' sx={{ fontWeight: 500, opacity: 0.85 }}>· {L.openBlocked} →</Box>
            </ButtonBase>
          )}
        </Box>
        <Menu anchorEl={stateMenu} open={!!stateMenu} onClose={() => setStateMenu(null)}>
          {STATES.map(s => (
            <MenuItem key={s} role='menuitemradio' aria-checked={z.state === s} disabled={z.state === s} data-testid={`moavi-zone-state-${s}`} onClick={() => { setStateMenu(null); p.onSetState(z, s) }} sx={{ gap: 1.25, fontSize: 14 }}>
              <Box component='span' sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: tone(s)?.main ?? 'text.disabled' }} />
              <b>{L.state[s]}</b><Box component='span' sx={{ color: 'text.secondary', fontSize: 12.5 }}>{L.stateHint[s]}</Box>
            </MenuItem>
          ))}
        </Menu>
        <Menu anchorEl={outMenu} open={!!outMenu} onClose={() => setOutMenu(null)}>
          {out === 'observe' && <MenuItem onClick={() => { setOutMenu(null); p.onSetEgress(z, 'block') }}>{L.outBlock}</MenuItem>}
          {out === 'enforce' && <MenuItem onClick={() => { setOutMenu(null); p.onSetEgress(z, 'reopen') }}>{L.outReopen}</MenuItem>}
        </Menu>
      </Box>

      {/* 허용 흐름 패널 */}
      <Box data-testid='moavi-zone-flow-panel' sx={panel}>
        <Box sx={head}>
          {headTitle(L.flowsTitle, visible.length)}
          <NetSearch label={tr('영역 또는 서비스 검색','Zone or service')} value={query} onChange={setQuery}/>
          <NetSelect label={L.colDir} value={direction} onChange={setDirection} options={[['',tr('모든 방향','All directions')],['in',L.dirIn],['out',L.dirOut],['self',L.dirSelf]]}/>
          <NetSelect label={L.colState} value={status} onChange={setStatus} options={[['',tr('전체 상태','All states')],['pending',L.dirty],['applied',L.applied]]}/>
          <Button size='small' variant='contained' disableElevation disabled={!p.canWrite} onClick={e => setAddMenu(e.currentTarget)} startIcon={<i className='ri-add-line' />} endIcon={<i className='ri-arrow-down-s-line' />} sx={{ textTransform: 'none', borderRadius: '3px', height: 28 }}>{L.addFlow}</Button>
          {p.onShowAll && <Button size='small' variant='outlined' onClick={p.onShowAll} endIcon={<i className='ri-arrow-right-line' />} sx={{ textTransform: 'none', borderRadius: '3px', height: 28 }}>{L.showAll}</Button>}
          <Menu anchorEl={addMenu} open={!!addMenu} onClose={() => setAddMenu(null)}>
            <MenuItem onClick={() => { setAddMenu(null); p.onAddFlow({ dst_zone_id: z.id }) }} sx={{ gap: 1 }}><i className='ri-arrow-right-down-line' />{L.addIn}</MenuItem>
            <MenuItem onClick={() => { setAddMenu(null); p.onAddFlow({ src_zone_id: z.id }) }} sx={{ gap: 1 }}><i className='ri-arrow-right-up-line' />{L.addOut}</MenuItem>
          </Menu>
        </Box>
        <Box sx={{ p: 1.5 }}>
        <Typography sx={{ fontSize: 12.5, color: 'text.secondary', mb: 1 }}>{L.flowsHint}</Typography>
        {mine.length && !visible.length ? <Typography variant='body2'>{tr('조건에 맞는 허용 흐름이 없습니다.', 'No matching allowed flows.')}</Typography> : mine.length === 0 ? <Typography sx={{ fontSize: 13, color: 'text.secondary' }}>{L.noFlow}</Typography> : (
          <Box sx={{ overflowX: 'auto', border: 1, borderColor: line, borderRadius: '3px' }}>
            <Box component='table' data-testid='moavi-zone-flows' sx={{ width: '100%', borderCollapse: 'collapse', fontSize: 13.5, '& th': { textAlign: 'left', fontWeight: 600, fontSize: 12.5, color: 'text.secondary', bgcolor: headBg, px: 1.5, py: 0.9, whiteSpace: 'nowrap', borderBottom: 1, borderColor: line }, '& th + th, & td + td': { borderLeft: 1, borderLeftColor: 'divider' }, '& td': { px: 1.5, py: 1, borderTop: 1, borderColor: 'divider' }, '& tbody tr:first-of-type td': { borderTop: 0 } }}>
              <thead><tr><th>{L.colDir}</th><th>{L.colPeer}</th><th>{L.colSvc}</th><th>{L.colState}</th><th>{L.colNote}</th><th aria-label='actions' /></tr></thead>
              <tbody>
                {visible.map(({ f, dir, peer, peerColor }) => {
                  const d = p.flowDiff?.get(f.id)
                  return (
                    <tr key={f.id}>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        <Box component='span' sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75, fontWeight: 600, color: MOAVI_BLUE }}>
                          <i className={dir === 'in' ? 'ri-arrow-right-down-line' : dir === 'out' ? 'ri-arrow-right-up-line' : 'ri-loop-left-line'} style={{ fontSize: 17 }} />{dir === 'in' ? L.dirIn : dir === 'out' ? L.dirOut : L.dirSelf}
                        </Box>
                      </td>
                      <td>
                        <Box component='span' sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75, fontWeight: 500 }}>
                          {peerColor ? <Box component='span' sx={{ width: 9, height: 9, borderRadius: '50%', bgcolor: peerColor }} /> : <i className='ri-global-line' style={{ opacity: 0.6 }} />}
                          {peer}
                        </Box>
                      </td>
                      <td style={{ whiteSpace: 'nowrap' }}>{pulseService(f.proto, f.dport)}</td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        <Box component='span' sx={{ px: 1, py: 0.25, borderRadius: '3px', fontSize: 12.5, fontWeight: 600, color: d ? (dark ? 'warning.light' : 'warning.dark') : (dark ? 'success.light' : 'success.dark'), bgcolor: alpha(d ? theme.palette.warning.main : theme.palette.success.main, 0.14) }}>{d ? L.diff[d] : L.applied}</Box>
                      </td>
                      <td style={{ color: theme.palette.text.secondary, overflowWrap: 'anywhere' }}>{f.comment || '—'}</td>
                      <td style={{ whiteSpace: 'nowrap', textAlign: 'right' }}>
                        <IconButton size='small' aria-label={L.editFlow} disabled={!p.canWrite} onClick={() => p.onEditFlow(f)}><i className='ri-pencil-line' /></IconButton>
                        <IconButton size='small' aria-label={L.delFlow} disabled={!p.canWrite} onClick={() => p.onDeleteFlow(f)}><i className='ri-delete-bin-line' /></IconButton>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </Box>
          </Box>
        )}
        </Box>
      </Box>
      <Box sx={{ display: 'grid', gridTemplateColumns: {xs:'minmax(0,1fr)', xl:'repeat(2,minmax(0,1fr))'}, gap:1.5 }}>
        <NetPanel title={tr('추천 규칙', 'Suggested rules')} icon='pulse-line' action={<Button size='small' onClick={()=>p.onOpenBlocked(z)}>{tr('막힌 통신', 'Blocked traffic')}</Button>}>
          <Box sx={{ p:1.5, fontSize:13, display:'grid', gap:1 }}>
            {pending.error ? tr('관찰 정보를 읽지 못했습니다.', 'Unable to read observations.') : !pending.data ? tr('조회 중','Loading') : !recommendations.length ? tr('검토할 추천 규칙이 없습니다.', 'No suggestions to review.') :
              recommendations.slice(0,3).map(s=>{
                const source = s.src_zone_id ? zoneName(s.src_zone_id) : s.src_ip
                return <Box key={s.id} sx={netRow}>
                  <Box sx={{ flex:1 }}>{source} → {z.name} · {pulseService(s.proto,s.dport)} · {s.hits?.toLocaleString()} {tr('회','hits')}</Box>
                  {p.renderActions?.(s, source, pending.reload)}
                </Box>
              })}
          </Box>
        </NetPanel>
        {p.pendingPanel}
      </Box>
      {/* VM 패널 */}
      <Box data-testid='moavi-zone-vm-panel' sx={panel}>
        <Box sx={head}>
          {headTitle(L.vmList, p.members ? p.members.length : '…')}
          <Button size='small' variant='contained' disableElevation disabled={!p.canWrite} onClick={() => p.onAssign(z)} startIcon={<i className='ri-add-line' />} sx={{ textTransform: 'none', borderRadius: '3px', height: 28 }}>{L.addVm}</Button>
        </Box>
        <Box sx={{ p: 1.5 }}>
        {!p.members ? <Typography sx={{ fontSize: 13, color: 'text.secondary' }}>{L.loadingVm}</Typography>
          : p.members.length === 0 ? <Typography sx={{ fontSize: 13, color: 'text.secondary' }}>{L.noVm}</Typography>
            : (
              <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
                {p.members.map(m => (
                  <Box key={m.key} data-testid='moavi-zone-vm' sx={{ display: 'inline-flex', alignItems: 'center', gap: 1, maxWidth: '100%', overflowWrap: 'anywhere', pl: 1.25, pr: m.onRemove ? 0.5 : 1.25, py: 0.5, borderRadius: '3px', border: 1, borderStyle: m.pending || m.leaving ? 'dashed' : 'solid', borderColor: m.leaving ? 'error.main' : m.pending ? MOAVI_BLUE : line, fontSize: 13.5, fontWeight: 500 }}>
                    <i className='ri-computer-line' style={{ color: MOAVI_BLUE, fontSize: 17 }} />
                    <span>{m.name}</span>
                    {(m.pending || m.leaving) && <Box component='span' sx={{ fontSize: 11.5, color: m.leaving ? 'error.main' : MOAVI_BLUE }}>{m.leaving ? L.leaving : L.pending}</Box>}
                    {m.onRemove && <IconButton size='small' aria-label={L.remove(m.name)} disabled={!p.canWrite} onClick={m.onRemove} sx={{ p: 0.25 }}><i className='ri-close-line' style={{ fontSize: 14 }} /></IconButton>}
                  </Box>
                ))}
              </Box>
            )}
        </Box>
      </Box>

    </Box>
  )
}
