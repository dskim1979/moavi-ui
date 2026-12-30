// MOAVI 현황 관제판 — 칸들이 그려지고, 감시 줄에서 허용 · 무시, 누르면 그 화면으로
import { createTheme, ThemeProvider } from '@mui/material/styles'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, waitFor, within } from '@testing-library/react'

import ko from '@/messages/ko.json'
import { renderWithProviders, screen } from '@/__tests__/setup/renderWithProviders'
import type { MicrosegSuggestion, MicrosegZone } from '@/lib/microseg/types'

import MoaviNetBoard from './MoaviNetBoard'
import { NetworkView, STATS } from './NetworkShell'

vi.mock('./traffic/MoaviAnomalyTab', () => ({
  useAnomalies: (connection?: string) => connection?.startsWith('empty-') ? {
    data: { anomalies: [], pairsNow: [], talkersNow: connection === 'empty-records' ? [] : [{ vmid: 101 }] },
    loading: false, error: null, rules: { kinds: { scan: true } }, thresholds: { scanTargets: 17, scanPorts: 32 },
  } : ({ data: { anomalies: [{ id: 'x', kind: 'scan', level: 'danger', who: '203.0.113.7', target: 'web', pairKeys: ['10.0.0.1|10.0.2.11|TCP|22'] }] }, loading: false, error: null }),
}))

afterEach(cleanup)

const zone = (id: string): MicrosegZone => ({ id, name: id, color: '#38bdf8', state: 'enforce', egress_state: 'off', isolate_members: false } as unknown as MicrosegZone)
const seen = (id: string, dport: string, hits: number): MicrosegSuggestion => ({
  id, policy_id: 'p', connection_id: 'c', kind: 'blocked', src_key: '10.0.0.1', src_ip: '10.0.0.1', src_zone_id: 'web', dst_ip: '10.0.2.11', dst_zone_id: 'db', proto: 'tcp', dport, hits,
  first_seen: '', last_seen: '2026-12-28T01:00:00Z', status: 'pending',
} as MicrosegSuggestion)

