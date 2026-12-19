// MOAVI 지도 — 좌표·묶기·이름표 자리 계산 (화면 없이 시험할 수 있게 따로)
//  메르카토르, 가운데 경도 150°, 위아래를 눌러(TILT) 비스듬히 본 모습. 화면 배율 k = 라디안당 px
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/map/ 로 복사합니다. 수정은 moavi/overlay 에서.

export const LON0 = 150
export const TILT = 0.82
export const MAX_K = 40_000
/** 이보다 크게 보면 한반도·일본을 자세한 자료로, 이름표는 사용률이 있는 카드로 */
export const DETAIL_K = 1500

export type Point = { x: number; y: number }
export type View = { cx: number; cy: number; k: number }
export type Size = { w: number; h: number }
export type Bounds = { west: number; south: number; east: number; north: number }

const RAD = Math.PI / 180
const MAX_LAT = 84

/** 경도·위도 → 펼친 좌표(라디안) */
export function project(lat: number, lng: number): Point {
  const x = ((((lng - LON0 + 180) % 360) + 360) % 360) - 180
  const phi = Math.max(-MAX_LAT, Math.min(MAX_LAT, lat)) * RAD

  return { x: x * RAD, y: -Math.log(Math.tan(Math.PI / 4 + phi / 2)) }
}

export function toScreen(p: Point, v: View, s: Size): Point {
  return { x: s.w / 2 + (p.x - v.cx) * v.k, y: s.h / 2 + (p.y - v.cy) * v.k * TILT }
}

export const REGIONS: Record<'korea' | 'asia', Bounds> = {
  korea: { west: 124.3, south: 32.9, east: 132.1, north: 38.9 },
  asia: { west: 92, south: -9, east: 150, north: 47 },
}

export function inBounds(lat: number, lng: number, b: Bounds): boolean {
  return lat >= b.south && lat <= b.north && lng >= b.west && lng <= b.east
}

/** 세계가 가로로 꽉 차는 배율 */
export const minK = (s: Size) => Math.max(s.w, 1) / (2 * Math.PI)

/** 배율은 정해진 범위로, 지도 끝 바깥은 보이지 않게 */
export function clampView(v: View, s: Size): View {
  const k = Math.max(minK(s), Math.min(MAX_K, v.k))
  const mx = Math.max(0, Math.PI - s.w / 2 / k)
  const top = project(82, LON0).y, bottom = project(-58, LON0).y
  const half = s.h / 2 / k / TILT
  const cy = bottom - top <= half * 2 ? (top + bottom) / 2 : Math.max(top + half, Math.min(bottom - half, v.cy))

  return { k, cx: Math.max(-mx, Math.min(mx, v.cx)), cy }
}

export function worldView(s: Size): View {
  return clampView({ cx: 0, cy: project(25, LON0).y, k: 0 }, s)
}

function fitPoints(points: Point[], s: Size, pad: { x: number; y: number }, maxK: number): View {
  const xs = points.map(p => p.x), ys = points.map(p => p.y)
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys)
  const w = Math.max(s.w - pad.x * 2, s.w * 0.3), h = Math.max(s.h - pad.y * 2, s.h * 0.3)
  const k = Math.min(maxK, w / Math.max(x1 - x0, 1e-9), h / Math.max((y1 - y0) * TILT, 1e-9))

  return clampView({ cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, k }, s)
}

export function fitBounds(b: Bounds, s: Size): View {
  return fitPoints([project(b.north, b.west), project(b.south, b.east)], s, { x: 0, y: 8 }, MAX_K)
}

/** 처음 모습: 모두 국내면 한국 전체, 아니면 모든 센터가 들어오게 */
export function fitSites(sites: Array<{ lat: number; lng: number }>, s: Size): View {
  if (sites.length === 0) return worldView(s)
  if (sites.every(p => inBounds(p.lat, p.lng, REGIONS.korea))) return fitBounds(REGIONS.korea, s)

  return fitPoints(sites.map(p => project(p.lat, p.lng)), s, { x: Math.min(190, s.w * 0.25), y: Math.min(90, s.h * 0.25) }, 3600)
}

