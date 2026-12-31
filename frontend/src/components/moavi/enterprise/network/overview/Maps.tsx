import { useEffect, useId, useMemo, useState, type CSSProperties } from 'react'
import { Button, Dialog, DialogTitle, DialogActions, DialogContent } from '@mui/material'
import { useLocale, useTranslations } from 'next-intl'
import { serviceTitle } from '@/lib/network/serviceNames'
import { useBoxSize } from '@/app/(dashboard)/automation/network/components/microseg/useBoxSize'
import type { Anomaly } from '../traffic/anomalyModel'
import { Volume, type BandKind } from './Volume'
import { FlowLegend, HiddenFlows, useLegend } from './FlowLegend'
import { FlowSearch, SearchStatus, TrafficDetails, useFlowSearch, type TrafficDetail } from './FlowSearch'
import { zoneGroups, zonePair, matchZoneFlows, type ZoneGroup } from './zoneGroups'
import { zoneFit } from './zoneFit'
import type { MicrosegZone } from '@/lib/microseg/types'
import { Arrow, Icon, Switch, Cap } from './Elements'
import {
  combine,
  isMulticast,
  other,
  outside,
  routeId,
  service,
  unassigned,
  type Route,
  type View,
  type Status,
  type Guest,
  type paths,
  type reachFrom,
} from './model'

const colors: Record<Status, string> = {
  allowed: 'var(--allow)',
  blocked: 'var(--block)',
  would: 'var(--purple)',
  unprotected: 'var(--warn)',
  sample: 'var(--aqua)',
}
const statuses = Object.keys(colors) as Status[]
type MapKind = Status | 'anomaly' | 'observe' | 'addresses'
const stages = ['var(--red)', 'var(--orange)', 'var(--purple)', 'var(--blue)']
const dash = (status: Status) => (status === 'unprotected' || status === 'would' ? '6 5' : undefined)
export const briefBytes = (value: number) => {
  const u = Math.min(4, Math.floor(Math.log2(Math.max(1, value)) / 10))
  return +(value / 1024 ** u).toFixed(1) + ' ' + ['B', 'KiB', 'MiB', 'GiB', 'TiB'][u]
}
type Props = {
  connection: string
  connections: { id: string; name: string }[]
  observationsError?: boolean
  observationLimit?: number
  trafficLimits?: string
  detectionError: boolean
  trafficFailed?: boolean
  trafficLoading?: boolean
  selectedIssue?: Anomaly
  view: View
  change: (v: View) => void
  zones: MicrosegZone[]
  vm: Guest[]
  known: boolean
  graph: ReturnType<typeof paths>
  selected?: string
  issueVMs: number[]
  focusVM?: number
  reach?: ReturnType<typeof reachFrom>
  actual: boolean
  anomalyOnly: boolean
  licensed: boolean
  clear: () => void
  expand: () => void
  onZone: (id: string) => void
  onGuest: (vm: Guest) => void
  onEdge: (r: Route) => void
}

function stop(x: number, y: number, c: string) {
  return (
    <g transform={'translate(' + x + ' ' + y + ')'} stroke={c} strokeWidth={1.8}>
      <circle r={7} fill='var(--paper)' />
      <path d='M-3-3 3 3M3-3-3 3' />
    </g>
  )
}
function label(x: number, y: number, text: string, color: string, w: number) {
  return (
    <g transform={'translate(' + x + ' ' + y + ')'} pointerEvents='all'>
      <rect x={-w / 2} y={-10} width={w} height={20} rx={10} fill='var(--paper)' stroke={color} strokeOpacity='.5' />
      <text textAnchor='middle' dominantBaseline='central'>
        {text}
      </text>
    </g>
  )
}
const shortened = (s: string, n = 15) => (s.length > n ? s.slice(0, n - 1) + '…' : s)
function action(open: () => void) {
  return {
    role: 'button',
    tabIndex: 0,
    onClick: open,
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault()
        open()
      }
    },
  }
}

