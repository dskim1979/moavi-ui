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
  it('small: RPO ring numbers, the whole card links to site recovery', () => {
    renderWithProviders(<MoaviDrWidget config={{ w: 4 }} />)
    expect(screen.getByText('11/12')).toBeInTheDocument()
    // 카드 전체가 사이트 복구로 가는 단추 (라우터는 공통 시험 설정이 막음)
    expect(screen.getByTitle(/사이트 복구에서 보기|Open in Site Recovery/)).toContainElement(screen.getByText('11/12'))
  })
  it('wide: one row per protection group', () => {
    renderWithProviders(<MoaviDrWidget config={{ w: 8 }} />)
    expect(screen.getByText('ERP')).toBeInTheDocument()
    expect(screen.getByText('Groupware')).toBeInTheDocument()
    expect(screen.getByText('1/2')).toBeInTheDocument()
  })
  it('without the Enterprise license only explains', () => {
    lic.ok = false
    renderWithProviders(<MoaviDrWidget config={{ w: 4 }} />)
    expect(screen.getByText(/Enterprise/)).toBeInTheDocument()
  })
})
