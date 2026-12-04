'use client'

// MOAVI 입체 구역 지도 — 영역은 색 받침판, VM 은 그 위 블록, 통신은 받침판 사이 곡선 다리
//  배치는 "간단히" 보기(compactGraph)가 잡은 열·줄을 비스듬한 격자로 옮김 — 단계(왼쪽 바깥 → 오른쪽 안쪽)가 그대로 살아 있음
//  누르면 기존 지도와 같은 패널(영역 · 연결)을 엶. 선·글자에 마우스를 올리면 기존 지도처럼 그 선만 진하게 + 상세 카드
//  글자는 서로·이름표와 겹치지 않는 자리에만 (자리가 없으면 숨기고 카드로)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/enterprise/network/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useMemo, useState, type MouseEvent } from 'react'

import { useLocale } from 'next-intl'

import { Box, Tooltip, Typography, alpha, useTheme } from '@mui/material'

import { EDGE_CARD_TOOLTIP, EdgeDetails } from '@/app/(dashboard)/automation/network/components/microseg/FlowEdge'

import { laneIndex, placeLabel, quadAt, textWidth, type Box as LabelBox } from './mapLabels'

export type IsoNode = { id: string; type?: string; position: { x: number; y: number }; data: Record<string, any> }
export type IsoEdge = { id: string; source: string; target: string; data?: Record<string, any> }

const EDGE = { allowed: '#1D9E75', exception: '#1D9E75', blocked: '#1565c0', unprotected: '#E24B4A', outside: '#9e9e9e' } as Record<string, string>
const TILE_X = 150 // 격자 한 칸의 가로 반
const TILE_Y = 78 // 격자 한 칸의 세로 반
const MAX_CUBES = 6

const TEXT = {
  ko: { external: '바깥 · 알 수 없음', outside: '영역 밖 주소', unzoned: (n: number) => `영역 없는 VM ${n}`, more: (n: number) => `+${n}`, empty: '그릴 영역이 없습니다', hint: '받침판을 누르면 그 영역, 다리를 누르면 그 통신의 상세' },
  en: { external: 'Outside · unknown', outside: 'Addresses outside zones', unzoned: (n: number) => `${n} VMs in no zone`, more: (n: number) => `+${n}`, empty: 'No zone to draw', hint: 'Click a platform for its zone, a bridge for its traffic' },
}

/** 색을 어둡게·밝게 (블록 옆면) */
function shade(hex: string, f: number) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex)
  if (!m) return hex
  const n = Number.parseInt(m[1], 16)
  const c = (v: number) => Math.max(0, Math.min(255, Math.round(f < 0 ? v * (1 + f) : v + (255 - v) * f)))
  return `#${[(n >> 16) & 255, (n >> 8) & 255, n & 255].map(v => c(v).toString(16).padStart(2, '0')).join('')}`
}

/** 열(x 순위)·줄(같은 열 안 y 순위) → 비스듬한 격자 좌표 */
export function isoLayout(nodes: IsoNode[]) {
  const xs = [...new Set(nodes.map(n => Math.round(n.position.x)))].sort((a, b) => a - b)
  const col = new Map(xs.map((x, i) => [x, i]))
  const rows = new Map<number, IsoNode[]>()
  for (const n of nodes) {
    const c = col.get(Math.round(n.position.x))!
    rows.set(c, [...(rows.get(c) ?? []), n])
  }
  const at = new Map<string, { col: number; row: number; x: number; y: number }>()
  for (const [c, list] of rows) {
    list.sort((a, b) => a.position.y - b.position.y)
    // 줄이 여러 개인 열은 가운데로 모음
    const offset = (list.length - 1) / 2
    list.forEach((n, i) => {
      const r = i - offset
      at.set(n.id, { col: c, row: r, x: (c - r) * TILE_X, y: (c + r) * TILE_Y })
    })
  }
  return at
}

