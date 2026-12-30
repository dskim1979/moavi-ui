'use client'

import { useId } from 'react'
import { Box, ButtonBase, alpha, useTheme } from '@mui/material'
import { useTranslations } from 'next-intl'
import type { MicrosegFlow, MicrosegSuggestion } from '@/lib/microseg/types'
import { useBoxSize } from '@/app/(dashboard)/automation/network/components/microseg/useBoxSize'
import { memberId, guestId } from '@/app/(dashboard)/automation/network/components/microseg/zoneModel'
import { type PolicyMap, type Origin } from './blastPolicy'
import { type BlastResult, flowService } from './netBlast'
import { edgeOfBox, placeLabel, quadAt, textWidth } from './mapLabels'

export const stages = ['#e22d49', '#fb821e', '#e8b013', '#d9bd77']
export const levelColor = (level: number) => stages[Math.min(3, level)] ?? '#98a8bd'
export const verdictColors = { allow: '#367df5', blocked: '#e93755', would: '#ed9000' }
export type Link = {
  from: string
  to: string
  label: string
  level?: number
  kind: keyof typeof verdictColors
  hits: number
  rules: MicrosegFlow[]
  seen: MicrosegSuggestion[]
}

export function diagramLinks(map: PolicyMap, seen: MicrosegSuggestion[], blast: BlastResult | null) {
  if (blast)
    return blast.steps.map<Link>((s) => ({
      from: s.via.from,
      to: s.zone.id,
      label: s.via.services.join(' · ').toUpperCase().replaceAll('/', ' '),
      level: s.level,
      kind: 'allow',
      hits: 0,
      seen: [],
      rules: map.flows.filter((f) => f.src_zone_id === s.via.from && f.dst_zone_id === s.zone.id),
    }))
  const links = new Map<string, Link>()
  for (const row of [...seen, ...map.flows]) {
    const observation = 'hits' in row
    const kind = observation ? (row.kind === 'blocked' ? 'blocked' : 'would') : 'allow'
    const from = row.src_zone_id || (observation ? '' : 'range'),
      to = row.dst_zone_id || 'range'
    const key = JSON.stringify([from, to, kind, row.proto, row.dport])
    let item = links.get(key)
    if (!item) {
      item = { from, to, label: row.dport || row.proto.toUpperCase(), kind, hits: 0, rules: [], seen: [] }
      links.set(key, item)
    }
    if (observation) {
      item.seen.push(row)
      item.hits += row.hits
    } else item.rules.push(row)
  }
  return [...links.values()]
}

type Props = {
  map: PolicyMap
  links: Link[]
  blast: BlastResult | null
  vm: boolean
  paused: boolean
  zoom: number
  known: boolean
  selected: Origin | null
  select: (start: Origin) => void
  open: (link: Link) => void
}

