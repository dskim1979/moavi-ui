import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent } from '@testing-library/react'

import { renderWithProviders, screen } from '@/__tests__/setup/renderWithProviders'
import FlowsTab from '@/app/(dashboard)/automation/network/components/flows/FlowsTab'
import ko from '@/messages/ko.json'

vi.mock('./MoaviAnomalyTab', () => ({ useAnomalies: () => ({}) }))
vi.mock('@/app/(dashboard)/automation/network/components/flows/useTrafficLens', () => ({
  useGroupBy: () => ['vm', vi.fn()],
  useLensConnection: () => ({ connections: [] }),
  useTrafficLens: () => ({ lens: null }),
}))
vi.mock('@/app/(dashboard)/automation/network/components/flows/GroupBySelector', () => ({ default: () => null }))
vi.mock('@/app/(dashboard)/automation/network/components/flows/MicrosegPairStatus', () => ({ usePairActions: () => ({}) }))
vi.mock('@/app/(dashboard)/automation/network/components/microseg/microsegAccess', () => ({
  useMicrosegAccess: () => ({}),
  MicrosegAccessProvider: ({ children }: { children: React.ReactNode }) => children,
}))

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it('통신량 표에서 VM과 통신 쌍의 검색 결과가 비면 각각 안내한다', async () => {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const endpoint = new URL(url, 'http://localhost').searchParams.get('endpoint')
    const data = endpoint === 'status' ? { enabled: true, total_flows: 1, agents: [] }
      : endpoint === 'top-talkers' ? [{ vmid: 101, vm_name: 'web01', bytes_in: 123, bytes_out: 345 }]
        : endpoint === 'ip-pairs' ? [{ src_ip: '192.0.2.1', dst_ip: '192.0.2.2', dst_port: 80, protocol: 'tcp', bytes: 123 }]
          : []
    return { ok: true, json: async () => data }
  }))
  renderWithProviders(<FlowsTab connectionId='demo' />, { locale: 'ko', messages: ko })
  expect(await screen.findByText('web01')).toBeInTheDocument()
  const vm = screen.getByLabelText(ko.networkFlows.searchVM)
  const pair = screen.getByLabelText(ko.networkFlows.searchPair)
  fireEvent.change(vm, { target: { value: 'other' } })
  expect(screen.getByText(ko.networkFlows.noSearchMatch)).toBeInTheDocument()
  expect(screen.getByText('192.0.2.1')).toBeInTheDocument()
  fireEvent.change(pair, { target: { value: '443' } })
  expect(screen.getAllByText(ko.networkFlows.noSearchMatch)).toHaveLength(2)
  fireEvent.change(vm, { target: { value: '101' } })
  expect(screen.getByText('web01')).toBeInTheDocument()
})
