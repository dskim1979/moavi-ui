import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest'
import { cleanup, fireEvent, waitFor, within } from '@testing-library/react'
import { renderWithProviders, screen } from '@/__tests__/setup/renderWithProviders'
import type { MicrosegPolicy } from '@/lib/microseg/types'
import Overview, { MonitoringShortcuts, OverviewLoading } from './Overview'

const state = vi.hoisted(() => ({ capped: false, eventsFailed: false, fail: false, clean: false, empty: false }))
vi.mock('@/contexts/RBACContext', () => ({
  useRBAC: () => ({ hasPermissionOn: () => true, hasPermission: () => true, loading: false }),
}))
vi.mock('../MoaviDriftNotice', () => ({ useDriftCount: () => ({ count: 0, known: true }) }))
vi.mock('../traffic/MoaviAnomalyTab', () => ({
  useAnomalies: () => ({
    data: {
      anomalies: state.clean
        ? []
        : ['web', 'db'].map((who, i) => ({ id: who, who, kind: 'scan', level: 'warn', vmid: i + 1, pairKeys: [], count: 9 })),
      pairsNow: [],
      talkersNow: state.empty ? [] : [{ vmid: 1, vm_name: 'web' }],
    },
    loading: false,
    error: state.fail,
  }),
}))
vi.mock('@/app/(dashboard)/automation/network/components/usePolicyReads', () => ({
  usePolicyEvents: () => ({
    errors: state.eventsFailed ? { c: true } : {},
    loading: false,
    byCluster: {
      c: Array.from({ length: state.capped ? 2000 : 1 }, (_, seq) => ({
        seq,
        ts: new Date(Date.now() - 1000).toISOString(),
        src_zone: 'web',
        zone: 'db',
        direction: 'in',
        src_ip: '10.0.0.1',
        dst_ip: '10.0.0.2',
        proto: 'tcp',
        dport: 443,
        verdict: 'blocked',
      })),
    },
  }),
}))
const zones = ['web', 'db'].map((id) => ({ id, name: id, state: 'enforce', isolate_members: true, enforcement: 'guest' }))
const policy = {
  policy: { tag_prefix: 'z-', settings: {} },
  clusters: [{ connection_id: 'c' }],
  pending_members: [],
  zones,
  flows: [],
  exceptions: [],
  version: 1,
} as unknown as MicrosegPolicy
const guests = zones.map(({ name }, i) => ({
  name: name + '-01',
  connectionId: 'c',
  vmid: i + 1,
  node: 'host',
  type: 'qemu' as const,
  status: 'running',
  tags: ['z-' + name],
  ips: ['10.0.0.' + (i + 1)],
}))
const collection = vi.fn()
const reload = vi.fn().mockResolvedValue(undefined)
const fetcher = vi.fn(async (_url: string, _init?: RequestInit) => Response.json({ agents: [], version: 2 }))
function mount(empty = false, write = true, observationLimit?: number, records = false, allowCollection = true) {
  const p = empty ? { ...policy, zones: [] } : policy
  return renderWithProviders(
    <Overview
      controls={{
        records,
        collection: allowCollection ? collection : undefined,
        header: null,
        open: vi.fn(),
        odd: false,
        firewall: true,
      }}
      policy={p}
      known
      guests={guests}
      connections={[{ id: 'c', name: 'C' }]}
      coverage={{}}
      shown={['c']}
      reload={reload}
      board={{
        connectionId: 'c',
        zones: p.zones,
        flows: [],
        observationsError: state.fail,
        observationLimit,
        suggestions: [
          {
            id: 'pending',
            status: 'pending',
            connection_id: 'c',
            kind: 'blocked',
            direction: 'in',
            src_zone_id: 'web',
            dst_zone_id: 'db',
            src_ip: '10.0.0.1',
            dst_ip: '10.0.0.2',
            proto: 'tcp',
            dport: '443',
            hits: 4686083,
            first_seen: '',
            last_seen: '',
            policy_id: '',
            src_key: '',
          },
        ],
        pendingChanges: 0,
        coverage: null,
        onOpenPolicy: vi.fn(),
        onOpenAnomaly: vi.fn(),
        onOpenObservation: vi.fn(),
        canWrite: write,
        onResolve: vi.fn(),
      }}
    />,
  )
}
beforeEach(() => {
  vi.stubGlobal('fetch', fetcher)
  localStorage.clear()
  state.capped = state.eventsFailed = state.fail = state.empty = state.clean = false
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})
describe('현황 한 페이지', () => {
  it('처음 구성·빈 상태·하위 탭 줄이 같은 수집 설정 동작을 사용하고 권한 없이는 숨긴다', () => {
    state.clean = state.empty = true
    mount(true)
    renderWithProviders(<MonitoringShortcuts collection={collection} />)
    const buttons = screen.getAllByRole('button', { name: 'Collection settings' })
    expect(buttons).toHaveLength(3)
    for (const button of buttons) fireEvent.click(button)
    expect(collection).toHaveBeenCalledTimes(3)
    cleanup()
    mount(true, true, undefined, false, false)
    renderWithProviders(<MonitoringShortcuts />)
    expect(screen.queryByRole('button', { name: 'Collection settings' })).toBeNull()
  })
  it('정책 조회 실패 후 수치를 대신 표시하지 않고 다시 읽는다', () => {
    const retry = vi.fn()
    renderWithProviders(
      <OverviewLoading controls={{ header: null, open: vi.fn(), odd: false, firewall: false }} failed retry={retry} />,
    )
    fireEvent.click(within(screen.getByRole('alert')).getByRole('button'))
    expect(retry).toHaveBeenCalledOnce()
    expect(screen.queryByTestId('board-summary')).toBeNull()
  })
  it('요약 여섯 칸, 보기 기억, 경보에 따라 달라지는 대응 대상을 확인한다', () => {
    const first = mount()
    expect(within(screen.getByTestId('board-summary')).getAllByRole('button')).toHaveLength(6)
    fireEvent.click(screen.getByTestId('finding-db'))
    expect(screen.getByTestId('finding-db')).toHaveAttribute('aria-pressed', 'true')
    // MOAVI: 카드를 누르면 요약(어느 통신 · 판단 이유 · 정상으로 표시)이 펼쳐짐
    expect(screen.getByTestId('anomaly-summary-db')).toHaveTextContent('Mark as normal')
    expect(screen.getByTestId('finding-db')).toHaveAttribute('aria-expanded', 'true')
    expect(document.querySelector('.responses')).toHaveTextContent('db-01')
    fireEvent.click(screen.getByRole('button', { name: 'VMs' }))
    expect(localStorage.getItem('moavi.network.view')).toBe('vm')
    first.unmount()
    mount()
    expect(screen.getByRole('button', { name: 'VMs' })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(screen.getByRole('button', { name: 'Volume' }))
    expect(localStorage.getItem('moavi.network.view')).toBe('volume')
  })
  it('2,000건 상한은 실시간 표에만 적용하고 순위·분포·카드는 보류 관찰 횟수를 쓴다', () => {
    state.capped = true
    mount()
    for (const id of ['sum-blocked', 'rank-pairs']) expect(screen.getByTestId('board-' + id)).toHaveTextContent('4,686,083')
    expect(screen.getByTestId('board-sum-blocked')).not.toHaveTextContent('Query limit reached')
    for (const id of ['dist', 'zones', 'live', 'tabs']) expect(screen.queryByTestId('board-' + id)).toBeNull()
    expect(screen.getByText('View all traffic records')).toBeInTheDocument()
    cleanup()
    mount(false, true, undefined, true)
    expect(screen.getByTestId('board-dist')).toHaveTextContent('4,686,083')
    expect(screen.getAllByTestId('board-event')).toHaveLength(30)
    expect(screen.getAllByTestId('board-event')[0].querySelector('.num')).toHaveTextContent('1')
    expect(screen.getByTestId('board-live')).not.toHaveTextContent('4,686,083')
  })
  it('보류 관찰 조회 자체가 한도에 도달한 경우에만 집계 범위를 알린다', () => {
    mount(false, true, 200)
    expect(screen.getByTestId('board-sum-blocked')).toHaveTextContent('Query limit reached')
    expect(screen.getByText(/pending observation query/)).toHaveTextContent('200')
    expect(screen.getByTestId('board-sum-blocked')).toHaveTextContent('4,686,083')
  })
  it('이벤트 조회가 실패해도 누적 자료를 표시한다', () => {
    state.eventsFailed = true
    mount()
    expect(screen.getByTestId('board-sum-blocked')).toHaveTextContent('4,686,083')
    expect(screen.queryByTestId('board-live')).toBeNull()
  })
  it('처음 구성은 나중에 닫고 다시 시작할 수 있다', () => {
    mount(true)
    expect(screen.getByText('Firewall preflight')).toBeInTheDocument()
    fireEvent.click(screen.getByText('Later'))
    expect(screen.queryByText('Firewall preflight')).toBeNull()
    expect(localStorage.getItem('moavi.network.guide.c')).toBe('yes')
    fireEvent.click(screen.getByText(/Setup \d\/6/))
    expect(screen.getByText('Firewall preflight')).toBeInTheDocument()
  })
  it('마지막 확인에서만 허용 흐름을 저장한다', async () => {
    mount()
    fireEvent.click(screen.getByText('Create rule'))
    const next = () => fireEvent.click(screen.getByTestId('rule-next'))
    next()
    next()
    expect(screen.getByTestId('rule-next')).toBeDisabled()
    const service = within(screen.getByRole('dialog')).getAllByRole('combobox')[0]
    fireEvent.change(service, { target: { value: '443' } })
    fireEvent.click(await screen.findByRole('option', { name: /443/ }))
    next()
    expect(document.querySelector('.dialog .choices button')).toHaveAttribute('aria-pressed', 'true')
    next()
    const writes = () => fetcher.mock.calls.filter(([, init]) => init?.method === 'POST')
    expect(writes()).toHaveLength(0)
    next()
    await waitFor(() => expect(reload).toHaveBeenCalled())
    expect(writes()).toHaveLength(1)
    expect(writes()[0][0]).toMatch(/\/flows$/)
    expect(writes()[0][1].body).toContain('443')
  })
  it.each([
    ['rank-pairs', 'web'],
    ['live', 'web-01'],
  ])('표 %s 의 출발·목적·서비스를 미리 채운다', (id, name) => {
    mount(false, true, undefined, id === 'live')
    fireEvent.click(within(screen.getByTestId('board-' + id)).getByRole('button', { name: 'Allow rule' }))
    const summary = document.querySelector('.dialog .summaryline')
    expect(summary).toHaveTextContent(name)
    expect(summary).toHaveTextContent('443')
    expect(screen.getByTestId('rule-next')).toBeEnabled()
  })
  it('정상 수신 중 0건이면 이상 없음, 읽기 권한에서는 규칙 편집 불가', () => {
    state.clean = true
    mount(false, false)
    expect(screen.getByText('No anomalies')).toBeInTheDocument()
    expect(screen.getByText('Create rule').closest('button')).toBeDisabled()
  })
  it.each([false, true])('수집 전과 조회 오류를 정상으로 표시하지 않는다 (%s)', (fail) => {
    state.fail = fail
    state.empty = state.clean = true
    mount()
    expect(screen.queryByText('No anomalies')).toBeNull()
    expect(screen.getByTestId('board-sum-anomaly')).toHaveTextContent('—')
    if (fail) expect(screen.getByTestId('board-sum-blocked')).toHaveTextContent('—')
  })
})