export default function PolicyDiagram({ map, links, blast, vm, paused, zoom, known, selected, select, open }: Props) {
  const t = useTranslations('networkAdmin')
  const theme = useTheme()
  const [ref, size] = useBoxSize<HTMLDivElement>()
  const prefix = useId().replaceAll(':', '')
  const dark = theme.palette.mode === 'dark'
  const cells = map.zones.map((z) => ({
    id: z.id,
    name: z.name,
    state: t(z.state),
    color: z.color,
    guests: (map.members.get(z.id) ?? []).map((m) => ({ id: memberId(m), name: m.guest?.name || String(m.ref.vmid) })),
  }))
  if (map.unassigned.length || links.some((l) => !l.from || !l.to))
    cells.push({
      id: '',
      name: t('unassigned'),
      state: '',
      color: '#8598b0',
      guests: map.unassigned.map((g) => ({ id: guestId(g), name: g.name })),
    })
  if (links.some((l) => l.from === 'range' || l.to === 'range'))
    cells.push({ id: 'range', name: t('rangeNode'), state: '', color: '#8598b0', guests: [] })
  const levels = new Map(blast?.steps.map((s) => [s.zone.id, s.level]))
  if (blast) levels.set(blast.start.id, 0)
  const narrow = !!size?.width && size.width < 530
  const cols = narrow ? 1 : Math.max(1, Math.min(cells.length, Math.max(3, Math.ceil(Math.sqrt(cells.length)))))
  const rows = Math.ceil(cells.length / cols)
  const width = Math.max(size?.width || 700, cols * 236) * zoom
  const height = Math.max(size?.height || 480, rows * (vm ? 196 : 166)) * zoom
  const w = Math.min(182, (width / cols) * 0.64),
    h = vm ? 116 : 84
  const nodes = cells.map((cell, i) => ({
    ...cell,
    x: (((i % cols) + 0.5) * width) / cols,
    y: ((Math.floor(i / cols) + 0.5) * height) / rows,
    w,
    h,
  }))
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const taken = nodes.map((n) => ({ ...n, h: n.h + 14 }))
  const lanes = new Map<string, number>()
  const geometry = links.flatMap((l, i) => {
    const a = byId.get(l.from),
      b = byId.get(l.to)
    if (!a || !b || a === b) return []
    const k = JSON.stringify([a.id, b.id].sort())
    const lane = lanes.get(k) ?? 0
    lanes.set(k, lane + 1)
    const dx = b.x - a.x,
      dy = b.y - a.y,
      len = Math.hypot(dx, dy)
    const offset = (lane % 2 ? -1 : 1) * Math.ceil(lane / 2) * 48 * (a.id < b.id ? 1 : -1)
    // Route past intermediate cards, keeping the first and last columns inside the drawing.
    const bend =
      dy === 0 && Math.abs(dx) > (1.5 * width) / cols
        ? Math.sign(dx) * (a.y >= height / 2 ? -1 : 1) * (h + 36 + lane * 44)
        : dx === 0 && Math.abs(dy) > (1.5 * height) / rows
          ? Math.sign(dy) * (a.x >= width / 2 ? 1 : -1) * (w + 20 + lane * 44)
          : offset
    const c = { x: (a.x + b.x) / 2 - (dy / len) * bend, y: (a.y + b.y) / 2 + (dx / len) * bend }
    const start = edgeOfBox(c, a, w / 2, h / 2, 2),
      end = edgeOfBox(c, b, w / 2, h / 2, 10)
    const label = l.level ? l.rules.map((f) => f.dport || f.proto).join(' · ') : l.label
    const text = label.length > 16 ? label.slice(0, 14) + '…' : label
    const tag = placeLabel((v) => quadAt(start, c, end, v), textWidth(text, 12) + 17, 22, taken)
    const color = l.level ? levelColor(l.level) : verdictColors[l.kind]
    const title = a.name + ' → ' + b.name + ' · ' + [...l.rules, ...l.seen].map(flowService).join(', ') + ' · ' + t(l.kind)
    return [{ l, i, start, c, end, tag, color, title, text }]
  })
  return (
    <Box
      ref={ref}
      sx={{
        flex: 1,
        minHeight: 320,
        overflow: 'auto',
        position: 'relative',
        bgcolor: 'action.hover',
        backgroundImage: blast ? 'none' : 'radial-gradient(var(--mui-palette-divider) 1px, transparent 1px)',
        backgroundSize: '18px 18px',
        '@keyframes zoneWave': { from: { transform: 'scale(.5)', opacity: 0.75 }, to: { transform: 'scale(1.25)', opacity: 0 } },
        '@keyframes zoneDash': { to: { strokeDashoffset: -30 } },
        '@media (prefers-reduced-motion: reduce)': { '& *': { animation: 'none !important' } },
        '& g:focus-visible': { outline: '2px solid', outlineColor: 'primary.main' },
      }}
    >
      <Box sx={{ position: 'relative', width, height, overflow: 'hidden' }}>
        {blast &&
          nodes
            .filter((n) => n.id === blast.start.id)
            .map((n) =>
              [0, 1, 2].map((j) => (
                <Box
                  aria-hidden
                  key={n.id + j}
                  sx={{
                    position: 'absolute',
                    pointerEvents: 'none',
                    left: n.x - 90 - j * 30,
                    top: n.y - 90 - j * 30,
                    width: 180 + j * 60,
                    height: 180 + j * 60,
                    borderRadius: '50%',
                    border: '1px solid ' + alpha(stages[0], j === 0 ? 0.32 : 0.12),
                    animation: paused ? 'none' : 'zoneWave 1.8s ' + j * 0.23 + 's ease-out 2',
                  }}
                />
              ))
            )}
        <svg width={width} height={height} style={{ position: 'absolute', inset: 0 }}>
          {geometry.map(({ l, i, start, c, end, tag, color, title, text }) => {
            const thick = l.level ? 3 : l.hits >= 1000 ? 5 : l.hits >= 100 ? 4 : l.hits >= 10 ? 3 : 2
            const d = 'M ' + start.x + ' ' + start.y + ' Q ' + c.x + ' ' + c.y + ' ' + end.x + ' ' + end.y
            return (
              <g
                key={i}
                role='button'
                aria-label={title}
                tabIndex={0}
                style={{ cursor: 'pointer' }}
                onClick={() => open(l)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    open(l)
                  }
                }}
              >
                <title>{title}</title>
                <defs>
                  <marker id={prefix + i} markerWidth='14' markerHeight='14' refX='7' refY='7' orient='auto' markerUnits='userSpaceOnUse'>
                    {l.kind === 'blocked' ? (
                      <>
                        <circle cx='7' cy='7' r='7' fill={color} />
                        <path stroke='white' strokeWidth='2' d='M4 4L10 10 M4 10L10 4' />
                      </>
                    ) : (
                      <path fill={color} d='M1 1L13 7L1 13L4 7Z' />
                    )}
                  </marker>
                </defs>
                <path d={d} fill='none' stroke='transparent' strokeWidth={16} />
                <path
                  d={d}
                  fill='none'
                  stroke={color}
                  strokeWidth={thick}
                  strokeLinecap='round'
                  markerEnd={'url(#' + prefix + i + ')'}
                  strokeDasharray={l.level || l.kind === 'would' ? '8 7' : undefined}
                  style={{ animation: paused || (!l.level && l.kind !== 'would') ? 'none' : 'zoneDash 2s linear infinite' }}
                />
                {tag && (
                  <>
                    <rect
                      x={tag.x - tag.w / 2}
                      y={tag.y - 11}
                      width={tag.w}
                      height={22}
                      rx='9'
                      fill={theme.palette.background.paper}
                      stroke={color}
                    />
                    <text x={tag.x} y={tag.y + 4} textAnchor='middle' fontSize='12' fontWeight='700' fill={theme.palette.text.primary}>
                      {text}
                    </text>
                  </>
                )}
              </g>
            )
          })}
        </svg>
        {nodes.map((n) => {
          const stage = levels.get(n.id)
          const color = blast ? levelColor(stage ?? -1) : /^#[0-9a-f]{6}$/i.test(n.color) ? n.color : '#397ae5'
          const active = blast ? stage !== undefined : selected?.zone === n.id
          const limited = n.id === 'range' || (blast && !n.id)
          const members = n.guests.slice().sort((a, b) => Number(b.id === selected?.vm) - Number(a.id === selected?.vm))
          return (
            <Box
              key={n.id}
              sx={{
                position: 'absolute',
                left: n.x - w / 2,
                top: n.y - h / 2,
                width: w,
                height: h,
                border: (active ? '2' : '1') + 'px ' + (n.id ? 'solid ' : 'dashed ') + color,
                borderRadius: '15px',
                bgcolor: 'background.paper',
                backgroundImage: 'linear-gradient(' + alpha(color, dark ? 0.14 : 0.06) + ', ' + alpha(color, dark ? 0.14 : 0.06) + ')',
                boxShadow: active ? '0 5px 20px ' + alpha(color, 0.2) : undefined,
                color: blast && !active ? 'text.secondary' : 'text.primary',
                fontSize: 13,
              }}
            >
              {!blast && links.some((l) => l.kind === 'blocked' && l.to === n.id) && (
                <Box
                  sx={{
                    position: 'absolute',
                    right: 6,
                    top: -10,
                    px: 1,
                    bgcolor: 'error.dark',
                    color: 'white',
                    fontWeight: 700,
                    fontSize: 12,
                    borderRadius: 9,
                  }}
                >
                  × {links.filter((l) => l.kind === 'blocked' && l.to === n.id).length}
                </Box>
              )}
              {stage !== undefined && (
                <Box
                  sx={{
                    position: 'absolute',
                    right: 7,
                    top: -14,
                    borderRadius: 10,
                    bgcolor: color,
                    color: stage ? '#20180c' : 'white',
                    fontWeight: 800,
                    px: 1,
                    minWidth: 24,
                    lineHeight: '24px',
                    textAlign: 'center',
                    fontSize: 12,
                  }}
                >
                  {stage === 0 ? t('start') : stage > 2 ? '3+' : stage}
                </Box>
              )}
              <ButtonBase
                disabled={!!limited}
                title={n.name}
                onClick={() => select({ zone: n.id })}
                sx={{
                  width: '100%',
                  height: vm ? 46 : '100%',
                  gap: 2,
                  p: 2,
                  pb: vm ? 2 : 4,
                  justifyContent: 'flex-start',
                  textAlign: 'left',
                }}
              >
                <Box
                  sx={{
                    display: 'grid',
                    placeItems: 'center',
                    flexShrink: 0,
                    width: 32,
                    height: 32,
                    borderRadius: '50%',
                    bgcolor: color,
                    color: theme.palette.getContrastText(color),
                    fontSize: 20,
                  }}
                >
                  <i
                    className={
                      'ri-' + (stage === 0 ? 'focus-3' : !n.id ? 'computer' : n.state === t('observe') ? 'eye' : 'shield-check') + '-line'
                    }
                  />
                </Box>
                <Box sx={{ minWidth: 0 }}>
                  <Box sx={{ fontSize: 15, fontWeight: 750, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {n.name}
                  </Box>
                  {!vm && n.id !== 'range' && (
                    <Box sx={{ fontSize: 12, mt: 0.4 }}>
                      VM {known ? n.guests.length : '—'} {n.state && '· ' + n.state}
                    </Box>
                  )}
                </Box>
              </ButtonBase>
              {!vm && known && (
                <Box
                  aria-hidden
                  sx={{
                    position: 'absolute',
                    left: 13,
                    bottom: 7,
                    display: 'flex',
                    gap: 1,
                    alignItems: 'center',
                    fontSize: 11,
                    pointerEvents: 'none',
                  }}
                >
                  {members.slice(0, 7).map((m) => (
                    <Box key={m.id} sx={{ width: 8, height: 8, borderRadius: 8, bgcolor: color }} />
                  ))}
                  {members.length > 7 && '+' + (members.length - 7)}
                </Box>
              )}
              {vm && (
                <Box sx={{ height: 62, overflowY: 'auto', px: 1 }}>
                  {members.map((g) => (
                    <ButtonBase
                      key={g.id}
                      disabled={!!limited}
                      onClick={() => select({ zone: n.id, vm: g.id })}
                      sx={{
                        display: 'block',
                        textAlign: 'left',
                        width: '100%',
                        p: 0.5,
                        mb: 0.4,
                        borderRadius: '5px',
                        border: 1,
                        borderColor: 'divider',
                        fontSize: 12,
                        fontWeight: 650,
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        bgcolor: selected?.vm === g.id ? 'action.selected' : 'background.paper',
                      }}
                    >
                      <span style={{ color }}>● </span>
                      {g.name}
                    </ButtonBase>
                  ))}
                </Box>
              )}
            </Box>
          )
        })}
      </Box>
    </Box>
  )
}
