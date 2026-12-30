import { SWRConfig } from 'swr'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, waitFor, within } from '@testing-library/react'
import { renderWithProviders, screen } from '@/__tests__/setup/renderWithProviders'
import type { IPPair } from '@/app/(dashboard)/automation/network/components/flows/flowSearch'
import type { MicrosegPolicy } from '@/lib/microseg/types'
import { pairKey, type Anomaly } from '../traffic/anomalyModel'
import { paths, type Guest } from './model'
import { MAX_FLOWS, sankeyFlows, unionPairs } from './sankeyFlows'
import { volumeLayout } from './Volume'
import Maps from './Maps'
import { useState } from 'react'
import type { View } from './model'

vi.mock('@/app/(dashboard)/automation/network/components/flows/useTrafficLens', () => ({
  useGroupBy: () => useState('vm'),
  useTrafficLens: () => ({ lens: null }),
}))
const sample = (a: number, b: number, bytes: number, port = 443): IPPair => ({
  src_ip: '10.0.0.' + a,
  dst_ip: '10.0.0.' + b,
  src_name: 'server-' + a,
  dst_name: 'server-' + b,
  src_vmid: a,
  dst_vmid: b,
  bytes,
  packets: bytes / 10,
  protocol: 'TCP',
  dst_port: port,
})
const pairs = [sample(1, 2, 5000), sample(2, 1, 3000, 22), sample(11, 12, 1000), sample(1, 2, 300, 53)]
const key = pairKey(pairs[1])
const issues = [
  { id: 'spike', kind: 'spike', vmid: 2, pairKeys: [key] },
  { id: 'new', kind: 'new', pairKeys: [pairKey(pairs[0])] },
] as Anomaly[]
const guests = [1, 2, 11, 12, 15].map((i) => ({
  name: 'server-' + i,
  key: 'vm' + i,
  connectionId: 'test',
  vmid: i,
  ips: ['10.0.0.' + i],
  zone: 'zone' + i,
})) as Guest[]
const policy = { zones: guests.map((g) => ({ name: g.zone, id: g.zone })), flows: [] } as unknown as MicrosegPolicy
const graph = paths(policy, { vm: guests, members: new Map() }, [], 'test', pairs, [], issues)
const onEdge = vi.fn()
function TestMap({ data = graph }: { data?: typeof graph }) {
  const [view, change] = useState<View>('volume')
  return (
    <Maps
      connection='test'
      connections={[]}
      view={view}
      change={change}
      issues={issues}
      graph={data}
      zones={policy.zones}
      vm={guests}
      known
      licensed
      actual={false}
      detectionError={false}
      issueVMs={[2]}
      anomalyOnly={false}
      clear={vi.fn()}
      expand={vi.fn()}
      onZone={vi.fn()}
      onGuest={vi.fn()}
      onEdge={onEdge}
    />
  )
}
const fetcher = vi.fn(async (url: string) => Response.json(url.includes('q=server-99') ? [sample(99, 2, 200), ...pairs] : pairs))
beforeEach(() => {
  vi.stubGlobal('fetch', fetcher)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('sFlow 흐름량', () => {
  it('영역 밖의 세 주소를 펼치고 해당 경로의 상세로 이동한다', async () => {
    const traffic = [100, 101, 102].map((id) => ({ ...sample(id, 1, 1000), src_vmid: undefined, src_name: undefined }))
    const data = paths(policy, { vm: guests, members: new Map() }, [], 'test', traffic, [], [])
    renderWithProviders(
      <SWRConfig value={{ provider: () => new Map() }}>
        <TestMap data={data} />
      </SWRConfig>,
    )
    fireEvent.click(document.querySelector('.controls button'))
    fireEvent.click(await screen.findByText('3 external addresses'))
    const dialog = await screen.findByRole('dialog')
    for (const row of traffic) expect(within(dialog).getByText(row.src_ip)).toBeTruthy()
    fireEvent.click(within(dialog).getAllByRole('button')[0])
    expect(onEdge).toHaveBeenCalledWith(expect.objectContaining({ from: expect.objectContaining({ ip: '10.0.0.100' }) }))
  })

  it('같은 주소의 다른 포트를 보존하고 검색 응답 중복을 걷어낸다', () => {
    expect(unionPairs([pairs[0]], [pairs[0], pairs[3]])).toEqual([pairs[0], pairs[3]])
    const { sortedFlows } = sankeyFlows(pairs, null, new Set([key]), false, 20)
    expect(sortedFlows.map((f) => f.service)).toEqual(['HTTPS', 'SSH', 'HTTPS', 'DNS'])
    expect(sortedFlows.filter((f) => f.anomaly)).toHaveLength(1)
    expect(sankeyFlows(pairs, null, new Set([key]), true, 20).sortedFlows[0].bytes).toBe(3000)
  })
  it('모든 열에서 바이트와 패킷을 보존하고 작은 값의 라벨을 겹치지 않게 배치한다', () => {
    const data = Array.from({ length: 60 }, (_, i) => sample(i + 1, i + 101, i === 0 ? 1e9 : 1200 - i, 3000 + i))
    const sorted = sankeyFlows(data, null, null, false, MAX_FLOWS).sortedFlows
    expect(sorted).toHaveLength(40)
    for (const h of [220, 270, 365, 470]) {
      const result = volumeLayout(sorted, 740, h, (key) => key, 'Other')
      expect(result.links).toHaveLength(80)
      for (const col of ['srcIP', 'service', 'dstIP']) {
        const nodes = result.nodes.filter((n) => n.col === col)
        expect(nodes.reduce((n, r) => n + r.value, 0)).toBe(sorted.reduce((n, r) => n + r.bytes, 0))
        expect(nodes.reduce((n, r) => n + r.paths.reduce((s, p) => s + p.packets, 0), 0)).toBeCloseTo(
          sorted.reduce((n, r) => n + r.packets, 0),
        )
        expect(nodes.some((n) => n.label === 'Other')).toBe(true)
        expect(nodes.every((n, i) => n.yLabel >= 27 && n.yLabel <= h - 12 && (!i || n.yLabel - nodes[i - 1].yLabel >= 21))).toBe(true)
      }
    }
  })
  it('기본은 동서 통신 전체이며 신규를 이상으로 칠하지 않는다. 이상 필터를 해제할 수 있다', async () => {
    renderWithProviders(
      <SWRConfig value={{ revalidateOnMount: true }}>
        <TestMap />
      </SWRConfig>,
    )
    await screen.findByTestId('sankey-summary')
    expect(fetcher).toHaveBeenCalledWith('/api/v1/orchestrator/sflow?endpoint=ip-pairs&n=100&connection_id=test')
    expect(document.querySelectorAll('.band')).toHaveLength(8)
    expect(document.querySelectorAll('.band[data-anomaly=true]')).toHaveLength(2)
    fireEvent.click(screen.getByTestId('sankey-anomaly-only'))
    expect(document.querySelectorAll('.band')).toHaveLength(2)
    fireEvent.click(screen.getByTestId('sankey-anomaly-only'))
    fireEvent.click(document.querySelector('.band'))
    expect(screen.getByRole('dialog')).toHaveTextContent('TCP/443')
  })
  it('IP 확정 후 송수신 상세를 열고 다른 IP의 경로를 세 보기에서 숨긴다', async () => {
    renderWithProviders(
      <SWRConfig value={{ revalidateOnMount: true }}>
        <TestMap />
      </SWRConfig>,
    )
    await screen.findByTestId('sankey-summary')
    const input = screen.getByRole('combobox')
    fireEvent.change(input, { target: { value: '10.0.0.1' } })
    const choices = await screen.findAllByRole('option')
    expect(choices.length).toBeGreaterThan(1)
    fireEvent.click(choices[0])
    const dialog = await screen.findByRole('dialog', {}, { timeout: 3000 })
    expect(dialog).toHaveTextContent('Sent')
    expect(dialog).toHaveTextContent('Received')
    expect(dialog).not.toHaveTextContent('server-11')
    expect(document.querySelectorAll('.band')).toHaveLength(6)
    fireEvent.click(within(dialog).getByRole('button'))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    fireEvent.click(screen.getByRole('button', { name: 'VMs' }))
    expect(input).toHaveValue('10.0.0.1')
    expect(document.querySelectorAll('.route')).toHaveLength(3)
    expect(document.querySelector('.net-canvas')).not.toHaveTextContent('server-11')
    fireEvent.click(document.querySelector('.controls button'))
    expect(document.querySelectorAll('.area')).toHaveLength(2)
    expect([...document.querySelectorAll('.area .top strong')].map((n) => n.textContent).sort()).toEqual(['zone1', 'zone2'])
    fireEvent.click(document.querySelector('.flow-search button'))
    expect(document.querySelectorAll('.area')).toHaveLength(5)
  })
  it('인벤토리에만 있는 VM을 고르면 무관한 통신 상세를 열지 않는다', async () => {
    renderWithProviders(
      <SWRConfig value={{ revalidateOnMount: true }}>
        <TestMap />
      </SWRConfig>,
    )
    await screen.findByTestId('sankey-summary')
    const input = screen.getByRole('combobox')
    fireEvent.change(input, { target: { value: 'server-15' } })
    fireEvent.click(await screen.findByRole('option'))
    await screen.findByText(/No matching flows/)
    expect(document.querySelectorAll('.band')).toHaveLength(0)
    expect(onEdge).not.toHaveBeenCalled()
    expect(screen.queryByRole('dialog')).toBeNull()
  })
  it('상위 밖 VM도 서버에 질의해 Enter로 열고 검색 결과가 없을 때 전체 자료로 되돌리지 않는다', async () => {
    renderWithProviders(
      <SWRConfig value={{ revalidateOnMount: true }}>
        <TestMap />
      </SWRConfig>,
    )
    const input = screen.getByRole('combobox')
    fireEvent.change(input, { target: { value: 'server-99' } })
    await screen.findByRole('option', {}, { timeout: 3000 })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(await screen.findByRole('dialog')).toHaveTextContent('server-99')
    expect(document.querySelectorAll('.band')).toHaveLength(2)
    fireEvent.change(input, { target: { value: 'not-present' } })
    expect(await screen.findByText(/No matching flows/)).toBeInTheDocument()
    expect(document.querySelectorAll('.band')).toHaveLength(0)
  })
})
