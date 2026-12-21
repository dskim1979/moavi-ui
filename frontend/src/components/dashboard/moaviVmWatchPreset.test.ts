// MOAVI 대시보드 프리셋 'VM 관제'·'지도 중심' — 등록된 위젯만, 12칸 안, 겹침 없음, 최소·최대 크기 지킴
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/dashboard/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { describe, expect, it, vi } from 'vitest'

vi.mock('next/dynamic', () => ({ default: () => () => null }))

import { PRESET_LAYOUTS } from './types'
import { WIDGET_REGISTRY } from './widgetRegistry'

describe("preset 'moavi-vm-watch'", () => {
  const preset = PRESET_LAYOUTS['moavi-vm-watch']

  it('exists and puts the VM board large, in board view', () => {
    expect(preset?.name).toBe('VM Watch')
    const vmh = preset.widgets.find(w => w.type === 'moavi-vm-health')!
    expect(vmh).toMatchObject({ x: 0, w: 8, h: 20, settings: { view: 'board' } })
    expect(preset.widgets.map(w => w.type)).toEqual(expect.arrayContaining(['alerts-list', 'moavi-hardware', 'pbs-overview', 'clusters-gauges', 'ceph-status']))
  })

  it("'moavi-map-center' puts the map in the middle, larger than its neighbours", () => {
    const map = PRESET_LAYOUTS['moavi-map-center']
    expect(map?.name).toBe('Map Center')
    expect(map.widgets.find(w => w.type === 'moavi-map')).toMatchObject({ x: 3, w: 6, h: 15 })
  })

  it.each(['moavi-vm-watch', 'moavi-map-center'])('%s uses registered widgets within their size limits, inside 12 columns, without overlap', id => {
    const cells = new Set<string>()
    for (const w of PRESET_LAYOUTS[id].widgets) {
      const def = (WIDGET_REGISTRY as any)[w.type]
      expect(def, w.type).toBeTruthy()
      expect(w.x + w.w).toBeLessThanOrEqual(12)
      if (def.minSize) { expect(w.w).toBeGreaterThanOrEqual(def.minSize.w); expect(w.h).toBeGreaterThanOrEqual(def.minSize.h) }
      if (def.maxSize) { expect(w.w).toBeLessThanOrEqual(def.maxSize.w); expect(w.h).toBeLessThanOrEqual(def.maxSize.h) }
      for (let x = w.x; x < w.x + w.w; x++) for (let y = w.y; y < w.y + w.h; y++) {
        const k = `${x},${y}`
        expect(cells.has(k), `${w.id} overlaps at ${k}`).toBe(false)
        cells.add(k)
      }
    }
  })
})
