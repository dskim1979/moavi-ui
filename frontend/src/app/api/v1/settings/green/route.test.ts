import { describe, it, expect, vi, beforeEach } from 'vitest'
import { callRoute } from '@/__tests__/setup/route-test'

const checkPermissionMock = vi.fn()
const getCurrentTenantIdMock = vi.fn(() => 'tenant-1')
const getSettingMock = vi.fn()
const setSettingMock = vi.fn()

vi.mock('@/lib/rbac', () => ({
  checkPermission: (...a: any[]) => checkPermissionMock(...a),
  PERMISSIONS: { ADMIN_SETTINGS: 'admin.settings' },
}))
vi.mock('@/lib/tenant', () => ({
  getCurrentTenantId: () => getCurrentTenantIdMock(),
}))
vi.mock('@/lib/db/settings', () => ({
  getSetting: (...a: any[]) => getSettingMock(...a),
  setSetting: (...a: any[]) => setSettingMock(...a),
}))

import { GET } from './route'

beforeEach(() => {
  vi.clearAllMocks()
  checkPermissionMock.mockResolvedValue(null)
  getSettingMock.mockResolvedValue(null)
})

describe('GET /api/v1/settings/green', () => {
  it('returns default settings with a single Korea CO2 factor', async () => {
    const res = await callRoute(GET as any)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.data.co2Factors.south_korea).toBeUndefined()
    expect(body.data.co2Factor).toBe(0.4173)
    expect(body.data.serverSpecs.overheadPerServer).toBe(150)
    expect(body.data.co2Factors.france).toBe(0.052)
    // MOAVI defaults: Korean won and the Korean national grid factor.
    expect(body.data.co2Factors.korea_ets).toBe(0.4173)
    expect(body.data.co2Country).toBe('korea_ets')
    expect(body.data.currency).toBe('KRW')
  })

  it('merges saved settings over defaults', async () => {
    // Values that differ from the MOAVI defaults (KRW, korea_ets), so the merge is visible.
    getSettingMock.mockResolvedValue({ currency: 'EUR', co2Country: 'germany', co2Factor: 0.385 })
    const res = await callRoute(GET as any)
    const body = await res.json()
    expect(body.data.currency).toBe('EUR')
    expect(body.data.co2Country).toBe('germany')
    expect(body.data.co2Factor).toBe(0.385)
  })

  it('reads a saved Korea preset (old value or old duplicate entry) as the latest national factor', async () => {
    getSettingMock.mockResolvedValue({
      co2Country: 'south_korea', co2Factor: 0.415,
      co2Factors: { korea_ets: 0.4594, south_korea: 0.415, custom: 0.3 },
    })
    const body = await (await callRoute(GET as any)).json()
    expect(body.data.co2Country).toBe('korea_ets')
    expect(body.data.co2Factor).toBe(0.4173)
    expect(body.data.co2Factors.korea_ets).toBe(0.4173)
    expect(body.data.co2Factors.south_korea).toBeUndefined()
    expect(body.data.co2Factors.custom).toBe(0.3)
  })

  it('keeps a custom factor as saved', async () => {
    getSettingMock.mockResolvedValue({ co2Country: 'custom', co2Factor: 0.5 })
    const body = await (await callRoute(GET as any)).json()
    expect(body.data.co2Country).toBe('custom')
    expect(body.data.co2Factor).toBe(0.5)
  })
})
