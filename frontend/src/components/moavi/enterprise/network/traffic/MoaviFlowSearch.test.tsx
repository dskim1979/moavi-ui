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

it('수신 상태에서 대상 노드를 찾아 구성 확인 창을 열어도 저장 전에는 쓰지 않는다', async () => {
  const nodes = ['node-a', 'node-b'].map((node, i) => ({
    node, ip: '192.0.2.' + (i + 1), connectionId: 'demo', connectionName: 'test',
    hasOvs: true, sflowConfigured: false, online: true, bridges: [],
  }))
  const fetcher = vi.fn(async (url: string, _init?: RequestInit) => {
    const endpoint = new URL(url, 'http://localhost').searchParams.get('endpoint')
    const data = url.endsWith('/sflow/agents') ? { data: nodes }
      : endpoint === 'status' ? { enabled: true, agents: [], total_flows: 0 }
        : endpoint === 'health' ? { agents: [], alerts_enabled: false } : []
    return { ok: true, json: async () => data }
  })
  vi.stubGlobal('fetch', fetcher)
  renderWithProviders(<FlowsTab connectionId='demo' />, { locale: 'ko', messages: ko })
  fireEvent.click(await screen.findByRole('button', { name: new RegExp(ko.networkFlows.sflowAgents) }))
  fireEvent.change(screen.getByLabelText('노드, 주소 검색'), { target: { value: '192.0.2.2' } })
  expect(screen.queryByRole('button', { name: 'node-a' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'node-b' }))
  fireEvent.click(screen.getByRole('button', { name: '구성 대상 확인' }))
  const dialog = await screen.findByRole('dialog')
  expect(dialog).toHaveTextContent('node-b (192.0.2.2)')
  expect(dialog).not.toHaveTextContent('node-a')
  expect(fetcher.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false)
})
