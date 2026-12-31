import type { ReactNode } from 'react'

import { ThemeProvider, createTheme } from '@mui/material/styles'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, fireEvent, screen, within } from '@testing-library/react'

import { NextIntlClientProvider } from 'next-intl'
import ko from '@/messages/ko.json'
import type { GreenDisplay, StoragePool } from './types'
import ResourcesPage from './page'

const h = vi.hoisted(() => ({
  url: vi.fn(),
  tab: '',
  data: {} as Record<string, unknown>,
}))

vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams({ tab: h.tab }),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
}))
vi.mock('@/contexts/PageTitleContext', () => ({ usePageTitle: () => ({ setPageInfo: vi.fn() }) }))
vi.mock('@/components/guards/EnterpriseGuard', () => ({ default: ({ children }: { children: ReactNode }) => children }))
vi.mock('@/components/guards/ProviderTenantGuard', () => ({ default: ({ children }: { children: ReactNode }) => children }))
vi.mock('@/components/skeletons', () => ({ PageSkeleton: () => null }))
vi.mock('@/hooks/useSWRFetch', () => ({
  useSWRFetch: (key: string | null) => {
    if (key) h.url(key)
    return key?.startsWith('/api/v1/resources/overview') ? { data: { data: h.data } } : { isLoading: Boolean(key) }
  },
}))
vi.mock('./components/VmDetailDrawer', () => ({
  default: ({ vm }: { vm: { id: string } | null }) => <span>{vm?.id}</span>,
}))
vi.mock('./components/savings/ScoreDrawer', () => ({ default: () => null }))
vi.mock('../inventory/helpers', () => ({ formatBps: String }))

const pool = (index: number): StoragePool => ({
  key: 'id-' + index, name: 'volume-' + index, connectionId: 'c1', connectionName: 'scope',
  type: 'rbd', shared: true, node: null, used: 1, total: 2, pct: index === 23 ? 99 : 50,
  growthPctPerDay: null, daysToThreshold: null,
})

function renderOverview(mode: 'light' | 'dark' = 'light') {
  return render(
    <NextIntlClientProvider locale="ko" messages={ko}>
      <ThemeProvider theme={createTheme({ palette: { mode } })}><ResourcesPage /></ThemeProvider>
    </NextIntlClientProvider>,
  )
}

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn()
  h.url.mockClear()
  h.tab = ''
  h.data = {
    kpis: {
      cpu: { used: 12, allocated: 20, total: 24, trend: 0 }, ram: { used: 12, allocated: 20, total: 24, trend: 0 },
      storage: { used: 24, total: 48, trend: 0 }, vms: { total: 3, running: 2, stopped: 1 }, efficiency: 55,
    },
    trends: [{ t: '11/06', d: '2026-11-06', cpu: 12, ram: 12, storage: 50 }],
    stoppedAllocation: { count: 1, vcpu: 1, ramBytes: 1024 ** 3, diskBytes: 0 },
    largestStopped: [{ id: 'c1:qemu:n:15', name: 'paused', node: 'n', connName: 'scope', vcpu: 1, ramBytes: 1024 ** 3 }],
    overprovisioning: {
      ram: { allocated: 54, used: 33, physical: 64, ratio: 0.84 },
      cpu: { allocated: 22, used: 16, physical: 24, ratio: 0.92 },
      recoverable: { ramGB: 13, cpu: 3, vms: 2 }, perNode: [], topOverprovisioned: [],
    },
    greenConfigured: true,
    green: {
      power: { current: 321, monthly: 231, yearly: 2812 },
      cost: { currency: 'KRW', monthly: 12345, yearly: 150000, pricePerKwh: 53 },
      efficiency: { score: 87, pue: 1.3, vmPerKw: 6.2 },
      co2: { daily: 4, yearly: 1460, factor: 0.5, equivalentKmCar: 7300, equivalentTrees: 58.4 },
    },
  }
})

afterEach(cleanup)