function Cube({ x, y, s, color }: { x: number; y: number; s: number; color: string }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <path d={`M0 ${-s} L${s * 0.9} ${-s / 2} L0 0 L${-s * 0.9} ${-s / 2} Z`} fill={shade(color, 0.35)} />
      <path d={`M${-s * 0.9} ${-s / 2} L0 0 L0 ${s} L${-s * 0.9} ${s / 2} Z`} fill={color} />
      <path d={`M${s * 0.9} ${-s / 2} L0 0 L0 ${s} L${s * 0.9} ${s / 2} Z`} fill={shade(color, -0.3)} />
    </g>
  )
}

export default function MoaviZoneIso({ nodes, edges, onSelectZone, onSelectEdge, onClear, selected }: {
  nodes: IsoNode[]
  edges: IsoEdge[]
  onSelectZone?: (zoneId: string) => void
  onSelectEdge?: (edgeId: string) => void
  onClear?: () => void
  /** 지도에서 고른 것 (영역 id 또는 연결 id) — 그 주변만 진하게 */
  selected?: { kind: string; id: string } | null
}) {
  const theme = useTheme()
  const dark = theme.palette.mode === 'dark'
  const L = TEXT[useLocale() === 'en' ? 'en' : 'ko']
  // 마우스가 올라간 것: 받침판 id 또는 'edge:<id>'
  const [hover, setHover] = useState<string | null>(null)

  const drawn = useMemo(() => nodes.filter(n => ['zone', 'boundary', 'unzoned'].includes(String(n.type)) || n.data?.kind === 'zone' || n.data?.kind === 'unzoned' || n.id === 'external' || n.id === 'outside'), [nodes])
  const at = useMemo(() => isoLayout(drawn), [drawn])
  const lanes = useMemo(() => laneIndex(edges), [edges])

  const zoneOf = (n: IsoNode) => (n.data?.kind === 'zone' ? n.data.zone : null)
  const hoverEdge = hover?.startsWith('edge:') ? hover.slice(5) : null
  const focusEdge = hoverEdge ?? (selected?.kind === 'edge' ? selected.id : null)
  const focusNode = focusEdge ? null : hover ?? (selected?.kind === 'zone' ? `zone:${selected.id}` : null)
  const lit = (e: IsoEdge) => (focusEdge ? e.id === focusEdge : focusNode ? e.source === focusNode || e.target === focusNode : true)
  const litNode = (id: string) => {
    if (focusEdge) { const e = edges.find(x => x.id === focusEdge); return !e || e.source === id || e.target === id }
    if (!focusNode) return true
    return id === focusNode || edges.some(e => (e.source === focusNode && e.target === id) || (e.target === focusNode && e.source === id))
  }

  if (!drawn.length) {
    return <Box sx={{ flex: 1, display: 'grid', placeItems: 'center', color: 'text.secondary' }}>{L.empty}</Box>
  }

  // 화면 범위
  const pts = [...at.values()]
  const minX = Math.min(...pts.map(p => p.x)) - 200, maxX = Math.max(...pts.map(p => p.x)) + 200
  const minY = Math.min(...pts.map(p => p.y)) - 170, maxY = Math.max(...pts.map(p => p.y)) + 120
  const ink = dark ? '#E8EDF5' : '#1F2633'
  const sub = dark ? '#9AA5B8' : '#667085'
  const paper = dark ? '#1B2436' : '#fff'

  // 뒤(위쪽)부터 그려야 앞의 받침판이 덮음
  const order = [...drawn].sort((a, b) => (at.get(a.id)!.y - at.get(b.id)!.y))

  // 받침판마다 모양·이름표
  const look = new Map(drawn.map(n => {
    const zone = zoneOf(n)
    const isZone = !!zone
    const members: number = isZone ? Number(n.data.members) || 0 : n.data?.kind === 'unzoned' ? Number(n.data.count) || 0 : 0
    const w = isZone ? Math.min(110, 64 + Math.sqrt(members) * 12) : 54
    const h = w * (TILE_Y / TILE_X)
    const label: string = isZone ? zone.name : n.data?.kind === 'unzoned' ? L.unzoned(members) : n.id === 'outside' ? L.outside : L.external
    const tagW = Math.max(72, textWidth(label, 12) + (isZone ? 34 : 24))
    const color: string = zone?.color || (n.data?.kind === 'unzoned' ? '#E24B4A' : '#8A94A6')
    return [n.id, { zone, isZone, members, w, h, label, tagW, color }] as const
  }))

  // 이름표 자리 → 선 글자가 피할 곳
  const taken: LabelBox[] = drawn.map(n => {
    const p = at.get(n.id)!, k = look.get(n.id)!
    return { x: p.x, y: p.y + k.h + 30 + (k.isZone && k.members ? 8 : 0), w: k.tagW, h: k.isZone && k.members ? 40 : 24 }
  })

  // 선 모양과 글자 자리 (위에서 아래 순으로 — 먼저 그린 글자가 자리를 먼저 잡음)
  const bridges = edges.flatMap(e => {
    const a = at.get(e.source), b = at.get(e.target)
    if (!a || !b) return []
    const kind = String(e.data?.kind || 'allowed')
    const color: string = e.data?.color || EDGE[kind] || EDGE.allowed
    const hits = Number(e.data?.hits) || 0
    const width = 2 + (hits ? Math.min(5, Math.log10(hits + 1) * 1.6) : kind === 'allowed' ? 1 : 0)
    const lane = lanes.get(e.id) ?? 0
    const lift = (60 + Math.abs(a.x - b.x) * 0.12) * (1 + lane * 0.55)
    const A = { x: a.x, y: a.y - 20 }, B = { x: b.x, y: b.y - 20 }
    const C = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 - 20 - lift }
    const label = String(e.data?.label || '')
    const tag = hits ? `${label} · ${hits >= 1000 ? `${(hits / 1000).toFixed(1)}k` : hits}` : label
    const tagW = textWidth(tag, 11) + (kind === 'blocked' ? 26 : 16)
    return [{ e, kind, color, width, A, B, C, tag, tagW, d: `M${A.x} ${A.y} Q ${C.x} ${C.y} ${B.x} ${B.y}` }]
  })
  const placed = new Map(bridges.map(br => [br.e.id, br.tag ? placeLabel(t => quadAt(br.A, br.C, br.B, t), br.tagW, 20, taken) : null]))

  // 기존 지도와 같은 상세 카드 (기존 지도의 연결 데이터일 때), 아니면 짧은 글
  const tipOf = (br: typeof bridges[number]) => (Array.isArray(br.e.data?.services) || Array.isArray(br.e.data?.observed)
    ? <EdgeDetails d={br.e.data as any} source={br.e.source} target={br.e.target} />
    : `${look.get(br.e.source)?.label ?? br.e.source} → ${look.get(br.e.target)?.label ?? br.e.target}${br.tag ? ` · ${br.tag}` : ''}`)
  const edgeHandlers = (id: string) => ({
    onMouseEnter: () => setHover(`edge:${id}`),
    onMouseLeave: () => setHover(null),
    onClick: (ev: MouseEvent) => { ev.stopPropagation(); onSelectEdge?.(id) },
  })
  const nodeHandlers = (n: IsoNode) => {
    const k = look.get(n.id)!
    return {
      onMouseEnter: () => setHover(n.id),
      onMouseLeave: () => setHover(null),
      onClick: (ev: MouseEvent) => { ev.stopPropagation(); if (k.isZone && onSelectZone) onSelectZone(k.zone.id) },
      style: { cursor: k.isZone && onSelectZone ? 'pointer' : 'default', opacity: litNode(n.id) ? 1 : 0.28, transition: 'opacity .2s' } as const,
    }
  }

  return (
    <Box data-testid='zone-iso' sx={{ position: 'relative', flex: 1, minHeight: 0, overflow: 'auto', bgcolor: dark ? '#0F1626' : '#F6F8FC' }} onClick={onClear}>
      <Box component='svg' viewBox={`${minX} ${minY} ${maxX - minX} ${maxY - minY}`} sx={{ width: maxX - minX, maxWidth: '100%', height: 'auto', display: 'block', mx: 'auto', my: 2 }} role='img' aria-label={L.hint}>
        <defs>
          {bridges.map(br => (
            <marker key={br.e.id} id={`iso-arrow-${br.e.id}`} viewBox='0 0 10 10' refX='8' refY='5' markerWidth='5' markerHeight='5' orient='auto'><path d='M0,0 L10,5 L0,10 z' fill={br.color} /></marker>
          ))}
        </defs>
        {/* 바닥 격자 */}
        <g opacity={dark ? 0.18 : 0.35} stroke={dark ? '#5B6B86' : '#C9D3E3'} strokeWidth={1}>
          {Array.from({ length: 14 }, (_, i) => i - 4).map(i => (
            <g key={i}>
              <line x1={minX} y1={(i * 2 * TILE_Y) + (minX * TILE_Y) / TILE_X} x2={maxX} y2={(i * 2 * TILE_Y) + (maxX * TILE_Y) / TILE_X} />
              <line x1={minX} y1={(i * 2 * TILE_Y) - (minX * TILE_Y) / TILE_X} x2={maxX} y2={(i * 2 * TILE_Y) - (maxX * TILE_Y) / TILE_X} />
            </g>
          ))}
        </g>

        {/* 받침판 · 블록 */}
        {order.map(n => {
          const p = at.get(n.id)!
          const { isZone, zone, members, w, h, color } = look.get(n.id)!
          const cubes = Math.min(MAX_CUBES, members)
          const cubeS = isZone ? 11 : 9
          // 블록은 받침판 위 두 줄로
          const cubePos = Array.from({ length: cubes }, (_, i) => {
            const r = Math.floor(i / 3), c = i % 3
            return { x: (c - 1) * 22 - r * 11, y: -8 + (c - 1) * 6 + r * 14 }
          })
          return (
            <g key={n.id} data-testid={`iso-node-${n.id}`} transform={`translate(${p.x} ${p.y})`} {...nodeHandlers(n)}>
              <ellipse cx={0} cy={h + 14} rx={w * 0.9} ry={h * 0.35} fill='#000' opacity={dark ? 0.35 : 0.08} />
              {isZone || n.data?.kind === 'unzoned' ? (
                <>
                  <path d={`M0 ${-h} L${w} 0 L0 ${h} L${-w} 0 Z`} fill={alpha(color, dark ? 0.35 : 0.22)} stroke={color} strokeWidth={(selected?.kind === 'zone' && selected.id === zone?.id) || hover === n.id ? 3 : 1.5} strokeDasharray={isZone ? undefined : '6 4'} />
                  <path d={`M${-w} 0 L0 ${h} L0 ${h + 10} L${-w} 10 Z`} fill={shade(color, -0.05)} opacity={0.85} />
                  <path d={`M${w} 0 L0 ${h} L0 ${h + 10} L${w} 10 Z`} fill={shade(color, -0.35)} opacity={0.9} />
                  {cubePos.map((c, i) => <Cube key={i} x={c.x} y={c.y} s={cubeS} color={isZone ? color : '#B4B2A9'} />)}
                  {members > MAX_CUBES && (
                    <text x={w * 0.55} y={-h * 0.15} textAnchor='middle' style={{ fontSize: 12, fontWeight: 700, fill: ink }}>{L.more(members - MAX_CUBES)}</text>
                  )}
                </>
              ) : (
                <>
                  <ellipse cx={0} cy={0} rx={w} ry={h} fill='none' stroke={dark ? '#7C8AA3' : '#9AA5B8'} strokeDasharray='5 4' strokeWidth={1.5} />
                  <text x={0} y={6} textAnchor='middle' style={{ fontSize: 20, fill: sub }}>⊕</text>
                </>
              )}
            </g>
          )
        })}

        {/* 통신 다리 — 받침판 위로 솟은 곡선 (같은 두 곳 사이 선이 여럿이면 높이를 달리함) */}
        {bridges.map(br => {
          const on = lit(br.e)
          const strong = focusEdge === br.e.id
          return (
            <Tooltip key={br.e.id} title={tipOf(br)} slotProps={EDGE_CARD_TOOLTIP} followCursor disableInteractive>
              <g data-testid={`iso-edge-${br.e.id}`} data-kind={br.kind} style={{ cursor: onSelectEdge ? 'pointer' : 'default', opacity: on ? 1 : 0.12, transition: 'opacity .2s' }} {...edgeHandlers(br.e.id)}>
                <path d={br.d} fill='none' stroke='transparent' strokeWidth={14} />
                <path d={br.d} fill='none' stroke={br.color} strokeWidth={strong ? br.width + 1.5 : br.width} strokeLinecap='round'
                  strokeDasharray={br.kind === 'unprotected' || br.kind === 'outside' ? '8 6' : br.kind === 'exception' ? '2 5' : undefined}
                  markerEnd={`url(#iso-arrow-${br.e.id})`} opacity={0.92} />
              </g>
            </Tooltip>
          )
        })}

        {/* 이름표 (선 위에 — 선이 이름을 가리지 않게) */}
        {order.map(n => {
          const p = at.get(n.id)!
          const { isZone, members, h, label, tagW, color } = look.get(n.id)!
          const { onMouseEnter, onMouseLeave, onClick, style } = nodeHandlers(n)
          return (
            <g key={n.id} transform={`translate(${p.x} ${p.y + h + 34})`} onMouseEnter={onMouseEnter} onMouseLeave={onMouseLeave} onClick={onClick} style={style}>
              <rect x={-tagW / 2} y={-12} width={tagW} height={24} rx={12} fill={paper} stroke={isZone ? color : dark ? '#3A4660' : '#D6DCE6'} strokeWidth={1.2} />
              {isZone && <circle cx={-tagW / 2 + 12} cy={0} r={4} fill={color} />}
              <text x={isZone ? 6 : 0} y={4} textAnchor='middle' style={{ fontSize: 12, fontWeight: 700, fill: ink }}>{label}</text>
              {isZone && members > 0 && <text x={0} y={27} textAnchor='middle' style={{ fontSize: 11, fill: sub }}>VM {members}</text>}
            </g>
          )
        })}

        {/* 선 글자 — 기존 지도처럼 흰 바탕 · 선 색 테두리, 겹치면 숨김 */}
        {bridges.map(br => {
          const box = placed.get(br.e.id)
          if (!box) return null
          const on = lit(br.e)
          const dashed = br.kind === 'unprotected' || br.kind === 'exception' || br.kind === 'outside'
          return (
            <Tooltip key={br.e.id} title={tipOf(br)} slotProps={EDGE_CARD_TOOLTIP} disableInteractive>
              <g data-testid={`iso-label-${br.e.id}`} transform={`translate(${box.x} ${box.y})`} style={{ cursor: onSelectEdge ? 'pointer' : 'default', opacity: on ? 1 : 0.15, transition: 'opacity .2s' }} {...edgeHandlers(br.e.id)}>
                <rect x={-box.w / 2} y={-box.h / 2} width={box.w} height={box.h} rx={5} fill={paper} stroke={br.color} strokeWidth={focusEdge === br.e.id ? 2 : 1.2} strokeDasharray={dashed ? '4 3' : undefined} />
                {br.kind === 'blocked' && <text x={-box.w / 2 + 8} y={4} style={{ fontSize: 11, fontWeight: 700, fill: br.color }}>✕</text>}
                <text x={br.kind === 'blocked' ? 5 : 0} y={4} textAnchor='middle' style={{ fontSize: 11, fontWeight: 600, fill: ink }}>{br.tag}</text>
              </g>
            </Tooltip>
          )
        })}
      </Box>
      <Typography sx={{ position: 'absolute', left: 12, bottom: 10, fontSize: '0.72rem', color: 'text.secondary', bgcolor: alpha(theme.palette.background.paper, 0.85), px: 1, py: 0.25, borderRadius: 1 }}>{L.hint}</Typography>
    </Box>
  )
}
