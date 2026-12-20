'use client'

// MOAVI DRS '지금 상태' — 결론 한 문장, 서버별 막대(지금/옮긴 뒤), 옮기면 좋은 VM, 누가 옮기나요
//  계산은 drsModel — 여기는 그리기와 고르기만. 옮긴 뒤 값은 지금 사용량으로 옮겨 본 추정치
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/enterprise/drs/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useMemo, useState, type ReactNode } from 'react'

import { useLocale } from 'next-intl'

import {
  Box, Button, Checkbox, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, IconButton,
  ToggleButton, ToggleButtonGroup, Tooltip, Typography, alpha,
} from '@mui/material'

import { MOAVI_BLUE } from '../MoaviEnterpriseModule'
import {
  drsAverage, drsHostBars, drsLoadTone, drsRecImpact, drsVerdict,
  type DrsClusterIn, type DrsMetric, type DrsRecIn, type DrsVerdict,
} from './drsModel'

export type DrsMode = 'manual' | 'partial' | 'automatic'

const TONE = { hot: '#E24B4A', warm: '#EF9F27', ok: '#1D9E75' } as const

export interface DrsMoveRow extends DrsRecIn {
  guest_type?: string
  status?: string
  /** 왜 옮기는지 — 쉬운 말 한 줄 */
  reason?: string
  maintenance_evacuation?: boolean
  rule_violation?: boolean
  /** Proxmox HA 규칙과 부딪힐 수 있음 — 설명 */
  haNote?: string
}

