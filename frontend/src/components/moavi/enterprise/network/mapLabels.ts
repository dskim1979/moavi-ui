// MOAVI 지도 글자 자리 잡기 (입체 구역 지도 · 침해 확산 범위 공용 — 화면과 분리, 시험 대상)
//  글자 상자끼리, 받침판 이름표·영역 상자와 겹치지 않는 자리를 선 위에서 찾음. 자리가 없으면 그 글자는 숨김(마우스를 올리면 카드로 보임)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/enterprise/network/ 로 복사합니다. 수정은 moavi/overlay 에서.

export type Box = { x: number; y: number; w: number; h: number } // (x, y) 가 가운데
export type Pt = { x: number; y: number }

/** 글자 폭 어림 — 한글·한자는 글자 크기만큼, 나머지는 0.6 배 */
export function textWidth(s: string, size: number) {
  let w = 0
  for (const ch of s) w += (ch.codePointAt(0) ?? 0) >= 0x2e80 ? size : size * 0.6
  return w
}

export const overlaps = (a: Box, b: Box, pad = 3) =>
  Math.abs(a.x - b.x) * 2 < a.w + b.w + pad * 2 && Math.abs(a.y - b.y) * 2 < a.h + b.h + pad * 2

/** 2차 베지어 위의 점 */
export const quadAt = (a: Pt, c: Pt, b: Pt, t: number): Pt => ({
  x: (1 - t) ** 2 * a.x + 2 * (1 - t) * t * c.x + t ** 2 * b.x,
  y: (1 - t) ** 2 * a.y + 2 * (1 - t) * t * c.y + t ** 2 * b.y,
})

const TRIES = [0.5, 0.47, 0.53, 0.4, 0.6, 0.32, 0.68, 0.25, 0.75, 0.18, 0.82]

/** 선(at(t))을 따라 빈 자리 — 찾으면 그 상자를 taken 에 더하고 돌려줌, 못 찾으면 null */
export function placeLabel(at: (t: number) => Pt, w: number, h: number, taken: Box[], pad = 3): Box | null {
  for (const t of TRIES) {
    const p = at(t)
    const box = { x: p.x, y: p.y, w, h }
    if (!taken.some(o => overlaps(box, o, pad))) {
      taken.push(box)
      return box
    }
  }
  return null
}

/** 같은 두 곳 사이 선이 여럿(양방향 · 종류 다름)이면 몇 번째인지 — 휘는 정도를 달리해 겹치지 않게 */
export function laneIndex<E extends { id: string; source: string; target: string }>(edges: E[]) {
  const seen = new Map<string, number>()
  const out = new Map<string, number>()
  for (const e of edges) {
    const k = [e.source, e.target].sort().join('|')
    const i = seen.get(k) ?? 0
    seen.set(k, i + 1)
    out.set(e.id, i)
  }
  return out
}

/** 점 a 에서 b 로 가는 선이 b 를 가운데로 한 상자(반폭 hw, 반높이 hh) 가장자리에 닿는 점 — 화살표 끝 */
export function edgeOfBox(a: Pt, b: Pt, hw: number, hh: number, gap = 4): Pt {
  const dx = b.x - a.x, dy = b.y - a.y
  const t = Math.min(dx ? (hw + gap) / Math.abs(dx) : Infinity, dy ? (hh + gap) / Math.abs(dy) : Infinity, 1)
  return { x: b.x - dx * t, y: b.y - dy * t }
}
