'use client'

// MOAVI 쿠버네티스 — 클러스터를 입체로: 받침이 클러스터, 기둥이 노드, 채워진 높이가 메모리 사용률
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useId } from 'react'

import type { DashNode } from '@/lib/moavi/kube/dashboard'

/** [밝은 면, 중간 면, 어두운 면]. 무대는 두 화면 모드 모두 어두운 색이라 하나로 충분함 */
export const TONES: Record<string, [string, string, string]> = {
  ok: ['#7cd4ff', '#2f9bf0', '#1a5fc0'], warn: ['#ffe08a', '#fbb315', '#b97805'], bad: ['#ffa3a0', '#f2504f', '#a82329'], idle: ['#8b9bb8', '#5d6d8c', '#414e69'],
}
const W = 18
const H = 9
const GAP = 1.45
const TALL = 66
export const MOST = 25

const pts = (list: [number, number][]) => list.map(p => p.map(n => n.toFixed(1)).join(',')).join(' ')
/** 바닥 가운데가 (x, y), 아래 z0 에서 위 z1 까지인 기둥의 왼쪽·오른쪽·윗면 */
const faces = (x: number, y: number, w: number, h: number, z0: number, z1: number) => ({
  left: pts([[x - w, y - z0], [x, y + h - z0], [x, y + h - z1], [x - w, y - z1]]),
  right: pts([[x + w, y - z0], [x, y + h - z0], [x, y + h - z1], [x + w, y - z1]]),
  top: pts([[x, y - h - z1], [x + w, y - z1], [x, y + h - z1], [x - w, y - z1]]),
})

export function ClusterScene({ nodes, level, label, height = 190 }: { nodes: DashNode[] | null; level: string; label: string; height?: number }) {
  const uid = useId().replace(/[^\w-]/g, '')
  // 너무 많으면 문제가 있는 노드부터
  const shown = nodes ? (nodes.length > MOST ? [...nodes].sort((a, b) => Number(a.level === 'ok') - Number(b.level === 'ok') || b.bad - a.bad).slice(0, MOST) : nodes) : []
  const cols = Math.max(1, Math.ceil(Math.sqrt(shown.length)))
  const rows = Math.max(1, Math.ceil(shown.length / cols))
  const at = (i: number, j: number): [number, number] => [(i - j) * W * GAP, (i + j) * H * GAP]
  const [px, py] = [(cols + rows) * W * GAP * 0.5 + 14, (cols + rows) * H * GAP * 0.5 + 7]
  const [cx, cy] = at((cols - 1) / 2, (rows - 1) / 2)
  const slab = faces(cx, cy, px, py, -9, 0)
  const edge = TONES[level] ?? TONES.idle
  const half = Math.max(px + 10, 92)
  const top = cy - py - TALL - 24
  const bottom = cy + py + 30

  return (
    <svg role='img' aria-label={label} viewBox={`${cx - half} ${top} ${half * 2} ${bottom - top}`} width='100%' height={height} style={{ display: 'block', overflow: 'visible' }}>
      <defs>
        <radialGradient id={`${uid}g`}><stop offset='0' stopColor={edge[1]} stopOpacity='.55' /><stop offset='1' stopColor={edge[1]} stopOpacity='0' /></radialGradient>
        <linearGradient id={`${uid}s`} x1='0' y1='0' x2='1' y2='1'><stop offset='0' stopColor='#2b4a86' /><stop offset='1' stopColor='#142a57' /></linearGradient>
        {Object.entries(TONES).map(([k, [a, b, c]]) => (
          <g key={k}>
            <linearGradient id={`${uid}${k}l`} x1='0' y1='0' x2='0' y2='1'><stop offset='0' stopColor={b} /><stop offset='1' stopColor={c} /></linearGradient>
            <linearGradient id={`${uid}${k}r`} x1='0' y1='0' x2='0' y2='1'><stop offset='0' stopColor={a} /><stop offset='1' stopColor={b} /></linearGradient>
          </g>
        ))}
      </defs>
      <ellipse className={level === 'bad' ? 'moavi-kube-pulse' : undefined} cx={cx} cy={cy + 9} rx={px * 1.25} ry={py * 1.45} fill={`url(#${uid}g)`} />
      <polygon points={slab.left} fill='#0d1f45' /><polygon points={slab.right} fill='#112853' />
      <polygon points={slab.top} fill={`url(#${uid}s)`} stroke={edge[1]} strokeWidth='1.4' strokeDasharray={nodes ? undefined : '5 5'} />
      {!nodes && <text x={cx} y={cy + 5} textAnchor='middle' fontSize='18' fontWeight='700' fill={edge[0]}>×</text>}
      {shown.map((n, i) => ({ n, i: i % cols, j: Math.floor(i / cols) })).sort((a, b) => a.i + a.j - b.i - b.j).map(({ n, i, j }) => {
        const [x, y] = at(i, j)
        const tone = TONES[n.level] ? n.level : 'idle'
        const full = n.status === 'Ready' ? Math.max(4, (n.memory / 100) * TALL) : 4
        const glass = faces(x, y, W, H, 0, TALL)
        const fill = faces(x, y, W, H, 0, full)

        return (
          <g key={n.name} data-node={n.name}>
            <title>{`${n.name} · CPU ${Math.round(n.cpu)}% · ${Math.round(n.memory)}%`}</title>
            <polygon points={fill.left} fill={`url(#${uid}${tone}l)`} /><polygon points={fill.right} fill={`url(#${uid}${tone}r)`} /><polygon points={fill.top} fill={TONES[tone][0]} />
            <g fill={TONES[tone][0]} fillOpacity='.1' stroke={TONES[tone][0]} strokeOpacity='.55' strokeWidth='.8' strokeLinejoin='round'><polygon points={glass.left} /><polygon points={glass.right} /><polygon points={glass.top} fillOpacity={n.control ? 0.75 : 0.16} /></g>
            {n.bad > 0 && <g><circle cx={x} cy={y - TALL - 13} r='9' fill='#c92a2f' stroke='#fff' strokeWidth='1.2' /><text x={x} y={y - TALL - 9.4} textAnchor='middle' fontSize='10' fontWeight='700' fill='#fff'>{n.bad > 99 ? '99' : n.bad}</text></g>}
          </g>
        )
      })}
      {nodes && nodes.length > MOST && <text x={cx} y={cy + py + 24} textAnchor='middle' fontSize='11' fill='#b9c8e6'>+{nodes.length - MOST}</text>}
    </svg>
  )
}

