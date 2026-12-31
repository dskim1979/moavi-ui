// MOAVI 흐름 한눈에 — 그림 배치 (화면과 분리, 시험 대상)
//  영역은 격자(보내는 쪽이 앞, 한 줄에 최대 4곳)로, 선은 영역 사이 통로(세로 · 가로 빈 길)를 따라 꺾여 감
//  선마다 상자 가장자리에 붙는 자리를 따로 · 같은 통로를 지나는 선은 칸을 달리해 서로 겹치지 않게
//  막힌 흐름은 목적지 영역 경계에서 끝남 (그 자리에 ✕)
//  같은 두 곳 사이 흐름(오가는 방향 · 판정이 달라도)은 선 하나로 — 가장 나쁜 판정의 색, 양쪽 끝에 화살표나 ✕
//  선이 많으면 이름표는 스캔 의심에만 늘 붙이고, 나머지는 마우스를 올렸을 때
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/enterprise/network/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { placeLabel, textWidth, type Box as LabelBox, type Pt } from './mapLabels'
import type { PulseEnd, PulseLink, PulseModel } from './flowPulse'

export const TILE_W = 224
export const UNZ_W = 168
export const HEAD = 48
export const VM_H = 36
export const VM_GAP = 6
const TILE_PAD = 12
const MORE_H = 26
const GY_FULL = 84
const RAIL_W = 124
const RAIL_H = 60
const RAIL_GAP = 96
const MARGIN = 24
const TOP = 56
const LANE = 9

export type Rect = { x0: number; y0: number; x1: number; y1: number }
export type TilePlace = Rect & { id: string; col: number; row: number }
export type Side = 'l' | 'r' | 't' | 'b'
export type Routed = {
  /** 이 선의 대표 흐름 (가장 나쁜 판정) */
  link: PulseLink
  /** 같은 두 곳 사이의 모든 흐름 (대표 포함) */
  links: PulseLink[]
  /** 거꾸로(도착 → 출발) 가는 흐름 */
  back: PulseLink[]
  start: Pt
  pts: Pt[]
  d: string
  /** 끝(목적지 경계) — 막힌 흐름의 ✕ 자리 */
  end: Pt
  endSide: Side
  label: LabelBox | null
  /** 이름표를 늘 보이지 않고 마우스를 올렸을 때만 */
  quiet: boolean
  text: string
}
export type GridLayout = {
  tiles: Map<string, TilePlace>
  external: Rect | null
  outside: Rect | null
  others: TilePlace | null
  width: number
  height: number
  routes: Routed[]
  cols: number
}

/** 영역 타일의 높이 — VM 줄 수 (+N 줄) 만큼 */
export function tileHeight(vms: number, more: boolean) {
  return HEAD + Math.max(1, vms) * (VM_H + VM_GAP) + (more ? MORE_H : 0) + TILE_PAD - VM_GAP
}

/** 한 줄의 영역 수: 영역 수에 맞춰 (3곳까지 한 줄, 그 뒤 가로가 조금 긴 격자, 최대 4) */
export const gridCols = (n: number) => (n <= 3 ? Math.max(1, n) : Math.min(4, Math.ceil(Math.sqrt(n * 1.5))))

type Box = Rect & { col: number; row: number; key: string }

/** 선의 이름표 글자 — 화면이 정함 (포트 종류 이름은 언어마다) */
export type LabelOf = (l: PulseLink) => string

