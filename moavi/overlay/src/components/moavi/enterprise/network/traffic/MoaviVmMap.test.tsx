import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent } from '@testing-library/react'

import { renderWithProviders, screen } from '@/__tests__/setup/renderWithProviders'
import SankeyChart from '@/app/(dashboard)/automation/network/components/flows/SankeyChart'
import ko from '@/messages/ko.json'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it('이상 경로가 없을 때 필터를 해제하고 전체 흐름으로 돌아갈 수 있다', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => ({
    ok: true,
    json: async () => [{ src_ip: '192.0.2.1', dst_ip: '192.0.2.2', dst_port: 80, protocol: 'tcp', bytes: 1024, packets: 8 }],
  })))
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} unobserve() {} })
  renderWithProviders(<SankeyChart anomalyOnlyAtStart anomalyKeys={new Set<string>()} />, { locale: 'ko', messages: ko })
  expect(await screen.findByRole('status')).toHaveTextContent('이상 경로가 없습니다')
  const filter = screen.getByTestId('sankey-anomaly-only')
  expect(filter).toHaveAttribute('aria-pressed', 'true')
  fireEvent.click(filter)
  expect(screen.getByTestId('sankey-summary')).toHaveTextContent('통신량이 가장 많은 경로')
})
