// MOAVI 위젯 놓기 — 놓은 자리 지키기, 자리 바꾸기, 아래로 밀기, 저장 순서
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/dashboard/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { describe, expect, it } from 'vitest'

import { createSaveQueue, dropWidget } from './layoutDrop'
import { DEFAULT_LAYOUT, PRESET_LAYOUTS } from './types'

const pos = (l: any[], id: string) => { const w = l.find(x => x.id === id); return [w.x, w.y, w.w, w.h] }
const overlaps = (l: any[]) => l.flatMap((a, i) => l.slice(i + 1).filter(b =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h).map(b => `${a.id}/${b.id}`))

describe('dropWidget', () => {
  const base = [
    { id: 'a', type: 't', x: 0, y: 0, w: 3, h: 3 },
    { id: 'b', type: 't', x: 3, y: 0, w: 3, h: 3 },
    { id: 'c', type: 't', x: 0, y: 3, w: 6, h: 5 },
  ]

  it('빈 자리에 놓으면 그 위젯만 바뀜', () => {
    const r = dropWidget(base, { i: 'a', x: 9, y: 0, w: 3, h: 3 })
    expect(pos(r, 'a')).toEqual([9, 0, 3, 3])
    expect(r[1]).toBe(base[1])
    expect(r[2]).toBe(base[2])
  })

  it('크기가 같은 위젯 위에 놓으면 자리를 바꿈', () => {
    const r = dropWidget(base, { i: 'a', x: 3, y: 0, w: 3, h: 3 })
    expect([pos(r, 'a'), pos(r, 'b')]).toEqual([[3, 0, 3, 3], [0, 0, 3, 3]])
  })

  it('크기가 다르면 걸리는 위젯이 아래로 비켜 줌', () => {
    const r = dropWidget(base, { i: 'c', x: 0, y: 0, w: 6, h: 5 })
    expect([pos(r, 'c'), pos(r, 'a'), pos(r, 'b')]).toEqual([[0, 0, 6, 5], [0, 5, 3, 3], [3, 5, 3, 3]])
  })

  it('크기를 키워도 걸리는 위젯이 비켜 줌', () => {
    expect(pos(dropWidget(base, { i: 'a', x: 0, y: 0, w: 3, h: 6 }), 'c')).toEqual([0, 6, 6, 5])
  })

  it('바뀐 것이 없거나 모르는 위젯이면 받은 배치 그대로', () => {
    expect(dropWidget(base, { i: 'a', x: 0, y: 0, w: 3, h: 3 })).toBe(base)
    expect(dropWidget(base, { i: 'zz', x: 0, y: 0, w: 3, h: 3 })).toBe(base)
  })

  it('화면에 없는 위젯은 건드리지 않음', () => {
    expect(dropWidget(base, { i: 'c', x: 0, y: 0, w: 6, h: 5 }, new Set(['b', 'c']))[0]).toBe(base[0])
  })

  it('어느 레이아웃에서 어디에 놓아도 겹치지 않고 놓은 자리를 지킴', () => {
    for (const layout of [DEFAULT_LAYOUT, ...Object.values(PRESET_LAYOUTS).map(p => p.widgets)]) {
      for (const w of layout) for (let x = 0; x + w.w <= 12; x++) for (let y = 0; y < 32; y += 3) {
        const r = dropWidget(layout, { i: w.id, x, y, w: w.w, h: w.h })
        expect(pos(r, w.id)).toEqual([x, y, w.w, w.h])
        expect(overlaps(r)).toEqual([])
      }
    }
  })
})

describe('createSaveQueue', () => {
  it('하나씩 보내고, 기다리던 옛 배치는 건너뛰어 마지막 배치가 남음', async () => {
    const sent: any[] = []
    let release = () => {}
    const save = createSaveQueue(async (name: string, widgets: any) => {
      sent.push([name, widgets])
      if (sent.length === 1) await new Promise<void>(r => { release = r })
    })
    const first = save('A', [1] as any)
    await new Promise(r => setTimeout(r))
    const all = [first, save('A', [2] as any), save('B', [9] as any), save('A', [3] as any)]
    await new Promise(r => setTimeout(r))
    expect(sent).toEqual([['A', [1]]])
    release()
    await Promise.all(all)
    expect(sent).toEqual([['A', [1]], ['B', [9]], ['A', [3]]])
  })

  it('저장 하나가 실패해도 다음 저장은 보냄', async () => {
    let n = 0
    const save = createSaveQueue(async () => { if (++n === 1) throw new Error('x') })
    const first = save('A', [1] as any)
    await expect(first).rejects.toThrow('x')
    await save('A', [2] as any)
    expect(n).toBe(2)
  })
})
