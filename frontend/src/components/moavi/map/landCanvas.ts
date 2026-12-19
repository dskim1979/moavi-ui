// MOAVI 지도 — 땅 그리기 (canvas). 자료는 lib/moavi/map/data, 만드는 법은 moavi/scripts/build-map-data.mjs
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/map/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { DETAIL_K, TILT, type Size, type View } from '@/lib/moavi/map/geo'

type Country = { id: string; b: number[]; d: string; path?: Path2D }
export type LandSet = { lon0: number; s: number; countries: Country[] }
export type LandData = { world: LandSet; east: LandSet }

let loading: Promise<LandData> | null = null

/** 지도 자료는 제품 안에 있음 — 바깥 서버에 묻지 않음 */
export function loadLand(): Promise<LandData> {
  loading ??= Promise.all([import('@/lib/moavi/map/data/world.json'), import('@/lib/moavi/map/data/east.json')])
    .then(([w, e]) => ({ world: (w.default ?? w) as LandSet, east: (e.default ?? e) as LandSet }))
    .catch(err => {
      loading = null
      throw err
    })

  return loading
}

export type MapColors = { sea: string; land: string; side: string; edge: string; home: string; homeSide: string; homeEdge: string }

export const MAP_COLORS: Record<'dark' | 'light', MapColors> = {
  dark: { sea: '#081530', land: '#1b2f5c', side: '#0f1d3f', edge: '#34508c', home: '#26448a', homeSide: '#152a5c', homeEdge: '#5b86e0' },
  light: { sea: '#e6eef9', land: '#ffffff', side: '#c3d0e6', edge: '#b4c3de', home: '#d5e3ff', homeSide: '#9db8ea', homeEdge: '#5b86e0' },
}

/** `moving`: 끄는 동안은 두께를 성기게 그려 부드럽게 */
export function drawLand(canvas: HTMLCanvasElement, data: LandData, v: View, s: Size, c: MapColors, moving: boolean): void {
  const ctx = canvas.getContext('2d')
  if (!ctx || typeof Path2D === 'undefined') return
  const dpr = Math.min(2, window.devicePixelRatio || 1)
  const W = Math.round(s.w * dpr), H = Math.round(s.h * dpr)
  if (canvas.width !== W || canvas.height !== H) {
    canvas.width = W
    canvas.height = H
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.fillStyle = c.sea
  ctx.fillRect(0, 0, W, H)

  const thick = Math.max(3, Math.min(9, 3 + Math.log2(v.k / 100))) * dpr
  const rest: Path2D[] = [], home: Path2D[] = []
  const collect = (set: LandSet, skip: (id: string) => boolean) => {
    const a = (v.k / set.s) * dpr, d = a * TILT
    const e = (s.w / 2 - v.cx * v.k) * dpr, f = (s.h / 2 - v.cy * v.k * TILT) * dpr
    for (const country of set.countries) {
      if (skip(country.id)) continue
      const [x0, y0, x1, y1] = country.b
      if (x1 * a + e < 0 || x0 * a + e > W || y1 * d + f + thick < 0 || y0 * d + f > H) continue
      country.path ??= new Path2D(country.d)
      const p = new Path2D()
      p.addPath(country.path, new DOMMatrix([a, 0, 0, d, e, f]))
      ;(country.id === 'kr' ? home : rest).push(p)
    }
  }
  const detail = v.k >= DETAIL_K
  collect(data.world, id => detail && id !== '')
  if (detail) collect(data.east, () => false)

  ctx.lineWidth = 0.8 * dpr
  const step = moving ? Math.max(2, thick / 2) : 1
  const layer = (paths: Path2D[], side: string, top: string, edge: string) => {
    ctx.fillStyle = side
    for (let t = thick; t > 0; t -= step) {
      ctx.setTransform(1, 0, 0, 1, 0, t)
      for (const p of paths) ctx.fill(p)
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.fillStyle = top
    ctx.strokeStyle = edge
    for (const p of paths) {
      ctx.fill(p)
      ctx.stroke(p)
    }
  }
  layer(rest, c.side, c.land, c.edge)
  layer(home, c.homeSide, c.home, c.homeEdge)
}
