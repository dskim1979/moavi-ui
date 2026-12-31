import { useMemo, useState } from 'react'
import { sankey, sankeyLinkHorizontal, type SankeyLink, type SankeyNode } from 'd3-sankey'
import { useTranslations } from 'next-intl'
import {
  useGroupBy,
  useTrafficLens,
  type GroupBy,
  type LensConnection,
} from '@/app/(dashboard)/automation/network/components/flows/useTrafficLens'
import { useBoxSize } from '@/app/(dashboard)/automation/network/components/microseg/useBoxSize'
import { formatBytes } from '@/utils/format'
import { Switch } from './Elements'
import { sankeyFlows, type TrafficFlow } from './sankeyFlows'
import { SearchStatus, type Search, type TrafficDetail } from './FlowSearch'
import { FlowLegend, HiddenFlows, type Legend } from './FlowLegend'
import type { Anomaly } from '../traffic/anomalyModel'

const columns = ['srcIP', 'service', 'dstIP'] as const
type Column = (typeof columns)[number]
type Bar = { key: string; col: Column; label: string; paths: TrafficFlow[]; yLabel: number }
type Band = { flow: TrafficFlow }
const amount = (n: number) => formatBytes(n, 1)
const sum = (flows: TrafficFlow[]) => flows.reduce((s, r) => s + r.bytes, 0)
const pathOf = sankeyLinkHorizontal<Bar, Band>()
const serviceColor = (i: number) =>
  ['var(--block)', 'var(--allow)', 'var(--zone2)', 'var(--zone4)', 'var(--zone7)', 'var(--zone5)'][i] || 'var(--faint)'

// 칸에 들어가지 않는 이름만 기타로 묶는다. 띠와 상세에는 원래 경로가 남는다.
export function volumeLayout(flows: TrafficFlow[], width: number, height: number, name: (key: string) => string, other: string) {
  if (!flows.length || width < 100 || height < 65) return null
  const margin = Math.min(170, Math.floor(width * 0.195))
  const maxLabels = Math.max(1, Math.floor((height - 38) / 28))
  const nodes: Bar[] = [],
    links: SankeyLink<Bar, Band>[] = []
  const lookup = columns.map((col) => {
    const weights = new Map<string, number>()
    for (const f of flows) weights.set(f[col], (weights.get(f[col]) || 0) + f.bytes)
    // 소량의 이상 경로도 어느 VM·서비스를 거치는지 이름을 우선 남긴다.
    const flagged = new Set(flows.filter((r) => r.anomaly).map((r) => r[col]))
    const order = [...weights.keys()].sort(
      (a, b) => Number(flagged.has(b)) - Number(flagged.has(a)) || weights.get(b) - weights.get(a),
    )
    const keep = new Set(order.length > maxLabels ? order.slice(0, maxLabels - 1) : order)
    const byKey = new Map<string, number>()
    return (flow: TrafficFlow) => {
      const key = keep.has(flow[col]) ? flow[col] : '@rest'
      if (!byKey.has(key)) {
        byKey.set(key, nodes.length)
        nodes.push({ key, col, label: key === '@rest' ? other : col === 'service' ? key : name(key), paths: [], yLabel: 0 })
      }
      const i = byKey.get(key)
      nodes[i].paths.push(flow)
      return i
    }
  })
  for (const flow of flows) {
    const [src, svc, dst] = lookup.map((get) => get(flow))
    links.push({ source: src, target: svc, value: flow.bytes, flow }, { source: svc, target: dst, value: flow.bytes, flow })
  }
  const generator = sankey<Bar, Band>()
    .nodeWidth(13)
    .nodePadding(8)
    .nodeSort(null)
    .linkSort(null)
    .extent([
      [margin, 30],
      [width - margin, height - 8],
    ])
  const layout = generator({ nodes, links })
  // 세 열 모두 같은 바이트 축을 쓴다. 작은 막대도 이름 한 줄의 공간은 차지하도록
  // 축을 맞춘 다음, 각 열의 남는 높이를 균등하게 나누고 d3에 양끝을 다시 연결한다.
  const room = height - 38
  const groups = columns.map((col) => {
    const bars = layout.nodes.filter((n) => n.col === col)
    const minimum = col === 'service' ? 22 : bars.length * 40 <= room ? 30 : 17
    return { bars, minimum }
  })
  let low = 0,
    high = room / sum(flows)
  for (let i = 0; i < 20; i++) {
    const scale = (low + high) / 2
    const fits = groups.every(
      ({ bars, minimum }) =>
        bars.reduce((h, n) => h + Math.max(n.value * scale, minimum), 0) + Math.max(0, bars.length - 1) * 5 <= room,
    )
    if (fits) low = scale
    else high = scale
  }
  for (const { bars, minimum } of groups) {
    const free = room - bars.reduce((h, n) => h + Math.max(n.value * low, minimum), 0)
    const gap = free / Math.max(1, bars.length - 1)
    let y = 30 + (bars.length === 1 ? free / 2 : 0)
    for (const bar of bars) {
      const height = bar.value * low,
        slot = Math.max(height, minimum)
      bar.yLabel = y + slot / 2
      bar.y0 = bar.yLabel - height / 2
      bar.y1 = bar.yLabel + height / 2
      y += slot + gap
    }
  }
  for (const link of layout.links) link.width = link.value * low
  generator.update(layout)
  return { ...layout, margin }
}