/** 고리 모양 사용률. 무대 위에서만 씀 */
export function Ring({ value, label, note, level, size = 104 }: { value: number | null; label: string; note?: string; level: string; size?: number }) {
  const uid = useId().replace(/[^\w-]/g, '')
  const [a, b] = TONES[level] ?? TONES.idle
  const r = 42
  const len = 2 * Math.PI * r
  const p = Math.min(100, Math.max(0, value ?? 0))
  const text = value === null ? '—' : `${Math.round(value)}`

  return (
    <div style={{ textAlign: 'center', minWidth: 0 }}>
      <svg role='img' aria-label={`${label} ${text}${value === null ? '' : '%'}`} viewBox='0 0 104 104' width={size} height={size} style={{ maxWidth: '100%' }}>
        <defs><linearGradient id={uid} x1='0' y1='1' x2='1' y2='0'><stop offset='0' stopColor={b} /><stop offset='1' stopColor={a} /></linearGradient></defs>
        <circle cx='52' cy='52' r={r} fill='none' stroke='#ffffff' strokeOpacity='.12' strokeWidth='9' />
        {p > 0 && <circle cx='52' cy='52' r={r} fill='none' stroke={`url(#${uid})`} strokeWidth='9' strokeLinecap='round' strokeDasharray={`${(p / 100) * len} ${len}`} transform='rotate(-90 52 52)' style={{ transition: 'stroke-dasharray .6s' }} />}
        <text x='52' y='59' textAnchor='middle' fontSize='24' fontWeight='700' fill='#fff'>{text}{value !== null && <tspan fontSize='12' fill='#b9c8e6'>%</tspan>}</text>
      </svg>
      <div style={{ fontSize: 13, fontWeight: 600, color: '#fff' }}>{label}</div>
      {note && <div style={{ fontSize: 12, color: '#b9c8e6' }}>{note}</div>}
    </div>
  )
}