const TEXT = {
  ko: {
    res: { memory: '메모리', cpu: 'CPU' } as Record<DrsMetric, string>,
    head: {
      evacuate: () => '점검할 서버의 VM을 옮겨야 합니다',
      crowded: (v: DrsVerdict) => `서버 ${v.hot}대에 ${v.metric === 'memory' ? '메모리' : 'CPU'} 사용이 몰려 있습니다`,
      full: () => '서버가 전체적으로 꽉 차 있습니다',
      stuck: (v: DrsVerdict) => `서버 ${v.hot}대가 바쁘지만 지금 옮길 VM이 없습니다`,
      rule: () => '규칙에 맞지 않는 자리에 있는 VM이 있습니다',
      tune: () => '조금 더 고르게 만들 수 있습니다',
      ok: () => '서버들이 고르게 쓰이고 있습니다',
    },
    off: 'DRS가 꺼져 있습니다', offSub: '설정에서 켜면 바쁜 서버의 VM을 어디로 옮기면 좋은지 알려 줍니다',
    afterOk: '옮기고 나면 고르게 됩니다', afterHot: (n: number) => `옮긴 뒤에도 서버 ${n}대가 바쁩니다`,
    better: (n: number, a: number, b: number) => `VM ${n}대를 옮기면 가장 바쁜 서버와 가장 한가한 서버의 차이가 ${a}%에서 ${b}%로 줄어듭니다`,
    same: (n: number, a: number) => `VM ${n}대를 옮기는 추천입니다. 가장 바쁜 서버와 한가한 서버의 차이는 ${a}%로 크게 달라지지 않습니다`,
    unknown: (n: number) => `VM ${n}대를 옮기는 추천이 있습니다. 옮긴 뒤 사용률은 계산할 수 없습니다`,
    pick: '옮길 VM을 골라 주세요',
    stuckSub: '평가 조건에 맞는 이동이 없습니다', pinned: (n: number) => `갈 수 있는 다른 서버가 없는 VM이 ${n}대 있습니다`, why: '이유 보기',
    fullSub: '옮기는 것만으로는 부족합니다. 서버나 메모리를 늘리거나 쓰지 않는 VM을 꺼 주세요', okSub: '지금은 할 일이 없습니다',
    move: (n: number) => (n ? `${n}대 옮기기` : '고른 VM 없음'), auto: 'DRS가 알아서 옮기는 중',
    moving: (n: number) => `VM ${n}대를 옮기는 중`,
    hosts: (r: string) => `서버별 ${r} 사용률`, avg: (v: number) => `점선 = 평균 ${v}%`, now: '지금', after: '옮긴 뒤', view: '지금과 옮긴 뒤', estimate: '지금 사용량으로 계산한 추정치입니다',
    tone: { hot: '몰림', warm: '조금 높음', ok: '적당함' } as Record<string, string>, offline: '꺼짐', maint: '점검 중',
    moves: '옮기면 좋은 VM', clear: '추천 모두 지우기', none: '지금은 옮길 VM이 없습니다', detail: '자세히', more: (n: number) => `${n}대 더 보기`, less: '줄이기',
    evac: '점검 비우기', rule: '규칙', approved: '승인됨', ha: 'HA 주의',
    who: '누가 옮기나요?', inherited: '전체 설정을 따르는 중', saving: '저장 중',
    modes: { manual: '추천만 받기', partial: '확인하고 옮기기', automatic: '알아서 옮기기' } as Record<DrsMode, string>,
    modeHint: { manual: '옮기기 단추를 누를 때만 옮깁니다', partial: '승인한 VM과 점검 비우기만 DRS가 옮깁니다', automatic: '추천대로 DRS가 바로 옮깁니다' } as Record<DrsMode, string>,
    confirmTitle: (n: number) => `VM ${n}대를 옮길까요?`, live: '켜진 VM은 켜진 채로 옮깁니다.', lxc: (n: number) => `컨테이너 ${n}대는 옮기는 동안 잠시 멈췄다가 다시 켜집니다.`,
    autoTitle: '알아서 옮기기로 바꿀까요?', autoBody: '앞으로 추천이 나오면 사람에게 묻지 않고 DRS가 바로 VM을 옮깁니다. 컨테이너는 옮기는 동안 잠시 멈췄다가 다시 켜집니다.', autoNow: (n: number) => `지금 대기 중인 추천 ${n}건도 바로 옮겨집니다.`,
    change: '바꾸기', cancel: '취소',
  },
  en: {
    res: { memory: 'memory', cpu: 'CPU' } as Record<DrsMetric, string>,
    head: {
      evacuate: () => 'VMs need to leave a host under maintenance',
      crowded: (v: DrsVerdict) => `${v.hot} host${v.hot === 1 ? ' is' : 's are'} crowded on ${v.metric === 'memory' ? 'memory' : 'CPU'}`,
      full: () => 'The whole cluster is nearly full',
      stuck: (v: DrsVerdict) => `${v.hot} host${v.hot === 1 ? ' is' : 's are'} busy, but there is nothing to move right now`,
      rule: () => 'Some VMs break a placement rule',
      tune: () => 'The load can be spread a little better',
      ok: () => 'The load is evenly spread',
    },
    off: 'DRS is turned off', offSub: 'Turn it on in settings to see which VMs to move off busy hosts',
    afterOk: 'The load is even after the moves', afterHot: (n: number) => `${n} host${n === 1 ? ' is' : 's are'} still busy after the moves`,
    better: (n: number, a: number, b: number) => `Moving ${n} VM${n === 1 ? '' : 's'} narrows the gap between the busiest and the idlest host from ${a}% to ${b}%`,
    same: (n: number, a: number) => `${n} VM${n === 1 ? '' : 's'} to move. The gap between the busiest and the idlest host stays at about ${a}%`,
    unknown: (n: number) => `${n} VM${n === 1 ? '' : 's'} to move. Usage after the moves cannot be estimated`,
    pick: 'Pick the VMs to move',
    stuckSub: 'No move meets the evaluation criteria', pinned: (n: number) => `${n} VM${n === 1 ? ' has' : 's have'} no other host to go to`, why: 'See why',
    fullSub: 'Moving VMs is not enough. Add hosts or memory, or stop VMs you do not use', okSub: 'Nothing to do right now',
    move: (n: number) => (n ? `Move ${n} VM${n === 1 ? '' : 's'}` : 'No VM picked'), auto: 'DRS moves them by itself',
    moving: (n: number) => `Moving ${n} VM${n === 1 ? '' : 's'}`,
    hosts: (r: string) => `Host ${r} usage`, avg: (v: number) => `dashed = average ${v}%`, now: 'Now', after: 'After', view: 'Now and after', estimate: 'Estimated from current usage',
    tone: { hot: 'crowded', warm: 'a bit high', ok: 'fine' } as Record<string, string>, offline: 'Offline', maint: 'Maintenance',
    moves: 'VMs worth moving', clear: 'Clear all', none: 'Nothing to move right now', detail: 'Details', more: (n: number) => `Show ${n} more`, less: 'Show less',
    evac: 'Maintenance', rule: 'Rule', approved: 'Approved', ha: 'HA',
    who: 'Who moves them?', inherited: 'follows the global setting', saving: 'Saving',
    modes: { manual: 'Recommend only', partial: 'Move once approved', automatic: 'Move by itself' } as Record<DrsMode, string>,
    modeHint: { manual: 'Moves only when you press the move button', partial: 'DRS moves approved VMs and maintenance evacuations', automatic: 'DRS moves as soon as it recommends' } as Record<DrsMode, string>,
    confirmTitle: (n: number) => `Move ${n} VM${n === 1 ? '' : 's'}?`, live: 'Running VMs stay on while they move.', lxc: (n: number) => `${n} container${n === 1 ? '' : 's'} will restart during the move.`,
    autoTitle: 'Let DRS move VMs by itself?', autoBody: 'From now on DRS moves VMs as soon as it recommends, without asking. Containers restart during a move.', autoNow: (n: number) => `${n} pending recommendation${n === 1 ? '' : 's'} will be moved right away.`,
    change: 'Change', cancel: 'Cancel',
  },
}

