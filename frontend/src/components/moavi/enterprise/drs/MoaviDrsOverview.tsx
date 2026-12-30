'use client'

// DRS 한눈에 — 요약, 노드 부하, 이동 미리보기와 추천 실행
//  계산은 drsModel — 여기는 그리기와 고르기만. 옮긴 뒤 값은 지금 사용량으로 옮겨 본 추정치
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/enterprise/drs/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useMemo, useState, type ReactNode } from 'react'

import { useLocale, useTranslations } from 'next-intl'
import { CircularProgress, Tooltip } from '@mui/material'

import { computeDrsHealthScore } from '@/lib/utils/drs-health'
import { DrsScoreInfo, DrsSpreadInfo, estimatedSpread } from './DrsInfo'
import { DrsDialog, type DrsTarget } from './DrsLayout'
import {
  drsAverage, drsSpread, drsHostBars, drsLoadTone, drsRecImpact, drsVerdict,
  type DrsClusterIn, type DrsMetric, type DrsRecIn, type DrsVerdict,
} from './drsModel'

export type DrsMode = 'manual' | 'partial' | 'automatic'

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
    unknown: (n: number) => `VM ${n}대를 옮기는 추천이 있습니다. 옮긴 뒤 사용률은 계산할 수 없습니다`,
    pick: '옮길 VM을 골라 주세요',
    stuckSub: '평가 조건에 맞는 이동이 없습니다', pinned: (n: number) => `갈 수 있는 다른 서버가 없는 VM이 ${n}대 있습니다`, why: '이유 보기',
    fullSub: '옮기는 것만으로는 부족합니다. 서버나 메모리를 늘리거나 쓰지 않는 VM을 꺼 주세요', okSub: '지금은 할 일이 없습니다',
    move: (n: number) => (n ? `${n}대 옮기기` : '고른 VM 없음'), auto: 'DRS가 알아서 옮기는 중',
    now: '지금', after: '옮긴 뒤', moving: (n: number) => `게스트 ${n}대를 옮기는 중`,
    tone: { hot: '몰림', warm: '조금 높음', ok: '적당함' } as Record<string, string>, offline: '꺼짐', maint: '점검 중',
    clear: '추천 모두 지우기', none: '지금은 옮길 VM이 없습니다', detail: '자세히', more: (n: number) => `${n}대 더 보기`, less: '줄이기',
    evac: '점검 비우기', rule: '규칙', approved: '승인됨', ha: 'HA 주의',
    inherited: '전체 설정을 따르는 중', saving: '저장 중',
    modes: { manual: '추천만 받기', partial: '확인하고 옮기기', automatic: '알아서 옮기기' } as Record<DrsMode, string>,
    modeHint: { manual: '옮기기 단추를 누를 때만 옮깁니다', partial: '승인한 VM과 점검 비우기만 DRS가 옮깁니다', automatic: '추천대로 DRS가 바로 옮깁니다' } as Record<DrsMode, string>,
    confirmTitle: (n: number) => `게스트 ${n}대를 옮길까요?`, live: '켜진 VM은 켜진 채로 옮깁니다.', lxc: (n: number) => `컨테이너 ${n}대는 옮기는 동안 잠시 멈췄다가 다시 켜집니다.`,
    autoTitle: '알아서 옮기기로 바꿀까요?', autoBody: '앞으로 추천이 나오면 사람에게 묻지 않고 DRS가 바로 VM을 옮깁니다. 컨테이너는 옮기는 동안 잠시 멈췄다가 다시 켜집니다.', autoNow: (n: number) => `지금 대기 중인 추천 ${n}건도 바로 옮겨집니다.`,
    change: '바꾸기', cancel: '취소',
  },
  en: {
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
    unknown: (n: number) => `${n} VM${n === 1 ? '' : 's'} to move. Usage after the moves cannot be estimated`,
    pick: 'Pick the VMs to move',
    stuckSub: 'No move meets the evaluation criteria', pinned: (n: number) => `${n} VM${n === 1 ? ' has' : 's have'} no other host to go to`, why: 'See why',
    fullSub: 'Moving VMs is not enough. Add hosts or memory, or stop VMs you do not use', okSub: 'Nothing to do right now',
    move: (n: number) => (n ? `Move ${n} VM${n === 1 ? '' : 's'}` : 'No VM picked'), auto: 'DRS moves them by itself',
    now: 'Now', after: 'After', moving: (n: number) => `Moving ${n} guests`,
    tone: { hot: 'crowded', warm: 'a bit high', ok: 'fine' } as Record<string, string>, offline: 'Offline', maint: 'Maintenance',
    clear: 'Clear all', none: 'Nothing to move right now', detail: 'Details', more: (n: number) => `Show ${n} more`, less: 'Show less',
    evac: 'Maintenance', rule: 'Rule', approved: 'Approved', ha: 'HA',
    inherited: 'follows the global setting', saving: 'Saving',
    modes: { manual: 'Recommend only', partial: 'Move once approved', automatic: 'Move by itself' } as Record<DrsMode, string>,
    modeHint: { manual: 'Moves only when you press the move button', partial: 'DRS moves approved VMs and maintenance evacuations', automatic: 'DRS moves as soon as it recommends' } as Record<DrsMode, string>,
    confirmTitle: (n: number) => `Move ${n} VM${n === 1 ? '' : 's'}?`, live: 'Running VMs stay on while they move.', lxc: (n: number) => `${n} container${n === 1 ? '' : 's'} will restart during the move.`,
    autoTitle: 'Let DRS move VMs by itself?', autoBody: 'From now on DRS moves VMs as soon as it recommends, without asking. Containers restart during a move.', autoNow: (n: number) => `${n} pending recommendation${n === 1 ? '' : 's'} will be moved right away.`,
    change: 'Change', cancel: 'Cancel',
  },
}

