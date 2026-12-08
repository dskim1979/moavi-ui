import { describe, expect, it } from 'vitest'

import { defaultDRSSettings, withDrsDefaults } from './drsSettings'

describe('withDrsDefaults', () => {
  it('fills a field the answer leaves out or sends as null', () => {
    const s = withDrsDefaults({ mode: 'automatic', max_pending_recommendations: undefined, cpu_weight: null as any })

    expect(s.mode).toBe('automatic')
    expect(s.max_pending_recommendations).toBe(defaultDRSSettings.max_pending_recommendations)
    expect(s.cpu_weight).toBe(defaultDRSSettings.cpu_weight)
  })

  it('keeps every value that is set, zero included', () => {
    expect(withDrsDefaults({ max_target_inflow_per_cycle: 0, max_pending_recommendations: 3 })).toMatchObject({ max_target_inflow_per_cycle: 0, max_pending_recommendations: 3 })
    expect(withDrsDefaults(null)).toEqual(defaultDRSSettings)
  })
})