const MAX_ROWS = 8
const card = { border: 1, borderColor: 'divider', borderRadius: 3, bgcolor: 'background.paper', px: 2.5, py: 2 } as const
const r0 = (v: number) => Math.round(v)

function Tag({ color, children, tip }: { color: string; children: ReactNode; tip?: string }) {
  const el = <Box component='span' sx={{ fontSize: '0.68rem', fontWeight: 600, px: 0.8, py: 0.15, borderRadius: 5, color, bgcolor: alpha(color, 0.13), whiteSpace: 'nowrap' }}>{children}</Box>
  return tip ? <Tooltip title={tip} arrow>{el}</Tooltip> : el
}

export interface MoaviDrsOverviewProps {
  cluster: DrsClusterIn
  rows: DrsMoveRow[]
  metric: DrsMetric
  onMetric: (m: DrsMetric) => void
  maintenance?: Set<string>
  mode: DrsMode
  /** 이 클러스터 설정이 없어 전체 설정을 따르는 중 */
  inherited?: boolean
  onModeChange?: (mode: DrsMode) => void
  saving?: boolean
  /** DRS 가 꺼짐 */
  disabled?: boolean
  running?: number
  /** 갈 수 있는 다른 서버가 없는 VM 수 */
  pinned?: number
  onWhyPinned?: () => void
  /** 고른 VM 옮기기. 자동이면 주지 않음 */
  onApply?: (ids: string[]) => void
  onOpen?: (id: string) => void
  onClear?: () => void
  busy?: boolean
  clearing?: boolean
  /** 결론과 막대 사이 (진행 중인 이동) */
  children?: ReactNode
}