/** 화면의 한 점을 붙잡고 확대·축소 */
export function zoomAt(v: View, s: Size, at: Point, factor: number): View {
  const k = Math.max(minK(s), Math.min(MAX_K, v.k * factor))
  const dx = at.x - s.w / 2, dy = (at.y - s.h / 2) / TILT

  return clampView({ cx: v.cx + dx / v.k - dx / k, cy: v.cy + dy / v.k - dy / k, k }, s)
}

export type Placed<T> = { items: T[]; p: Point }

/** 가까운 것끼리 묶음. `gap` px 안이면 한 묶음, 자리는 첫 항목 기준이 아니라 평균 */
export function groupNear<T>(items: Array<{ item: T; p: Point }>, k: number, gap: number): Placed<T>[] {
  const groups: Placed<T>[] = []
  for (const { item, p } of items) {
    const g = groups.find(o => Math.hypot((o.p.x - p.x) * k, (o.p.y - p.y) * k * TILT) < gap)
    if (g) {
      const n = g.items.length
      g.p = { x: (g.p.x * n + p.x) / (n + 1), y: (g.p.y * n + p.y) / (n + 1) }
      g.items.push(item)
    } else groups.push({ items: [item], p })
  }

  return groups
}

export type Rect = { x: number; y: number; w: number; h: number }
const overlaps = (a: Rect, b: Rect, m = 4) =>
  a.x < b.x + b.w + m && b.x < a.x + a.w + m && a.y < b.y + b.h + m && b.y < a.y + a.h + m

export type LabelRequest = { id: string; x: number; y: number; tower: number; sizes: Array<{ w: number; h: number }> }
export type LabelPlace = { id: string; rect: Rect; size: number }

/**
 * 이름표 자리 정하기: 서로·기둥·화면 끝과 겹치지 않는 첫 자리. 큰 모양이 안 들어가면 작은 모양,
 * 그것도 안 되면 뺌(마우스를 올리거나 확대하면 보임). 앞에 있는 요청일수록 먼저 자리를 받음
 */
export function placeLabels(reqs: LabelRequest[], s: Size, reserved: Rect[] = []): LabelPlace[] {
  const towers = reqs.map(r => ({ id: r.id, x: r.x - 12, y: r.y - r.tower - 6, w: 24, h: r.tower + 12 }))
  const mid = reqs.reduce((t, r) => t + r.x, 0) / Math.max(1, reqs.length)
  const out: LabelPlace[] = []
  for (const r of reqs) {
    const fits = (rect: Rect) =>
      rect.x >= 4 && rect.y >= 4 && rect.x + rect.w <= s.w - 4 && rect.y + rect.h <= s.h - 4 &&
      !out.some(o => overlaps(o.rect, rect)) && !reserved.some(o => overlaps(o, rect)) &&
      !towers.some(t => overlaps(t, rect, t.id === r.id ? 0 : 2))
    search: for (let size = 0; size < r.sizes.length; size++) {
      const { w, h } = r.sizes[size]
      const sides = r.x >= mid ? [1, -1] : [-1, 1]
      for (const far of [26, 52, 90]) {
        for (const side of sides) {
          for (const dy of [-0.9, -0.5, -1.4, 0, 0.5]) {
            const rect = { x: side > 0 ? r.x + far : r.x - far - w, y: r.y - r.tower / 2 + dy * h, w, h }
            if (fits(rect)) {
              out.push({ id: r.id, rect, size })
              break search
            }
          }
        }
      }
    }
  }

  return out
}

/** 두 지점을 잇는 위로 휜 곡선 (오가는 두 선은 휘는 정도가 달라 겹치지 않음) */
export function arcPath(a: Point, b: Point): string {
  const d = Math.hypot(a.x - b.x, a.y - b.y)
  const side = a.x <= b.x ? 0.12 : -0.04
  const n = (v: number) => Math.round(v * 10) / 10

  return `M${n(a.x)},${n(a.y)}Q${n((a.x + b.x) / 2 + d * side)},${n((a.y + b.y) / 2 - d * (a.x <= b.x ? 0.42 : 0.3))} ${n(b.x)},${n(b.y)}`
}
