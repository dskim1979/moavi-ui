type Point = { x: number; y: number }
type Side = 'left' | 'right' | 'top' | 'bottom'
type Anchor = { point: Point; side: Side; offset: number }
type Rect = Point & { width: number; height: number }
type Link = { a: Point; b: Point; label: string; reverse: boolean }

/** 각 칸의 둘레에 선이 지나갈 길을 두고, 상자 모서리와 방향 기호를 피해 이름표를 놓는다. */
export function zoneFit(size: number, width: number, height: number) {
  const w = Math.max(1, width),
    h = Math.max(1, height)
  let cols = 1,
    score = 0
  for (let n = 1; n <= size; n++) {
    const rows = Math.ceil(size / n)
    const value = Math.min(w / n / 207, h / rows / 103) * (size / (n * rows)) ** 0.35
    if (value > score) {
      cols = n
      score = value
    }
  }
  const rows = Math.max(1, Math.ceil(size / cols))
  const dx = Math.min(360, (w - Math.min(w * 0.07, 24)) / cols)
  const dy = Math.min(176, (h - Math.min(h * 0.1, 24)) / rows)
  const gapX = Math.min(86, dx * 0.41, Math.max(dx * 0.32, dx - 140))
  const gapY = Math.min(55, dy * 0.49, Math.max(dy * 0.4, dy - 56))
  const boxW = dx - gapX,
    boxH = dy - gapY
  const point = (i: number) => ({
    x: w / 2 + ((i % cols) - (cols - 1) / 2) * dx,
    y: h / 2 + (Math.floor(i / cols) - (rows - 1) / 2) * dy,
  })
  function layout(links: Link[]) {
    const sides = new Map<string, Anchor[]>()
    const anchor = (point: Point, side: Side) => {
      const key = [point.x, point.y, side].join('|')
      const a = { point, side, offset: 0 }
      const peers = sides.get(key) || []
      peers.push(a)
      sides.set(key, peers)
      return a
    }
    const plans = links.map(({ a, b }) => {
      const sx = Math.sign(b.x - a.x),
        sy = Math.sign(b.y - a.y)
      const nearX = Math.abs(b.x - a.x) < dx * 1.5
      const nearY = Math.abs(b.y - a.y) < dy * 1.5
      const horizontal = !sy && nearX,
        vertical = !sx && nearY
      const direct = horizontal || vertical
      // 인접 행은 두 상자의 위·아래로, 같은 열에서 먼 상자는 좌·우로 우회한다.
      const alongX = horizontal || (!vertical && (!sx || !nearY))
      const sideX = sx || (a.x < w / 2 ? -1 : 1),
        sideY = sy || (a.y < h / 2 ? -1 : 1)
      const xSide = (direction: number) => (direction > 0 ? 'right' : 'left')
      const ySide = (direction: number) => (direction > 0 ? 'bottom' : 'top')
      const start = anchor(a, alongX ? xSide(sideX) : ySide(sideY))
      const end = anchor(b, horizontal || (!sx && !vertical) ? xSide(horizontal ? -sx : sideX) : ySide(sy ? -sy : sideY))
      return { start, end, direct, alongX, sideX, sideY }
    })
    for (const peers of sides.values()) {
      const verticalSide = ['left', 'right'].includes(peers[0].side)
      const step = Math.min(19, ((verticalSide ? boxH : boxW) - 12) / Math.max(1, peers.length - 1))
      peers.forEach((port, i) => {
        port.offset = (i - (peers.length - 1) / 2) * step
      })
    }
    const tip = Math.min(9, gapY * 0.29, gapX * 0.29)
    const edge = ({ point: p, side, offset }: Anchor, inset: number) => {
      if (side === 'left' || side === 'right') return { x: p.x + (side === 'right' ? 1 : -1) * (boxW / 2 + inset), y: p.y + offset }
      return { x: p.x + offset, y: p.y + (side === 'bottom' ? 1 : -1) * (boxH / 2 + inset) }
    }
    const angle = { left: 0, right: 180, top: 90, bottom: -90 }
    const lanes = new Map<string, number>()
    const lane = (middle: number, vertical: boolean) => {
      const key = (vertical ? 'x' : 'y') + Math.round(middle)
      const turn = lanes.get(key) || 0
      lanes.set(key, turn + 1)
      const step = Math.min(5, (vertical ? gapX : gapY) / 10)
      const position = middle + [0, -1, 1, -2, 2, -3, 3][turn % 7] * step
      return Math.max(6, Math.min(position, (vertical ? w : h) - 6))
    }
    const routes = plans.map(({ start, end, direct, alongX, sideX, sideY }, i) => {
      const a = edge(start, links[i].reverse ? tip : 0),
        b = edge(end, tip)
      const points = [a]
      if (!direct) {
        if (alongX) {
          const x = lane(start.point.x + (sideX * dx) / 2, true)
          points.push({ x, y: a.y })
          if (start.point.x === end.point.x) points.push({ x, y: b.y })
          else {
            const y = lane(end.point.y - (sideY * dy) / 2, false)
            points.push({ x, y }, { x: b.x, y })
          }
        } else {
          const y = lane(start.point.y + (sideY * dy) / 2, false)
          points.push({ x: a.x, y }, { x: b.x, y })
        }
      }
      points.push(b)
      return {
        points,
        d: points.map(({ x, y }, j) => (j ? 'L' : 'M') + x + ' ' + y).join(' '),
        start: { ...a, angle: angle[start.side] },
        end: { ...b, angle: angle[end.side] },
        label: undefined as (Rect & { target: Point }) | undefined,
      }
    })

    const taken: Rect[] = Array.from({ length: size }, (_, i) => ({ ...point(i), width: boxW, height: boxH }))
    for (const [i, r] of routes.entries()) {
      taken.push({ ...r.end, width: 15, height: 15 })
      if (links[i].reverse) taken.push({ ...r.start, width: 15, height: 15 })
    }
    const free = (x: number, y: number, width: number, height: number) =>
      x >= width / 2 + 2 &&
      y >= height / 2 + 2 &&
      x <= w - width / 2 - 2 &&
      y <= h - height / 2 - 2 &&
      taken.every((r) => Math.abs(x - r.x) >= (width + r.width) / 2 + 2 || Math.abs(y - r.y) >= (height + r.height) / 2 + 2)
    // 여러 서비스가 묶인 선부터 자리를 잡는다. 좁으면 인접한 빈 곳에 놓고 짧은 선으로 잇는다.
    const priority = routes
      .map((_, i) => i)
      .sort(
        (a, b) =>
          Number(links[b].label.includes('+')) - Number(links[a].label.includes('+')) ||
          routes[a].points.length - routes[b].points.length,
      )
    for (const i of priority) {
      const r = routes[i],
        width = Math.max(28, 10 + links[i].label.replace(' ', '').length * 7.2 + (links[i].label.includes(' ') ? 3 : 0)),
        height = 20
      if (!links[i].label) continue
      const segments = r.points.slice(1).map((end, j) => ({ start: r.points[j], end }))
      const spots = segments.flatMap(({ start, end }) =>
        [0.5, 0.3, 0.7, 0.15, 0.85].map((t) => ({
          x: start.x + (end.x - start.x) * t,
          y: start.y + (end.y - start.y) * t,
        })),
      )
      // 짧은 수직선은 좌우, 수평선은 위아래 여백에 붙일 수 있다.
      placement: for (let d = 0; d <= 90; d += 6) {
        for (const target of spots) {
          for (const dir of [1, -1]) {
            const positions = [{ x: target.x + d * dir, y: target.y }]
            if (d > 0 && d <= 42) positions.push({ x: target.x, y: target.y + d * dir })
            for (const { x, y } of positions) {
              if (!free(x, y, width, height)) continue
              r.label = { x, y, target, width, height }
              taken.push(r.label)
              break placement
            }
          }
        }
      }
    }
    return routes
  }
  return { cols, w, h, boxW, boxH, dx, dy, point, layout }
}