export default function MoaviDrsOverview(p: MoaviDrsOverviewProps) {
  const L = TEXT[useLocale() === 'en' ? 'en' : 'ko']
  // 뺀 것만 기억 — 새로 온 추천은 고른 상태로 시작
  const [skipped, setSkipped] = useState<Set<string>>(new Set())
  const [after, setAfter] = useState(false)
  const [all, setAll] = useState(false)
  const [ask, setAsk] = useState<'move' | 'auto' | null>(null)

  const picked = useMemo(() => p.rows.filter(r => !skipped.has(r.id)), [p.rows, skipped])
  const v = useMemo(() => drsVerdict(p.cluster, p.rows, picked, p.metric), [p.cluster, p.rows, picked, p.metric])
  const bars = useMemo(() => drsHostBars(p.cluster, picked, p.metric, p.maintenance), [p.cluster, picked, p.metric, p.maintenance])
  const avg = drsAverage(p.cluster.nodes || [], p.metric)
  const showAfter = after && v.applied > 0
  const running = p.running || 0

  const good = p.disabled ? false : showAfter ? v.hotAfter === 0 : v.kind === 'ok'
  const bad = !p.disabled && !good && (showAfter ? v.hotAfter > 0 : v.hot > 0)
  const tone = p.disabled ? '#888780' : good ? TONE.ok : bad ? TONE.hot : TONE.warm

  const head = p.disabled ? L.off
    : showAfter ? (v.hotAfter ? L.afterHot(v.hotAfter) : L.afterOk)
      : L.head[v.kind](v)
  const sub = p.disabled ? L.offSub
    : p.rows.length === 0
      ? (v.kind === 'stuck' ? (p.pinned ? L.pinned(p.pinned) : L.stuckSub) : v.kind === 'full' ? L.fullSub : running ? L.moving(running) : L.okSub)
      : picked.length === 0 ? L.pick
        : v.applied === 0 ? L.unknown(picked.length)
          : r0(v.spreadAfter) < r0(v.spreadBefore) ? L.better(picked.length, r0(v.spreadBefore), r0(v.spreadAfter))
            : L.same(picked.length, r0(v.spreadBefore))

  const toggle = (id: string) => setSkipped(prev => {
    const next = new Set(prev)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    return next
  })
  const pickMode = (m: DrsMode) => {
    if (m === p.mode) return
    if (m === 'automatic') setAsk('auto')
    else p.onModeChange?.(m)
  }
  const lxc = picked.filter(r => r.guest_type === 'lxc').length
  const shown = all ? p.rows : p.rows.slice(0, MAX_ROWS)
  const toggleSx = { '& .MuiToggleButton-root': { py: 0.3, px: 1.25, fontSize: '0.78rem', textTransform: 'none' }, '& .Mui-selected': { color: `${MOAVI_BLUE} !important`, bgcolor: `${alpha(MOAVI_BLUE, 0.1)} !important`, fontWeight: 600 } } as const

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      {/* 결론 */}
      <Box sx={{ ...card, display: 'flex', alignItems: 'center', gap: 2, flexWrap: 'wrap' }} data-testid='drs-verdict'>
        <Box sx={{ width: 44, height: 44, borderRadius: 2.5, display: 'grid', placeItems: 'center', bgcolor: alpha(tone, 0.13), color: tone, flexShrink: 0 }}>
          <i className={p.disabled ? 'ri-pause-circle-line' : good ? 'ri-checkbox-circle-line' : 'ri-scales-3-line'} style={{ fontSize: 24 }} aria-hidden='true' />
        </Box>
        <Box sx={{ flex: 1, minWidth: 260 }}>
          <Typography component='h2' sx={{ fontSize: '1.2rem', fontWeight: 700, lineHeight: 1.4 }}>{head}</Typography>
          <Typography sx={{ fontSize: '0.86rem', color: 'text.secondary' }}>
            {sub}
            {!p.disabled && p.rows.length === 0 && v.kind === 'stuck' && !!p.pinned && p.onWhyPinned && (
              <Button size='small' onClick={p.onWhyPinned} sx={{ textTransform: 'none', ml: 0.5, py: 0 }}>{L.why}</Button>
            )}
          </Typography>
        </Box>
        {p.rows.length > 0 && !p.disabled && (p.onApply ? (
          <Button
            variant='contained' disableElevation size='large' disabled={p.busy || picked.length === 0}
            startIcon={p.busy ? <CircularProgress size={16} color='inherit' /> : <i className='ri-arrow-left-right-line' />}
            onClick={() => setAsk('move')}
            sx={{ textTransform: 'none', bgcolor: MOAVI_BLUE, fontWeight: 600 }}
          >
            {L.move(picked.length)}
          </Button>
        ) : p.mode === 'automatic' ? <Tag color={MOAVI_BLUE}>{L.auto}</Tag> : null)}
      </Box>

      {p.children}

      {/* 서버별 막대 */}
      <Box sx={card} data-testid='drs-hosts'>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25, flexWrap: 'wrap', mb: 1.5 }}>
          <Typography component='h3' sx={{ fontWeight: 600, fontSize: '0.95rem' }}>{L.hosts(L.res[p.metric])}</Typography>
          <Typography sx={{ fontSize: '0.78rem', color: 'text.secondary' }}>{L.avg(r0(avg))}</Typography>
          <Box sx={{ ml: 'auto', display: 'flex', gap: 1 }}>
            <ToggleButtonGroup size='small' exclusive value={p.metric} onChange={(_, m) => m && p.onMetric(m)} sx={toggleSx}>
              <ToggleButton value='memory'>{L.res.memory}</ToggleButton>
              <ToggleButton value='cpu'>{L.res.cpu}</ToggleButton>
            </ToggleButtonGroup>
            {v.applied > 0 && (
              <Tooltip title={L.estimate} arrow>
                <ToggleButtonGroup size='small' exclusive aria-label={L.view} value={showAfter ? 'after' : 'now'} onChange={(_, m) => m && setAfter(m === 'after')} sx={toggleSx}>
                  <ToggleButton value='now'>{L.now}</ToggleButton>
                  <ToggleButton value='after'>{L.after}</ToggleButton>
                </ToggleButtonGroup>
              </Tooltip>
            )}
          </Box>
        </Box>
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', lg: bars.length > 6 ? '1fr 1fr' : '1fr' }, gridAutoFlow: { lg: bars.length > 6 ? 'column' : 'row' }, gridTemplateRows: { lg: bars.length > 6 ? `repeat(${Math.ceil(bars.length / 2)}, auto)` : 'none' }, columnGap: 5 }}>
          {bars.map(b => {
            const val = showAfter ? b.after : b.before
            const t = drsLoadTone(val, avg)
            const changed = showAfter && r0(b.after) !== r0(b.before)
            return (
              <Box key={b.node} data-testid={`drs-bar-${b.node}`} sx={{ display: 'grid', gridTemplateColumns: 'minmax(96px, 150px) minmax(0, 1fr) 104px', gap: 1.5, alignItems: 'center', py: 0.7, opacity: b.online ? 1 : 0.5 }}>
                <Tooltip title={b.node} disableInteractive><Typography noWrap sx={{ fontSize: '0.84rem' }}>{b.node}</Typography></Tooltip>
                <Box sx={{ position: 'relative', height: 18, borderRadius: 1, bgcolor: 'action.hover' }}>
                  {b.online && <Box sx={{ position: 'absolute', inset: 0, right: 'auto', width: `${Math.min(100, Math.max(0, val))}%`, borderRadius: 1, bgcolor: TONE[t], transition: 'width .5s, background-color .3s' }} />}
                  <Box sx={{ position: 'absolute', top: -3, bottom: -3, left: `${Math.min(100, avg)}%`, borderLeft: '1.5px dashed', borderColor: 'text.secondary' }} />
                </Box>
                <Typography sx={{ fontSize: '0.84rem', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap', textAlign: 'right' }}>
                  {!b.online ? L.offline : <>
                    {changed && <Box component='span' sx={{ color: 'text.secondary', fontSize: '0.78rem' }}>{r0(b.before)}% → </Box>}
                    <Box component='span' sx={{ fontWeight: 600 }}>{r0(val)}%</Box>
                    {b.maintenance && <Box component='span' sx={{ display: 'block', fontSize: '0.68rem', color: 'warning.main' }}>{L.maint}</Box>}
                  </>}
                </Typography>
              </Box>
            )
          })}
        </Box>
        <Box sx={{ display: 'flex', gap: 2, mt: 1.25 }}>
          {(['hot', 'warm', 'ok'] as const).map(k => (
            <Box key={k} sx={{ display: 'flex', alignItems: 'center', gap: 0.6 }}>
              <Box sx={{ width: 10, height: 10, borderRadius: 0.5, bgcolor: TONE[k] }} />
              <Typography sx={{ fontSize: '0.74rem', color: 'text.secondary' }}>{L.tone[k]}</Typography>
            </Box>
          ))}
        </Box>
      </Box>

      {/* 옮기면 좋은 VM */}
      <Box sx={{ ...card, scrollMarginTop: 80 }} id='drs-moves' data-testid='drs-moves'>
        <Box sx={{ display: 'flex', alignItems: 'center', minHeight: 30 }}>
          <Typography component='h3' sx={{ fontWeight: 600, fontSize: '0.95rem' }}>{L.moves}</Typography>
          {p.rows.length > 0 && p.onClear && (
            <Button size='small' color='inherit' disabled={p.busy || p.clearing} onClick={p.onClear} startIcon={p.clearing ? <CircularProgress size={14} /> : undefined} sx={{ ml: 'auto', textTransform: 'none', color: 'text.secondary' }}>{L.clear}</Button>
          )}
        </Box>
        {p.rows.length === 0 && <Typography sx={{ fontSize: '0.84rem', color: 'text.secondary', pt: 0.5 }}>{L.none}</Typography>}
        {shown.map(r => {
          const im = drsRecImpact(p.cluster, r, p.metric)
          const name = r.vm_name || `VM ${r.vmid}`
          return (
            <Box key={r.id} sx={{ display: 'flex', alignItems: 'center', gap: 1.25, py: 1, borderTop: 1, borderColor: 'divider', '&:first-of-type': { borderTop: 0 } }}>
              {p.onApply && <Checkbox size='small' sx={{ p: 0.25 }} checked={!skipped.has(r.id)} onChange={() => toggle(r.id)} inputProps={{ 'aria-label': name }} />}
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, flexWrap: 'wrap' }}>
                  <Typography component='span' sx={{ fontWeight: 600, fontSize: '0.88rem' }}>{name}</Typography>
                  {r.maintenance_evacuation && <Tag color={TONE.warm}>{L.evac}</Tag>}
                  {r.rule_violation && <Tag color={TONE.warm}>{L.rule}</Tag>}
                  {r.haNote && <Tag color={TONE.warm} tip={r.haNote}>{L.ha}</Tag>}
                  {r.status === 'approved' && <Tag color={TONE.ok}>{L.approved}</Tag>}
                  {r.reason && <Typography component='span' sx={{ fontSize: '0.8rem', color: 'text.secondary' }}>{r.reason}</Typography>}
                </Box>
                <Typography sx={{ fontSize: '0.8rem', color: 'text.secondary' }}>{r.source_node} → {r.target_node}</Typography>
              </Box>
              {im && (
                <Box sx={{ display: { xs: 'none', sm: 'grid' }, gridTemplateColumns: 'auto auto', columnGap: 1.25, fontSize: '0.8rem', color: 'text.secondary', fontVariantNumeric: 'tabular-nums', textAlign: 'right' }}>
                  <span>{r.source_node}</span><span>{r0(im.from.before)}% → <Box component='b' sx={{ color: 'text.primary', fontWeight: 600 }}>{r0(im.from.after)}%</Box></span>
                  <span>{r.target_node}</span><span>{r0(im.to.before)}% → <Box component='b' sx={{ color: 'text.primary', fontWeight: 600 }}>{r0(im.to.after)}%</Box></span>
                </Box>
              )}
              {p.onOpen && (
                <Tooltip title={L.detail} arrow>
                  <IconButton size='small' aria-label={`${name} ${L.detail}`} onClick={() => p.onOpen?.(r.id)}><i className='ri-arrow-right-s-line' style={{ fontSize: 20 }} /></IconButton>
                </Tooltip>
              )}
            </Box>
          )
        })}
        {p.rows.length > MAX_ROWS && (
          <Button size='small' onClick={() => setAll(x => !x)} sx={{ textTransform: 'none' }}>{all ? L.less : L.more(p.rows.length - MAX_ROWS)}</Button>
        )}
      </Box>

      {/* 누가 옮기나요 */}
      <Box sx={card}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1.25 }}>
          <Typography component='h3' sx={{ fontWeight: 600, fontSize: '0.95rem' }}>{L.who}</Typography>
          {p.inherited && <Typography sx={{ fontSize: '0.78rem', color: 'text.secondary' }}>{L.inherited}</Typography>}
          {p.saving && <CircularProgress size={13} aria-label={L.saving} />}
        </Box>
        <Box role='radiogroup' aria-label={L.who} sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: 'repeat(3, 1fr)' }, gap: 1.25 }}>
          {(['manual', 'partial', 'automatic'] as DrsMode[]).map(m => {
            const on = p.mode === m
            return (
              <Box
                key={m} component='button' type='button' role='radio' aria-checked={on}
                disabled={!p.onModeChange || p.saving} onClick={() => pickMode(m)}
                sx={{
                  textAlign: 'left', font: 'inherit', color: 'text.primary', px: 1.75, py: 1.25, borderRadius: 2, cursor: p.onModeChange ? 'pointer' : 'default',
                  border: '1.5px solid', borderColor: on ? MOAVI_BLUE : 'divider', bgcolor: on ? alpha(MOAVI_BLUE, 0.08) : 'transparent',
                  '&:hover': on || !p.onModeChange ? {} : { bgcolor: 'action.hover' },
                  '&:focus-visible': { outline: `2px solid ${MOAVI_BLUE}`, outlineOffset: 2 },
                }}
              >
                <Typography component='span' sx={{ display: 'block', fontWeight: 600, fontSize: '0.88rem', color: on ? MOAVI_BLUE : 'text.primary' }}>{L.modes[m]}</Typography>
                <Typography component='span' sx={{ display: 'block', fontSize: '0.78rem', color: 'text.secondary' }}>{L.modeHint[m]}</Typography>
              </Box>
            )
          })}
        </Box>
      </Box>

      {/* 옮기기 전 확인 */}
      <Dialog open={ask === 'move'} onClose={() => setAsk(null)} maxWidth='xs' fullWidth>
        <DialogTitle>{L.confirmTitle(picked.length)}</DialogTitle>
        <DialogContent>
          {picked.map(r => (
            <Typography key={r.id} sx={{ fontSize: '0.86rem', py: 0.4 }}><b>{r.vm_name || `VM ${r.vmid}`}</b> {r.source_node} → {r.target_node}</Typography>
          ))}
          <Typography sx={{ fontSize: '0.82rem', color: 'text.secondary', mt: 1.5 }}>
            {picked.length > lxc ? L.live : ''} {lxc > 0 ? L.lxc(lxc) : ''}
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setAsk(null)}>{L.cancel}</Button>
          <Button variant='contained' disableElevation disabled={picked.length === 0} onClick={() => { setAsk(null); p.onApply?.(picked.map(r => r.id)) }}>{L.move(picked.length)}</Button>
        </DialogActions>
      </Dialog>
      <Dialog open={ask === 'auto'} onClose={() => setAsk(null)} maxWidth='xs' fullWidth>
        <DialogTitle>{L.autoTitle}</DialogTitle>
        <DialogContent>
          <Typography sx={{ fontSize: '0.88rem' }}>{L.autoBody}</Typography>
          {p.rows.length > 0 && <Typography sx={{ fontSize: '0.88rem', mt: 1, fontWeight: 600 }}>{L.autoNow(p.rows.length)}</Typography>}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setAsk(null)}>{L.cancel}</Button>
          <Button variant='contained' disableElevation onClick={() => { setAsk(null); p.onModeChange?.('automatic') }}>{L.change}</Button>
        </DialogActions>
      </Dialog>
    </Box>
  )
}
