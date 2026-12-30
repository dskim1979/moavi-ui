import { SWRConfig } from 'swr'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, waitFor, within } from '@testing-library/react'
import { renderWithProviders, screen } from '@/__tests__/setup/renderWithProviders'
import type { IPPair } from '@/app/(dashboard)/automation/network/components/flows/flowSearch'
import type { MicrosegPolicy } from '@/lib/microseg/types'
import { pairKey, type Anomaly } from '../traffic/anomalyModel'
import { paths, type Guest } from './model'
import { MAX_FLOWS, sankeyFlows, unionPairs } from './sankeyFlows'
import { canonicalRows } from '@/lib/microseg/trafficLens'
import type { TrafficLens } from '@/app/(dashboard)/automation/network/components/flows/useTrafficLens'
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
  { id: 'new', kind: 'new', level: 'info', pairKeys: [pairKey(pairs[0])] },
] as Anomaly[]
const guests = [1, 2, 11, 12, 15].map((i) => ({
  name: 'server-' + i,
  key: 'vm' + i,
  connectionId: 'test',
  vmid: i,
  ips: ['10.0.0.' + i],
  zone: 'zone' + i,
})) as Guest[]
const policy = {
  zones: guests.map((g) => ({ name: g.zone, id: g.zone, state: g.vmid === 11 ? 'observe' : 'enforce' })),
  flows: [],
} as unknown as MicrosegPolicy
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