const MAX_ROWS = 8
const r0 = Math.round

export interface MoaviDrsOverviewProps {
  cluster: DrsClusterIn
  clusterName?: string
  recent?: { done: number; failed: number; limited: boolean }
  spreadLimit?: number
  concurrentLimit?: number
  excluded?: boolean
  jump?: (target: DrsTarget) => void
  onSettings?: () => void
  onExecute?: (id: string) => void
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
  /** 진행 중인 이동 */
  children?: ReactNode
}

const nameOf = (r: DrsMoveRow) => r.vm_name || `VM ${r.vmid}`
const priorityOf = (r: DrsMoveRow) => typeof r.priority === 'number'
  ? ['low', 'medium', 'high', 'critical'][r.priority] : r.priority
const pct = (n: number) => Math.min(100, Math.max(0, n)) + '%'

function SummaryCell({ tone, icon, title, value, unit, caption, onClick, children }: {
  tone: string; icon: string; title: string; value: ReactNode; unit?: ReactNode; caption?: string
  onClick: () => void; children?: ReactNode
}) {
  return <button className={'da-cell ' + tone} onClick={onClick}>
    <span><span className="da-icon"><i className={'ri-' + icon + '-line'} /></span>{title}</span>
    <strong>{value}<small>{unit}</small></strong>
    <small>{caption}</small>{children}
  </button>
}

