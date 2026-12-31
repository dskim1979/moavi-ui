import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, within } from '@testing-library/react'
import { renderWithProviders, screen } from '@/__tests__/setup/renderWithProviders'
import ko from '@/messages/ko.json'
import KpiAlertsWidget from '@/components/dashboard/widgets/KpiAlertsWidget'
import AlertsListWidget from '@/components/dashboard/widgets/AlertsListWidget'
import { useDashboardAlerts } from '../../noc/useDashboardAlerts'
import { useInboxSummary } from './useInboxSummary'
import MoaviBmcNotifItem from '../../MoaviBmcNotifItem'
import PendingBell from './PendingBell'
import MoaviAlertsSummary from './MoaviAlertsSummary'
import { useAlertDisplay } from './useAlertDisplay'

const feed = vi.hoisted(() => ({ total: 87 }))
vi.mock('@/contexts/LicenseContext', () => ({ Features: { ALERTS: 'alerts' }, useLicense: () => ({ isEnterprise: true }) }))
vi.mock('@/contexts/RBACContext', () => ({ useRBAC: () => ({ hasPermission: () => true }) }))
vi.mock('@/contexts/TenantContext', () => ({ useTenant: () => ({ currentTenant: { id: 'default' } }) }))
vi.mock('../../noc/useNocAlerts', () => ({ useNocAlerts: () => ({}) }))
vi.mock('@/hooks/useAlerts', () => ({
  useAlertsSummary: () => ({ data: { total_active: feed.total, critical: 38, warning: 49, info: feed.total - 87 } }),
  useOrchestratorAlerts: () => ({ data: { data: Array.from({ length: Math.min(feed.total, 1000) }, (_, i) => ({
    id: 'engine' + i, message: 'alert-' + i, severity: i < 38 ? 'critical' : i < 87 ? 'warning' : 'info',
    last_seen_at: new Date(i * 1000).toISOString(), status: 'active', resource_type: 'node', connection_id: 'c',
  })) } }),
}))
vi.mock('../../moaviBmcAlertRows', () => ({ useMoaviBmcAlertRows: () => ({
  rows: ['active', 'active', 'acknowledged', 'silenced'].map(status => ({
    id: 'bmc-' + status, severity: 'critical', status, resource_type: 'node', message: 'extra', last_seen_at: '2026-12-01',
  })),
}) }))

function Panel() {
  const { counts } = useInboxSummary(true, true)
  const data = useDashboardAlerts({ downConnections: [{ id: 'd', name: 'Branch' }] })
  const display = useAlertDisplay()
  return <>
    <PendingBell counts={counts} notices={7} partial={false} loading={false} onOpen={vi.fn()} />
    <MoaviAlertsSummary counts={counts} alerts={[]} display={display} kind={null} onKind={vi.fn()} onOldest={vi.fn()} loading={false} unavailable={false} />
    <KpiAlertsWidget data={data} loading={false} />
    <AlertsListWidget data={data} loading={false} />
  </>
}
afterEach(cleanup)
it.each([87, 1031])('uses all %i engine alerts plus one unique pending BMC alert in each view', total => {
  feed.total = total
  renderWithProviders(<Panel />, { locale: 'ko', messages: ko })
  expect(screen.getByRole('button', { name: /기타 공지 7/ }).textContent).toBe(String(total + 1))
  expect(screen.getByTestId('alerts-summary-title')).toHaveTextContent(/긴급 39.*주의 49/)
  expect(screen.getByText(/39 긴급 • 49 주의/)).toBeTruthy()
  expect(screen.getByText('+' + (total - 19) + ' · 전체 보기')).toHaveAttribute('href', '/operations/alerts')
  fireEvent.click(screen.getByText(/39 긴급 • 49 주의/))
  const dialog = within(screen.getByRole('dialog'))
  expect(dialog.getByText(ko.alerts.title + ' (' + (total + 1) + ')')).toBeTruthy()
  expect(dialog.getByText('최근 20 · 전체 ' + (total + 1))).toBeTruthy()
  expect(dialog.getByText('알림 메뉴에서 보기')).toHaveAttribute('href', '/operations/alerts')
  expect(dialog.getAllByText(/^alert-/)).toHaveLength(19)
  expect(dialog.getByText('extra')).toBeTruthy()
  expect(dialog.getByText('대시보드 자체 점검 (1)')).toBeTruthy()
})

it('uses the inbox severity for hardware items under the bell', () => {
  renderWithProviders(<MoaviBmcNotifItem notif={{ severity: 'crit', message: 'CPU', server: 'main' }}
    timeAgo={vi.fn()} onOpen={vi.fn()} />, { locale: 'ko', messages: ko })
  expect(screen.getByText('긴급')).toBeTruthy()
})

it('names the unreachable connections instead of the vague partial notice', () => {
  const note = '연결에 닿지 않아 그 연결의 알림은 빠져 있습니다: Hyper-V, Nutanix.'
  renderWithProviders(<PendingBell counts={{ total_active: 4, critical: 4 }} notices={0} partial note={note} loading={false} onOpen={vi.fn()} />,
    { locale: 'ko', messages: ko })
  const bell = screen.getByRole('button')
  expect(bell.getAttribute('aria-label')).toContain(note)
  expect(bell.getAttribute('aria-label')).not.toContain(ko.alerts.inboxA.partial)
})