describe('통신 흐름 범례', () => {
  const external = { ...sample(99, 1, 2000), src_vmid: undefined, src_name: undefined }
  const traffic = [...pairs, external]
  const data = paths(policy, { vm: guests, members: new Map() }, [], 'test', traffic, [], issues)
  const mount = async () => {
    vi.stubGlobal('fetch', async () => Response.json(traffic))
    renderWithProviders(
      <SWRConfig value={{ revalidateOnMount: true }}>
        <TestMap data={data} />
      </SWRConfig>,
    )
    await screen.findByTestId('sankey-summary')
  }
  const legend = () => screen.getByRole('group', { name: 'Visible flow types' })
  const item = (name: string) => within(legend()).getByRole('button', { name })
  const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
  const toggle = (name: string) => {
    const button = item(name)
    const wasOn = button.getAttribute('aria-pressed') === 'true'
    fireEvent.click(button)
    expect(item(name)).toHaveAttribute('aria-pressed', String(!wasOn))
  }

  it('막힘을 끄면 선, 차단 기호, 포트 꼬리표를 함께 숨기고 다시 켜면 복원한다', () => {
    const blocked = { ...data.vm.find((r) => r.from.vmid === 11), status: 'blocked' as const }
    const mixed = { ...data, vm: [blocked, data.vm[0]], zones: [blocked, data.zones[0]] }
    renderWithProviders(
      <SWRConfig value={{ provider: () => new Map() }}>
        <TestMap data={mixed} />
      </SWRConfig>,
    )
    for (const [view, unit] of [
      ['Zones', 'zone links'],
      ['VMs', 'VM/IP paths'],
    ]) {
      click(view)
      const count = (n: number) => {
        expect(legend()).toHaveTextContent(n + ' ' + unit)
        expect(document.querySelectorAll('.route')).toHaveLength(n)
        expect(document.querySelectorAll('.route circle')).toHaveLength(n - 1)
        if (view === 'VMs') expect(document.querySelectorAll('.routeLabel')).toHaveLength(n)
      }
      count(2)
      toggle('Blocked')
      count(1)
      expect(document.querySelector('.net-scene .route[aria-label*="Blocked"]')).toBeNull()
      toggle('Blocked')
      count(2)
    }
  })

  it('내부와 양방향의 모든 서비스를 키보드로 열고 판정 하나만 끈다', async () => {
    const r = data.zones[0]
    const service = (port: string, status: typeof r.status, reverse = false) => ({
      ...r,
      alerts: [],
      from: reverse ? r.to : r.from,
      to: reverse ? r.from : r.to,
      status,
      port,
    })
    const rows = [
      service('3306', 'allowed'),
      service('22', 'blocked', true),
      service('53', 'would'),
      { ...service('25', 'allowed'), to: r.from },
    ]
    renderWithProviders(<TestMap data={{ ...data, zones: rows }} />)
    click('Zones')
    expect(document.querySelectorAll('.route')).toHaveLength(1)
    expect(document.querySelectorAll('.route path[transform]')).toHaveLength(2)
    expect(document.querySelector('.routeLabel text')).toHaveTextContent('3306 +2')
    fireEvent.keyDown(document.querySelector('.routeLabel'), { key: 'Enter' })
    const dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent('↔')
    for (const name of ['Allow rule', 'Blocked', 'Would block', '3306', '22', '53']) expect(dialog).toHaveTextContent(name)
    expect(within(dialog).getAllByRole('button')[1]).toHaveTextContent(r.to.zone + ' → ' + r.from.zone)
    fireEvent.click(within(dialog).getAllByRole('button')[1])
    expect(onEdge).toHaveBeenCalledWith(rows[1])
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    toggle('Blocked')
    expect(document.querySelector('.routeLabel text')).toHaveTextContent('3306 +1')
    expect(document.querySelectorAll('.route path[transform]')).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: /Internal 1/ }))
    expect(await screen.findByRole('dialog')).toHaveTextContent('25')
    expect(screen.getByRole('dialog')).not.toHaveTextContent('3306')
  })
  it('관찰과 외부 주소를 두 지도에 함께 적용하고 검색을 지워도 선택을 유지한다', async () => {
    await mount()
    click('Zones')
    expect(document.querySelector('.area.outside')).toBeTruthy()
    expect(document.querySelector('.area.observe')).toBeTruthy()
    toggle('External addresses')
    toggle('Observe')
    expect(document.querySelector('.area.outside, .area.observe')).toBeNull()
    expect(legend()).toHaveTextContent('1 zone links')
    click('VMs')
    expect(item('External addresses')).toHaveAttribute('aria-pressed', 'false')
    expect(item('Observe')).toHaveAttribute('aria-pressed', 'false')
    expect(legend()).toHaveTextContent('3 VM/IP paths')
    expect(document.querySelector('.net-scene')).not.toHaveTextContent('server-11')
    expect(document.querySelector('.net-scene')).not.toHaveTextContent(external.src_ip)
    const input = screen.getByRole('combobox')
    fireEvent.change(input, { target: { value: 'server-11' } })
    expect(document.querySelectorAll('.route')).toHaveLength(0)
    expect(document.querySelector('.hidden-flows')).toHaveTextContent('No flows match the selected types')
    fireEvent.click(document.querySelector('.flow-search button'))
    expect(item('Observe')).toHaveAttribute('aria-pressed', 'false')
    click('Show all')
    expect(legend()).toHaveTextContent('5 VM/IP paths')
    expect(document.querySelector('.net-scene')).toHaveTextContent(external.src_ip)
  })

  it('이상 경로와 일반 경로를 색대로 구분하고, 검색과 보기 전환을 거쳐도 지도와 띠의 선택을 각각 유지한다', async () => {
    await mount()
    toggle('External or unknown')
    expect(legend()).toHaveTextContent('4 service flows')
    expect(document.querySelectorAll('.band')).toHaveLength(8)
    click('VMs')
    toggle('Anomalies')
    expect(document.querySelector('.route .path[stroke="var(--risk)"]')).toBeNull()
    expect(legend()).toHaveTextContent('3 VM/IP paths')
    const input = screen.getByRole('combobox')
    fireEvent.change(input, { target: { value: 'server-1' } })
    await screen.findByText('3 matching flows')
    click('Zones')
    // 이상으로 분류된 두 방향을 꺼도 같은 영역 쌍에 남은 일반 서비스는 유지한다.
    expect(screen.getByText('3 matching flows')).toBeTruthy()
    expect(document.querySelector('.routeLabel text')).toBeTruthy()
    expect(item('Anomalies')).toHaveAttribute('aria-pressed', 'false')
    click('Volume')
    expect(item('External or unknown')).toHaveAttribute('aria-pressed', 'false')
    expect(input).toHaveValue('server-1')
    toggle('Anomalies')
    expect(document.querySelectorAll('.band[data-anomaly=true]')).toHaveLength(0)
    expect(legend()).toHaveTextContent('2 service flows')
    click('Show all')
    expect(input).toHaveValue('server-1')
    expect(document.querySelectorAll('.band[data-anomaly=true]')).toHaveLength(4)
    click('VMs')
    expect(item('Anomalies')).toHaveAttribute('aria-pressed', 'false')
    toggle('Anomalies')
    expect(document.querySelectorAll('.route .path[stroke="var(--risk)"]')).toHaveLength(2)
  })

  it('검색 줄은 두 보기에서 같은 표본을 세고 범례에는 VM 상위 개수와 영역 대표선을 표시한다', async () => {
    const traffic = Array.from({ length: 13 }, (_, i) => sample(1, 2, 2500 - i, 3000 + i))
    vi.stubGlobal('fetch', async () => Response.json(traffic))
    const data = paths(policy, { vm: guests, members: new Map() }, [], 'test', traffic, [], [])
    renderWithProviders(
      <SWRConfig value={{ revalidateOnMount: true }}>
        <TestMap data={data} />
      </SWRConfig>,
    )
    click('VMs')
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'server-2' } })
    await screen.findByText('13 matching flows')
    expect(legend()).toHaveTextContent('10 VM/IP paths / 13 total')
    expect(document.querySelectorAll('.route')).toHaveLength(10)
    fireEvent.click(within(document.querySelector<HTMLElement>('.vtools')).getAllByRole('button')[1])
    expect(legend()).toHaveTextContent('13 VM/IP paths')
    expect(document.querySelector('.vm-pages')).toHaveTextContent('1 / 2')
    fireEvent.click(document.querySelector('.vm-pages button:last-child'))
    expect(document.querySelectorAll('.route')).toHaveLength(3)
    expect(screen.getByText('13 matching flows')).toBeTruthy()
    click('Volume')
    expect(screen.getByText('13 matching flows')).toBeTruthy()
    click('Zones')
    expect(screen.getByText('1 matching flows')).toBeTruthy()
    expect(legend()).toHaveTextContent('1 zone links')
    toggle('Unclassified')
    expect(screen.getByText('0 matching flows')).toBeTruthy()
    expect(legend()).toHaveTextContent('0 zone links')
    click('Show all')
    expect(screen.getByText('1 matching flows')).toBeTruthy()
  })

  it('흐름량의 두 구간과 요약, 서비스 비율, 상세에서 숨긴 띠를 제외한다', async () => {
    await mount()
    toggle('Between VMs')
    expect(legend()).toHaveTextContent('3 service flows')
    expect(document.querySelectorAll('.band')).toHaveLength(6)
    const summary = screen.getByTestId('sankey-summary')
    expect(summary).toHaveTextContent('HTTPS 70% · SSH 30%')
    expect(summary).not.toHaveTextContent('DNS')
    expect(document.querySelectorAll('.traffic-mix i')).toHaveLength(2)
    toggle('Between VMs')
    expect(legend()).toHaveTextContent('5 service flows')
    expect(document.querySelectorAll('.band')).toHaveLength(10)
    toggle('Anomalies')
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'server-2' } })
    fireEvent.click(await screen.findByRole('option'))
    const dialog = await screen.findByRole('dialog', {}, { timeout: 3000 })
    expect(dialog).toHaveTextContent('TCP/53')
    expect(dialog).not.toHaveTextContent('TCP/443')
    expect(dialog).not.toHaveTextContent('TCP/22')
  })

  it.each(['Zones', 'VMs', 'Volume'])('%s에서 모두 끄면 안내와 복원 단추를 표시한다', async (view) => {
    await mount()
    click(view)
    const items = within(legend()).getAllByRole('button', { pressed: true })
    expect(items).toHaveLength(view === 'Volume' ? 3 : 8)
    for (const button of items) fireEvent.click(button)
    expect(document.querySelector('.route, .routeLabel, .band, .bar, .bar-name, .traffic-summary')).toBeNull()
    expect(document.querySelector('.hidden-flows')).toHaveTextContent('All flow types are hidden')
    expect(legend().querySelector('small')).toHaveTextContent(/^0 /)
    click('Show all')
    expect(document.querySelector('.hidden-flows')).toBeNull()
    expect(within(legend()).getAllByRole('button', { pressed: true })).toHaveLength(items.length)
    expect(document.querySelector(view === 'Volume' ? '.band' : '.route')).toBeTruthy()
  })
})

