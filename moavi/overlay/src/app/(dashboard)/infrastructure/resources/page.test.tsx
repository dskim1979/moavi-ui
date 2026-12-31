import type { ReactNode } from 'react'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { ThemeProvider, createTheme } from '@mui/material/styles'

import enMessages from '@/messages/en.json'

import type { ActionItem } from './algorithms/capacityPlanning'

const h = vi.hoisted(() => ({
  replace: vi.fn(),
  tab: null as string | null,
  loadData: vi.fn(),
  resourceArgs: [] as unknown[][],
  aiArgs: [] as unknown[][],
  regenerate: vi.fn(),
  data: {} as Record<string, unknown>,
}))

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: h.replace, push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(h.tab ? `tab=${h.tab}` : ''),
}))
vi.mock('@/contexts/PageTitleContext', () => ({ usePageTitle: () => ({ setPageInfo: vi.fn() }) }))
vi.mock('@/components/guards/EnterpriseGuard', () => ({ default: ({ children }: { children: ReactNode }) => children }))
vi.mock('@/components/guards/ProviderTenantGuard', () => ({ default: ({ children }: { children: ReactNode }) => children }))
vi.mock('@/components/skeletons', () => ({ PageSkeleton: () => <div data-testid="skeleton" /> }))
vi.mock('./hooks/useResourceData', () => ({
  useResourceData: (...args: unknown[]) => {
    h.resourceArgs.push(args)

    return { ...h.data, loadData: h.loadData }
  },
}))
vi.mock('./hooks/useHistoryWindow', () => ({ useHistoryWindow: () => [90, vi.fn()] }))
vi.mock('./hooks/usePlanningAssumptions', () => ({ usePlanningAssumptions: () => [{ vmVcpu: 2, vmRamGb: 4 }, vi.fn()] }))
vi.mock('./hooks/useAiReading', () => ({
  useAiReading: (...args: unknown[]) => {
    h.aiArgs.push(args)

    return { reading: null, loading: false, failed: false, regenerate: h.regenerate }
  },
}))

// Children are stubbed: this test checks how the page wires them, each has its own test.
const { stub } = vi.hoisted(() => ({
  stub: (name: string) => ({
    default: (props: Record<string, unknown>) => (
      <div data-testid={name} data-props={JSON.stringify(props, (_k, v: unknown) => (typeof v === 'function' ? 'fn' : v))} />
    ),
  }),
}))

vi.mock('./components/PredictiveAlertsCard', () => stub('forecast-dials'))
vi.mock('./components/ProjectionChart', () => ({
  default: ({ children }: { children: ReactNode }) => <div data-testid="chart">{children}</div>,
}))
vi.mock('./components/GreenMetricsCard', () => stub('green'))
vi.mock('./components/NetworkIoCard', () => stub('network'))
vi.mock('./components/savings/SavingsStrip', () => stub('savings'))
vi.mock('./components/savings/RightsizingTable', () => ({
  default: ({ onOpenVm }: { onOpenVm: (vm: { name: string }) => void }) => <button onClick={() => onOpenVm({ name: 'db-01' })}>open db-01</button>,
}))
vi.mock('./components/savings/AllocationCard', () => stub('allocation'))
vi.mock('./components/savings/ScoreDrawer', () => stub('score'))
vi.mock('./components/cockpit/ClusterCapacityTable', () => stub('clusters'))
vi.mock('./components/cockpit/NodeHeatmap', () => stub('nodes'))
vi.mock('./components/cockpit/StoragePoolsTable', () => stub('pools'))
vi.mock('./components/cockpit/CapacitySimulator', () => ({
  default: (props: Record<string, unknown>) => <div id="cockpit-simulator" data-testid="simulator" data-props={JSON.stringify(props)} />,
}))
vi.mock('./components/VmDetailDrawer', () => ({
  default: ({ vm }: { vm: { name: string } | null }) => <div data-testid="drawer">{vm?.name ?? ''}</div>,
}))
vi.mock('./components/ClusterSelector', () => ({
  default: ({ onChange }: { onChange: (id: string) => void }) => <button onClick={() => onChange('prod')}>pick prod</button>,
}))
vi.mock('./components/cockpit/ActionList', () => ({
  default: ({ onOpen, children, onToggleAi }: { onOpen: (item: ActionItem) => void; children: ReactNode; onToggleAi: () => void }) => (
    <>
      <button onClick={onToggleAi}>AI recommendations</button>
      {children}
      <button onClick={() => onOpen({ id: 'a', severity: 'critical', kind: 'nPlusOne', params: {}, tab: 'simulation', target: { section: 'simulator', key: 'prod' } })}>open simulator</button>
      <button onClick={() => onOpen({ id: 'b', severity: 'warning', kind: 'poolRunway', params: {}, tab: 'capacity', target: { section: 'pools', key: 'prod::ceph' } })}>open pool</button>
    </>
  ),
}))
vi.mock('./components/cockpit/TopConsumersCard', () => ({
  default: ({ onOpenVm }: { onOpenVm: (vm: { name: string }) => void }) => <button onClick={() => onOpenVm({ name: 'web-01' })}>open web-01</button>,
}))
vi.mock('./components/cockpit/ForecastInsightsCard', () => ({
  default: ({ onRegenerate }: { onRegenerate: () => void }) => <button onClick={onRegenerate}>regenerate forecast</button>,
}))
vi.mock('./components/cockpit/OptimizationPlanCard', () => ({
  default: ({ onRegenerate }: { onRegenerate: () => void }) => <button onClick={onRegenerate}>regenerate plan</button>,
}))