/** `compact`: 영역 타일에 VM 줄 없이 머리만 (현황의 작은 지도) */
export function pulseGrid(model: PulseModel, labelOf: LabelOf, expandable: ReadonlySet<string> = new Set(model.expandable), compact = false): GridLayout {
  // 작은 지도: 타일이 낮은 만큼 줄 사이를 넓혀 세로 자리를 씀
  const small = HEAD + 20
  const GY = compact ? 150 : GY_FULL
  // 같은 두 곳 사이 흐름을 한 묶음으로 (모델의 선 순서 = 차단 먼저, 그래서 첫 흐름이 대표)
  const ek = (e: PulseEnd) => `${e.kind}:${e.zone ?? ''}`
  const bundles = new Map<string, PulseLink[]>()
  for (const l of model.links) {
    if (ek(l.from) === ek(l.to)) continue
    const k = [ek(l.from), ek(l.to)].sort().join('~')
    bundles.set(k, [...(bundles.get(k) ?? []), l])
  }
  // 묶음이 많으면 통로를 넓힘 (선마다 칸이 필요)
  const GX = Math.min(170, 96 + Math.max(0, bundles.size - 8) * 5)
  const labelAll = bundles.size <= 10
  const regular = model.zones.filter(z => !z.unzoned)
  const unz = model.zones.find(z => z.unzoned) ?? null
  const hasOthers = model.links.some(l => l.from.kind === 'others' || l.to.kind === 'others')
  const cells = regular.length + (hasOthers ? 1 : 0)
  const cols = gridCols(cells)
  const rows = Math.max(1, Math.ceil(cells / cols))
  const heightOf = (id: string) => {
    const z = model.zones.find(x => x.id === id)
    if (compact) return small
    return z ? tileHeight(z.vms.length, expandable.has(z.id)) : tileHeight(1, false)
  }
  // 줄 높이: 그 줄에서 가장 큰 타일
  const rowH = Array.from({ length: rows }, (_, r) => Math.max(compact ? small : tileHeight(1, false), ...regular.slice(r * cols, r * cols + cols).map(z => heightOf(z.id))))
  const rowY = rowH.map((_, r) => TOP + rowH.slice(0, r).reduce((s, h) => s + h + GY, 0))
  const hasLeft = model.external || !!unz
  const leftW = unz ? UNZ_W : model.external ? RAIL_W : 0
  const gridX0 = hasLeft ? MARGIN + leftW + RAIL_GAP : MARGIN
  const colX = (c: number) => gridX0 + c * (TILE_W + GX)
  const gridX1 = colX(cols - 1) + TILE_W

  const tiles = new Map<string, TilePlace>()
  regular.forEach((z, i) => {
    const col = i % cols, row = Math.floor(i / cols)
    tiles.set(z.id, { id: z.id, col, row, x0: colX(col), y0: rowY[row], x1: colX(col) + TILE_W, y1: rowY[row] + heightOf(z.id) })
  })
  let others: TilePlace | null = null
  if (hasOthers) {
    const i = regular.length, col = i % cols, row = Math.floor(i / cols)
    others = { id: 'others', col, row, x0: colX(col), y0: rowY[row], x1: colX(col) + TILE_W, y1: rowY[row] + Math.min(rowH[row], compact ? small : tileHeight(2, false)) }
  }
  const external: Rect | null = model.external ? { x0: MARGIN + (leftW - RAIL_W) / 2, y0: TOP + 8, x1: MARGIN + (leftW - RAIL_W) / 2 + RAIL_W, y1: TOP + 8 + RAIL_H } : null
  if (unz) {
    const y0 = external ? external.y1 + 44 : TOP
    tiles.set(unz.id, { id: unz.id, col: -1, row: 0, x0: MARGIN, y0, x1: MARGIN + UNZ_W, y1: y0 + heightOf(unz.id) })
  }
  const outside: Rect | null = model.outside ? { x0: gridX1 + RAIL_GAP, y0: TOP + 8, x1: gridX1 + RAIL_GAP + RAIL_W, y1: TOP + 8 + RAIL_H } : null

  // 줄 번호: 세로 가운데가 든 줄 (옆 기둥의 상자도)
  const rowAt = (y: number) => { let r = 0; for (let i = 0; i < rows; i++) if (y >= rowY[i] - GY / 2) r = i; return r }
  const boxOf = (e: PulseEnd): Box | null => {
    if (e.kind === 'external' && external) return { ...external, col: -1, row: 0, key: 'external' }
    if (e.kind === 'outside' && outside) return { ...outside, col: cols, row: 0, key: 'outside' }
    if (e.kind === 'others' && others) return { ...others, key: 'others' }
    const t = e.zone ? tiles.get(e.zone) : undefined
    if (!t) return null
    return { ...t, row: t.col === -1 ? rowAt((t.y0 + t.y1) / 2) : t.row, key: `zone:${t.id}` }
  }
  // 통로 자리: 세로 통로 c 는 열 c-1 과 c 사이 (c = 0 은 왼쪽 기둥과 첫 열 사이), 가로 통로 r 은 줄 r-1 과 r 사이 (r = 0 은 맨 위)
  const vGutterX = (g: number) => (g <= 0 ? gridX0 - RAIL_GAP / 2 : g >= cols ? gridX1 + RAIL_GAP / 2 : colX(g) - GX / 2)
  const hGutterY = (g: number) => (g <= 0 ? TOP - 30 : g >= rows ? rowY[rows - 1] + rowH[rows - 1] + GY / 2 : rowY[g] - GY / 2)

  // 1) 길 정하기: 나가는 면 · 들어가는 면 · 지나는 통로
  type Plan = { link: PulseLink; links: PulseLink[]; a: Box; b: Box; out: Side; in: Side; v1?: number; h?: number; v2?: number; vMid?: number }
  const plans: Plan[] = []
  for (const links of bundles.values()) {
    const link = links[0]
    const a = boxOf(link.from), b = boxOf(link.to)
    if (!a || !b || a.key === b.key) continue
    const dx = b.col - a.col, dy = b.row - a.row
    if (dx !== 0) {
      const s = Math.sign(dx)
      const out: Side = s > 0 ? 'r' : 'l', inn: Side = s > 0 ? 'l' : 'r'
      const v1 = s > 0 ? a.col + 1 : a.col, v2 = s > 0 ? b.col : b.col + 1
      if (Math.abs(dx) === 1 || v1 === v2) {
        // 바로 옆 열: 통로 하나에서 꺾음
        plans.push({ link, links, a, b, out, in: inn, vMid: v1 })
      } else {
        // 건너뜀: 가로 통로로 넘어감 (같은 줄이면 그 줄 위, 다른 줄이면 그쪽 줄 사이)
        const h = dy === 0 ? a.row : dy > 0 ? a.row + 1 : a.row
        plans.push({ link, links, a, b, out, in: inn, v1, h, v2 })
      }
    } else {
      // 같은 열: 위아래 바로면 가로 통로에서 꺾고, 멀면 오른쪽 세로 통로로
      if (Math.abs(dy) === 1) plans.push({ link, links, a, b, out: dy > 0 ? 'b' : 't', in: dy > 0 ? 't' : 'b', h: dy > 0 ? a.row + 1 : a.row })
      else plans.push({ link, links, a, b, out: 'r', in: 'r', vMid: a.col + 1 })
    }
  }

  // 2) 상자 면마다 붙는 자리 (다른 끝 쪽 순서대로 고르게), 통로마다 칸
  const sideKey = (bx: Box, s: Side) => `${bx.key}|${s}`
  const ends = new Map<string, { plan: Plan; which: 'a' | 'b'; toward: number }[]>()
  const addEnd = (bx: Box, s: Side, plan: Plan, which: 'a' | 'b', other: Box) => {
    const k = sideKey(bx, s)
    const toward = s === 'l' || s === 'r' ? (other.y0 + other.y1) / 2 : (other.x0 + other.x1) / 2
    ends.set(k, [...(ends.get(k) ?? []), { plan, which, toward }])
  }
  for (const p of plans) { addEnd(p.a, p.out, p, 'a', p.b); addEnd(p.b, p.in, p, 'b', p.a) }
  const slot = new Map<string, number>()
  for (const [k, list] of ends) {
    const [key, s] = [k.slice(0, k.lastIndexOf('|')), k.slice(k.lastIndexOf('|') + 1) as Side]
    const bx = list[0].which === 'a' ? list[0].plan.a : list[0].plan.b
    void key
    list.sort((p, q) => p.toward - q.toward)
    const vertical = s === 'l' || s === 'r'
    const lo = vertical ? bx.y0 + Math.min(HEAD, (bx.y1 - bx.y0) / 3) : bx.x0 + 22
    const hi = vertical ? bx.y1 - 14 : bx.x1 - 22
    list.forEach((e, i) => slot.set(`${e.plan.link.id}|${e.which}`, list.length === 1 ? (vertical ? Math.min((lo + hi) / 2, bx.y0 + HEAD + VM_H / 2 + 4) : (lo + hi) / 2) : lo + ((hi - lo) * i) / (list.length - 1)))
  }
  const laneCount = new Map<string, number>()
  const lane = (k: string) => {
    const i = laneCount.get(k) ?? 0
    laneCount.set(k, i + 1)
    return (i % 2 ? 1 : -1) * Math.ceil(i / 2) * LANE
  }

  // 3) 좌표
  const taken: LabelBox[] = [
    ...[...tiles.values(), ...(others ? [others] : [])].map(t => ({ x: (t.x0 + t.x1) / 2, y: (t.y0 + t.y1) / 2, w: t.x1 - t.x0 + 4, h: t.y1 - t.y0 + 4 })),
    ...[external, outside].filter(Boolean).map(r => ({ x: (r!.x0 + r!.x1) / 2, y: (r!.y0 + r!.y1) / 2, w: r!.x1 - r!.x0 + 4, h: r!.y1 - r!.y0 + 4 })),
  ]
  const at = (bx: Box, s: Side, v: number): Pt => (s === 'l' ? { x: bx.x0, y: v } : s === 'r' ? { x: bx.x1, y: v } : s === 't' ? { x: v, y: bx.y0 } : { x: v, y: bx.y1 })
  const routes: Routed[] = plans.map(p => {
    const A = at(p.a, p.out, slot.get(`${p.link.id}|a`)!)
    const B = at(p.b, p.in, slot.get(`${p.link.id}|b`)!)
    const pts: Pt[] = [A]
    if (p.vMid !== undefined && (p.out === 'l' || p.out === 'r')) {
      const x = vGutterX(p.vMid) + lane(`v${p.vMid}`)
      pts.push({ x, y: A.y }, { x, y: B.y })
    } else if (p.v1 !== undefined) {
      const x1 = vGutterX(p.v1) + lane(`v${p.v1}`)
      const y = hGutterY(p.h!) + lane(`h${p.h}`)
      const x2 = vGutterX(p.v2!) + lane(`v${p.v2}`)
      pts.push({ x: x1, y: A.y }, { x: x1, y }, { x: x2, y }, { x: x2, y: B.y })
    } else if (p.h !== undefined) {
      const y = hGutterY(p.h) + lane(`h${p.h}`)
      pts.push({ x: A.x, y }, { x: B.x, y })
    }
    pts.push(B)
    const clean = pts.filter((q, i) => i === 0 || Math.abs(q.x - pts[i - 1].x) + Math.abs(q.y - pts[i - 1].y) > 0.5)
    const text = labelOf(p.link)
    const w = textWidth(text, 11.5) + (p.link.scan ? 30 : 24)
    const quiet = !labelAll && !p.link.scan
    if (quiet) {
      const q = labelPoint(clean, 0.5)
      return { link: p.link, links: p.links, back: p.links.filter(l => ek(l.from) !== ek(p.link.from)), pts: clean, d: roundedPath(clean, 10), start: A, end: B, endSide: p.in, label: { x: q.x, y: q.y, w, h: 20 }, quiet, text }
    }
    // 가장 긴 마디 위 → 선 전체 어디든 → 그래도 없으면 통로 가운데에 (이름표를 빼먹지 않음)
    const label = placeLabel(t => labelPoint(clean, t), w, 20, taken) ?? placeLabel(t => alongPath(clean, t), w, 20, taken)
      ?? (() => { const q = alongPath(clean, 0.5); const box = { x: q.x, y: q.y, w, h: 20 }; taken.push(box); return box })()
    return { link: p.link, links: p.links, back: p.links.filter(l => ek(l.from) !== ek(p.link.from)), pts: clean, d: roundedPath(clean, 10), start: A, end: B, endSide: p.in, label, quiet, text }
  })

  const all: number[][] = [
    [...tiles.values()].map(t => t.x1), [...tiles.values()].map(t => t.y1),
    routes.flatMap(r => r.pts.map(q => q.x)), routes.flatMap(r => r.pts.map(q => q.y)),
  ]
  const width = Math.max(gridX1, outside?.x1 ?? 0, ...all[0], ...all[2]) + MARGIN
  const height = Math.max(rowY[rows - 1] + rowH[rows - 1], ...all[1], ...all[3], ...routes.map(r => (r.label ? r.label.y + 12 : 0))) + MARGIN
  return { tiles, external, outside, others, width, height, routes, cols }
}