// 선이 많이 오가는 영역을 이웃 칸에 놓고, 멀리 가는 선은 카드 사이의 통로를 지난다.
export function gridOrder(ids: string[], routes: Route[], cols: number) {
  // 작은 격자가 직교 연결로만 그려지면 가장 먼저 발견한 배치를 유지한다.
  if (ids.length <= 9 && routes.length >= ids.length - 1) {
    const near = new Map(ids.map((id) => [id, new Set<string>()]))
    for (const r of routes) {
      near.get(r.from.zone)?.add(r.to.zone)
      near.get(r.to.zone)?.add(r.from.zone)
    }
    const layout: string[] = []
    const search = (): boolean => {
      const i = layout.length
      if (i === ids.length) return true
      const places =
        Number(i >= cols) + Number(i + cols < ids.length) + Number(i % cols > 0) + Number(i % cols < cols - 1 && i + 1 < ids.length)
      for (const id of ids) {
        const links = near.get(id)
        if (layout.includes(id) || links.size > places) continue
        if (layout.some((peer, j) => links.has(peer) && j !== i - cols && !(i % cols && j === i - 1))) continue
        layout.push(id)
        if (search()) return true
        layout.pop()
      }
      return false
    }
    if (search()) return layout
  }
  const positions = [...ids]
  const cost = () =>
    routes.reduce((n, r) => {
      const a = positions.indexOf(r.from.zone),
        b = positions.indexOf(r.to.zone)
      const distance = Math.abs((a % cols) - (b % cols)) + Math.abs(Math.floor(a / cols) - Math.floor(b / cols))
      return n + distance * distance
    }, 0)
  let best = cost()
  for (let round = 0; round < 4; round++) {
    let changed = false
    for (let i = 0; i < positions.length; i++)
      for (let j = i + 1; j < positions.length; j++) {
        const swap = () => {
          const prev = positions[i]
          positions[i] = positions[j]
          positions[j] = prev
        }
        swap()
        const score = cost()
        if (score < best) {
          changed = true
          best = score
        } else swap()
      }
    if (!changed) break
  }
  return positions
}