import ResourcesPage from './page'

const thresholds = { cpu: { warning: 80, critical: 90 }, ram: { warning: 80, critical: 90 }, storage: { warning: 80, critical: 90 } }
const trends = Array.from({ length: 20 }, (_, i) => {
  const d = new Date(Date.UTC(2026, 9, 1 + i)).toISOString().slice(0, 10)

  return { t: d, d, cpu: 10, ram: 50, storage: 40 }
})

const loaded = {
  loading: false,
  error: null,
  kpis: {
    cpu: { used: 10, allocated: 10, total: 10, trend: 0 },
    ram: { used: 50, allocated: 10, total: 10, trend: 0 },
    storage: { used: 40, total: 100, trend: 0 },
    vms: { total: 2, running: 2, stopped: 0 },
    efficiency: 50,
  },
  trends,
  trendsPeriod: null,
  historyAvailableDays: 20,
  topCpuVms: [],
  topRamVms: [],
  green: null,
  greenConfigured: false,
  overprovisioning: null,
  networkMetrics: { totalIn: 1 },
  connections: [{ id: 'prod', name: 'PVE-PROD' }],
  thresholds,
  storagePools: [],
  healthScoreHistory: [],
  clusters: [],
  nodes: [],
  stoppedAllocation: { count: 0, vcpu: 0, ramBytes: 0, diskBytes: 0 },
}

function renderPage() {
  return render(
    <NextIntlClientProvider locale="en" messages={enMessages}>
      <ThemeProvider theme={createTheme()}>
        <ResourcesPage />
      </ThemeProvider>
    </NextIntlClientProvider>,
  )
}

const props = (testId: string) => JSON.parse(screen.getByTestId(testId).getAttribute('data-props') ?? '{}')
const lastAi = (path: string) => h.aiArgs.filter(a => a[0] === path).at(-1)