describe('sFlow 흐름량', () => {
  it('VM 기준이면 두 주소를 한 마디에 합치고 IP 기준이면 분리한다', () => {
    const dual = [sample(1, 2, 433 * 1024), { ...sample(1, 2, 47 * 1024), src_ip: 'fe80::2' }]
    const data = paths(policy, { vm: guests, members: new Map() }, [], 'test', dual, [], [])
    renderWithProviders(<TestMap data={data} />)
    expect(document.querySelectorAll('.bar-name.src')).toHaveLength(1)
    expect(document.querySelector('.bar-name.src').getAttribute('title')).toContain('480 KiB')
    expect(document.querySelectorAll('.band')).toHaveLength(2)
    expect(document.querySelector('.traffic-chart .run')).toBeNull()
    expect(screen.getByTestId('sankey-anomaly-only')).not.toHaveClass('red')
    fireEvent.click(screen.getByRole('button', { name: 'IP' }))
    expect(document.querySelectorAll('.bar-name.src')).toHaveLength(2)
    expect(document.querySelector('.traffic-chart')).toHaveTextContent('fe80::2')
  })
  it('외부·멀티캐스트 이름과 양을 VM 지도와 맞추고 방화벽 기록을 검색 건수에 더하지 않는다', async () => {
    const flow = { ...sample(100, 2, 53162803, 2003), protocol: 'UDP', src_vmid: undefined, src_name: undefined }
    const extra = { ...flow, dst_ip: 'ff02::16', dst_name: undefined, dst_vmid: undefined, bytes: 1 }
    const data = paths(policy, { vm: guests, members: new Map() }, [], 'test', [flow, extra], [], [])
    data.logs.push({ ...data.samples[0], bytes: undefined, port: '3389', hits: 5, status: 'blocked' })
    vi.stubGlobal('fetch', async () => Response.json([{ ...flow, bytes: 10 }, extra]))
    renderWithProviders(
      <SWRConfig value={{ provider: () => new Map() }}>
        <TestMap data={data} />
      </SWRConfig>,
    )
    fireEvent.change(screen.getByRole('combobox'), { target: { value: flow.src_ip } })
    await screen.findByText('2 matching flows')
    for (const view of ['VMs', 'Volume']) {
      fireEvent.click(screen.getByRole('button', { name: view }))
      const panel = document.querySelector('.net-flow')
      expect(panel.querySelector('.cap + .flow-legend')).toBeTruthy()
      expect(panel).toHaveTextContent('External host ' + flow.src_ip)
      expect(panel).toHaveTextContent('Multicast ff02::16')
      expect(panel).toHaveTextContent('50.7 MiB')
      expect(panel).toHaveTextContent('2 matching flows')
    }
    const band = document.querySelector('.band')
    expect(band).toHaveAttribute('tabindex', '0')
    fireEvent.keyDown(band, { key: 'Enter' })
    const detail = await screen.findByRole('dialog')
    expect(detail).toHaveTextContent('UDP/2003')
    expect(detail).not.toHaveTextContent('UDP/2003 · UDP/2003')
  })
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

  it('정보 등급의 SMTP 새 연결은 세 보기와 검색 상세가 모두 같은 경로를 강조한다', async () => {
    const mail = { ...sample(1, 99, 120, 25), dst_vmid: undefined, dst_ip: '64.233.187.26', dst_name: undefined }
    const finding = { ...issues[1], pairKeys: [pairKey(mail)] }
    const data = paths(policy, { vm: guests, members: new Map() }, [], 'test', [mail], [], [finding])
    renderWithProviders(<TestMap data={data} />)
    expect(document.querySelectorAll('.band[data-anomaly=true]')).toHaveLength(2)
    fireEvent.click(screen.getByTestId('sankey-anomaly-only'))
    expect(document.querySelectorAll('.band[data-anomaly=true]')).toHaveLength(2)
    fireEvent.click(document.querySelector('.band'))
    expect(await screen.findByRole('dialog')).toHaveTextContent('TCP/25')
    expect(document.querySelector('td.red')).toBeTruthy()
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button'))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    for (const view of ['VMs', 'Zones']) {
      fireEvent.click(screen.getByRole('button', { name: view }))
      expect(document.querySelectorAll('.route .path[stroke="var(--risk)"]')).toHaveLength(1)
    }
  })
  it('상위 개수에서 빠진 건수를 밝히고 전체를 고르면 40개 넘는 띠도 모두 표시한다', () => {
    const data = paths(
      policy,
      { vm: guests, members: new Map() },
      [],
      'test',
      Array.from({ length: 53 }, (_, i) => sample(1, 2, 100 + i, 4000 + i)),
      [],
      [],
    )
    renderWithProviders(<TestMap data={data} />)
    expect(document.querySelector('.flow-legend')).toHaveTextContent('20 service flows · 33 more')
    fireEvent.click(screen.getByRole('button', { name: 'All' }))
    expect(document.querySelectorAll('.band')).toHaveLength(106)
    expect(document.querySelector('.flow-legend')).toHaveTextContent('53 service flows')
    expect(document.querySelector('.flow-legend')).not.toHaveTextContent('more')
  })
  it('영역으로 묶은 응답의 이상 표시·원래 포트와 송수신량을 보존한다', () => {
    const reply = sample(2, 1, 200, 55000)
    const data = [pairs[0], reply]
    const lens = {
      resolve: () => ({ kind: 'external' }),
      rows: (rows: IPPair[]) => canonicalRows(rows, () => false),
    } as unknown as TrafficLens
    const { sortedFlows } = sankeyFlows(data, lens, new Set([pairKey(reply)]), true, 10)
    expect(sortedFlows).toHaveLength(1)
    expect(sortedFlows[0]).toMatchObject({ bytes: 5200, packets: 520, anomaly: true, members: data })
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
  it('카드의 정보 등급 새 연결도 이상으로 칠하고 이상만 보다가 전체로 복귀한다', async () => {
    renderWithProviders(
      <SWRConfig value={{ revalidateOnMount: true }}>
        <TestMap />
      </SWRConfig>,
    )
    await screen.findByTestId('sankey-summary')
    expect(fetcher).not.toHaveBeenCalled()
    expect(document.querySelectorAll('.band')).toHaveLength(8)
    expect(document.querySelectorAll('.band[data-anomaly=true]')).toHaveLength(4)
    fireEvent.click(screen.getByTestId('sankey-anomaly-only'))
    expect(document.querySelectorAll('.band')).toHaveLength(4)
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
    expect(fetcher).toHaveBeenCalledWith(
      '/api/v1/orchestrator/sflow?endpoint=ip-pairs&n=1000&window=3600&connection_id=test&q=server-99',
    )
    expect(document.querySelectorAll('.band')).toHaveLength(2)
    fireEvent.change(input, { target: { value: 'not-present' } })
    expect(await screen.findByText(/No matching flows/)).toBeInTheDocument()
    expect(document.querySelectorAll('.band')).toHaveLength(0)
  })
})

it('counts distinct multicast addresses separately and keeps them in the address dialog', () => {
  const data = paths(policy, { vm: guests, members: new Map() }, [], 'test',
    ['198.51.100.10', '224.1.0.1', 'ff02::fb', 'ff02::fb'].map((src_ip, i) =>
      ({ ...sample(99, 1, 1500, 7000 + i), src_vmid: undefined, src_name: undefined, src_ip })), [], [])
  renderWithProviders(<TestMap data={data} />)
  fireEvent.click(screen.getByRole('button', { name: 'Zones' }))
  const outside = document.querySelector('.outside-open')!
  expect(outside).toHaveTextContent('1 external addresses')
  expect(outside).toHaveTextContent('Multicast 2')
  fireEvent.click(outside)
  expect(screen.getByRole('dialog')).toHaveTextContent('ff02::fb')
})