/** 이름표 자리 후보: 선의 가장 긴 가로 · 세로 마디 위 (t = 0..1 은 그 마디 안) */
function labelPoint(pts: Pt[], t: number): Pt {
  let best = 0, len = -1
  for (let i = 1; i < pts.length; i++) {
    const l = Math.abs(pts[i].x - pts[i - 1].x) + Math.abs(pts[i].y - pts[i - 1].y)
    // 가로 마디를 더 좋아함 (글자가 선 위에 얹힘)
    const score = l * (pts[i].y === pts[i - 1].y ? 1.4 : 1)
    if (score > len) { len = score; best = i }
  }
  const a = pts[best - 1] ?? pts[0], b = pts[best] ?? pts[0]
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }
}

/** 선 전체 길이에서 t (0..1) 자리 */
function alongPath(pts: Pt[], t: number): Pt {
  const lens = pts.slice(1).map((q, i) => Math.abs(q.x - pts[i].x) + Math.abs(q.y - pts[i].y))
  let left = lens.reduce((s, l) => s + l, 0) * t
  for (let i = 0; i < lens.length; i++) {
    if (left <= lens[i] || i === lens.length - 1) {
      const k = lens[i] ? Math.min(1, left / lens[i]) : 0
      return { x: pts[i].x + (pts[i + 1].x - pts[i].x) * k, y: pts[i].y + (pts[i + 1].y - pts[i].y) * k }
    }
    left -= lens[i]
  }
  return pts[0]
}

/** 꺾이는 곳을 둥글게 (r 만큼) */
export function roundedPath(pts: Pt[], r: number): string {
  if (pts.length < 2) return ''
  let d = `M${pts[0].x.toFixed(1)},${pts[0].y.toFixed(1)}`
  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i - 1], c = pts[i], n = pts[i + 1]
    const l1 = Math.hypot(c.x - p.x, c.y - p.y), l2 = Math.hypot(n.x - c.x, n.y - c.y)
    const k = Math.min(r, l1 / 2, l2 / 2)
    const a = { x: c.x - ((c.x - p.x) / (l1 || 1)) * k, y: c.y - ((c.y - p.y) / (l1 || 1)) * k }
    const b = { x: c.x + ((n.x - c.x) / (l2 || 1)) * k, y: c.y + ((n.y - c.y) / (l2 || 1)) * k }
    d += ` L${a.x.toFixed(1)},${a.y.toFixed(1)} Q${c.x.toFixed(1)},${c.y.toFixed(1)} ${b.x.toFixed(1)},${b.y.toFixed(1)}`
  }
  const last = pts[pts.length - 1]
  return `${d} L${last.x.toFixed(1)},${last.y.toFixed(1)}`
}