export default function MoaviDrsOverview(p: MoaviDrsOverviewProps) {
  const ko = useLocale() === 'ko'
  const L = TEXT[ko ? 'ko' : 'en']
  const t = useTranslations('drsOverview')
  const common = useTranslations()
  const [skipped, setSkipped] = useState<Set<string>>(new Set())
  const [after, setAfter] = useState(false)
  const [all, setAll] = useState(false)
  const [ask, setAsk] = useState<'move' | 'auto' | 'mode' | 'score' | 'spread' | null>(null)
  const [single, setSingle] = useState<string | null>(null)
  const [confirmedIds, setConfirmedIds] = useState<string[]>([])
  const [highlight, setHighlight] = useState<string | null>(null)
  const close = () => setAsk(null)
  const enabled = !p.disabled && !p.excluded
  const canPick = enabled && !!p.onApply
  const picked = useMemo(() => canPick ? p.rows.filter(r => !skipped.has(r.id)) : p.rows, [p.rows, skipped, canPick])
  // 확인 창을 띄운 뒤 도착한 추천은 이번 요청에 넣지 않는다.
  const confirming = p.rows.filter(r => confirmedIds.includes(r.id))
  const askMove = (id?: string) => {
    setConfirmedIds(id ? [id] : picked.map(r => r.id))
    setSingle(id ?? null)
    setAsk('move')
  }
  const lxc = confirming.filter(r => r.guest_type === 'lxc').length
  const v = drsVerdict(p.cluster, p.rows, picked, p.metric)
  const known = enabled && v.applied > 0 && v.applied === picked.length
  const showAfter = after && known
  const metric = t(p.metric)
  const nodes = p.cluster.nodes || []
  const score = p.cluster.summary ? computeDrsHealthScore(p.cluster.summary, nodes).score : null
  const high = p.rows.filter(r => ['high', 'critical'].includes(priorityOf(r))).length
  const resources = {
    memory: drsHostBars(p.cluster, picked, 'memory', p.maintenance),
    cpu: drsHostBars(p.cluster, picked, 'cpu', p.maintenance),
  }
  const bars = resources[p.metric]
  const other = new Map(resources[p.metric === 'memory' ? 'cpu' : 'memory'].map(b => [b.node, b]))
  const byNode = new Map(bars.map(b => [b.node, b]))
  const online = bars.filter(b => b.online)
  const avg = drsAverage(nodes, p.metric)
  const band = (p.spreadLimit || 0) / 2
  const before = r0(drsSpread(nodes, p.metric))
  const predicted = estimatedSpread(bars)
  const head = p.disabled ? L.off : p.excluded ? t('excluded')
    : showAfter ? (v.hotAfter ? L.afterHot(v.hotAfter) : L.afterOk) : L.head[v.kind](v)
  const sub = p.disabled ? L.offSub : p.excluded ? null : !p.rows.length
    ? (v.kind === 'stuck' ? (p.pinned ? L.pinned(p.pinned) : L.stuckSub) : v.kind === 'full' ? L.fullSub : p.running ? L.moving(p.running) : L.okSub)
    : !picked.length ? L.pick : !known || online.length < 2 ? L.unknown(picked.length)
      : t.rich('effect', { n: picked.length, metric, before, after: predicted, strong: text => <b>{text}</b>,
          change: t(predicted < before ? 'less' : predicted > before ? 'more' : 'same') })
  const toggle = (id: string) => setSkipped(prev => {
    const next = new Set(prev)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    return next
  })
  const endpoint = (node: string, tone: string) => {
    const b = byNode.get(node)
    return <span className={'da-endpoint ' + tone}><i className="ri-server-line" />
      <span>{node}<small>{b?.online && <>{r0(b.before)}%{known && <> → <b>{r0(b.after)}%</b></>}</>}</small></span>
    </span>
  }
  const shown = all ? p.rows : p.rows.slice(0, MAX_ROWS)
  const busy = p.busy || p.clearing
  return <>
    <section className="da-card da-summary">
      <SummaryCell tone="blue" icon="scales-3" title={t('balance')} value={score ?? '—'} unit="/ 100"
        caption={score == null ? undefined : score >= 85 ? t('balanced') : score >= 60 ? t('optimize') : common('drsPage.unbalanced')}
        onClick={() => setAsk('score')}>
        {score != null && <span className="da-ring" style={{ background: `conic-gradient(from -40deg,var(--blue),#5baaff ${score}%,var(--soft) 0)` }}><i className="ri-scales-3-line" /></span>}
      </SummaryCell>
      <SummaryCell tone="violet" icon="bar-chart-2" title={t('spread')} value={online.length >= 2 ? before : '—'} unit={t('pp')}
        caption={online.length ? `${metric} ${r0(online.at(-1)!.before)}% ~ ${r0(online[0].before)}%` : undefined} onClick={() => setAsk('spread')} />
      <SummaryCell tone="amber" icon="lightbulb" title={t('pending')} value={p.rows.length} unit={ko ? t('unit') : ''}
        caption={p.rows.length ? t('highCount', { n: high }) : t('empty')} onClick={() => p.jump?.('moves')} />
      <SummaryCell tone="teal" icon="exchange" title={t(p.recent?.limited ? 'limited' : 'recent')}
        value={p.recent ? p.recent.done + p.recent.failed : '—'} unit={ko ? t('unit') : ''}
        caption={p.recent && t('outcome', { done: p.recent.done, failed: p.recent.failed })} onClick={() => p.jump?.('history')} />
      <SummaryCell tone="indigo" icon="robot" title={t('mode')} value={enabled ? t(p.mode) : t('off')}
        unit={p.saving ? <CircularProgress size={15} aria-label={L.saving} /> : <i className="ri-arrow-down-s-line" />}
        caption={enabled ? L.modes[p.mode] : t('openSettings')} onClick={() => enabled ? setAsk('mode') : p.onSettings?.()} />
    </section>
    {p.children}
    <div className="da-pair">
      <section id="drs-load" tabIndex={-1} className="da-card" data-testid="drs-hosts">
        <div className="da-head"><i className="ri-bar-chart-horizontal-line" /><h2>{t('load')}</h2>
          {showAfter && <span className="da-chip violet">{t('estimate')}</span>}
          <div className="da-end">
            <div className="da-seg">{(['memory','cpu'] as const).map(m =>
              <button key={m} aria-pressed={p.metric === m} onClick={() => p.onMetric(m)}>{t(m)}</button>)}</div>
            <div className="da-seg"><button aria-pressed={!showAfter} onClick={() => setAfter(false)}>{L.now}</button>
              <button disabled={!known} aria-pressed={showAfter} onClick={() => setAfter(true)}>{L.after}</button></div>
          </div>
        </div>
        <div className="da-legend"><span>{t('memory')}</span><span>CPU</span>
          {!!online.length && <span>{t('mean', { metric, value: r0(avg) })}</span>}
          {!!online.length && band > 0 && <span>{t('band', { value: band })}</span>}
        </div>
        <div className="da-chart">
          <div className="da-grid">
            {!!online.length && <>
              {band > 0 && <span style={{ left: pct(avg - band), right: pct(100 - avg - band) }} />}
              <i style={{ left: pct(avg) }} /></>}
            {[0,20,40,60,80,100].map(n => <small key={n} style={{ left: n + '%' }}>{n}%</small>)}
          </div>
          {bars.map(b => {
            const tone = drsLoadTone(showAfter ? b.after : b.before, avg)
            const mark = !b.online ? L.offline : b.maintenance ? L.maint : tone === 'hot' ? L.tone.hot : tone === 'warm' ? t('warm') : ''
            const pair = p.metric === 'memory' ? [b, other.get(b.node)!] : [other.get(b.node)!, b]
            return <div className="da-bar" key={b.node} data-testid={'drs-bar-' + b.node} title={b.node + ' · ' + (mark || L.tone.ok)}>
              <span><b>{b.node}</b><em>{mark}</em></span>
              <div>{pair.map((item, k) => <div key={k}>{b.online && <i style={{ width: pct(showAfter ? item.after : item.before) }} />}</div>)}</div>
              <span>{pair.map((item, k) => <b key={k}>{b.online ? <>
                {showAfter && r0(item.before) !== r0(item.after) && <small>{r0(item.before)}% → </small>}
                {r0(showAfter ? item.after : item.before)}%</> : '—'}</b>)}</span>
            </div>
          })}
        </div>
      </section>
      <section className="da-card da-preview">
        <div className="da-head"><i className="ri-route-line" /><h2>{t('preview')}</h2>
          <button className="da-link" onClick={() => p.jump?.('map')}><i className="ri-map-2-line" />{t('map')}</button>
        </div>
        <div className="da-verdict" data-testid="drs-verdict">
          <span className={enabled && known && !showAfter && ['crowded','tune'].includes(v.kind) ? 'da-sr' : ''}>{head} </span>{sub}
          {enabled && !p.rows.length && v.kind === 'stuck' && !!p.pinned && <button className="da-link" onClick={p.onWhyPinned}>{L.why}</button>}
        </div>
        {picked.length ? <>
          <div className="da-flow">{picked.slice(0, 3).map(r =>
            <button key={r.id} className="da-route" onClick={() => p.onOpen?.(r.id)} data-lit={highlight === r.id}
              onMouseEnter={() => setHighlight(r.id)} onMouseLeave={() => setHighlight(null)}>
              {endpoint(r.source_node, 'blue')}<span className="da-arrow">{nameOf(r)}<i /></span>{endpoint(r.target_node, 'teal')}
            </button>)}</div>
          <small>{picked.length > 3 && t('extra', { n: picked.length - 3 }) + ' · '}{known && t('projection', { metric })}</small>
        </> : <div className="da-empty">{t(p.rows.length ? 'none' : 'empty')}</div>}
      </section>
    </div>
    <section className="da-card" id="drs-moves" tabIndex={-1} data-testid="drs-moves">
      <div className="da-head"><i className="ri-list-check-3" /><h2>{t('todo')}</h2>
        <span className="da-chip blue">{t('count', { n: p.rows.length })}</span>
        {!!p.rows.length && <div className="da-end">
          {p.onClear && <button className="da-link da-muted" aria-label={L.clear} title={L.clear} onClick={p.onClear} disabled={busy}><i className="ri-delete-bin-line" /><span>{L.clear}</span></button>}
          {canPick ? <button className="da-btn primary" disabled={busy || !picked.length} onClick={() => askMove()}>
            {busy ? <CircularProgress size={14} color="inherit" /> : <i className="ri-arrow-right-circle-line" />}{t('selected', { n: picked.length })}
          </button> : <span className="da-chip teal">{enabled ? L.auto : t('off')}</span>}
        </div>}
      </div>
      {!p.rows.length ? <div className="da-empty">{L.none}</div> :
        <table className="da-table">
          <thead><tr>
            {canPick && <th><input type="checkbox" aria-label={t('selectAll')} checked={picked.length === p.rows.length}
              ref={el => { if (el) el.indeterminate = !!picked.length && picked.length < p.rows.length }}
              onChange={e => setSkipped(new Set(e.target.checked ? [] : p.rows.map(r => r.id)))} /></th>}
            <th>{t('guest')}</th><th>{t('path')}</th><th>{common('drsPage.priority')}</th><th>{t('reason')}</th><th>{t('actions')}</th>
          </tr></thead>
          <tbody>{shown.map(r => {
            const priority = priorityOf(r)
            const ct = r.guest_type === 'lxc'
            return <tr key={r.id} data-lit={highlight === r.id} onMouseEnter={() => setHighlight(r.id)} onMouseLeave={() => setHighlight(null)}>
              {canPick && <td><input type="checkbox" aria-label={nameOf(r)} checked={!skipped.has(r.id)} onChange={() => toggle(r.id)} /></td>}
              <td><button className="da-guest" onClick={() => p.onOpen?.(r.id)}>
                <i className={ct ? 'ri-box-3-line' : 'ri-computer-line'} aria-label={common(ct ? 'drsPage.container' : 'drsPage.vm')} />
                {nameOf(r)} <small>{r.vmid}</small></button></td>
              <td><b>{r.source_node} <i className="ri-arrow-right-line" /> {r.target_node}</b></td>
              <td>{priority && <span className={'da-chip ' + priority}>{t(priority)}</span>}</td>
              <td>{r.reason}
                {ct && <span className="da-chip teal">{common('drsPage.container')}</span>}
                {r.maintenance_evacuation && <span className="da-chip amber">{L.evac}</span>}
                {r.rule_violation && <span className="da-chip violet">{L.rule}</span>}
                {r.haNote && <Tooltip title={r.haNote}><span tabIndex={0} className="da-chip critical">{L.ha}</span></Tooltip>}
                {r.status === 'approved' && <span className="da-chip teal">{L.approved}</span>}
              </td>
              <td><div className="da-end">
                <button className="da-link" aria-label={nameOf(r) + ' ' + L.detail} onClick={() => p.onOpen?.(r.id)}>{L.detail}</button>
                {canPick && p.onExecute && <button className="da-btn" disabled={busy} aria-label={nameOf(r) + ' ' + t('run')}
                  onClick={() => askMove(r.id)}><i className="ri-play-line" />{t('run')}</button>}
              </div></td>
            </tr>
          })}</tbody>
        </table>}
      {p.rows.length > MAX_ROWS && <button className="da-link da-more" onClick={() => setAll(x => !x)}>
        {all ? L.less : L.more(p.rows.length - MAX_ROWS)}</button>}
    </section>

    {ask === 'score' && <DrsScoreInfo cluster={p.cluster} close={close} trend={() => p.jump?.('trend')} />}
    {ask === 'spread' && <DrsSpreadInfo cluster={p.cluster} close={close} bars={resources} known={known} limit={p.spreadLimit} />}
    <DrsDialog open={ask === 'mode'} onClose={close} title={t('mode')} icon="ri-robot-line">
      <div className="da-pad da-stack">
        <span>{p.clusterName} · {p.inherited ? L.inherited : t('override')}</span>
        <div className="da-stack" role="radiogroup" aria-label={t('mode')}>
          {(['manual','partial','automatic'] as const).map((m, i) =>
            <button key={m} className="da-choice" role="radio" aria-checked={p.mode === m} disabled={!p.onModeChange || p.saving}
              onClick={() => {
                if (p.mode === m) return
                if (m === 'automatic') setAsk('auto')
                else { close(); p.onModeChange?.(m) }
              }}>
              <i className={['ri-user-3-line','ri-shield-check-line','ri-robot-line'][i]} />
              <span>{t(m)} · {L.modes[m]}<small>{L.modeHint[m]}</small></span>
              {m === p.mode && <i className="ri-check-line" />}
            </button>)}
        </div>
        {p.onSettings && <button className="da-link" onClick={() => { close(); p.onSettings?.() }}>{t('inherit')}</button>}
      </div>
    </DrsDialog>
    <DrsDialog open={ask === 'auto'} onClose={close} title={L.autoTitle} icon="ri-robot-line">
      <div className="da-pad da-stack">{L.autoBody}{!!p.rows.length && <b>{L.autoNow(p.rows.length)}</b>}</div>
      <div className="da-footer"><button className="da-btn" onClick={close}>{L.cancel}</button>
        <button className="da-btn primary" disabled={p.saving} onClick={() => { close(); p.onModeChange?.('automatic') }}>{L.change}</button></div>
    </DrsDialog>
    <DrsDialog open={ask === 'move'} onClose={close} title={L.confirmTitle(confirming.length)} icon="ri-exchange-line" width={660}>
      {ask === 'move' && <div className="da-pad da-stack">
        <b>{p.clusterName}</b>
        <table className="da-table"><thead><tr><th>{t('guest')}</th><th>{t('path')}</th><th>{t('delta')}</th></tr></thead>
          <tbody>{confirming.map(r => {
            const impact = drsRecImpact(p.cluster, r)
            return <tr key={r.id}><td>{nameOf(r)} <small>{r.vmid}</small></td>
              <td>{r.source_node} → {r.target_node}</td>
              <td>{impact ? (impact.from.after - impact.from.before).toFixed(1) + t('pp') : '—'}</td></tr>
          })}</tbody></table>
        <div className="da-note">{confirming.length > lxc ? L.live : ''} {lxc ? L.lxc(lxc) : ''} {confirming.find(r => r.haNote)?.haNote}</div>
        {!!p.concurrentLimit && <small>{t('limit', { n: p.concurrentLimit })}</small>}
      </div>}
      <div className="da-footer"><button className="da-btn" onClick={close}>{L.cancel}</button>
        <button className="da-btn primary" disabled={!canPick || busy || !confirming.length} onClick={() => {
          close()
          if (single) p.onExecute?.(single)
          else p.onApply?.(confirming.map(r => r.id))
        }}>{L.move(confirming.length)}</button></div>
    </DrsDialog>
  </>
}
