import { useId, useMemo, useState, type CSSProperties } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import type { MicrosegZone } from '@/lib/microseg/types'
import { Icon, Switch, Cap } from './Elements'
import {
  combine,
  major,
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
  blocked: 'var(--denied)',
  would: 'var(--warn)',
  unprotected: 'var(--risk)',
  sample: 'var(--block)',
}
const stages = ['var(--red)', 'var(--orange)', 'var(--purple)', 'var(--blue)']
const dash = (status: Status) => (status === 'unprotected' || status === 'would' ? '6 5' : undefined)
export const briefBytes = (value: number) => {
  const u = Math.min(4, Math.floor(Math.log2(Math.max(1, value)) / 10))
  return +(value / 1024 ** u).toFixed(1) + ' ' + ['B', 'KiB', 'MiB', 'GiB', 'TiB'][u]
}
type Props = {
  connection: string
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
    <g transform={'translate(' + x + ' ' + y + ')'} pointerEvents='none'>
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
    b = useTranslations('networkBoard'),
    v = useTranslations('networkView')
  const locale = useLocale(),
    num = (n: number) => n.toLocaleString(locale)
  const [paused, setPaused] = useState(false),
    [hover, setHover] = useState<string>(),
    [limit, setLimit] = useState('10')
  const [odd, setOdd] = useState(p.anomalyOnly),
    [measure, setMeasure] = useState('bytes')
  const uid = useId().replaceAll(':', '')
  const zones = new Map(p.zones.map((z) => [z.id, z]))
  const name = (id: string) => zones.get(id)?.name || (id === other ? b('other') : id === unassigned ? t('unassigned') : t('outside'))
  const observe = (id: string) => zones.get(id)?.state === 'observe'
  const amount = (r: Route) =>
    [r.hits != null ? num(r.hits) + b('unitHits') : '', r.bytes != null ? briefBytes(r.bytes) : ''].filter(Boolean).join(' · ')
  const lit = (r: Route) =>
    !!(p.selected && r.alerts.includes(p.selected)) || (!!p.focusVM && (r.from.vmid === p.focusVM || r.to.vmid === p.focusVM))
  const vmMode = p.view === 'vm',
    volume = p.view === 'volume'
  const metric = measure === 'bytes' && p.graph.samples.length ? 'bytes' : 'hits'
  const allVm = useMemo(
    () =>
      p.graph.vm
        .filter((r) => !odd || r.alerts.length)
        .sort((a, b) => (b.bytes || 0) - (a.bytes || 0) || (b.hits || 0) - (a.hits || 0)),
    [p.graph, odd],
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
    if (volume) return major(metric === 'bytes' ? combine(p.graph.samples, true) : p.graph.logs, metric, p.selected)
    if (vmMode) {
      const first = allVm.find(lit)
      return first && !topVm.includes(first) ? [first, ...topVm.slice(1)] : topVm
    }
    const seen = new Set<string>()
    return [...p.graph.zones]
      .sort(
        (a, b) =>
          Number(lit(b)) - Number(lit(a)) ||
          Number(!!b.alerts.length) - Number(!!a.alerts.length) ||
          (b.hits || 0) - (a.hits || 0) ||
          (b.bytes || 0) - (a.bytes || 0),
      )
      .filter((r) => {
        const key = [r.from.zone, r.to.zone].sort().join('|')
        if (seen.has(key) || r.from.zone === r.to.zone) return false
        seen.add(key)
        return true
      })
      .slice(0, 12)
  }
  const rows = routes()
  const layoutEdges = useMemo(() => {
    const seen = new Set<string>()
    return p.graph.zones
      .filter((r) => {
        const key = [r.from.zone, r.to.zone].sort().join('|')
        if (r.from.zone === r.to.zone || seen.has(key)) return false
        seen.add(key)
        return true
      })
      .slice(0, 12)
  }, [p.graph])
  const marked = rows.some(lit)
  const endId = (r: Route, right: boolean) => {
    const e = right ? r.to : r.from
    return vmMode && !p.reach ? e.key : e.zone
  }
  const active = (r: Route) => (hover ? endId(r, false) === hover || endId(r, true) === hover || routeId(r) === hover : lit(r))
  const state = (r: Route) => (p.reach ? '' : hover || marked ? (active(r) ? 'spot' : 'fade') : '')
  const targets = new Set(rows.filter(active).flatMap((r) => [endId(r, false), endId(r, true)]))
  const emphasis = (id: string) => (hover || marked ? (targets.has(id) ? 'spot' : 'subdued') : '')
  const events = (id: string) => ({
    onMouseEnter: () => setHover(id),
    onMouseLeave: () => setHover(undefined),
    onFocus: () => setHover(id),
    onBlur: () => setHover(undefined),
  })
  const ink = (r: Route) => (p.reach ? stages[level.get(r.to.zone) ?? 1] : colors[r.status])
  const route = (r: Route, d: string, width: number, x: number, y: number, arrow?: number, ribbon = false) => {
    const c = ink(r),
      blocked = !p.reach && r.status === 'blocked'
    const title = [
      vmMode ? r.from.name : name(r.from.zone),
      vmMode ? r.to.name : name(r.to.zone),
      service(r),
      amount(r),
      p.reach ? t(r.bytes != null ? 'actual' : 'possible') : t(r.status),
    ]
      .filter(Boolean)
      .join(' · ')
    return (
      <g key={routeId(r)} className={'route ' + state(r)} {...events(routeId(r))} {...action(() => p.onEdge(r))} aria-label={title}>
        <title>{title}</title>
        <path d={d} fill='none' stroke='transparent' strokeWidth={15} />
        {ribbon && <path className='ribbon' d={d} stroke={c} strokeWidth={width} opacity='.42' fill='none' />}
        <path
          className={ribbon ? 'path spine' : 'path'}
          d={d}
          stroke={c}
          opacity='.88'
          strokeDasharray={p.reach ? (r.bytes != null ? undefined : '6 5') : dash(r.status)}
          strokeWidth={ribbon ? 1.8 : width}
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
            strokeWidth={ribbon ? 3 : width + 1.5}
            strokeDasharray='2 98'
          />
        )}
        {blocked ? (
          stop(x, y, c)
        ) : arrow != null ? (
          <path d='M-4-5 6 0-4 5Z' transform={'translate(' + x + ' ' + y + ') rotate(' + arrow + ')'} fill={c} />
        ) : null}
      </g>
    )
  }
  const highlight = (g: Guest) =>
    g.connectionId === p.connection &&
    (p.focusVM === g.vmid || rows.some((r) => lit(r) && (r.from.guest?.key === g.key || r.to.guest?.key === g.key)))
  function zoneMap() {
    const ids = [
      ...new Set([
        ...p.zones.map((z) => z.id),
        ...layoutEdges.flatMap((r) => [r.from.zone, r.to.zone]),
        ...rows.flatMap((r) => [r.from.zone, r.to.zone]),
        ...(p.reach ? [origin] : []),
      ]),
    ]
    const cols = Math.min(ids.length, 3),
      count = Math.ceil(ids.length / cols)
    const order = ids.length <= 16 ? gridOrder(ids, layoutEdges, cols) : ids
    const w = 3 * 310,
      h = Math.max(1, count) * 142
    const at = new Map(
      order.map((id, i) => [id, { x: (i % cols) * 310 + 155 + (3 - cols) * 155, y: Math.floor(i / cols) * 142 + 71 }]),
    )
    const labels: React.ReactNode[] = []
    const lines = rows.map((r, i) => {
      const a = at.get(r.from.zone),
        b = at.get(r.to.zone)
      if (!a || !b || a === b) return null
      const dx = Math.sign(b.x - a.x),
        dy = Math.sign(b.y - a.y)
      const directX = a.y === b.y && Math.abs(a.x - b.x) === 310
      const directY = a.x === b.x && Math.abs(a.y - b.y) === 142
      let x = b.x - dx * 121,
        y = b.y,
        d = '',
        angle = dx > 0 ? 0 : 180
      if (directX) d = 'M' + (a.x + dx * 113) + ' ' + a.y + 'H' + x
      else if (directY) {
        x = b.x
        y = b.y - dy * 53
        angle = dy * 90
        d = 'M' + a.x + ' ' + (a.y + dy * 45) + 'V' + y
      } else {
        const side = dx || 1,
          lane = ((i % 5) - 2) * 4
        const midX = a.x + side * 145 + lane,
          midY = b.y - (dy || 1) * 65 + lane
        x = b.x + lane * 3
        y = b.y - (dy || 1) * 53
        angle = (dy || 1) * 90
        d = 'M' + (a.x + side * 113) + ' ' + (a.y + lane * 3) + 'H' + midX + 'V' + midY + 'H' + x + 'V' + y
      }
      if (directX || directY)
        labels.push(
          <g key={i} className={'routeLabel ' + state(r)}>
            {label((a.x + b.x) / 2 + (directY ? 36 : 0), (a.y + b.y) / 2, shortened(r.port || r.proto, 6), ink(r), 50)}
          </g>,
        )
      return route(r, d, Math.min(5, 2 + Math.log10(1 + (r.hits ?? (r.bytes || 0) / 1048576))), x, y, angle)
    })
    return (
      <div className='net-canvas' style={{ minHeight: h * 0.82, maxHeight: count * 185, marginBlock: 'auto' }}>
        <svg viewBox={'0 0 ' + w + ' ' + h} preserveAspectRatio='none'>
          {lines}
          {labels}
        </svg>
        {order.map((id, i) => {
          const { x, y } = at.get(id)
          const guests = p.vm.filter((g) => (g.zone || unassigned) === id)
          const issues = p.issueVMs.filter(
            (vmid) => vmid != null && guests.some((g) => g.connectionId === p.connection && g.vmid === vmid),
          )
          const chips = guests.sort((a, b) => Number(highlight(b)) - Number(highlight(a))).slice(0, 2)
          const step = level.get(id),
            accent = step != null ? stages[step] : 'var(--zone' + (i % 8) + ')'
          const external = id === outside
          const externalRoute =
            rows.find((r) => lit(r) && (r.from.zone === id || r.to.zone === id)) ||
            rows.find((r) => r.from.zone === id || r.to.zone === id)
          const style = {
            left: (100 * (x - 113)) / w + '%',
            top: (100 * (y - 45)) / h + '%',
            width: 22600 / w + '%',
            height: 9000 / h + '%',
            '--accent': accent,
            ...(step != null ? { border: '2px solid ' + accent } : {}),
          } as CSSProperties
          const cls = 'area ' + (p.reach ? (step == null ? 'fade' : '') : (observe(id) ? 'observe ' : '') + emphasis(id))
          if (external)
            return (
              <button
                key={id}
                className={cls + ' outside'}
                style={style}
                {...events(id)}
                onClick={() => externalRoute && p.onEdge(externalRoute)}
              >
                <Icon name='cloud' size={28} />
                <span>
                  <strong>{name(id)}</strong>
                  <br />
                  <small>{externalRoute?.from.zone === id ? externalRoute.from.ip : externalRoute?.to.ip}</small>
                </span>
              </button>
            )
          return (
            <div key={id} className={cls} style={style} {...events(id)}>
              <button className='top' title={name(id)} onClick={() => p.onZone(id)}>
                <Icon name={/db/i.test(name(id)) ? 'db' : /web/i.test(name(id)) ? 'web' : 'layers'} size={18} />
                <strong className='clip'>{name(id)}</strong>
                <small>{p.known ? t('members', { n: guests.length }) : '—'}</small>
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
                {guests.length > 2 && <button onClick={() => p.onZone(id)}>+{guests.length - 2}</button>}
              </div>
            </div>
          )
        })}
      </div>
    )
  }
  function columns() {
    const w = 900,
      x = 161,
      right = w - x
    const by = (r: Route) => (volume ? r[metric] || 0 : 1)
    const total = rows.reduce((s, r) => s + by(r), 0)
    const ids = (side: boolean) => [...new Set(rows.map((r) => endId(r, side)))]
    const count = Math.max(ids(true).length, ids(false).length)
    const h = Math.max(375, volume ? count * 42 + 40 : rows.length * 33 + 43)
    const scale = (h - 48 - count * 31) / Math.max(1, total)
    const value = (n: number) => (metric === 'hits' ? num(n) + b('unitHits') : briefBytes(n))
    const sourceOrder = new Map(ids(false).map((id, i) => [id, i]))
    const items = [...rows].sort((a, b) => sourceOrder.get(endId(a, false)) - sourceOrder.get(endId(b, false)))
    const nodes: React.ReactNode[] = [],
      labels: React.ReactNode[] = []
    const labelRows = [-100, -100]
    const stacks = [false, true].map((rightSide) => {
      const map = new Map<string, number>(),
        keys = ids(rightSide),
        base = rightSide ? right : x,
        dir = rightSide ? 1 : -1
      let top = 31
      const gap = (h - 48 - scale * total) / keys.length
      const groups = new Map(keys.map((id) => [id, [] as Route[]] as const))
      for (const r of items) groups.get(endId(r, rightSide)).push(r)
      keys.forEach((id, i) => {
        const group = groups.get(id)
        const n = group.reduce((s, r) => s + by(r), 0)
        const e = rightSide ? group[0].to : group[0].from
        const y = volume ? top + gap / 2 + (n * scale) / 2 : 35 + ((i + 0.5) * (h - 42)) / keys.length
        map.set(id, volume ? top + gap / 2 : y)
        top += n * scale + gap
        const text = volume ? name(id) : e.name
        const bx = base + dir * 79
        nodes.push(
          <g
            key={String(rightSide) + id}
            className={(volume ? 'volumeNode ' : 'vmNode ') + emphasis(id)}
            {...events(id)}
            {...action(() => (volume && zones.has(id) ? p.onZone(id) : !volume && e.guest ? p.onGuest(e.guest) : p.onEdge(group[0])))}
            aria-label={text}
          >
            <title>{text}</title>
            <rect
              x={bx - 67}
              y={y - (volume ? 16 : 12)}
              width={134}
              height={volume ? 32 : 24}
              rx={6}
              fill='var(--paper)'
              stroke={observe(e.zone) ? 'var(--warn)' : volume ? 'transparent' : 'var(--line)'}
              strokeDasharray={observe(e.zone) ? '5 4' : undefined}
            />
            <rect
              x={base - 4}
              y={y - (volume ? (n * scale) / 2 : 12)}
              width={8}
              height={volume ? Math.max(1, n * scale) : 24}
              fill={'var(--zone' + (i % 8) + ')'}
              rx={2}
            />
            <text x={bx} y={y + (volume ? -2 : 4)} textAnchor='middle' fontWeight='700'>
              {shortened(text)}
            </text>
            {volume && (
              <text x={bx} y={y + 12} textAnchor='middle' style={{ fill: 'var(--muted)' }}>
                {value(n)}
              </text>
            )}
            {!volume && !rightSide && group.some((g) => g.alerts.length > 0) && (
              <circle cx={bx - 58} cy={y} r={4} fill='var(--risk)' />
            )}
          </g>,
        )
      })
      return map
    })
    const lines = items.map((r, i) => {
      const size = by(r) * scale,
        a = endId(r, false),
        destination = endId(r, true)
      const y = stacks[0].get(a) + (volume ? size / 2 : 0),
        z = stacks[1].get(destination) + (volume ? size / 2 : 0)
      const mid = volume ? y : 35 + ((i + 0.5) * (h - 42)) / rows.length
      if (volume) {
        stacks[0].set(a, y + size / 2)
        stacks[1].set(destination, z + size / 2)
      }
      const d = volume
        ? 'M161 ' + y + ' H320 C490 ' + y + ' 520 ' + z + ' 739 ' + z
        : 'M161 ' + y + ' C270 ' + y + ' 275 ' + mid + ' 355 ' + mid + ' H545 C630 ' + mid + ' 630 ' + z + ' 739 ' + z
      const text = volume
        ? a === other
          ? t('rest')
          : r.port || r.proto
        : service(r) + ' · ' + (r.hits != null ? num(r.hits) + b('unitHits') : amount(r))
      const lane = labelRows.findIndex((last) => mid - last >= 23)
      if (!volume || (lane >= 0 && (a !== other || i === 0 || items[i - 1].from.key !== other))) {
        if (volume) labelRows[lane] = mid
        labels.push(
          <g key={i} className={'routeLabel ' + state(r)}>
            {label(volume ? 203 + lane * 64 : 450, mid, shortened(text, volume ? 7 : 29), ink(r), volume ? 58 : 226)}
          </g>,
        )
      }
      return route(
        r,
        d,
        volume ? Math.max(1, size) : Math.min(7, 2 + Math.log10(1 + (r.hits ?? (r.bytes || 0) / 1048576))),
        volume ? 316 : 574,
        mid,
        undefined,
        volume,
      )
    })
    return (
      <div className='net-canvas' style={{ minHeight: h }}>
        <svg viewBox={'0 0 ' + w + ' ' + h} preserveAspectRatio='none'>
          <g textAnchor='middle' fontWeight='700'>
            <text x={82} y={20}>
              {b('colFrom')}
            </text>
            <text x={450} y={20}>
              {volume ? value(total) : t('serviceVolume')}
            </text>
            <text x={818} y={20}>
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
  const statuses = (Object.keys(colors) as Status[]).filter((k) => k !== 'sample' || rows.some((r) => r.status === 'sample'))
  return (
    <section className={'card net-flow ' + (paused ? 'still' : '')}>
      <Cap
        icon='flow'
        title={t('flow')}
        extra={
          <span className='caption clip'>
            {t('caption', {
              zones: p.zones.length,
              vm: p.known ? String(p.vm.length) : '—',
              paths: rows.filter((r) => r.from.key !== other).length,
            })}
          </span>
        }
      >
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
              [
                'volume',
                <>
                  <Icon name='bars' />
                  {t('volume')}
                </>,
              ],
            ]}
            value={p.view}
            onChange={p.change}
          />
          <span className='sep' />
          <button
            className='iconbtn'
            title={v(paused ? 'resume' : 'pause')}
            aria-label={v(paused ? 'resume' : 'pause')}
            aria-pressed={paused}
            onClick={() => setPaused(!paused)}
          >
            <Icon name={paused ? 'play' : 'pause'} size={18} />
          </button>
          <button className='iconbtn' aria-label={t('expand')} title={t('expand')} onClick={p.expand}>
            <Icon name='expand' size={18} />
          </button>
        </div>
      </Cap>
      {vmMode && !p.reach && (
        <div className='vtools between'>
          <Switch
            small
            label={v('top')}
            value={limit}
            onChange={setLimit}
            items={['10', '20', 'all'].map((k) => [k, k === 'all' ? v('all') : v('top') + ' ' + k])}
          />
          <label>
            <input type='checkbox' checked={odd} onChange={(e) => setOdd(e.target.checked)} />
            {v('only')}
          </label>
        </div>
      )}
      {volume && (
        <div className='volumeInfo between'>
          <span>{t('main')}</span>
          {p.graph.samples.length > 0 && (
            <Switch
              small
              label={t('volume')}
              value={metric}
              onChange={setMeasure}
              items={[
                ['bytes', 'sFlow'],
                ['hits', b('colHits')],
              ]}
            />
          )}
        </div>
      )}
      <div id={uid} className={'net-scene ' + (!vmMode && !volume ? 'zone' : '')}>
        {vmMode || volume ? rows.length ? columns() : <div className='empty'>{odd ? v('noPaths') : v('noRecords')}</div> : zoneMap()}
      </div>
      <div className='legend'>
        {p.reach ? (
          <>
            {stages.map((c, i) => (
              <span key={i}>
                <i className='dot' style={{ color: c }} />
                {t('stage' + i)}
              </span>
            ))}
            <span>┄ {t('possible')}</span>
            <span>━ {t('actual')}</span>
          </>
        ) : (
          <>
            {statuses.map((s) => (
              <span key={s}>
                <svg width={25} height={16}>
                  <path d='M0 8H24' stroke={colors[s]} strokeWidth={2.4} strokeDasharray={dash(s)} />
                  {s === 'blocked' && stop(17, 8, colors[s])}
                </svg>
                {t(s)}
              </span>
            ))}
            <span>
              <i className='box' />
              {b('observe')}
            </span>
          </>
        )}
        <button className='link end' onClick={p.clear}>
          {t('allPaths')}
        </button>
      </div>
    </section>
  )
}
