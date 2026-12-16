import { describe, expect, it } from 'vitest'

import { NODE_COLORS, widgetColors } from './themeColors'

describe('NODE_COLORS', () => {
  it('holds 16 distinct hex colours', () => {
    expect(NODE_COLORS).toHaveLength(16)
    expect(new Set(NODE_COLORS).size).toBe(16)
    for (const c of NODE_COLORS) expect(c).toMatch(/^#[0-9A-F]{6}$/) // MOAVI brand palette, upper-case hex
  })
})

describe('widgetColors', () => {
  it('returns the same keys for both modes with mode-specific values', () => {
    const dark = widgetColors(true)
    const light = widgetColors(false)
    expect(Object.keys(dark)).toEqual(Object.keys(light))
    // MOAVI: opaque text colours and the brand navy tooltip.
    expect(dark.textPrimary).toBe('#E6EAF2')
    expect(light.textPrimary).toBe('#0F172A')
    expect(dark.tooltipBg).toBe('#0E1E42')
    expect(light.tooltipBg).toBe('#fff')
    expect(dark.dotBorder).toBe(dark.tooltipBg)
    expect(light.dotBorder).toBe(light.tooltipBg)
  })
})