export default function Maps(p: Props) {
  const t = useTranslations('networkOne'),
    range = useTranslations('networkRange'),
    b = useTranslations('networkBoard'),
    v = useTranslations('networkView'),
    common = useTranslations('common'),
    legendText = useTranslations('microsegPilot.overview.legend'),
    read = useTranslations('networkRead')
  const locale = useLocale(),
    num = (n: number) => n.toLocaleString(locale)
  const [services, setServices] = useState<Route[]>()
  const [addressesOpen, setAddressesOpen] = useState(false)
  const [paused, setPaused] = useState(false),
    [hover, setHover] = useState<string>(),
    [limit, setLimit] = useState('10')
  const [odd, setOdd] = useState(p.anomalyOnly)
  const [detail, setDetail] = useState<TrafficDetail>()
  const mapLegend = useLegend<MapKind>()
  const bandLegend = useLegend<BandKind>()
  const [wide, setWide] = useState(false)
  const vmMode = p.view === 'vm',
    volume = p.view === 'volume'
  const search = useFlowSearch({ ...p, volume })
  const filtering = !!search.q && !p.reach
  useEffect(() => {
    if (!wide) return
    function escape(e: KeyboardEvent) {
      if (e.key === 'Escape' && !detail) setWide(false)
    }
    window.addEventListener('keydown', escape)
    return () => window.removeEventListener('keydown', escape)
  }, [wide, detail])
  const clear = () => {
    search.choose()
    setOdd(false)
    p.clear()
  }

  const [sceneRef, size] = useBoxSize<HTMLDivElement>(0)
  const uid = useId().replaceAll(':', '')
  const zones = new Map(p.zones.map((z) => [z.id, z]))
  const name = (id: string) => zones.get(id)?.name || (id === other ? b('other') : id === unassigned ? t('unassigned') : t('outside'))
  const observe = (id: string) => zones.get(id)?.state === 'observe'
  const { hidden } = mapLegend
  const showZone = (id: string) =>
    !!p.reach || (!(hidden.has('addresses') && id === outside) && !(hidden.has('observe') && observe(id)))
  const showEnd = (e: Route['from']) => showZone(e.zone) && !(vmMode && hidden.has('addresses') && e.ip && !e.vmid)
  const visible = (r: Route) => !hidden.has(r.alerts.length ? 'anomaly' : r.status) && showEnd(r.from) && showEnd(r.to)
  const amount = (r: Route) =>
    [r.hits != null ? num(r.hits) + b('unitHits') : '', r.bytes != null ? briefBytes(r.bytes) : ''].filter(Boolean).join(' · ')
  const lit = (r: Route) =>
    !!(p.selected && r.alerts.includes(p.selected)) || (!!p.focusVM && (r.from.vmid === p.focusVM || r.to.vmid === p.focusVM))
  const allVm = (vmMode ? search.routes : [])
    .filter((r) => !odd || r.alerts.length)
    .sort(
      (a, b) =>
        Number(lit(b)) - Number(lit(a)) ||
        Number(!!b.alerts.length) - Number(!!a.alerts.length) ||
        (b.bytes || 0) - (a.bytes || 0) ||
        (b.hits || 0) - (a.hits || 0),
    )
  const topVm = limit === 'all' ? allVm : allVm.slice(0, +limit)
  const level = new Map<string, number>()
  const origin = p.reach?.source.zone || unassigned
  const direct = p.reach ? combine(p.reach.direct, true) : []
  if (p.reach) {
    level.set(origin, 0)
    if (!p.actual) for (const step of p.reach.blast?.steps || []) level.set(step.zone.id, Math.min(3, step.level))
    for (const r of direct) if (r.to.zone !== origin) level.set(r.to.zone, 1)
  }
  const routes = () => {
    if (p.reach) {
      const edges = direct.slice()
      if (!p.actual)
        for (const s of p.reach.blast?.steps || []) {
          const from = s.via.from,
            to = s.zone.id
          if (!edges.some((e) => e.from.zone === from && e.to.zone === to)) {
            const endpoint = (id: string) => ({ key: id, zone: id, ip: '', name: name(id) })
            edges.push({
              from: endpoint(from),
              to: endpoint(to),
              alerts: [],
              proto: '',
              port: s.via.services[0]?.split('/')[1] || '',
              status: 'allowed',
            })
          }
        }
      return edges
    }
    if (volume) return []
    if (vmMode) return topVm
    return (filtering ? matchZoneFlows(combine(search.routes, true), p.graph.zones) : [...p.graph.zones]).sort(
      (a, b) =>
        Number(!!b.alerts.length) - Number(!!a.alerts.length) ||
        Number(lit(b)) - Number(lit(a)) ||
        (b.hits || 0) - (a.hits || 0) ||
        (b.bytes || 0) - (a.bytes || 0),
    )
  }
  // 판정을 먼저 거른 뒤 같은 쌍의 남은 서비스를 한 선에 묶는다.
  const candidates = routes()
  const filtered = p.reach ? candidates : candidates.filter(visible)
  // 작은 창에서도 글자 높이를 유지한다. 상위 20개나 전체가 넘치면 카드 안에서 페이지를 넘긴다.
  const pageSize = Math.max(10, Math.floor(((size?.height || 300) - 40) / 26))
  const [page, setPage] = useState(0)
  const pages = vmMode ? Math.ceil(filtered.length / pageSize) : 1
  const current = Math.max(0, Math.min(page, pages - 1))
  const rows = pages > 1 ? filtered.slice(current * pageSize, (current + 1) * pageSize) : filtered
  useEffect(() => {
    const index = filtered.findIndex(lit)
    setPage(index < 0 ? 0 : Math.floor(index / pageSize))
  }, [p.view, p.selected, p.focusVM, limit, odd, search.q, hidden, pageSize])
  const allHidden = hidden.has('anomaly') && statuses.every((s) => hidden.has(s))
  const empty = !p.reach && !rows.length && (allHidden || candidates.length > 0)
  const grouped = zoneGroups(vmMode ? [] : rows)
  const omitted = vmMode ? allVm.slice(topVm.length).filter(visible).length : 0
  // 검색 중에는 표시된 모든 서비스에 연결된 주소 쌍을 상세에 사용한다.
  const displayKey = vmMode ? routeId : zonePair
  const displayed = new Set(rows.map(displayKey))
  const inSearch = (r: Route) => visible(r) && displayed.has(displayKey(r))
  // 검색 건수는 그림의 상위 제한과 무관한 sFlow 주소 쌍이다. 방화벽 전용 경로는 범례에서만 센다.
  const matchingPairs = filtering
    ? search.matched.filter((pair) => {
        const sample = p.graph.sampleOf(pair)
        return vmMode ? pair.bytes > 0 && visible(sample) && (!odd || !!sample.alerts.length) : inSearch(sample)
      })
    : []
  const shownRoutes = p.reach ? p.reach.direct : search.routes.filter(filtering ? inSearch : visible)
  const external = new Map<string, Route[]>()
  const multicast = new Set<string>()
  for (const r of shownRoutes) {
    for (const e of [r.from, r.to]) {
      if (e.zone !== outside || !e.ip) continue
      if (isMulticast(e.ip)) multicast.add(e.ip)
      if (!external.has(e.ip)) external.set(e.ip, [])
      const list = external.get(e.ip)!
      if (list.at(-1) !== r) list.push(r)
    }
  }
  const outsideCount = t('outsideCount', { n: external.size - multicast.size })
  const multiLabel = multicast.size ? range('multicast', { n: multicast.size }) : ''
  const endpoint = (e: Route['from']) => search.endpoint(e.ip, e.vmid, e.name)
  const layoutEdges = useMemo(() => zoneGroups(p.graph.zones).links.map((group) => group.main), [p.graph.zones])
  const marked = rows.some(lit)
  const endId = (r: Route, right: boolean) => {
    const e = right ? r.to : r.from
    return vmMode && !p.reach ? e.key : e.zone
  }
  const active = (r: Route) =>
    hover ? endId(r, false) === hover || endId(r, true) === hover || (vmMode ? routeId(r) : zonePair(r)) === hover : lit(r)
  const state = (r: Route, group?: ZoneGroup) =>
    p.reach ? '' : hover || marked ? ((group ? group.routes.some(active) : active(r)) ? 'spot' : 'fade') : ''
  const targets = new Set(rows.filter(active).flatMap((r) => [endId(r, false), endId(r, true)]))
  const emphasis = (id: string) =>
    hover || marked ? (targets.has(id) ? (p.selected && !hover && marked ? 'spot' : 'focus-path') : 'subdued') : ''
  const events = (id: string) => ({
    onMouseEnter: () => setHover(id),
    onMouseLeave: () => setHover(undefined),
    onFocus: () => setHover(id),
    onBlur: () => setHover(undefined),
  })
  const ink = (r: Route) => (p.reach ? stages[level.get(r.to.zone) ?? 1] : r.alerts.length ? 'var(--risk)' : colors[r.status])
  const routeTitle = (r: Route) =>
    [
      vmMode ? endpoint(r.from) : name(r.from.zone),
      vmMode ? endpoint(r.to) : name(r.to.zone),
      service(r),
      r.alerts.length ? b('anomaly') : '',
      amount(r),
      p.reach ? t(r.bytes != null ? 'actual' : 'possible') : t(r.status),
    ]
      .filter(Boolean)
      .join(' · ')
  const pick = (r: Route, group?: ZoneGroup) => (group && !p.reach ? setServices(group.routes) : p.onEdge(r))
  const arrowHead = (x: number, y: number, angle: number, color: string) => (
    <path d='M-4-5 6 0-4 5Z' transform={'translate(' + x + ' ' + y + ') rotate(' + angle + ')'} fill={color} />
  )
  const groupTitle = (r: Route, group?: ZoneGroup) => (group ? group.routes.map(routeTitle).join('\n') : routeTitle(r))
  const route = (
    r: Route,
    d: string,
    width: number,
    x: number,
    y: number,
    arrow?: number,
    group?: ZoneGroup,
    start?: { x: number; y: number; angle: number },
  ) => {
    const c = ink(r),
      blocked = !p.reach && r.status === 'blocked'
    const title = groupTitle(r, group)
    return (
      <g
        aria-haspopup={group && !p.reach ? 'dialog' : undefined}
        key={group?.id ?? routeId(r)}
        className={'route ' + state(r, group)}
        {...events(group?.id ?? routeId(r))}
        {...action(() => pick(r, group))}
        aria-label={title}
      >
        <title>{title}</title>
        <path d={d} fill='none' stroke='transparent' strokeWidth={15} />
        <path
          className='path'
          d={d}
          stroke={c}
          opacity='.88'
          strokeDasharray={p.reach ? (r.bytes != null ? undefined : '6 5') : r.alerts.length ? undefined : dash(r.status)}
          strokeWidth={width}
          fill='none'
        />
        {!p.reach && (
          <path
            className='run'
            d={d}
            fill='none'
            stroke={c}
            strokeLinecap='round'
            pathLength={100}
            strokeWidth={width + 1.5}
            strokeDasharray='2 98'
          />
        )}
        {group?.reverse && start && arrowHead(start.x, start.y, start.angle, ink(group.reverse))}
        {blocked && !group?.reverse ? stop(x, y, c) : arrow != null ? arrowHead(x, y, arrow, c) : null}
      </g>
    )
  }
  const routeLabel = (r: Route, i: number, text: React.ReactNode, group?: ZoneGroup) => (
    <g
      aria-haspopup={group && !p.reach ? 'dialog' : undefined}
      key={group?.id ?? i}
      className={'routeLabel ' + state(r, group)}
      {...events(group?.id ?? routeId(r))}
      {...action(() => pick(r, group))}
      aria-label={groupTitle(r, group)}
    >
      <title>{groupTitle(r, group)}</title>
      {text}
    </g>
  )
  const highlight = (g: Guest) =>
    g.connectionId === p.connection &&
    (p.focusVM === g.vmid || rows.some((r) => lit(r) && (r.from.guest?.key === g.key || r.to.guest?.key === g.key)))
  const geometry = useMemo(() => {
    if (vmMode || volume) return null
    const ids = filtering
      ? [...new Set(shownRoutes.flatMap((r) => [r.from.zone, r.to.zone]))]
      : [
          ...new Set([
            ...p.zones.map((z) => z.id),
            ...(p.vm.some((g) => !g.zone) ? [unassigned] : []),
            ...(p.graph.zones.some((r) => r.from.zone === outside || r.to.zone === outside) ? [outside] : []),
            ...layoutEdges.flatMap((r) => [r.from.zone, r.to.zone]),
            ...rows.flatMap((r) => [r.from.zone, r.to.zone]),
            ...(p.reach ? [origin] : []),
          ]),
        ].filter(showZone)
    const fit = zoneFit(ids.length, size?.width || 900, size?.height || 360)
    const edges = filtering
      ? grouped.links.map((l) => l.main)
      : layoutEdges.filter((r) => showZone(r.from.zone) && showZone(r.to.zone))
    const order = ids.length <= 18 ? gridOrder(ids, edges, fit.cols) : ids
    const at = new Map(order.map((id, i) => [id, fit.point(i)]))
    const tips = fit.layout(
      grouped.links.map(({ main: r, label, reverse }) => ({
        a: at.get(r.from.zone),
        b: at.get(r.to.zone),
        label,
        reverse: !!reverse,
      })),
    )
    return { fit, order, at, tips }
  }, [
    p.zones,
    p.vm,
    p.graph,
    p.reach,
    p.actual,
    layoutEdges,
    size,
    hidden,
    p.view,
    p.selected,
    p.focusVM,
    search.q,
    search.picked,
    search.pairs,
  ])
  function zoneMap() {
    const {
      fit: { w, h, boxW, boxH },
      order,
      at,
      tips,
    } = geometry
    const dense = boxH < 54 || boxW < 135
    const narrow = boxW < 198
    const chipsShown = dense ? 0 : boxW < 226 ? 1 : 2
    const labels: React.ReactNode[] = []
    const leaders: React.ReactNode[] = []
    const lines = grouped.links.map((group, i) => {
      const { main: r, routes } = group
      const { d, start, end, label: pos } = tips[i]
      if (pos) {
        if (Math.abs(pos.target.x - pos.x) > pos.width / 2 || Math.abs(pos.target.y - pos.y) > pos.height / 2) {
          leaders.push(
            <line
              key={group.id}
              x1={pos.target.x}
              y1={pos.target.y}
              x2={pos.x}
              y2={pos.y}
              stroke={ink(r)}
              opacity={state(r, group) === 'fade' ? 0.35 : 0.9}
              pointerEvents='none'
            />,
          )
        }
        labels.push(routeLabel(r, i, label(pos.x, pos.y, group.label, ink(r), pos.width), group))
      }
      const weight = routes.reduce((sum, row) => sum + (row.hits ?? (row.bytes || 0) / 1048576), 0)
      return route(r, d, Math.min(4.5, 2 + Math.log10(1 + weight)), end.x, end.y, end.angle, group, start)
    })
    return (
      <div className={'net-canvas' + (narrow ? ' narrow' : '') + (dense ? ' dense' : '')}>
        <svg viewBox={'0 0 ' + w + ' ' + h} preserveAspectRatio='none'>
          {lines}
          {leaders}
          {labels}
        </svg>
        {order.map((id, i) => {
          const { x, y } = at.get(id)
          const guests = p.vm.filter(
            (g) =>
              (g.zone || unassigned) === id && (!filtering || shownRoutes.some((r) => r.from.key === g.key || r.to.key === g.key)),
          )
          const issues = p.issueVMs.filter(
            (vmid) => vmid != null && guests.some((g) => g.connectionId === p.connection && g.vmid === vmid),
          )
          const inside = grouped.internal.get(id)
          const chipLimit = inside && boxW < 180 ? 0 : chipsShown
          const chips = guests.sort((a, b) => Number(highlight(b)) - Number(highlight(a))).slice(0, chipLimit)
          const step = level.get(id),
            accent = step != null ? stages[step] : 'var(--zone' + (i % 8) + ')'
          const badge = inside && (
            <button
              className={'inside-count' + (inside.some((r) => r.alerts.length) ? ' risk' : '')}
              aria-haspopup='dialog'
              aria-label={name(id) + ' · ' + t('insideCount', { n: inside.length })}
              onClick={() => setServices(inside)}
            >
              {t('insideCount', { n: inside.length })}
            </button>
          )
          const isOutside = id === outside
          const externalRoute =
            rows.find((r) => lit(r) && (r.from.zone === id || r.to.zone === id)) ||
            rows.find((r) => r.from.zone === id || r.to.zone === id)
          const style = {
            left: (100 * (x - boxW / 2)) / w + '%',
            top: (100 * (y - boxH / 2)) / h + '%',
            width: (100 * boxW) / w + '%',
            height: (100 * boxH) / h + '%',
            '--accent': accent,
            ...(step != null ? { border: '2px solid ' + accent } : {}),
          } as CSSProperties
          const cls = 'area ' + (p.reach ? (step == null ? 'fade' : '') : (observe(id) ? 'observe ' : '') + emphasis(id))
          if (isOutside)
            return (
              <div key={id} className={cls + ' outside'} style={style} {...events(id)}>
                <button
                  className='outside-open'
                  title={[outsideCount, multiLabel, t('unfold')].filter(Boolean).join(' · ')}
                  aria-haspopup={external.size ? 'dialog' : undefined}
                  onClick={() => (external.size ? setAddressesOpen(true) : externalRoute && p.onEdge(externalRoute))}
                >
                  <Icon name='cloud' size={28} />
                  <span className='clip'>
                    <strong>{external.size ? outsideCount : name(id)}</strong>
                    {external.size > 0 && (
                      <small className='link'>
                        {multiLabel || t('unfold')} <Icon name='chev' size={12} />
                      </small>
                    )}
                  </span>
                </button>
                {badge}
              </div>
            )
          return (
            <div key={id} className={cls + (inside ? ' has-inside' : '')} style={style} {...events(id)}>
              <button className='top' title={name(id)} onClick={() => p.onZone(id)}>
                <Icon name={/db/i.test(name(id)) ? 'db' : /web/i.test(name(id)) ? 'web' : 'layers'} size={18} />
                <strong className='clip'>{name(id)}</strong>
                <small>{p.known ? t('members', { n: p.vm.filter((g) => (g.zone || unassigned) === id).length }) : '—'}</small>
                <span className='end' />
                {step != null ? (
                  <small style={{ color: accent }}>{t('stage' + step)}</small>
                ) : !p.reach && issues.length ? (
                  <span className='flag'>
                    <Icon name='alert' size={12} />
                    {t('issues', { n: issues.length })}
                  </span>
                ) : !p.reach && observe(id) ? (
                  <span className='orange'>
                    <Icon name='eye' size={13} />
                    {b('observe')}
                  </span>
                ) : null}
              </button>
              {badge}
              <div className='vms'>
                {chips.map((g) => (
                  <button
                    key={g.key}
                    title={g.name}
                    onClick={() => p.onGuest(g)}
                    className={'chip ' + (highlight(g) && !p.reach ? 'spot' : '')}
                  >
                    <Icon name='vm' size={13} />
                    <span>{g.name}</span>
                  </button>
                ))}
                {guests.length > chipLimit && (
                  <button className='moreVM' onClick={() => p.onZone(id)}>
                    +{guests.length - chipLimit}
                  </button>
                )}
              </div>
            </div>
          )
        })}
      </div>
    )
  }
  function columns() {
    const w = 900,
      x = 218,
      right = w - x
    const ids = (side: boolean) => [...new Set(rows.map((r) => endId(r, side)))]
    const h = Math.max(275, rows.length * 27 + 43)
    const sourceOrder = new Map(ids(false).map((id, i) => [id, i]))
    const items = [...rows].sort((a, b) => sourceOrder.get(endId(a, false)) - sourceOrder.get(endId(b, false)))
    const nodes: React.ReactNode[] = [],
      labels: React.ReactNode[] = []
    const stacks = [false, true].map((rightSide) => {
      const map = new Map<string, number>(),
        keys = ids(rightSide),
        base = rightSide ? right : x,
        dir = rightSide ? 1 : -1
      const groups = new Map(keys.map((id) => [id, [] as Route[]] as const))
      for (const r of items) groups.get(endId(r, rightSide)).push(r)
      keys.forEach((id, i) => {
        const group = groups.get(id)
        const e = rightSide ? group[0].to : group[0].from
        const y = 35 + ((i + 0.5) * (h - 42)) / keys.length
        map.set(id, y)
        const text = endpoint(e)
        const bx = base + dir * 108
        nodes.push(
          <g
            key={String(rightSide) + id}
            className={'vmNode ' + emphasis(id)}
            {...events(id)}
            {...action(() => (e.guest ? p.onGuest(e.guest) : p.onEdge(group[0])))}
            aria-label={text}
          >
            <title>{text}</title>
            <rect
              x={bx - 97}
              y={y - 12}
              width={194}
              height={24}
              rx={6}
              fill='var(--paper)'
              stroke={observe(e.zone) ? 'var(--warn)' : 'var(--line)'}
              strokeDasharray={observe(e.zone) ? '5 4' : undefined}
            />
            <rect x={base - 4} y={y - 12} width={8} height={24} fill={'var(--zone' + (i % 8) + ')'} rx={2} />
            <text x={bx} y={y + 4} textAnchor='middle' fontWeight='700'>
              {shortened(text, 25)}
            </text>
            {!rightSide && group.some((g) => g.alerts.length > 0) && <circle cx={bx - 90} cy={y} r={4} fill='var(--risk)' />}
          </g>,
        )
      })
      return map
    })
    const lines = items.map((r, i) => {
      const y = stacks[0].get(endId(r, false)),
        z = stacks[1].get(endId(r, true))
      const mid = 35 + ((i + 0.5) * (h - 42)) / rows.length
      const d = 'M218 ' + y + ' C270 ' + y + ' 275 ' + mid + ' 355 ' + mid + ' H545 C630 ' + mid + ' 630 ' + z + ' 682 ' + z
      const text = [service(r), r.hits != null ? num(r.hits) + b('unitHits') : amount(r)].filter(Boolean).join(' · ')
      labels.push(routeLabel(r, i, label(450, mid, shortened(text, 29), ink(r), 226)))
      return route(r, d, Math.min(7, 2 + Math.log10(1 + (r.hits ?? (r.bytes || 0) / 1048576))), 574, mid)
    })
    return (
      <div className='net-canvas' style={{ minHeight: 0 }}>
        <svg viewBox={'0 0 ' + w + ' ' + h} preserveAspectRatio='none'>
          <g textAnchor='middle' fontWeight='700'>
            <text x={110} y={20}>
              {b('colFrom')}
            </text>
            <text x={450} y={20}>
              {t('serviceVolume')}
            </text>
            <text x={790} y={20}>
              {b('colTo')}
            </text>
          </g>
          {lines}
          {nodes}
          {labels}
        </svg>
      </div>
    )
  }
  return (
    <section className={'card net-flow ' + (paused ? 'still ' : '') + (wide ? 'wide' : '')}>
      <Cap icon='flow' title={t('flow')} extra={p.reach ? null : <FlowSearch search={search} />}>
        <div className='controls'>
          <Switch<View>
            label={t('view')}
            items={[
              [
                'zone',
                <>
                  <Icon name='grid' />
                  {t('zoneMap')}
                </>,
              ],
              ...(p.licensed
                ? [
                    [
                      'vm',
                      <>
                        <Icon name='vm' />
                        {t('vmMap')}
                      </>,
                    ] as [View, React.ReactNode],
                  ]
                : []),
              ...(p.licensed
                ? [
                    [
                      'volume',
                      <>
                        <Icon name='bars' />
                        {t('volume')}
                      </>,
                    ] as [View, React.ReactNode],
                  ]
                : []),
            ]}
            value={p.view}
            onChange={(v) => {
              setHover(undefined)
              setWide(false)
              p.change(v)
            }}
          />
          <span className='sep' />
          {!volume && (
            <button
              className='iconbtn'
              title={v(paused ? 'resume' : 'pause')}
              aria-label={v(paused ? 'resume' : 'pause')}
              aria-pressed={paused}
              onClick={() => setPaused(!paused)}
            >
              <Icon name={paused ? 'play' : 'pause'} size={18} />
            </button>
          )}
          <button
            className='iconbtn'
            aria-label={wide ? t('back') : t('expand')}
            title={wide ? t('back') : t('expand')}
            onClick={volume ? () => setWide(!wide) : p.expand}
          >
            <Icon name={wide ? 'close' : 'expand'} size={18} />
          </button>
        </div>
      </Cap>
      {services && (
        <Dialog
          open
          onClose={() => setServices(undefined)}
          fullWidth
          maxWidth='sm'
          aria-labelledby='zone-services'
          sx={{
            '& section + section': { mt: 3 },
            '& section strong': { display: 'block', px: 2, py: 1, bgcolor: 'action.hover', borderRadius: 1, fontSize: 13 },
            '& .MuiButton-root': { overflowWrap: 'anywhere' },
          }}
        >
          <DialogTitle id='zone-services'>
            {name(services[0].from.zone)}{' '}
            {services[0].from.zone === services[0].to.zone
              ? ' · ' + t('insideCount', { n: services.length })
              : (services.some((r) => r.from.zone !== services[0].from.zone) ? ' ↔ ' : ' → ') + name(services[0].to.zone)}
          </DialogTitle>
          <DialogContent dividers>
            {statuses.map((status) => {
              const list = services.filter((r) => r.status === status)
              if (!list.length) return null
              return (
                <section key={status}>
                  <strong>
                    {t(status)} · {num(list.length)}
                  </strong>
                  {list.map((r) => (
                    <Button
                      key={routeId(r)}
                      fullWidth
                      sx={{
                        display: 'grid',
                        gridTemplateColumns: 'minmax(0,1fr) auto',
                        textAlign: 'left',
                        textTransform: 'none',
                        gap: 2,
                        py: 1.5,
                        mb: 1,
                      }}
                      onClick={() => {
                        setServices(undefined)
                        p.onEdge(r)
                      }}
                    >
                      <span>
                        {name(r.from.zone)} → {name(r.to.zone)} · {serviceTitle(r.proto.toUpperCase(), r.port)}{' '}
                        {r.alerts.length > 0 && <b style={{ color: 'var(--mui-palette-error-main)' }}>{b('anomaly')}</b>}
                      </span>
                      <span>{amount(r)} ›</span>
                    </Button>
                  ))}
                </section>
              )
            })}
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setServices(undefined)}>{common('close')}</Button>
          </DialogActions>
        </Dialog>
      )}
      {addressesOpen && (
        <Dialog open onClose={() => setAddressesOpen(false)} fullWidth maxWidth='sm' aria-labelledby='external-title'>
          <DialogTitle id='external-title'>
            {[name(outside), outsideCount, multiLabel].filter(Boolean).join(' · ')}
          </DialogTitle>
          <DialogContent dividers>
            {[...external].map(([ip, paths]) => (
              <div key={ip}>
                <strong>{multicast.has(ip) ? t('multicast', { ip }) : ip}</strong>
                {paths.map((r) => (
                  <Button
                    key={routeId(r)}
                    sx={{ display: 'flex', textTransform: 'none', gap: 1, justifyContent: 'flex-start' }}
                    onClick={() => {
                      setAddressesOpen(false)
                      p.onEdge(r)
                    }}
                  >
                    {r.from.name} <Arrow /> {r.to.name} · {service(r)} · {t(r.status)}
                  </Button>
                ))}
              </div>
            ))}
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setAddressesOpen(false)}>{common('close')}</Button>
          </DialogActions>
        </Dialog>
      )}
      {detail && <TrafficDetails detail={detail} search={search} close={() => setDetail(undefined)} unknown={p.detectionError} />}
      {volume ? (
        <Volume
          search={search}
          legend={bandLegend}
          connection={p.connection}
          connections={p.connections}
          issue={p.selectedIssue}
          unknown={p.detectionError}
          initialOdd={p.anomalyOnly}
          onDetail={setDetail}
          clear={clear}
        />
      ) : (
        <>
          {p.reach ? (
            <div className='legend'>
              {stages.map((c, i) => (
                <span key={i}>
                  <i className='dot' style={{ color: c }} />
                  {t('stage' + i)}
                </span>
              ))}
              <span>┄ {t('possible')}</span>
              <span>━ {t('actual')}</span>
              <button className='link end' onClick={clear}>
                {t('allPaths')}
              </button>
            </div>
          ) : (
            <FlowLegend<MapKind>
              legend={mapLegend}
              empty={empty}
              count={
                vmMode ? (
                  <>
                    {t('vmLinks', { n: filtered.length })}
                    {' / ' + range('total', { n: filtered.length + omitted })}
                    {p.observationLimit && ' · ' + t('atLimit')}
                    {p.trafficLimits && ' · ' + p.trafficLimits}
                  </>
                ) : (
                  <span title={t('flowBasis')}>
                    {t('zoneLinks', { n: grouped.links.length })} · {p.observationsError ? '—' : v('flows', { count: grouped.flows })}
                    {!filtering && !p.observationsError && (
                      <span className='zone-totals'>
                        {' '}
                        · {t('policyCounts', p.graph.totals)}
                        {p.graph.unmapped > 0 && ' · ' + range('unmapped', { n: p.graph.unmapped })}
                        {!!p.graph.totals.unprotected && ' · ' + t('would') + ' ' + num(p.graph.totals.unprotected)}
                      </span>
                    )}
                    {!!p.observationLimit && ' · ' + t('atLimit')}
                    {p.trafficLimits && ' · ' + p.trafficLimits}
                  </span>
                )
              }
              clear={clear}
              items={[
                ['anomaly', <i className='dot' style={{ color: 'var(--risk)' }} />, b('anomaly')],
                ...statuses.map((s): [Status, React.ReactNode, string] => [
                  s,
                  <svg aria-hidden viewBox='0 0 24 16' width={24} height={16}>
                    <path d='M0 8H24' stroke={colors[s]} strokeWidth={2.4} strokeDasharray={dash(s)} />
                    {s === 'blocked' && stop(16, 8, colors[s])}
                  </svg>,
                  t(s),
                ]),
                ['observe', <i className='box' />, b('observe')],
                ['addresses', <Icon name='cloud' />, legendText('addresses')],
              ]}
            />
          )}
          {filtering && (
            <SearchStatus
              search={search}
              samples={vmMode}
              matches={vmMode ? matchingPairs.length : grouped.links.length + grouped.internal.size}
              pairs={matchingPairs}
              onDetail={setDetail}
              openRoute={() => p.onEdge(rows[0])}
            />
          )}
          {vmMode && !p.reach && (
            <div className='vtools between wrap'>
              <Switch
                small
                label={v('top')}
                value={limit}
                onChange={setLimit}
                items={['10', '20', 'all'].map((k) => [k, k === 'all' ? v('all') : v('top') + ' ' + k])}
              />
              <small>sFlow · {t('hour')}</small>
              {pages > 1 && (
                <div className='row vm-pages'>
                  <button className='link' disabled={!current} onClick={() => setPage(current - 1)}>
                    {t('prev')}
                  </button>
                  <span aria-live='polite'>
                    {current + 1} / {pages}
                  </span>
                  <button className='link' disabled={current + 1 === pages} onClick={() => setPage(current + 1)}>
                    {t('next')}
                  </button>
                </div>
              )}
              <label className={allVm.some((r) => r.alerts.length) ? 'red' : ''}>
                <input type='checkbox' checked={odd} onChange={(e) => setOdd(e.target.checked)} />
                {v('only')}
              </label>
            </div>
          )}
          <div ref={sceneRef} id={uid} className={'net-scene ' + (vmMode ? '' : 'zone')}>
            {empty ? (
              <HiddenFlows all={allHidden} reset={mapLegend.reset} />
            ) : filtering && !search.routes.length ? (
              <div className='empty'>{search.loading ? '…' : search.failed ? read('traffic') : t('notFound')}</div>
            ) : vmMode ? (
              rows.length ? (
                columns()
              ) : (
                <div className='empty'>
                  {search.failed ? read('traffic') : search.loading ? '…' : odd ? v('noPaths') : v('noRecords')}
                </div>
              )
            ) : (
              zoneMap()
            )}
          </div>
        </>
      )}
    </section>
  )
}
