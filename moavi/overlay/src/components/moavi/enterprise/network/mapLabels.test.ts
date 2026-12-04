// MOAVI 지도 글자 자리 — 겹치지 않는 자리, 같은 두 곳 사이 선의 줄 번호, 화살표 끝
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/enterprise/network/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { describe, expect, it } from 'vitest'

import { edgeOfBox, laneIndex, overlaps, placeLabel, textWidth } from './mapLabels'

describe('mapLabels', () => {
  it('measures Korean wider than Latin', () => {
    expect(textWidth('웹', 10)).toBe(10)
    expect(textWidth('ab', 10)).toBe(12)
  })

  it('moves a label along its line past a taken place, and gives up when nothing is free', () => {
    const line = (t: number) => ({ x: t * 100, y: 0 })
    const taken = [{ x: 50, y: 0, w: 20, h: 10 }]
    const box = placeLabel(line, 10, 10, taken)!
    expect(box.x).not.toBe(50)
    expect(overlaps(box, { x: 50, y: 0, w: 20, h: 10 })).toBe(false)
    expect(placeLabel(() => ({ x: 0, y: 0 }), 10, 10, [{ x: 0, y: 0, w: 50, h: 50 }])).toBeNull()
  })

  it('numbers the lines between the same two places, both ways', () => {
    const lanes = laneIndex([{ id: 'a', source: 'x', target: 'y' }, { id: 'b', source: 'y', target: 'x' }, { id: 'c', source: 'x', target: 'z' }])
    expect([lanes.get('a'), lanes.get('b'), lanes.get('c')]).toEqual([0, 1, 0])
  })

  it('ends an arrow on the edge of the box', () => {
    const p = edgeOfBox({ x: 0, y: 0 }, { x: 100, y: 0 }, 20, 10, 0)
    expect(p).toEqual({ x: 80, y: 0 })
  })
})
