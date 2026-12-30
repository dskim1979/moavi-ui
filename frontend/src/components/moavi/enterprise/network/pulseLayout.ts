// 영역 지도 전용. 축소 지도의 격자와 달리 방향과 판정별로 독립된 곡선을 만든다.
import { PULSE_UNZONED, type PulseEnd, type PulseLink, type PulseModel } from './flowPulse'
import { edgeOfBox, placeLabel, quadAt, textWidth, type Box, type Pt } from './mapLabels'
import { roundedPath } from './pulseGrid'

export const endpoint = (e: PulseEnd) => e.zone ? 'zone:' + e.zone : 'end:' + e.kind
export const pairKey = (l: PulseLink) => JSON.stringify([endpoint(l.from), endpoint(l.to)].sort())
export type PulseNode = Box & { key: string }
const CARD = 188
const HEIGHT = 88
const PAD = 52

// 행마다 다른 간격으로 공간을 채운 뒤, 허용 경로가 짧고 왼쪽에서 오른쪽으로
// 이어지는 자리를 고른다. 외부와 미배정은 왼쪽, 외부 목적지는 오른쪽에 둔다.
function arrange(model: PulseModel) {
  const keys = model.zones.filter(z => !z.unzoned).map(z => 'zone:' + z.id)
  const left = model.zones.some(z => z.unzoned) ? 'zone:' + PULSE_UNZONED : ''
  if (model.hiddenZones) keys.push('end:others')
  const n = keys.length + Number(model.external) + Number(model.outside) + Number(!!left)
  const rows = Math.max(model.external && left ? 2 : 1, Math.round(Math.sqrt(n / 1.65)))
  const cols = Math.ceil(n / rows)
  const width = 2 * PAD + CARD + (cols - 1) * 298
  const height = 2 * PAD + HEIGHT + (rows - 1) * 220
  const nodes = new Map<string, PulseNode>()
  const movable: string[] = []
  for (let row = 0; row < rows; row++) {
    const count = Math.floor((row + 1) * n / rows) - Math.floor(row * n / rows)
    const gap = Math.min(366, (width - 2 * PAD - CARD) / Math.max(1, count - 1))
    for (let col = 0; col < count; col++) {
      const fixed = row === 0 && !col && model.external ? 'end:external'
        : row === rows - 1 && !col && left ? left
        : row === rows - 1 && col === count - 1 && model.outside ? 'end:outside' : ''
      const key = fixed || keys.shift()!
      if (!fixed) movable.push(key)
      const x = width / 2 + (col - (count - 1) / 2) * gap + (row % 2 ? 7 : -7)
      const y = PAD + HEIGHT / 2 + row * 220 + Math.sin(col * 2 + row) * 17
      nodes.set(key, { key, x, y, w: key.startsWith('end:') ? 156 : CARD, h: HEIGHT })
    }
  }
  const edges = model.links.filter(l => l.kind === 'allowed').map(l => [endpoint(l.from), endpoint(l.to)])
  const cost = () => {
    let sum = 0
    for (const [src, dst] of edges) {
      const a = nodes.get(src)!, b = nodes.get(dst)!
      sum += Math.hypot(a.x - b.x, (a.y - b.y) * 1.4) + Math.max(0, a.x - b.x) * .7
    }
    return sum
  }
  const swap = (a: PulseNode, b: PulseNode) => {
    const { x, y } = a
    a.x = b.x
    a.y = b.y
    b.x = x
    b.y = y
  }
  if (movable.length <= 16) {
    let best = cost()
    for (let pass = 0; pass < 3; pass++) {
      movable.forEach((key, i) => {
        for (const other of movable.slice(i + 1)) {
          const a = nodes.get(key)!, b = nodes.get(other)!
          swap(a, b)
          const score = cost()
          if (score < best) best = score
          else swap(a, b)
        }
      })
    }
  }
  return { width, height, nodes }
}

function anchor(box: Box, toward: Pt, gap: number) {
  const p = edgeOfBox(toward, box, box.w / 2, box.h / 2, gap)
  // 둥근 모서리와 오른쪽 위 막힘 배지를 비운다.
  if (Math.abs(p.x - box.x) >= box.w / 2) {
    p.y = Math.max(box.y - box.h / 2 + 19, Math.min(box.y + box.h / 2 - 14, p.y))
  } else {
    p.x = Math.max(box.x - box.w / 2 + 16, Math.min(box.x + box.w / 2 - (p.y < box.y ? 58 : 16), p.x))
  }
  return p
}

