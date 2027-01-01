import { describe, expect, it } from 'vitest'

import { KOREA_GRID_CO2, isKoreaPreset, normalizeKoreaCo2 } from './koreaGrid'

describe('koreaGrid', () => {
  it('uses the 2023 national grid factor', () => {
    expect(KOREA_GRID_CO2).toBe(0.4173)
  })

  it('reads both Korea presets (old value, old duplicate entry) as the latest factor', () => {
    expect(normalizeKoreaCo2('korea_ets', 0.4594)).toEqual({ preset: 'korea_ets', co2Factor: 0.4173 })
    expect(normalizeKoreaCo2('south_korea', 0.415)).toEqual({ preset: 'korea_ets', co2Factor: 0.4173 })
    expect(isKoreaPreset('south_korea')).toBe(true)
  })

  it('keeps custom, other countries and missing presets as saved', () => {
    expect(normalizeKoreaCo2('custom', 0.5)).toEqual({ preset: 'custom', co2Factor: 0.5 })
    expect(normalizeKoreaCo2('germany', 0.385)).toEqual({ preset: 'germany', co2Factor: 0.385 })
    expect(normalizeKoreaCo2(null, 0.3)).toEqual({ preset: null, co2Factor: 0.3 })
  })
})