beforeEach(() => {
  h.replace.mockReset()
  h.loadData.mockReset()
  h.regenerate.mockReset()
  h.resourceArgs = []
  h.aiArgs = []
  h.tab = null
  h.data = { ...loaded }
  Element.prototype.scrollIntoView = vi.fn()
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('ResourcesPage', () => {
  it('shows the overview in order without calling the model', () => {
    renderPage()

    expect(screen.queryByRole('tab')).toBeNull()
    const order = ['savings', 'chart', 'forecast-dials', 'green', 'allocation', 'network'].map(id => screen.getByTestId(id))
    for (let i = 1; i < order.length; i++) {
      expect(order[i - 1].compareDocumentPosition(order[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    }
    expect(props('forecast-dials').alerts).toHaveLength(3)
    expect(props('savings').toHandle).toBe(0)
    expect(lastAi('/api/v1/resources/forecast-insights')).toEqual(['/api/v1/resources/forecast-insights', undefined, false])
    expect(lastAi('/api/v1/resources/optimization-plan')).toEqual(['/api/v1/resources/optimization-plan', undefined, false])
  })

  it('opens a VM to resize in the VM drawer', () => {
    renderPage()

    fireEvent.click(screen.getByText('open db-01'))
    expect(screen.getByTestId('drawer')).toHaveTextContent('db-01')
  })

  it('opens detail tables independently', () => {
    renderPage()

    expect(screen.getByText('open pool')).toBeInTheDocument()
    expect(screen.queryByTestId('clusters')).toBeNull()

    fireEvent.click(screen.getByText('Capacity per cluster'))
    fireEvent.click(screen.getByText('Node map'))
    expect(screen.getByTestId('nodes')).toBeInTheDocument()
    expect(screen.getByTestId('clusters')).toBeInTheDocument()
    expect(screen.queryByTestId('pools')).toBeNull()
  })

  it('scopes the data, the AI readings and the PDF to the picked cluster', () => {
    renderPage()
    expect(screen.getByRole('link', { name: 'Export PDF' })).toHaveAttribute('href', '/api/v1/resources/report')

    fireEvent.click(screen.getByText('pick prod'))

    expect(h.resourceArgs.at(-1)).toEqual(['prod', 90])
    expect(lastAi('/api/v1/resources/forecast-insights')?.[1]).toBe('prod')
    expect(screen.getByRole('link', { name: 'Export PDF' })).toHaveAttribute('href', '/api/v1/resources/report?connectionId=prod')
  })

  it('reloads on refresh and toggles the simulator without leaving the page', () => {
    renderPage()
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
    expect(h.loadData).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: 'Simulation' }))
    expect(screen.getByTestId('simulator')).toBeInTheDocument()
    expect(h.replace).toHaveBeenCalledWith('/?tab=simulation', { scroll: false })
    fireEvent.click(screen.getByRole('button', { name: 'Close simulation' }))
    expect(screen.queryByTestId('simulator')).toBeNull()
    expect(h.aiArgs.every(args => args[2] === false)).toBe(true)
  })

  it.each([null, 'ai'])('requests both readings only on a click, including a link to %s', tab => {
    h.tab = tab
    renderPage()
    expect(h.aiArgs.every(args => args[2] === false)).toBe(true)
    if (tab === 'ai') expect(screen.getByText(/Select Show AI/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'AI recommendations' }))
    if (!tab) expect(h.replace).toHaveBeenCalledWith('/?tab=ai', { scroll: false })
    expect(lastAi('/api/v1/resources/optimization-plan')?.[2]).toBe(true)
    expect(lastAi('/api/v1/resources/forecast-insights')?.[2]).toBe(true)
    fireEvent.click(screen.getByText('regenerate plan'))
    fireEvent.click(screen.getByText('regenerate forecast'))
    expect(h.regenerate).toHaveBeenCalledTimes(2)
    fireEvent.click(screen.getByText('pick prod'))
    expect(lastAi('/api/v1/resources/optimization-plan')).toEqual(['/api/v1/resources/optimization-plan', 'prod', false])
    expect(lastAi('/api/v1/resources/forecast-insights')?.[2]).toBe(false)
    expect(screen.queryByText('regenerate plan')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'AI recommendations' }))
    expect(lastAi('/api/v1/resources/forecast-insights')?.[2]).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'AI recommendations' }))
    expect(lastAi('/api/v1/resources/forecast-insights')?.[2]).toBe(false)
  })

  it('opens a guest of the efficiency tab in the VM drawer', () => {
    h.tab = 'efficiency'
    renderPage()

    expect(screen.getByTestId('network')).toBeInTheDocument()
    fireEvent.click(screen.getByText('open web-01'))
    expect(screen.getByTestId('drawer')).toHaveTextContent('web-01')
  })

  it('shows the sustainability and simulation tabs', () => {
    h.tab = 'sustainability'
    const { unmount } = renderPage()
    expect(screen.getByTestId('green')).toBeInTheDocument()
    unmount()

    h.tab = 'simulation'
    renderPage()
    expect(props('simulator').initialClusterId).toBeUndefined()
    expect(props('simulator').assumptions).toEqual({ vmVcpu: 2, vmRamGb: 4 })
  })

  it('sends a "To handle" item to its card, scrolls to it and presets the simulator on its cluster', () => {
    vi.useFakeTimers()
    renderPage()

    fireEvent.click(screen.getByText('open simulator'))
    act(() => { vi.advanceTimersByTime(100) })

    expect(h.replace).toHaveBeenCalledWith('/?tab=simulation', { scroll: false })
    expect(props('simulator')).toMatchObject({ initialClusterId: 'prod', initialScenario: { loseLargestNode: true } })
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled()
  })

  it('highlights the row of a pool item', () => {
    renderPage()

    fireEvent.click(screen.getByText('open pool'))

    expect(props('pools').focus).toMatchObject({ key: 'prod::ceph' })
    const nonce = props('pools').focus.nonce
    fireEvent.click(screen.getByText('open pool'))
    expect(props('pools').focus.nonce).toBeGreaterThan(nonce)
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled()
    expect(screen.queryByTestId('clusters')).toBeNull()
  })

  it('shows a skeleton on the first load and the load error', () => {
    h.data = { ...loaded, loading: true, kpis: null }
    const { unmount } = renderPage()
    expect(screen.getByTestId('skeleton')).toBeInTheDocument()
    unmount()

    h.data = { ...loaded, error: 'Proxmox unreachable' }
    renderPage()
    expect(screen.getByText('Proxmox unreachable')).toBeInTheDocument()
  })
})
