import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@/__tests__/setup/renderWithProviders'
import { parseNetworkLink, TAB } from '@/app/(dashboard)/automation/network/networkLink'
import { installFreshMocks } from '@/app/(dashboard)/automation/network/components/microseg/policyTestKit'
import { fetchMock, mock, reply } from '@/app/(dashboard)/automation/network/components/microseg/microsegTestKit'
import { setup, wouldBlock } from '@/app/(dashboard)/automation/network/components/microseg/zoneMapTestKit'

// 실제 앱에서는 요청 설정에 있는 서버 시간대가 Provider로 전달된다.
vi.mock('next-intl', async importOriginal => {
  const intl = await importOriginal<typeof import('next-intl')>()
  return {
    ...intl,
    NextIntlClientProvider: (props: React.ComponentProps<typeof intl.NextIntlClientProvider>) =>
      <intl.NextIntlClientProvider {...props} timeZone='America/New_York' />,
  }
})

installFreshMocks()

beforeEach(() => {
  localStorage.setItem('microseg.map.view', 'pulse')
  mock.routes['GET /traffic*'] = () => reply(200, { buckets: [] })
  mock.routes['GET /events*'] = () => reply(200, { events: [] })
})

afterEach(() => {
  window.history.replaceState(null, '', '/')
  Reflect.deleteProperty(document.documentElement, 'requestFullscreen')
  Reflect.deleteProperty(document, 'fullscreenElement')
})

it('opens the bookmark over a saved alternative view, keeps the connection and returns with Escape', async () => {
  window.history.replaceState(null, '', '/automation/network?connection=c1&view=noc#map')
  expect(parseNetworkLink(new URLSearchParams(location.search))).toEqual({ tab: TAB.microseg, sub: 'overview', connection: 'c1', vm: null })
  localStorage.setItem('microseg.map.view', 'blast')
  const request = vi.fn()
  document.documentElement.requestFullscreen = request
  setup({ zones: [] })
  const dialog = await screen.findByTestId('pulse-noc')
  expect(request).not.toHaveBeenCalled()
  await waitFor(() => expect(within(dialog).getAllByText('No records to display.')).toHaveLength(3))
  expect(dialog).toHaveTextContent('Unavailable')
  expect(fetchMock.mock.calls.some(([url]) => url.includes('/sflow'))).toBe(false)
  fireEvent.keyDown(dialog, { key: 'Escape' })
  expect(screen.queryByTestId('pulse-noc')).toBeNull()
  expect(location.search + location.hash).toBe('?connection=c1#map')
  expect(localStorage.getItem('microseg.map.view')).toBe('blast')
  expect(screen.getByRole('button', { name: 'Full screen (F)' })).toBeVisible()
  expect(screen.getByRole('button', { name: 'Create a zone' })).toBeVisible()
})

it('shows only read-only details, the ten newest blocked events and actual blocked history', async () => {
  window.history.replaceState(null, '', '?view=noc')
  const from = '2026-12-30T01:00:00Z'
  const events = Array.from({ length: 12 }, (_, seq) => ({
    seq, ts: new Date(Date.parse(from) + seq * 1000).toISOString(), verdict: seq === 11 ? 'would_block' : 'blocked',
    src_zone: 'db', zone: 'web', direction: 'out', src_ip: '10.1.2.3', dst_ip: '10.2.3.4', proto: 'tcp', dport: 8000 + seq,
  }))
  mock.routes['GET /events*'] = () => reply(200, { events })
  mock.routes['GET /traffic*'] = () => reply(200, { from, to: '2026-12-30T02:00:00Z', step: 300,
    buckets: [{ ...events[0], at: from, hits: 47 }, { ...events[11], at: from, hits: 100 }] })
  setup({ suggestions: [wouldBlock('s', { kind: 'blocked', hits: 980, dport: '22', first_seen: from, last_seen: '2026-12-30T03:00:00Z' })] })
  const dialog = await screen.findByTestId('pulse-noc')
  const monitor = within(dialog)
  await monitor.findByText('47 hits')
  const rows = await monitor.findAllByRole('button', { name: /TCP 80/ })
  expect(rows).toHaveLength(10)
  expect(monitor.getByText('20:00 · 47')).toBeVisible()
  expect(rows[0]).toHaveTextContent(/20:00:10.*web → db.*TCP 8010/)
  expect(rows[9]).toHaveTextContent('TCP 8001')
  fireEvent.click(rows[0])
  expect(dialog).toHaveTextContent(/Dec 29, 2026.*20:00:10/)
  expect(dialog).toHaveTextContent('10.1.2.3 → 10.2.3.4')
  fireEvent.click(monitor.getByTestId('pulse-link-0'))
  expect(dialog).toHaveTextContent('Level 3 · 490 observations/hour · Total observations 980')
  expect(dialog).toHaveTextContent('SSH 22')
  fireEvent.click(monitor.getByTestId('pulse-zone-box-zw'))
  expect(dialog).toHaveTextContent('Read only')
  expect(monitor.queryByRole('button', { name: /^(Allow|Ignore|Apply|Decide|Edit|Delete|Emergency stop)/i })).toBeNull()
  expect(screen.queryByTestId('zone-panel-controls')).toBeNull()
  expect(fetchMock.mock.calls.every(([, init]) => !init?.method || init.method === 'GET')).toBe(true)
})

