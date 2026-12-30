'use client'

import { useId, type ReactNode } from 'react'
import { Tooltip, useTheme } from '@mui/material'
import type { MapInput } from '@/app/(dashboard)/automation/network/components/microseg/zoneGraph'
import { EDGE_CARD_TOOLTIP } from '@/app/(dashboard)/automation/network/components/microseg/FlowEdge'
import { type PulseKind, type PulseLink, type PulseModel } from './flowPulse'
import { pulseReading, type PulseMetric } from './pulseVolume'
import { endpoint, type pulseLayout } from './pulseLayout'
import { textWidth } from './mapLabels'
import { useNetText } from './NetPanels'
import type { PulseText } from './MoaviFlowPulse'

type Props = {
  layout: ReturnType<typeof pulseLayout>
  input: MapInput
  model: PulseModel
  L: PulseText
  colors: Record<PulseKind, string>
  focus: string | null
  hover: (id: string | null) => void
  active: (link: PulseLink) => boolean
  selected: string | null
  zoneOnly: string | null
  select: (id: string) => void
  selectZone?: (id: string) => void
  selectVm?: (id: string) => void
  isolate: (id: string | null) => void
  expand: (id: string) => void
  tooltip: (link: PulseLink) => ReactNode
  describe: (link: PulseLink) => string
  metric: PulseMetric
  noc?: boolean
  still: boolean
}

function short(name: string, width: number) {
  const measure = (s: string) => textWidth(s, 17) + (s.match(/[MW@%]/g)?.length ?? 0) * 6
  if (measure(name) <= width - 8) return name
  let out = ''
  for (const char of name) {
    if (measure(out + char) > width - 24) break
    out += char
  }
  return out + '…'
}

function glyph(kind: string) {
  if (kind === 'external') return <><circle r={9} /><ellipse rx={4} ry={9} /><path d='M-9 0H9'/></>
  if (kind === 'outside') return <path d='M-6 6a4 4 0 0 1-1-8 7 7 0 0 1 14-1 4.5 4.5 0 0 1 0 9z'/>
  if (kind === 'unzoned') return <path d='M-9 -7H9V5H-9Z M0 5V9 M-5 9H5'/>
  if (kind === 'observe') return <><path d='M-10 0Q0 -14 10 0Q0 14 -10 0Z'/><circle r={3}/></>
  if (kind === 'enforce') return <path d='M0 -10L8 -7V-1Q8 6 0 10Q-8 6-8 -1V-7Z M-4 0L-1 3L4 -3'/>
  return <path d='M0 -9L10 -4L0 1L-10 -4Z M-10 1L0 6L10 1 M-10 6L0 11L10 6'/>
}

