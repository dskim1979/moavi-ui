type Point = { x: number; y: number }

/** 상자는 격자 안쪽에 놓고, 각 칸의 경계에 선과 방향 기호가 다닐 여백을 남긴다. */
export function zoneFit(size: number, width: number, height: number) {
  const w = Math.max(1, width),
    h = Math.max(1, height)
  let cols = 1,
    score = 0
  for (let n = 1; n <= size; n++) {
    const rows = Math.ceil(size / n)
    const value = Math.min(w / n / 205, h / rows / 103) * (size / (n * rows)) ** 0.35
    if (value > score) {
      cols = n
      score = value
    }
  }
  const rows = Math.max(1, Math.ceil(size / cols))
  const dx = Math.min(360, (w - Math.min(w * 0.07, 24)) / cols)
  const dy = Math.min(176, (h - Math.min(h * 0.1, 24)) / rows)
  const boxW = dx - Math.min(84, dx * (dx >= 225 ? 0.28 : 0.23))
  const boxH = dy - Math.min(54, dy * (dy >= 95 ? 0.35 : 0.38))
  const point = (i: number) => ({
    x: w / 2 + ((i % cols) - (cols - 1) / 2) * dx,
    y: h / 2 + (Math.floor(i / cols) - (rows - 1) / 2) * dy,
  })
  function connect(a: Point, b: Point, i: number) {
    const sx = Math.sign(b.x - a.x),
      sy = Math.sign(b.y - a.y)
    const horizontal = !sy && Math.abs(b.x - a.x) < dx * 1.5
    const vertical = !sx && Math.abs(b.y - a.y) < dy * 1.5
    const tip = Math.min(9, (dy - boxH) * 0.31, (dx - boxW) * 0.31)
    if (horizontal) {
      const x = b.x - sx * (boxW / 2 + tip)
      return { d: 'M' + (a.x + (sx * boxW) / 2) + ' ' + a.y + 'H' + x, x, y: a.y, angle: sx > 0 ? 0 : 180, horizontal, vertical }
    }
    const direction = sy || 1
    const y = b.y - direction * (boxH / 2 + tip)
    const angle = direction * 90
    if (vertical) return { d: 'M' + a.x + ' ' + (a.y + (sy * boxH) / 2) + 'V' + y, x: b.x, y, angle, horizontal, vertical }
    const side = sx || (a.x > w / 2 ? -1 : 1)
    const lane = ((i % 5) - 2) * Math.min(3, (dy - boxH) / 16, (dx - boxW) / 16)
    const midX = a.x + (side * dx) / 2 + lane
    const midY = b.y - (direction * dy) / 2 + lane
    const x = b.x + lane * 3
    const d = 'M' + (a.x + (side * boxW) / 2) + ' ' + (a.y + lane * 2) + 'H' + midX + 'V' + midY + 'H' + x + 'V' + y
    return { d, x, y, angle, horizontal, vertical }
  }
  return { cols, w, h, boxW, boxH, dx, dy, point, connect }
}