describe('Resource overview', () => {
  it.each(['light', 'dark'] as const)('uses the response for all six cells and opens the stopped guest in %s mode', mode => {
    h.data.clusters = [{
      id: 'c1', name: 'scope', nodesOnline: 1, nodesTotal: 1, cpu: { usedPct: 12 }, ram: { usedPct: 12 },
      storage: { pct: 50, used: 24, total: 48 }, guests: { running: 2, stopped: 1, templates: 0 }, nPlusOne: { applicable: false }, imbalance: { ram: 0 }, trends: [],
    }]
    renderOverview(mode)
    const strip = within(document.getElementById('cockpit-savings')!)
    expect(strip.getAllByRole('button')).toHaveLength(6)
    expect(strip.getByRole('button', { name: /회수할 메모리/ })).toHaveTextContent('13')
    expect(strip.getByRole('button', { name: /회수할 vCPU/ })).toHaveTextContent('3')
    expect(strip.getByRole('button', { name: /인프라 상태/ })).toHaveTextContent('2 / 3')
    expect(strip.getByRole('button', { name: /그린 점수/ })).toHaveTextContent('87')
    expect(strip.getByRole('button', { name: /월 전기 요금/ })).toHaveTextContent('12,345')
    fireEvent.click(strip.getByRole('button', { name: /꺼진 VM 메모리/ }))
    fireEvent.click(screen.getByRole('button', { name: /paused/ }))
    expect(screen.getByText('c1:qemu:n:15')).toBeInTheDocument()
  })

  it('respects independent Green IT options in both places', () => {
    h.data.greenDisplay = { showScore: false, showCost: false, showCo2: false, showEquivalences: true } satisfies GreenDisplay
    renderOverview()
    expect(screen.queryByText(/전기 요금|그린 점수|CO₂|12,345/)).toBeNull()
    expect(screen.getByText(/7,300 km/)).toBeInTheDocument()
    expect(screen.getByText('PUE 1.3')).toBeInTheDocument()
  })

  it('offers configuration and empty states with no measurements', () => {
    h.data = { greenConfigured: false }
    renderOverview()
    expect(screen.getByRole('button', { name: '그린 IT 설정' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'AI 권장 보기' })).toBeDisabled()
    expect(screen.getByText('보고서 만들기')).toHaveAttribute('aria-disabled', 'true')
    expect(screen.getAllByText('표시할 데이터가 없습니다.').length).toBeGreaterThan(1)
  })

  it('targets the actual pool row even on the first click past page one', () => {
    h.data.storagePools = Array.from({ length: 24 }, (_, index) => pool(index))
    renderOverview()
    const action = screen.getByRole('button', { name: '스토리지 풀' })
    fireEvent.click(action)
    const row = screen.getByText('volume-23').closest('tr')
    expect(row).toHaveAttribute('data-focused', 'true')
    expect(vi.mocked(Element.prototype.scrollIntoView).mock.contexts.at(-1)).toBe(row)
    expect(row).toHaveStyle({ animation: 'cockpitFocus 2.4s ease-out' })
    fireEvent.click(action)
    expect(screen.getByText('volume-23').closest('tr')).not.toBe(row)
  })

  it.each([['efficiency', 'efficiency'], ['sustainability', 'green'], ['capacity', 'savings'], ['simulation', 'simulator']])(
    'scrolls the old %s link to its card without an AI request', (tab, section) => {
      h.tab = tab
      renderOverview()
      const card = document.getElementById('cockpit-' + section)
      expect(card).toBeInTheDocument()
      expect(vi.mocked(Element.prototype.scrollIntoView).mock.contexts.at(-1)).toBe(card)
      expect(h.url.mock.calls.every(([url]) => url.includes('/overview'))).toBe(true)
    },
  )

  it('never enables AI keys before the explicit request, and disables them on collapse', () => {
    h.tab = 'ai'
    renderOverview()
    const aiKeys = () => h.url.mock.calls.map(([url]) => url).filter(url => !url.includes('/overview'))
    expect(aiKeys()).toEqual([])
    expect(screen.getByText('AI 권장 사항')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'AI 권장 보기' }))
    expect(new Set(aiKeys())).toEqual(new Set(['/api/v1/resources/forecast-insights#ko', '/api/v1/resources/optimization-plan#ko']))
    h.url.mockClear()
    fireEvent.click(screen.getByText('지금 할 일'))
    expect(aiKeys()).toEqual([])
    expect(screen.getByRole('button', { name: 'AI 권장 보기' })).toHaveAttribute('aria-expanded', 'false')
  })
})