export default function PulseScene({ layout, input, model, L, colors, focus, hover, active, selected, zoneOnly,
  select, selectZone, selectVm, isolate, expand, tooltip, describe, noc, metric, still }: Props) {
  const uid = useId().replace(/:/g, '')
  const theme = useTheme()
  const tr = useNetText()
  const dark = theme.palette.mode === 'dark'
  const ink = dark ? '#eef5ff' : '#11274b'
  const sub = dark ? '#b6c8e0' : '#526987'
  const paper = dark ? '#142946' : '#fff'
  const blocked = dark ? '#ff5169' : '#e32948'
  const labelColors = dark ? { allowed: '#87c3ff', blocked: '#ff96a5', unprotected: '#ffca77' }
    : { allowed: '#075bd5', blocked: '#c81934', unprotected: '#934900' }
  const lit = model.links.filter(active)
  const ends = new Set(lit.flatMap(l => [endpoint(l.from), endpoint(l.to)]))
  const vms = new Set(lit.flatMap(l => [...l.fromVms, ...l.toVms]))
  const zones = new Map(model.zones.map(z => ['zone:' + z.id, z]))
  const states = new Map(input.zones.map(z => [z.id, z.state]))
  const interactive = (key: string, label: string, run?: () => void) => ({
    role: run ? 'button' : 'img', tabIndex: 0, 'aria-label': label,
    onMouseEnter: () => hover(key), onMouseLeave: () => hover(null),
    onFocus: () => hover(key), onBlur: () => hover(null),
    onClick: run, onKeyDown: (e: React.KeyboardEvent) => {
      if (run && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); run() }
    },
  })
  const motion = new Set([...layout.routes].sort((a, b) => Number(active(b.link)) - Number(active(a.link))
    || pulseReading(b.link, metric).level - pulseReading(a.link, metric).level).slice(0, model.zones.length > 18 ? 8 : 16).map(r => r.link.id))
  return <>
    <defs>
      {(['allowed', 'unprotected'] as const).map(k => (
        <marker key={k} id={uid + k} refX={12} refY={6} markerUnits='userSpaceOnUse' markerWidth={13} markerHeight={12} orient='auto'>
          <path d='M0 0L13 6L0 12L3 6Z' fill={colors[k]} />
        </marker>
      ))}
    </defs>
    {layout.routes.map(({ link: l, start, end, d }, i) => {
      const color = colors[l.kind]
      const hot = focus === 'link:' + l.id
      const { width: weight, dots, seconds } = pulseReading(l, metric)
      return (
        <Tooltip key={l.id} title={tooltip(l)} slotProps={noc ? { tooltip: { sx: { fontSize: 16, color: '#eef6ff', bgcolor: '#1c385a', maxWidth: 420, p: 2 } } } : EDGE_CARD_TOOLTIP} followCursor disableInteractive enterDelay={350}>
          <g {...interactive('link:' + l.id, describe(l), () => select(l.id))}
            data-testid={'pulse-link-' + i} data-kind={l.kind} data-scan={l.scan || undefined} aria-pressed={selected === l.id}
            style={{ opacity: active(l) ? 1 : .1, transition: 'opacity .15s' }}>
            <path d={d} stroke='transparent' strokeWidth={17} fill='none' className='pulse-ring'/>
            <path d={d} stroke={color} vectorEffect='non-scaling-stroke' strokeWidth={weight} fill='none' strokeOpacity={hot ? 1 : .86}
              strokeDasharray={l.kind === 'unprotected' ? '8 6' : undefined}
              markerEnd={l.kind === 'blocked' ? undefined : `url(#${uid + l.kind})`} />
            {still ? <circle cx={start.x} cy={start.y} r={3} fill={color} data-testid='pulse-dot-still' />
              : motion.has(l.id) && Array.from({ length: dots }, (_, j) =>
                <circle key={j} r={3.2} fill='#fff' stroke={color} strokeWidth={1.3} data-testid='pulse-dot' pointerEvents='none'>
                  <animateMotion path={d} dur={seconds + 's'} begin={-(i * .43 + j * seconds / dots) + 's'} repeatCount='indefinite'/>
                </circle>)}
            {l.kind === 'blocked' && <g transform={`translate(${end.x} ${end.y})`} data-testid='pulse-cross'>
              {noc && !still && <circle r={14} fill={blocked} pointerEvents='none'>
                <animate attributeName='opacity' values='.06;.36;.06' dur='2.8s' repeatCount='indefinite'/>
              </circle>}
              <circle r={9} fill={blocked} stroke={paper} strokeWidth={2} />
              <path d='M-3 -3L3 3M3 -3L-3 3' stroke='white' strokeWidth={2} strokeLinecap='round'/>
            </g>}
          </g>
        </Tooltip>
      )
    })}
    {/* 이름표는 모든 곡선 위에 둬서 뒤에 그린 경로가 클릭을 가로채지 않게 한다. */}
    {layout.routes.map(({ link: l, label, text, offset }) => label && (
      <g key={l.id} transform={`translate(${label.x} ${label.y})`} data-testid={l.scan ? 'pulse-scan-label' : 'pulse-label'}
        aria-hidden style={{ cursor: 'pointer', opacity: active(l) ? 1 : .12, transition: 'opacity .15s' }}
        onMouseEnter={() => hover('link:' + l.id)} onMouseLeave={() => hover(null)} onClick={() => select(l.id)}>
        <title>{describe(l)}</title>
        {offset !== 0 && <path d={`M0 0 V${-offset}`} fill='none' stroke={colors[l.kind]} strokeWidth={1.5} strokeDasharray='2 2'/>}
        <rect x={-label.w / 2} y={-12} width={label.w} height={24} rx={12} fill={paper} stroke={colors[l.kind]} strokeOpacity={.68} />
        <text textAnchor='middle' y={4.5} fontSize={14} fontWeight={700} fill={labelColors[l.kind]}>{l.scan ? '⚠ ' + text : text}</text>
      </g>
    ))}
    {[...layout.nodes.values()].map(({ key, x, y, w, h }) => {
      const z = zones.get(key)
      const state = z && states.get(z.id)
      const kind = z ? z.unzoned ? 'unzoned' : state ?? 'zone' : key.slice(4)
      const name = z ? z.unzoned ? tr('미배정', 'Unassigned') : z.name :
        kind === 'external' ? tr('외부', 'External') : kind === 'outside' ? L.outside : L.others(model.hiddenZones)
      const accent = z?.color || '#69819f'
      const status = z?.unzoned ? L.outsideRules : state === 'enforce' ? tr('적용', 'Enforced') :
        state === 'observe' ? tr('관찰', 'Observe') : state === 'disabled' ? tr('꺼짐', 'Off') : '—'
      const subtitle = z ? (z.unknown ? L.loadingVms : L.vms(z.vms.length + z.more)) + ' · ' + status
        : kind === 'external' ? tr('알 수 없음 / 인터넷', 'Unknown / Internet') : kind === 'outside' ? tr('외부 목적지', 'Destination') : ''
      const links = z && model.links.filter(l => l.from.zone === z.id || l.to.zone === z.id)
      const worst = links?.some(l => l.kind === 'unprotected') ? 'unprotected' : links?.some(l => l.kind === 'blocked') ? 'blocked' : links?.length ? 'allowed' : null
      const title = [name, subtitle, z?.unzoned ? L.unzonedHint : z ? L.zoneHint : '', worst && L.zoneState[worst]].filter(Boolean).join(' — ')
      const mine = focus?.startsWith('vm:') && z?.vms.some(v => focus === 'vm:' + v.key)
      const highlighted = focus === key || mine
      const dots = z?.vms.slice(0, model.zones.length > 18 && !highlighted ? 0 : 6) ?? []
      const click = z && (noc || !z.unzoned) && selectZone ? () => selectZone(z.id) : undefined
      return <g key={key} transform={`translate(${x - w / 2} ${y - h / 2})`}
        data-testid={'pulse-' + (z ? 'zone-' + z.id : kind)}
        style={{ opacity: !focus || highlighted || ends.has(key) ? 1 : .32, transition: 'opacity .15s' }}>
        <g {...interactive(key, title, click)}>
          <title>{title}</title>
          <rect className='pulse-ring' width={w} height={h} rx={14} fill={paper} stroke={accent} strokeWidth={highlighted ? 2.5 : 1.3}
            strokeDasharray={z?.unzoned || kind === 'others' ? '5 4' : undefined} data-state={worst ?? 'none'} data-testid={z && 'pulse-zone-box-' + z.id} />
          <rect width={w} height={h} rx={14} fill={accent} fillOpacity={dark ? .13 : .065} />
          <g transform={`translate(30 ${z ? 35 : 44})`}>
            <circle r={18} fill={accent}/>
            <g fill='none' stroke='white' strokeWidth={1.7} strokeLinecap='round' strokeLinejoin='round'>{glyph(kind)}</g>
          </g>
          <text x={58} y={z ? 29 : 40} fill={ink} fontSize={17} fontWeight={750}>{short(name, w - 60)}</text>
          <text x={58} y={z ? 49 : 59} fill={sub} fontSize={13} fontWeight={550}
            {...(textWidth(subtitle, 13) > w - 64 && { textLength: w - 66, lengthAdjust: 'spacingAndGlyphs' })}>{subtitle}</text>
          {!!z?.blockedIn && <g transform={`translate(${w - 20} 2)`} data-testid={'pulse-blocked-in-' + z.id}>
            <title>{L.blockedBadge(z.blockedIn)}</title>
            <rect x={-20} y={-10} width={40} height={20} rx={10} fill='#d32241' stroke={paper} strokeWidth={1.5}/>
            <text y={4} fill='white' textAnchor='middle' fontSize={12} fontWeight={700}>× {z.blockedIn}</text>
          </g>}
        </g>
        {z && dots.map((v, i) => {
          const vmKey = 'vm:' + v.key
          const label = [name, v.name, v.ip, v.running ? tr('실행 중', 'Running') : tr('중지됨', 'Stopped'), v.running && selectVm && (noc ? tr('VM 상세 보기', 'View VM details') : L.vmHint)].filter(Boolean).join(' · ')
          return <g key={v.key} transform={`translate(${16 + i * 16} 69)`} data-testid={'pulse-vm-' + v.key}
            {...interactive(vmKey, label, selectVm && v.running ? () => selectVm(v.key) : undefined)}
            style={{ opacity: !focus || focus === key || focus === vmKey || vms.has(v.key) ? 1 : .6 }}>
            <title>{label}</title>
            <circle className='pulse-ring' r={7.5} fill='transparent'/>
            <circle r={focus === vmKey ? 6 : 4.6} fill={v.running ? accent : sub} stroke={focus && vms.has(v.key) ? ink : paper} strokeWidth={1.5}/>
          </g>
        })}
        {z && z.vms.length > dots.length && dots.length > 0 &&
          <text x={105} y={73} fontSize={11} fill={sub}>+{z.vms.length - dots.length + z.more}</text>}
        {!noc && z && !z.unzoned && <g transform={`translate(${w - 46} 68)`} data-testid={'pulse-focus-' + z.id}
          {...interactive(key, zoneOnly === z.id ? L.focusOff : L.focusZone, () => isolate(zoneOnly === z.id ? null : z.id))}
          aria-pressed={zoneOnly === z.id}>
          <title>{zoneOnly === z.id ? L.focusOff : L.focusZone}</title>
          <circle className='pulse-ring' r={11} fill='transparent'/>
          <circle r={6.5} stroke={sub} fill={zoneOnly === z.id ? accent : 'none'}/><circle r={2.2} fill={sub}/>
        </g>}
        {!!z?.vms.length && <g transform={`translate(${w - 19} 68)`} data-testid={'pulse-more-' + z.id}
          {...interactive(key, name + ' · ' + tr('VM 펼치기', 'Show VMs'), () => expand(z.id))}>
          <title>{tr('VM 펼치기', 'Show VMs')}</title>
          <circle className='pulse-ring' r={11} fill={paper} stroke={accent} strokeOpacity={.65}/>
          <path d='M-4 -2L0 2L4 -2' stroke={ink} strokeWidth={1.6} fill='none'/>
        </g>}
      </g>
    })}
  </>
}