const bandColors = { eastWest: 'var(--block)', outsideFlow: 'var(--zone1)', anomaly: 'var(--denied)' }
export type BandKind = keyof typeof bandColors
const bandKinds = Object.keys(bandColors) as BandKind[]
type Props = {
  legend: Legend<BandKind>
  search: Search
  connection: string
  connections: LensConnection[]
  issue?: Anomaly
  unknown: boolean
  initialOdd: boolean
  onDetail: (d: TrafficDetail) => void
  clear: () => void
}

export function Volume({ legend, search, connection, connections, issue, unknown, initialOdd, onDetail, clear }: Props) {
  const b = useTranslations('networkBoard'),
    t = useTranslations('networkOne'),
    v = useTranslations('networkView'),
    f = useTranslations('networkFlows'),
    read = useTranslations('networkRead')
  const [ref, box] = useBoxSize<HTMLDivElement>(0)
  const [limit, setLimit] = useState('20'),
    [only, setOnly] = useState(initialOdd)
  const [group, changeGroup] = useGroupBy()
  const lensRead = useTrafficLens(connection, connections)
  const lens = group === 'zone' ? lensRead.lens : null
  const grouping: GroupBy = group === 'zone' && !lens ? 'vm' : group
  const [hover, setHover] = useState<TrafficFlow[]>()
  const width = box?.width || 800,
    height = box?.height || 290
  const name = (key: string) => (lens ? lens.labelOf(key) : search.nodeName(key))
  const { sortedFlows, matched, omitted } = useMemo(
    () =>
      sankeyFlows(
        search.pairs.filter((p) => p.bytes > 0),
        lens,
        search.keys,
        only,
        limit === 'all' ? Infinity : Number(limit),
        search.q ? search.pairMatches : undefined,
        search.highlight ? 'highlight' : 'filter',
        new Set(issue?.pairKeys),
        grouping === 'vm' ? search.vmKey : undefined,
      ),
    [search.pairs, grouping, lens, search.keys, only, limit, search.q, search.picked, search.index, search.highlight, issue],
  )
  // 영역 기준으로 묶인 띠도 색과 범례가 같은 단위로 동작한다.
  const internal = (r: TrafficFlow) =>
    r.members.every((p) => (p.src_vmid || search.index.get(p.src_ip)?.vmid) && (p.dst_vmid || search.index.get(p.dst_ip)?.vmid))
  const kind = (r: TrafficFlow): BandKind => (r.anomaly ? 'anomaly' : internal(r) ? 'eastWest' : 'outsideFlow')
  const flows = useMemo(() => sortedFlows.filter((r) => !legend.hidden.has(kind(r))), [sortedFlows, legend.hidden, search.index])
  const more = omitted.filter((r) => !legend.hidden.has(kind(r))).length
  const allHidden = legend.hidden.size === bandKinds.length
  const empty = !flows.length && (sortedFlows.length > 0 || allHidden)
  const matching = matched.filter((r) => !legend.hidden.has(kind(r))).flatMap((r) => r.members.filter(search.pairMatches))
  const diagram = useMemo(
    () => volumeLayout(flows, width, height, name, t('rest')),
    [flows, width, height, lens, grouping, search.index, t],
  )
  const total = sum(flows),
    busiest = flows[0]
  const percent = (n: number) => Math.round((n * 100) / total) + '%'
  const bySvc = new Map<string, number>()
  for (const flow of flows) bySvc.set(flow.service, (bySvc.get(flow.service) || 0) + flow.bytes)
  const services = [...bySvc.entries()].sort((a, b) => b[1] - a[1])
  const mix = services.map(([svc, n]) => svc + ' ' + percent(n)).join(' · ')
  const primary = services
    .slice(0, 2)
    .map(([svc, n]) => svc + ' ' + percent(n))
    .join(' · ')
  const summary = busiest && [name(busiest.srcIP), busiest.service, name(busiest.dstIP)].join(' → ')
  const selected = flows.some((r) => r.selected)
  const hovering = hover?.some((r) => flows.includes(r))
  const active = (r: TrafficFlow) =>
    hovering ? hover.includes(r) : selected ? r.selected : search.highlight && !!search.q ? r.matched : true
  const anomalous = flows.filter((r) => r.anomaly).length
  const title = (r: TrafficFlow) => [name(r.srcIP), r.service, name(r.dstIP)].join(' → ') + ' · ' + amount(r.bytes)
  const focus = (list: TrafficFlow[], open: () => void) => ({
    role: 'button',
    tabIndex: 0,
    onClick: open,
    onMouseEnter: () => setHover(list),
    onMouseLeave: (e: React.MouseEvent) => {
      if (document.activeElement !== e.currentTarget) setHover(undefined)
    },
    onFocus: () => setHover(list),
    onBlur: () => setHover(undefined),
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault()
        open()
      }
    },
  })
  const openFlow = (r: TrafficFlow) => onDetail({ title: title(r), pairs: r.members, total })
  const openBar = (n: SankeyNode<Bar, Band>) => {
    const members = n.paths.flatMap((r) => r.members)
    const endpoints = new Set(members.map((p) => (n.col === 'srcIP' ? p.src_ip : p.dst_ip)))
    onDetail({ title: n.label, pairs: members, total, endpoint: n.col === 'service' ? undefined : (ip) => endpoints.has(ip) })
  }
  const error = search.failed ? read('traffic') : only && unknown ? t('detectionUnknown') : ''
  const waiting = search.loading && !flows.length
  const noData = error || (waiting ? '…' : search.q && !search.matched.length ? t('notFound') : only ? v('noPaths') : v('noRecords'))
  const heads = [f('source'), f('application'), f('destination')]
  return (
    <>
      <FlowLegend<BandKind>
        legend={legend}
        prefix={t('hour') + ' · ' + t('byBytes')}
        items={bandKinds.map((key) => [
          key,
          <i className='dot' style={{ color: bandColors[key] }} />,
          key === 'anomaly' ? b('anomaly') : t(key),
        ])}
        empty={empty && !error}
        count={
          <>
            {t('flowLinks', { n: flows.length })}
            {!!more && ' · ' + t('omitted', { n: more })}
            {search.limited && !search.q && ' · ' + t('atLimit')}
          </>
        }
        clear={() => {
          setOnly(false)
          clear()
        }}
      />
      <SearchStatus search={search} matches={matching.length} pairs={matching} onDetail={onDetail} />
      <div className='vtools between wrap'>
        <div className='row'>
          <small>{f('groupBy')}</small>
          <Switch<GroupBy>
            small
            label={f('groupBy')}
            value={grouping}
            onChange={changeGroup}
            items={[
              ['vm', f('groupByVm')],
              ['ip', f('groupByIp')],
              ...(lensRead.lens ? [['zone', f('groupByZone')] as [GroupBy, string]] : []),
            ]}
          />
        </div>
        <div className='row'>
          <button
            className={'tag ' + (anomalous && !unknown ? (only ? 'solid' : 'red') : only ? 'blue' : '')}
            aria-pressed={only}
            data-testid='sankey-anomaly-only'
            onClick={() => setOnly(!only)}
          >
            {only ? '✓ ' : ''}
            {v('only')}
          </button>
          <Switch
            small
            label={v('top')}
            value={limit}
            onChange={setLimit}
            items={['10', '20', 'all'].map((n) => [n, n === 'all' ? v('all') : v('top') + ' ' + n])}
          />
        </div>
      </div>
      {!!busiest && !error && (
        <div className='traffic-summary' data-testid='sankey-summary'>
          <button onClick={() => openFlow(busiest)} title={summary}>
            <span className='between'>
              <small>{v('busiest')}</small>
              <b className='blue'>
                {amount(busiest.bytes)} · {percent(busiest.bytes)}
              </b>
            </span>
            <strong className='clip'>{summary}</strong>
          </button>
          <button title={mix} onClick={() => onDetail({ title: v('services'), pairs: flows.flatMap((r) => r.members), total })}>
            <div className='between'>
              <small>{v('services')}</small>
              <small className='clip'>
                {primary}
                {services.length > 2 ? ' +' + (services.length - 2) : ''}
              </small>
            </div>
            <div className='traffic-mix'>
              {services.map(([svc, n], i) => (
                <i key={svc} style={{ flex: n, background: serviceColor(i) }} />
              ))}
            </div>
          </button>
          <span className={'tag ' + (anomalous ? 'red' : '')}>{unknown ? t('detectionUnknown') : v('odd', { count: anomalous })}</span>
        </div>
      )}
      <div className='traffic-chart' ref={ref}>
        {empty && !error ? (
          <HiddenFlows all={allHidden} reset={legend.reset} />
        ) : diagram && !error ? (
          <>
            <svg width='100%' height='100%' viewBox={'0 0 ' + width + ' ' + height} aria-label={f('flowDiagram')}>
              {heads.map((h, i) => (
                <text
                  key={h}
                  x={[diagram.margin + 6, width / 2, width - diagram.margin - 6][i]}
                  y={19}
                  fontWeight={700}
                  textAnchor='middle'
                >
                  {h}
                </text>
              ))}
              {diagram.links.map((link, i) => {
                const r = link.flow,
                  path = pathOf(link),
                  stroke = bandColors[kind(r)],
                  lit = active(r)
                const thickness = Math.max(1.4, link.width)
                return (
                  <g
                    key={i}
                    className='band'
                    data-anomaly={r.anomaly}
                    data-active={lit}
                    aria-label={title(r)}
                    {...focus([r], () => openFlow(r))}
                    tabIndex={i % 2 === 0 ? 0 : -1}
                  >
                    <title>
                      {title(r) + ' · ' + (r.anomaly ? v('odd', { count: 1 }) : t(internal(r) ? 'eastWest' : 'outsideFlow'))}
                    </title>
                    <path
                      d={path}
                      fill='none'
                      stroke={stroke}
                      strokeWidth={thickness}
                      strokeOpacity={lit ? (hovering || selected ? 0.72 : r.anomaly ? 0.57 : 0.36) : 0.13}
                    />
                    <path d={path} fill='none' stroke='transparent' strokeWidth={Math.max(7, thickness)} />
                  </g>
                )
              })}
              {diagram.nodes.map((n, i) => {
                const odd = n.col !== 'service' && n.paths.some((r) => r.anomaly)
                const color = odd
                  ? 'var(--denied)'
                  : n.col === 'service'
                    ? serviceColor(services.findIndex(([s]) => s === n.key))
                    : n.paths.some(internal)
                      ? 'var(--block)'
                      : 'var(--zone1)'
                const lit = n.paths.some(active)
                return (
                  <g
                    key={i}
                    className='bar'
                    data-column={n.col}
                    opacity={lit ? 1 : 0.45}
                    aria-label={n.label + ' · ' + amount(n.value)}
                    {...focus(n.paths, () => openBar(n))}
                  >
                    <title>{n.label + ' · ' + amount(n.value)}</title>
                    <rect x={n.x0} y={n.y0} width={n.x1 - n.x0} height={Math.max(3, n.y1 - n.y0)} rx={3} fill={color} />
                  </g>
                )
              })}
            </svg>
            {diagram.nodes.map((n, i) => {
              const svc = n.col === 'service',
                left = n.col === 'srcIP'
              const matched =
                !svc &&
                !lens &&
                n.paths.some(
                  (r) =>
                    r.matched &&
                    r.members.some((p) =>
                      left ? search.matches(p.src_ip, p.src_vmid, p.src_name) : search.matches(p.dst_ip, p.dst_vmid, p.dst_name),
                    ),
                )
              const odd = !svc && n.paths.some((r) => r.anomaly)
              const x = svc ? n.x1 + 6 : left ? n.x0 - 10 : n.x1 + 10
              const twoLines = !svc && diagram.nodes.filter((m) => m.col === n.col).length * 40 <= height - 38
              return (
                <button
                  key={i}
                  className={
                    'bar-name ' + (svc ? 'service' : left ? 'src' : 'dst') + (odd ? ' red' : '') + (matched ? ' matched' : '')
                  }
                  data-column={n.col}
                  title={n.label + ' · ' + amount(n.value)}
                  style={{
                    left: x,
                    top: n.yLabel,
                    width: svc ? 'max-content' : diagram.margin - 15,
                    maxWidth: svc ? Math.min(122, width * 0.23) : undefined,
                  }}
                  {...focus(n.paths, () => openBar(n))}
                  tabIndex={-1}
                >
                  <strong className='clip'>{n.label}</strong>
                  {twoLines && <small className='clip'>{amount(n.value)}</small>}
                </button>
              )
            })}
          </>
        ) : (
          <div className='empty' role='status'>
            {noData}
          </div>
        )}
      </div>
    </>
  )
}
