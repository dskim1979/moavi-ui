// MOAVI '데이터센터 지도' 위젯 — 위치 있는 연결만 · 누르면 인벤토리 · 빈 상태
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/dashboard/widgets/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent } from '@testing-library/react'

import { renderWithProviders, screen } from '@/__tests__/setup/renderWithProviders'

const swr = vi.hoisted(() => ({ value: {} as any, push: vi.fn() }))
vi.mock('@/hooks/useSWRFetch', () => ({ useSWRFetch: () => swr.value }))
vi.mock('@/hooks/useRefreshInterval', () => ({ useRefreshInterval: () => 0 }))
vi.mock('@/hooks/useSiteRecovery', () => ({ useReplicationJobs: () => ({ data: undefined }) }))
vi.mock('@/contexts/LicenseContext', () => ({ useLicense: () => ({ isEnterprise: false }) }))

import * as nav from 'next/navigation'

import MoaviMapWidget from './MoaviMapWidget'

const conn = (id: string, latitude: number | null) => ({ id, name: `DC-${id}`, latitude, longitude: 127, status: 'online', nodes: [] })
afterEach(cleanup)

describe('MoaviMapWidget', () => {
  it('shows the connections that have a location, and opens one in the inventory', () => {
    vi.spyOn(nav, 'useRouter').mockReturnValue({ push: swr.push } as any)
    swr.value = { data: { data: { clusters: [conn('a', 37.5), conn('b', null)] } } }
    renderWithProviders(<MoaviMapWidget />)
    expect(screen.getAllByTestId('map-tower')).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: /DC-a/ }))
    expect(swr.push).toHaveBeenCalledWith('/infrastructure/inventory?selectType=cluster&selectId=a')
  })

  it('says what to do when no connection has a location, and when the read fails', () => {
    swr.value = { data: { data: { clusters: [conn('b', null)] } } }
    renderWithProviders(<MoaviMapWidget />)
    expect(screen.getByText(/No connection has a location/)).toBeInTheDocument()
    cleanup()
    swr.value = { error: new Error('x') }
    renderWithProviders(<MoaviMapWidget />)
    expect(screen.getByText(/could not be loaded/)).toBeInTheDocument()
  })
})