it('ignores F in a search field, requests browser full screen on F and handles browser exit', async () => {
  const request = vi.fn(async () => {
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, value: document.documentElement })
    document.dispatchEvent(new Event('fullscreenchange'))
  })
  document.documentElement.requestFullscreen = request
  setup({ suggestions: [wouldBlock('s')] })
  fireEvent.keyDown(await screen.findByRole('searchbox'), { key: 'f' })
  expect(request).not.toHaveBeenCalled()
  fireEvent.keyDown(window, { key: 'f' })
  expect(request).toHaveBeenCalledOnce()
  expect(await screen.findByTestId('pulse-noc')).toBeVisible()
  Reflect.deleteProperty(document, 'fullscreenElement')
  fireEvent(document, new Event('fullscreenchange'))
  expect(screen.queryByTestId('pulse-noc')).toBeNull()
  expect(screen.getByTestId('flow-pulse')).toBeVisible()
})

it('keeps a windowed monitor usable on full screen refusal and distinguishes read errors from empty records', async () => {
  document.documentElement.requestFullscreen = vi.fn().mockRejectedValue(new Error('denied'))
  mock.routes['GET /events*'] = mock.routes['GET /traffic*'] = () => reply(500, { code: 'ORCHESTRATOR_ERROR' })
  setup({ suggestions: 'error' })
  fireEvent.click(await screen.findByRole('button', { name: 'Full screen (F)' }))
  const dialog = await screen.findByTestId('pulse-noc')
  await waitFor(() => expect(dialog).toHaveTextContent('Browser full screen unavailable'))
  await waitFor(() => expect(within(dialog).getAllByText('Could not load records.')).toHaveLength(3))
  expect(dialog).toHaveTextContent('Some reads failed')
  fireEvent.click(within(dialog).getByRole('button', { name: 'Close monitor (Esc)' }))
  expect(screen.queryByTestId('pulse-noc')).toBeNull()
})

it.each([
  { values: [541, 658, 664, 666, 649, 651, 657, 667, 644, 659, 660, 628], total: '7,744', ticks: ['500', '600', '700'] },
  { values: Array(12).fill(1000), total: '12,000', ticks: ['999', '1,000', '1,001'] },
  { values: Array(12).fill(0), total: '0', ticks: ['0', '1'] },
])('shows the full count and scales the axis to the observed range for $total hits', async ({ values, total, ticks }) => {
  window.history.replaceState(null, '', '?view=noc')
  const from = '2026-12-30T01:00:00Z'
  mock.routes['GET /traffic*'] = () => reply(200, { from, to: '2026-12-30T02:00:00Z', step: 300,
    buckets: values.map((hits, i) => ({
      at: new Date(Date.parse(from) + i * 300000).toISOString(), hits, verdict: 'blocked', src_zone: 'db', zone: 'web',
    })) })
  setup()
  const monitor = within(await screen.findByTestId('pulse-noc'))
  const axis = await monitor.findByTestId('noc-axis')
  expect(Array.from(axis.children, el => el.textContent)).toEqual(ticks)
  const count = monitor.getByText('Blocked flows').parentElement!.querySelector('b')!
  expect(count.textContent).toBe(total)
  expect(count).not.toHaveClass('cut')
  const points = axis.parentElement!.querySelectorAll('circle')
  expect(points).toHaveLength(values.length)
  const heights = Array.from(points, point => Number(point.getAttribute('cy')))
  expect(heights.every(Number.isFinite)).toBe(true)
  const span = Math.max(...heights) - Math.min(...heights)
  const chartHeight = Number(axis.parentElement!.querySelector('svg')!.getAttribute('viewBox')!.split(' ')[3])
  if (Math.max(...values) !== Math.min(...values)) expect(span).toBeGreaterThan(chartHeight / 2)
  else expect(span).toBe(0)
})