function curve(a: PulseNode, b: PulseNode, bend: number, stop: boolean) {
  const length = Math.hypot(a.x - b.x, a.y - b.y)
  const c = {
    x: (a.x + b.x) / 2 + (a.y - b.y) * bend / length,
    y: (a.y + b.y) / 2 + (b.x - a.x) * bend / length,
  }
  const start = anchor(a, c, 3), end = anchor(b, c, stop ? 12 : 5)
  const at = (t: number) => quadAt(start, c, end, t)
  return { start, end, at, d: `M${start.x} ${start.y} Q${c.x} ${c.y} ${end.x} ${end.y}` }
}

// 긴 선이 중간 카드를 가로지르면 출발·도착 행 사이의 빈 공간을 따라 우회한다.
function detour(a: PulseNode, b: PulseNode, lane: number, stop: boolean, width: number) {
  const sign = b.y > a.y ? 1 : -1
  const side = b.x > a.x ? 1 : -1
  const gutter = side > 0 ? width - 24 : 24
  const via = (p: Pt, direction: number) => ({ x: p.x + lane * 8, y: p.y + direction * 92 + lane * 6 })
  const sameRow = Math.abs(a.y - b.y) < 50
  const first = via(a, sameRow ? -1 : sign)
  const last = via(b, sameRow ? -1 : -sign)
  const start = anchor(a, first, 3), end = anchor(b, last, stop ? 12 : 5)
  const middle = Math.abs(first.y - last.y) > 90 ? [{ x: gutter, y: first.y }, { x: gutter, y: last.y }] : []
  const pts = [start, first, ...middle, last, end]
  const at = (t: number) => ({ x: first.x + ((middle[0] ?? last).x - first.x) * t, y: first.y + ((middle[0] ?? last).y - first.y) * t })
  return { start, end, at, d: roundedPath(pts, 34) }
}

export function pulseLayout(model: PulseModel, label: (link: PulseLink) => string) {
  const { nodes, width, height } = arrange(model)
  const boxes = [...nodes.values()]
  const taken: Box[] = boxes.map(b => ({ ...b, h: b.h + 32, w: b.w + 12 }))
  const pairs = new Map<string, PulseLink[]>()
  for (const link of model.links) {
    const key = pairKey(link)
    pairs.set(key, [...(pairs.get(key) ?? []), link])
  }
  const routes = model.links.map(link => {
    const a = nodes.get(endpoint(link.from))!, b = nodes.get(endpoint(link.to))!
    const group = pairs.get(pairKey(link))!
    const lane = (group.indexOf(link) - (group.length - 1) / 2) * (a.key < b.key ? 1 : -1)
    const bend = group.length === 1 ? (a.x < b.x ? -34 : 34) : lane * 66
    const stop = link.kind === 'blocked'
    const obstacles = boxes.filter(node => node !== a && node !== b)
    const steps = Math.ceil(Math.hypot(a.x - b.x, a.y - b.y) / 14)
    const clear = (at: (t: number) => Pt) => {
      for (let i = 0; i <= steps; i++) {
        const p = at(i / steps)
        if (p.x < 9 || p.x > width - 9 || p.y < 12 || p.y > height - 12 ||
          obstacles.some(o => Math.abs(p.x - o.x) < o.w / 2 + 10 && Math.abs(p.y - o.y) < o.h / 2 + 18)) return false
      }
      return true
    }
    let path = curve(a, b, bend, stop)
    if (!clear(path.at)) {
      const alternate = [132, -132, 248, -248, 360, -360].map(delta => curve(a, b, bend + delta, stop))
      path = alternate.find(p => clear(p.at)) ?? detour(a, b, lane, stop, width)
    }
    taken.push({ ...path.end, w: 24, h: 24 })
    return { ...path, link, text: label(link), label: null as Box | null }
  })
  // 스캔, 짧은 선 순으로 배정한다. 자리가 없으면 툴팁과 상세에만 표시한다.
  const length = (r: typeof routes[number]) => Math.hypot(r.end.x - r.start.x, r.end.y - r.start.y)
  for (const r of [...routes].sort((a, b) => Number(b.link.scan) - Number(a.link.scan) || length(a) - length(b))) {
    const w = Math.ceil(textWidth(r.text, 13) + (r.link.scan ? 37 : 19))
    if (w > 185) continue
    const box = placeLabel(r.at, w, 24, taken)
    if (box && box.x >= w / 2 && box.x <= width - w / 2 && box.y >= 12 && box.y <= height - 12) r.label = box
  }
  return { nodes, width, height, routes }
}