describe('MoaviNetBoard', () => {
  it.each(['empty-records', 'empty-alerts'])('shows the current scan thresholds for %s', connectionId => {
    renderWithProviders(<MoaviNetBoard connectionId={connectionId} zones={[]} flows={[]} suggestions={[]}
      coverage={null} pendingChanges={null} onOpenObservation={vi.fn()} onOpenPolicy={vi.fn()} />, { locale: 'ko', messages: ko })
    const card = screen.getByTestId('board-sum-anomaly')
    expect(card).toHaveTextContent(connectionId === 'empty-records' ? '분석할 sFlow 기록이 없습니다' : '이상 트래픽 없음')
    expect(card).toHaveTextContent('목적지 17개 이상 또는 포트 32개 이상')
    expect(screen.getByTestId('board-summary').querySelectorAll('[data-testid^="board-sum-"] span[aria-hidden] i')).toHaveLength(5)
  })

  it('does not report an empty policy or no blocked traffic after a failed read', () => {
    renderWithProviders(<MoaviNetBoard zones={[]} flows={[]} suggestions={[]} coverage={null} pendingChanges={null}
      unavailable policyUnavailable onOpenObservation={vi.fn()} onOpenPolicy={vi.fn()} />)
    expect(screen.getByRole('alert')).toHaveTextContent('Could not load')
    expect(screen.queryByText('Nothing blocked')).toBeNull()
    expect(screen.queryByText('No change')).toBeNull()
    expect(screen.getByTestId('board-sum-zones')).toHaveTextContent('Unavailable')
  })

  it('shows the service split even when there is no target zone', () => {
    renderWithProviders(<MoaviNetBoard zones={[]} flows={[]} suggestions={[{ ...seen('a', '22', 30), dst_zone_id: '' }]}
      coverage={null} pendingChanges={null} onOpenObservation={vi.fn()} onOpenPolicy={vi.fn()} />)
    expect(screen.getByTestId('board-dist')).toHaveTextContent('No traffic has a target zone')
    fireEvent.click(screen.getByRole('button', { name: 'By service kind' }))
    expect(screen.getByTestId('board-dist')).toHaveTextContent('100.0%')
  })

  it('draws the panels, resolves from the live list and opens the screens', async () => {
    const onResolve = vi.fn().mockResolvedValue(true)
    const onOpenObservation = vi.fn(), onOpenAnomaly = vi.fn(), onOpenPolicy = vi.fn()
    renderWithProviders(<MoaviNetBoard connectionId='c' zones={[zone('web'), zone('db')]} flows={[]} suggestions={[seen('a', '22', 30), seen('b', '80', 5)]}
      coverage={{ enabled: 25, total: 73 }} pendingChanges={2} canWrite onResolve={onResolve}
      onOpenObservation={onOpenObservation} onOpenAnomaly={onOpenAnomaly} onOpenPolicy={onOpenPolicy} timeline={<div data-testid='the-timeline' />} />)
    expect(screen.getByTestId('board-time')).toContainElement(screen.getByTestId('the-timeline'))
    // 한 줄 요약: 막힌 횟수 합 · VM 방화벽
    expect(screen.getByTestId('board-sum-blocked')).toHaveTextContent('35')
    expect(screen.getByTestId('board-vms')).toHaveTextContent('25')
    expect(screen.getByTestId('board-vms')).toHaveTextContent('48')
    // 순위: 출발 → 목적 표, 단추로 서비스 · 포트
    expect(screen.getByTestId('board-rank-pairs')).toHaveTextContent('web → db')
    expect(screen.getByTestId('board-rank-pairs')).toHaveTextContent('SSH 22')
    fireEvent.click(screen.getByRole('button', { name: 'Service · port' }))
    expect(screen.getByTestId('board-rank-services')).toHaveTextContent('HTTP 80')
    // 결정 대기에서 허용
    fireEvent.click(screen.getByTestId('board-sum-live'))
    expect(screen.getAllByTestId('board-event')).toHaveLength(2)
    fireEvent.click(screen.getAllByRole('button', { name: 'Allow' })[0])
    await waitFor(() => expect(onResolve).toHaveBeenCalledWith(['a'], 'accept'))
    await screen.findByText('allowed · waiting to apply')
    fireEvent.click(within(screen.getByTestId('board-dist')).getByRole('button', { name: /db/ }))
    fireEvent.click(screen.getByTestId('board-event'))
    fireEvent.click(within(screen.getByRole('dialog')).getByText('See all in the traffic log'))
    expect(onOpenObservation).toHaveBeenCalledWith({ zoneId: 'db' })
    fireEvent.click(within(screen.getByRole('dialog')).getByLabelText('Close'))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    fireEvent.click(screen.getByTestId('board-tab-anomaly'))
    expect(screen.getByTestId('board-anomaly-row')).toHaveTextContent('203.0.113.7 → web')
    fireEvent.click(screen.getByTestId('board-anomaly-row'))
    expect(onOpenAnomaly).not.toHaveBeenCalled()
    fireEvent.click(within(screen.getByRole('dialog')).getByText('See all'))
    expect(onOpenAnomaly).toHaveBeenCalled()
    fireEvent.click(within(screen.getByRole('dialog')).getByLabelText('Close'))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    fireEvent.click(screen.getByTestId('board-tab-status'))
    expect(screen.getByTestId('board-status')).toHaveTextContent('Inbound')
  })

  it('opens a preview in a centered dialog, then filters by zone from traffic analysis', async () => {
    const board = <MoaviNetBoard zones={[zone('web'),zone('db')]} flows={[]} suggestions={[seen('a','22',4)]}
      coverage={null} pendingChanges={null} onOpenObservation={vi.fn()} onOpenPolicy={vi.fn()} />
    const { unmount } = renderWithProviders(board)
    const queue = screen.getByTestId('board-queue')
    fireEvent.click(within(queue).getByRole('button', { name: /web → db/ }))
    expect(screen.getByRole('dialog')).toHaveTextContent('SSH')
    expect(screen.getByRole('dialog')).toHaveClass('MuiDialog-paper')
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    fireEvent.click(screen.getByText('Policy and path search'))
    expect(screen.getByTestId('path-search')).toBeInTheDocument()
    unmount()
    renderWithProviders(<NetworkView.Provider value={{ value: STATS, clock: null, navigate: vi.fn() }}>{board}</NetworkView.Provider>)
    fireEvent.click(screen.getByTestId('board-zone-db'))
    expect(screen.getByTestId('board-event')).toHaveTextContent('SSH')
  })

  it('has no allow button without the write right', () => {
    renderWithProviders(<MoaviNetBoard zones={[zone('web'), zone('db')]} flows={[]} suggestions={[seen('a', '22', 30)]} coverage={null} pendingChanges={null}
      onResolve={vi.fn()} onOpenObservation={() => {}} onOpenPolicy={() => {}} />)
    expect(screen.queryByRole('button', { name: 'Allow' })).toBeNull()
    expect(screen.queryByTestId('board-time')).toBeNull()
  })

  it('filters by last observation, sorts, matches only known risks and dismisses from details', async () => {
    const onResolve = vi.fn().mockResolvedValue(true)
    const onRange = vi.fn()
    const recent = (id:string,port:string,hits:number,age=0) => ({...seen(id,port,hits),last_seen:new Date(Date.now()-age).toISOString()})
    renderWithProviders(<MoaviNetBoard connectionId='c' zones={[zone('web'),zone('db')]} flows={[]}
      suggestions={[recent('a','22',2),recent('b','80',10),recent('old','22',50,7200000)]}
      range='1h' onRange={onRange} coverage={null} pendingChanges={0} canWrite onResolve={onResolve}
      onOpenObservation={vi.fn()} onOpenPolicy={vi.fn()}/>)
    expect(screen.getByTestId('board-sum-blocked')).toHaveTextContent('12')
    fireEvent.click(screen.getByTestId('range-24h'))
    expect(onRange).toHaveBeenCalledWith('24h')
    fireEvent.click(screen.getByTestId('board-sum-blocked'))
    expect(screen.getAllByTestId('board-event')[0]).toHaveTextContent('High')
    fireEvent.click(screen.getByText('Cumulative hits'))
    expect(screen.getAllByTestId('board-event')[0]).toHaveTextContent('HTTP')
    fireEvent.change(screen.getByLabelText('Risk'),{target:{value:'High'}})
    expect(screen.getAllByTestId('board-event')).toHaveLength(1)
    fireEvent.click(screen.getByText('Clear all'))
    fireEvent.change(screen.getByLabelText('Search list'),{target:{value:'SSH'}})
    fireEvent.keyDown(screen.getByTestId('board-event'),{key:'Enter'})
    fireEvent.click(within(screen.getByRole('dialog')).getByText('Dismiss'))
    await screen.findByText('dismissed')
    expect(onResolve).toHaveBeenCalledWith(['a'],'dismiss')
    fireEvent.click(screen.getByTestId('board-tab-history'))
    expect(screen.getByTestId('board-tabs')).toHaveTextContent('SSH')
  })

  it('filters guest coverage without counting unknown firewall states as disabled',()=>{
    const guest={node:'host',type:'qemu' as const,cluster:'c',tags:['zone-web']}
    renderWithProviders(<MoaviNetBoard zones={[zone('web')]} flows={[]} suggestions={[]} tagPrefix='zone-'
      guestRows={[{...guest,name:'A',vmid:'101',enabled:false},{...guest,name:'B',vmid:'102',enabled:null}]}
      coverage={{enabled:0,disabled:1,unknown:1,total:2}} pendingChanges={0} onOpenObservation={vi.fn()} onOpenPolicy={vi.fn()}/>)
    fireEvent.click(screen.getByTestId('board-sum-vms'))
    expect(screen.getByTestId('board-tabs')).toHaveTextContent('101')
    expect(screen.getByTestId('board-tabs')).not.toHaveTextContent('102')
    fireEvent.click(screen.getByText('Clear all'))
    expect(screen.getByTestId('board-tabs')).toHaveTextContent('102')
  })

  it('opens the actual draft changes, refreshes the list and navigates to policy',()=>{
    const onOpenPolicy=vi.fn(), onRefresh=vi.fn().mockResolvedValue([])
    const diff={zones:new Map([['web','added' as const]]),flows:new Map(),removedZones:[],removedFlows:[],exceptions:new Map(),removedExceptions:[],renamedZones:new Map(),members:0,prefix:false}
    renderWithProviders(<MoaviNetBoard zones={[zone('web')]} flows={[]} suggestions={[]} coverage={null} pendingChanges={1} diff={diff}
      onRefresh={onRefresh} onOpenPolicy={onOpenPolicy} onOpenObservation={vi.fn()} />)
    fireEvent.click(screen.getByLabelText('Refresh now'))
    expect(onRefresh).toHaveBeenCalledOnce()
    fireEvent.click(screen.getByTestId('board-sum-pending'))
    fireEvent.click(screen.getByText('Zones · Added'))
    fireEvent.click(within(screen.getByRole('dialog')).getByText('Go to policy'))
    expect(onOpenPolicy).toHaveBeenCalledOnce()
  })

  it('does not offer a decision after an unsuccessful read or while loading',()=>{
    renderWithProviders(<MoaviNetBoard loading zones={[]} flows={[]} suggestions={[]} coverage={null} pendingChanges={null}
      onOpenPolicy={vi.fn()} onOpenObservation={vi.fn()} />)
    expect(within(screen.getByTestId('board-queue')).getByRole('status')).toHaveAttribute('aria-busy','true')
    expect(screen.queryByText('Nothing to decide')).toBeNull()
  })
})

it('uses dark theme text and surfaces while retaining both decision controls', () => {
  const theme = createTheme({ palette: { mode: 'dark' } })
  renderWithProviders(<ThemeProvider theme={theme}>
    <MoaviNetBoard zones={[]} flows={[]} suggestions={[seen('a', '80', 1)]}
      coverage={null} pendingChanges={0} canWrite onResolve={vi.fn()} onOpenObservation={vi.fn()} onOpenPolicy={vi.fn()} />
  </ThemeProvider>)
  const style = getComputedStyle(screen.getByTestId('net-board'))
  expect(style.getPropertyValue('--dash-ink')).toBe(theme.palette.text.primary)
  expect(style.getPropertyValue('--dash-sub')).toBe(theme.palette.text.secondary.replaceAll(' ', ''))
  expect(style.getPropertyValue('--dash-error')).toBe(theme.palette.error.light)
  fireEvent.click(screen.getByTestId('board-sum-live'))
  expect(screen.getAllByRole('button', { name: 'Allow' })).toHaveLength(2)
  expect(screen.getAllByRole('button', { name: 'Dismiss' })).toHaveLength(2)
})
