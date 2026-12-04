// MOAVI '다른 하이퍼바이저 DR' 위젯 — 좁게·넓게 · 라이선스 없음 · 누르면 사이트 복구로
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/dashboard/widgets/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup } from '@testing-library/react'

import { renderWithProviders, screen } from '@/__tests__/setup/renderWithProviders'

const swr = vi.hoisted(() => ({ value: {} as any }))
const lic = vi.hoisted(() => ({ ok: true }))
vi.mock('@/hooks/useSWRFetch', () => ({ useSWRFetch: () => swr.value }))
vi.mock('@/hooks/useRefreshInterval', () => ({ useRefreshInterval: () => 30000 }))
vi.mock('@/contexts/LicenseContext', async orig => ({ ...(await orig() as any), useLicense: () => ({ hasFeature: () => lic.ok, loading: false }) }))

import MoaviDrWidget from './MoaviDrWidget'

const ago = (m: number) => new Date(Date.now() - m * 60_000).toISOString()
const DATA = {
  licensed: true,
  kpis: { protected: 12, vmware: 9, xcpng: 3, rpoOk: 11, lastDrill: { id: 'd', state: 'passed', at: ago(60), group: 'ERP', vms: 12, passed: 12 }, nextDrillAt: ago(-6000), testsRunning: 2, nextExpiry: null },
  groups: [
    { id: 'g1', name: 'ERP', vms: 3, rpoOk: 3, lastSyncAt: ago(420), lastDrill: { id: 'd', state: 'passed', at: ago(60) }, drillRunning: false },
    { id: 'g2', name: 'Groupware', vms: 2, rpoOk: 1, lastSyncAt: ago(300), lastDrill: null, drillRunning: false },
  ],
}

beforeEach(() => { lic.ok = true; swr.value = { data: { data: DATA }, error: null, isLoading: false } })
afterEach(cleanup)

describe('MoaviDrWidget', () => {
  it('looks like the Site Recovery widget: score, RPO and drill cells, the whole card links to site recovery', () => {
    renderWithProviders(<MoaviDrWidget />)
    expect(screen.getByText(/보호 점수|Protection score/)).toBeInTheDocument()
    expect(screen.getByText('92%')).toBeInTheDocument()       // RPO 11/12
    expect(screen.getByText('100%')).toBeInTheDocument()      // 마지막 훈련 12/12
    expect(screen.getByText(/주의|Attention/)).toBeInTheDocument()
    expect(screen.getByTitle(/사이트 복구에서 보기|Open in Site Recovery/)).toContainElement(screen.getByText('92%'))
  })
  it('says nothing is protected when there is no replica', () => {
    swr.value = { data: { data: { ...DATA, kpis: { ...DATA.kpis, protected: 0, rpoOk: 0 } } }, error: null, isLoading: false }
    renderWithProviders(<MoaviDrWidget />)
    expect(screen.getByText(/보호 중인 VM 이 없습니다|No protected VMs/)).toBeInTheDocument()
  })
  it('without the Enterprise license only shows the Enterprise badge', () => {
    lic.ok = false
    renderWithProviders(<MoaviDrWidget />)
    expect(screen.getByText('Enterprise')).toBeInTheDocument()
  })
})
