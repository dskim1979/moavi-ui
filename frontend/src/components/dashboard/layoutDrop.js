// MOAVI 위젯 놓기 — 다른 위젯이 있는 자리에 놓아도 그 자리에 들어가고, 걸리는 위젯은 비켜 줌
//  크기가 같은 위젯 하나 위에 놓으면 서로 자리를 바꾸고, 그 밖에는 걸리는 위젯을 아래로 밀어 냄 (걸리지 않는 위젯은 그대로)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/dashboard/ 로 복사합니다. 수정은 moavi/overlay 에서.

// 섹션 줄은 보기 상태에서 0.5 줄이지만 자리는 한 줄을 차지함
const rows = w => Math.max(1, w.h)
const hits = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + rows(b) && b.y < a.y + rows(a)

/**
 * @param {Array} layout 저장된 배치 전체
 * @param {{ i: string, x: number, y: number, w: number, h: number }} item 놓은 위젯의 새 자리·크기
 * @param {Set<string>} [ids] 화면에 보이는 위젯 (권한 때문에 숨은 위젯은 비키지도 밀지도 않음)
 * @returns {Array} 새 배치. 바뀐 것이 없으면 받은 layout 그대로
 */
export function dropWidget(layout, item, ids) {
  const old = layout.find(w => w.id === item.i)

  if (!old) return layout
  if (old.x === item.x && old.y === item.y && old.w === item.w && old.h === item.h) return layout

  const moved = { ...old, x: item.x, y: item.y, w: item.w, h: item.h }
  const others = layout.filter(w => w.id !== old.id && (!ids || ids.has(w.id)))
  const hit = others.filter(w => hits(w, moved))
  const at = new Map([[old.id, moved]])
  const swap = hit.length === 1 && hit[0].w === old.w && hit[0].h === old.h && moved.w === old.w && moved.h === old.h
    ? { ...hit[0], x: old.x, y: old.y }
    : null

  if (swap && !hits(swap, moved) && !others.some(w => w.id !== swap.id && hits(w, swap))) {
    at.set(swap.id, swap)
  } else {
    const placed = [moved]

    for (const w of [...others].sort((a, b) => a.y - b.y || a.x - b.x)) {
      let y = w.y

      for (let c; (c = placed.find(p => hits(p, { ...w, y })));) y = c.y + rows(c)
      const next = y === w.y ? w : { ...w, y }

      placed.push(next)
      at.set(w.id, next)
    }
  }

  return layout.map(w => at.get(w.id) ?? w)
}

/**
 * 저장을 차례로 하나씩 — 잇달아 옮겨도 먼저 보낸 저장이 늦게 끝나 새 배치를 덮어쓰지 않음.
 * 기다리는 사이 같은 대시보드에 더 새 배치가 오면 앞의 것은 보내지 않음
 * @param {(name: string, widgets: Array) => Promise<void>} send
 */
export function createSaveQueue(send) {
  const latest = new Map()
  let tail = Promise.resolve()

  return (name, widgets) => {
    latest.set(name, widgets)

    const run = tail.then(async () => {
      if (latest.get(name) !== widgets) return
      await send(name, widgets)
    })

    tail = run.catch(() => {})

    return run
  }
}
