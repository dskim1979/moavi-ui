'use client'

// MOAVI 입체 구역 지도 — 영역은 색 받침판, VM 은 그 위 블록, 통신은 받침판 사이 곡선 다리
//  배치는 "간단히" 보기(compactGraph)가 잡은 열·줄을 비스듬한 격자로 옮김 — 단계(왼쪽 바깥 → 오른쪽 안쪽)가 그대로 살아 있음
//  누르면 기존 지도와 같은 패널(영역 · 연결)을 엶
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/enterprise/network/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useMemo, useState } from 'react'

import { useLocale } from 'next-intl'

import { Box, Typography, alpha, useTheme } from '@mui/material'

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
  const [hover, setHover] = useState<string | null>(null)

  const drawn = useMemo(() => nodes.filter(n => ['zone', 'boundary', 'unzoned'].includes(String(n.type)) || n.data?.kind === 'zone' || n.data?.kind === 'unzoned' || n.id === 'external' || n.id === 'outside'), [nodes])
  const at = useMemo(() => isoLayout(drawn), [drawn])

  const zoneOf = (n: IsoNode) => (n.data?.kind === 'zone' ? n.data.zone : null)
  const focusNode = selected?.kind === 'zone' ? `zone:${selected.id}` : hover
  const focusEdge = selected?.kind === 'edge' ? selected.id : null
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
  const minY = Math.min(...pts.map(p => p.y)) - 150, maxY = Math.max(...pts.map(p => p.y)) + 120
  const maxHits = Math.max(1, ...edges.map(e => Number(e.data?.hits) || 0))
  const ink = dark ? '#E8EDF5' : '#1F2633'

  // 뒤(위쪽)부터 그려야 앞의 받침판이 덮음
  const order = [...drawn].sort((a, b) => (at.get(a.id)!.y - at.get(b.id)!.y))

  return (
    <Box data-testid='zone-iso' sx={{ position: 'relative', flex: 1, minHeight: 0, overflow: 'auto', bgcolor: dark ? '#0F1626' : '#F6F8FC' }} onClick={onClear}>
      <Box component='svg' viewBox={`${minX} ${minY} ${maxX - minX} ${maxY - minY}`} sx={{ width: maxX - minX, maxWidth: '100%', height: 'auto', display: 'block', mx: 'auto', my: 2 }} role='img' aria-label={L.hint}>
        <defs>
          {Object.entries(EDGE).map(([k, c]) => (
            <marker key={k} id={`iso-arrow-${k}`} viewBox='0 0 10 10' refX='8' refY='5' markerWidth='5' markerHeight='5' orient='auto'><path d='M0,0 L10,5 L0,10 z' fill={c} /></marker>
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
          const zone = zoneOf(n)
          const isZone = !!zone
          const color = zone?.color || (n.data?.kind === 'unzoned' ? '#E24B4A' : '#8A94A6')
          const members: number = isZone ? Number(n.data.members) || 0 : n.data?.kind === 'unzoned' ? Number(n.data.count) || 0 : 0
          const w = isZone ? Math.min(110, 64 + Math.sqrt(members) * 12) : 54
          const h = w * (TILE_Y / TILE_X)
          const on = litNode(n.id)
          const label = isZone ? zone.name : n.data?.kind === 'unzoned' ? L.unzoned(members) : n.id === 'outside' ? L.outside : L.external
          const cubes = Math.min(MAX_CUBES, members)
          const cubeS = isZone ? 11 : 9
          // 블록은 받침판 위 두 줄로
          const cubePos = Array.from({ length: cubes }, (_, i) => {
            const r = Math.floor(i / 3), c = i % 3
            return { x: (c - 1) * 22 - r * 11, y: -8 + (c - 1) * 6 + r * 14 }
          })
          return (
            <g
              key={n.id}
              data-testid={`iso-node-${n.id}`}
              transform={`translate(${p.x} ${p.y})`}
              style={{ cursor: isZone && onSelectZone ? 'pointer' : 'default', opacity: on ? 1 : 0.28, transition: 'opacity .2s' }}
              onMouseEnter={() => setHover(n.id)}
              onMouseLeave={() => setHover(null)}
              onClick={ev => { ev.stopPropagation(); if (isZone && onSelectZone) onSelectZone(zone.id) }}
            >
              {/* 그림자 */}
              <ellipse cx={0} cy={h + 14} rx={w * 0.9} ry={h * 0.35} fill='#000' opacity={dark ? 0.35 : 0.08} />
              {isZone || n.data?.kind === 'unzoned' ? (
                <>
                  <path d={`M0 ${-h} L${w} 0 L0 ${h} L${-w} 0 Z`} fill={alpha(color, dark ? 0.35 : 0.22)} stroke={color} strokeWidth={selected?.kind === 'zone' && selected.id === zone?.id ? 3 : 1.5} strokeDasharray={isZone ? undefined : '6 4'} />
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
                  <text x={0} y={6} textAnchor='middle' style={{ fontSize: 20, fill: dark ? '#9AA5B8' : '#7C8AA3' }}>⊕</text>
                </>
              )}
              {/* 이름표 */}
              <g transform={`translate(0 ${h + 34})`}>
                <rect x={-Math.max(44, label.length * 4.6 + 18)} y={-13} width={Math.max(88, label.length * 9.2 + 36)} height={26} rx={13} fill={dark ? '#1B2436' : '#fff'} stroke={isZone ? color : dark ? '#3A4660' : '#D6DCE6'} strokeWidth={1.2} />
                {isZone && <circle cx={-Math.max(44, label.length * 4.6 + 18) + 13} cy={0} r={4.5} fill={color} />}
                <text x={isZone ? 6 : 0} y={4.5} textAnchor='middle' style={{ fontSize: 13, fontWeight: 700, fill: ink }}>{label}</text>
              </g>
              {isZone && members > 0 && (
                <text x={0} y={h + 62} textAnchor='middle' style={{ fontSize: 11, fill: dark ? '#9AA5B8' : '#667085' }}>VM {members}</text>
              )}
            </g>
          )
        })}

        {/* 통신 다리 — 받침판 위로 솟은 곡선 */}
        {edges.map(e => {
          const a = at.get(e.source), b = at.get(e.target)
          if (!a || !b) return null
          const kind = String(e.data?.kind || 'allowed')
          const color = EDGE[kind] ?? EDGE.allowed
          const hits = Number(e.data?.hits) || 0
          const width = 2 + (hits ? Math.min(6, Math.log10(hits + 1) * 2) : kind === 'allowed' ? 1.5 : 0)
          const lift = 70 + Math.abs(a.x - b.x) * 0.12
          const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2 - lift
          const on = lit(e)
          const label = String(e.data?.label || '')
          const tag = hits ? `${label} · ${hits >= 1000 ? `${(hits / 1000).toFixed(1)}k` : hits}` : label
          const lx = 0.25 * a.x + 0.5 * mx + 0.25 * b.x
          const ly = 0.25 * (a.y - 20) + 0.5 * my + 0.25 * (b.y - 20)
          return (
            <g
              key={e.id}
              data-testid={`iso-edge-${e.id}`}
              data-kind={kind}
              style={{ cursor: onSelectEdge ? 'pointer' : 'default', opacity: on ? 1 : 0.12, transition: 'opacity .2s' }}
              onClick={ev => { ev.stopPropagation(); onSelectEdge?.(e.id) }}
            >
              <path d={`M${a.x} ${a.y - 20} Q ${mx} ${my} ${b.x} ${b.y - 20}`} fill='none' stroke='transparent' strokeWidth={16} />
              <path d={`M${a.x} ${a.y - 20} Q ${mx} ${my} ${b.x} ${b.y - 20}`} fill='none' stroke={color} strokeWidth={width} strokeLinecap='round'
                strokeDasharray={kind === 'unprotected' || kind === 'outside' ? '8 6' : kind === 'exception' ? '2 5' : undefined}
                markerEnd={`url(#iso-arrow-${kind in EDGE ? kind : 'allowed'})`} opacity={0.92} />
              {tag && (
                <g transform={`translate(${lx} ${ly})`}>
                  <rect x={-(tag.length * 3.6 + 12)} y={-11} width={tag.length * 7.2 + 24} height={22} rx={11} fill={color} />
                  {kind === 'blocked' && <text x={-(tag.length * 3.6 + 2)} y={4} style={{ fontSize: 11, fill: '#fff' }}>✕</text>}
                  <text x={kind === 'blocked' ? 5 : 0} y={4} textAnchor='middle' style={{ fontSize: 11, fontWeight: 700, fill: '#fff' }}>{tag}</text>
                </g>
              )}
            </g>
          )
        })}
      </Box>
      <Typography sx={{ position: 'absolute', left: 12, bottom: 10, fontSize: '0.72rem', color: 'text.secondary', bgcolor: alpha(theme.palette.background.paper, 0.85), px: 1, py: 0.25, borderRadius: 1 }}>{L.hint}</Typography>
    </Box>
  )
}
