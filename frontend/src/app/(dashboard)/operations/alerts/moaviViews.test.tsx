/**
 * MOAVI alert views: the grouped inbox (default) and the rule cards act
 * through the same handlers as the table — acknowledge, resolve, delete, toggle.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup } from '@testing-library/react'
import type { ReactNode } from 'react'

import { renderWithProviders, screen, userEvent, waitFor, within } from '@/__tests__/setup/renderWithProviders'

const state = vi.hoisted(() => ({
  showToast: vi.fn(),
  mutate: vi.fn(),
  incidents: false,
  error: false,
  alerts: [] as Array<Record<string, unknown>>,
  rules: [] as Array<Record<string, unknown>>,
  canManage: true,
}))

vi.mock('@/contexts/PageTitleContext', () => ({ usePageTitle: () => ({ setPageInfo: vi.fn() }) }))
vi.mock('@/contexts/TenantContext', () => ({ useTenant: () => ({ currentTenant: { id: 'default' } }) }))
vi.mock('@/components/guards/EnterpriseGuard', () => ({ default: ({ children }: { children: ReactNode }) => children }))
vi.mock('@/contexts/LicenseContext', () => ({ Features: { ALERTS: 'alerts' }, useLicense: () => ({ isEnterprise: true, hasFeature: () => state.incidents }) }))
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: state.showToast }) }))
vi.mock('@/contexts/RBACContext', () => ({ useRBAC: () => ({ hasPermission: () => state.canManage }) }))
vi.mock('@/hooks/useConnections', () => ({ useConnections: () => ({ data: { data: [{ id: 'c1', name: 'Seoul' }] } }) }))
vi.mock('@/hooks/useAlerts', () => ({
  useOrchestratorAlerts: () => ({ data: { data: state.alerts }, error: state.error, isLoading: false, mutate: state.mutate }),
  useAlertsSummary: () => {
    const active = state.alerts.filter(a => a.status === 'active')
    const count = (level: string) => active.filter(a => a.severity === level).length
    return { data: { total_active: active.length, critical: count('critical'), warning: count('warning'), info: count('info') }, mutate: state.mutate }
  },
  useAlertRules: () => ({ data: state.rules, mutate: state.mutate }),
}))
vi.mock('@mui/x-data-grid', () => ({ DataGrid: () => <div data-testid='grid' />, useGridApiRef: () => ({ current: null }), gridPaginatedVisibleSortedGridRowIdsSelector: () => [] }))

vi.mock('@/components/moavi/enterprise/alerts/alerts.css', () => ({}))

import AlertsPage from './page'

const alert = (id: string, over: Record<string, unknown> = {}) => ({
  id, connection_id: 'c1', type: 'cpu', severity: 'warning', status: 'active', resource: 'pve2', resource_type: 'node',
  message: `Alert ${id}`, current_value: 96, threshold: 90, unit: '%', occurrences: 3,
  first_seen_at: new Date(Date.now() - 600_000).toISOString(), last_seen_at: new Date().toISOString(), _fingerprint: `fp-${id}`, rule_id: 'rule-1', ...over,
})
const RULE = { id: 'rule-1', name: 'Backups failing', description: '', enabled: true, category: 'task', level: 'error', task_types: 'vzdump', pattern: '', exclude_pattern: '', connection_id: '', node_pattern: '', severity: 'critical', notify_email: true }

let fetchMock: ReturnType<typeof vi.fn>

beforeEach(() => {
  vi.clearAllMocks()
  window.localStorage.clear()
  state.alerts = [alert('a1', { severity: 'critical' }), alert('a2'), alert('b1', { resource: '101', resource_name: 'web-01', resource_type: 'vm', status: 'acknowledged' })]
  state.rules = [RULE]
  state.incidents = false
  state.error = false
  state.canManage = true
  fetchMock = vi.fn(async () => new Response(JSON.stringify({ status: 'ok' }), { status: 200 }))
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('MOAVI alert views', () => {
  it('opens on the summary and the inbox grouped by cause and severity, the worst group first', async () => {
    renderWithProviders(<AlertsPage />)
    expect(screen.getByTestId('alerts-summary-title')).toHaveTextContent(/Pending.*Critical 1.*Warning 1/)
    expect(screen.queryByTestId('grid')).toBeNull()
    // opens on the open alerts: the acknowledged one waits under "All"
    expect(screen.getAllByTestId('alert-group')).toHaveLength(2)
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Status' }), 'all')
    const groups = screen.getAllByTestId('alert-group')
    expect(groups).toHaveLength(3)
    expect(groups[0]).toHaveTextContent('pve2')
    expect(groups[2]).toHaveTextContent('web-01')
    expect(screen.getAllByTestId('alert-gauge').length).toBeGreaterThan(0)
  })

  it('acknowledges and resolves from the inbox rows', async () => {
    renderWithProviders(<AlertsPage />)
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Status' }), 'all')
    const rows = screen.getAllByTestId('alert-group')
    await userEvent.click(within(screen.getByTestId('alert-detail')).getByRole('button', { name: 'Acknowledge' }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/v1/orchestrator/alerts/a1/acknowledge', expect.objectContaining({ method: 'POST' })))
    await userEvent.click(rows.find(r => r.textContent?.includes('web-01'))!)
    const acked = screen.getByTestId('alert-detail')
    await userEvent.click(within(acked).getByRole('button', { name: 'Resolve' }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/v1/orchestrator/alerts/b1/resolve', expect.objectContaining({ method: 'POST' })))
  })

  it('shows the inbox read-only without alerts.manage', async () => {
    state.canManage = false
    renderWithProviders(<AlertsPage />)
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Status' }), 'all')
    for (const r of screen.getAllByTestId('alert-group')) {
      await userEvent.click(r)
      const panel = within(screen.getByTestId('alert-detail'))
      expect(panel.queryByRole('button', { name: 'Acknowledge' })).toBeNull()
      expect(panel.queryByRole('button', { name: 'Resolve' })).toBeNull()
      expect(panel.queryByRole('button', { name: 'Mute' })).toBeNull()
      expect(panel.queryByRole('button', { name: 'Delete' })).toBeNull()
    }
  })

  it('switches to the table and remembers it', async () => {
    renderWithProviders(<AlertsPage />)
    await userEvent.click(screen.getByTestId('moavi-view-table'))
    expect(screen.getByTestId('grid')).toBeInTheDocument()
    expect(window.localStorage.getItem('alerts.inbox.view')).toBe('table')
  })

  it('shows rules as sentence cards with their open alerts, and toggles one', async () => {
    renderWithProviders(<AlertsPage />)
    await userEvent.click(screen.getByRole('button', { name: 'Rules' }))
    const card = screen.getByTestId('alert-rule-card')
    expect(card).toHaveTextContent('When vzdump task fails')
    expect(card).toHaveTextContent('2 pending alerts')
    await userEvent.click(within(card).getByRole('switch', { name: 'Turn Backups failing on/off' }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/v1/orchestrator/alerts/rules/rule-1/toggle', expect.objectContaining({ method: 'POST' })))
  })

  it('keeps pending counts when filtering and drills into one original fingerprint', async () => {
    state.alerts.push(alert('a3', { resource: 'pve3', occurrences: 22927 }))
    renderWithProviders(<AlertsPage />)
    const node = screen.getByRole('button', { name: /^Nodes/ })
    await userEvent.click(node)
    expect(node).toHaveAttribute('aria-pressed', 'true')
    await userEvent.click(screen.getAllByTestId('alert-group')[1])
    expect(screen.getAllByTestId('alert-group')[1]).toHaveTextContent('22,930')
    const detail = within(screen.getByTestId('alert-detail'))
    const picker = detail.getByRole('combobox')
    await userEvent.selectOptions(picker, 'a3')
    expect(picker).toHaveFocus()
    expect(detail.getByText('22,927×')).toBeInTheDocument()
    await userEvent.click(detail.getByRole('button', { name: 'Resolve' }))
    expect(fetchMock).not.toHaveBeenCalled()
    await userEvent.click(detail.getByRole('button', { name: 'Mute' }))
    await userEvent.click(await screen.findByRole('menuitem', { name: '1 hour' }))
    expect(fetchMock).toHaveBeenCalledWith('/api/v1/alerts/silence', expect.objectContaining({ body: JSON.stringify({ fingerprint: 'fp-a3', duration: '1h' }) }))
    await userEvent.click(await screen.findByRole('button', { name: /^Storage/ }))
    expect(screen.queryByTestId('alert-group')).toBeNull()
    expect(screen.getByTestId('alerts-summary-title')).toHaveTextContent('Warning 2')
  })

  it('pins selection through refresh and requires reselection after disappearance', async () => {
    const { rerender } = renderWithProviders(<AlertsPage />)
    await userEvent.click(screen.getAllByTestId('alert-group')[1])
    state.alerts = [alert('earlier', { first_seen_at: '2024-01-01' }), ...state.alerts]
    rerender(<AlertsPage />)
    expect(screen.getByTestId('alert-detail')).toHaveTextContent('Alert a2')
    state.alerts = [alert('earlier')]
    rerender(<AlertsPage />)
    expect(screen.queryByTestId('alert-detail')).toBeNull()
    expect(screen.getByText('Select an alert again.')).toBeInTheDocument()
  })

  it('distinguishes failed reads from empty results', () => {
    state.alerts = []
    state.error = true
    renderWithProviders(<AlertsPage />)
    expect(screen.getByRole('alert')).toHaveTextContent('Some alerts could not be loaded')
    expect(screen.getByTestId('alerts-summary-title')).not.toHaveTextContent('Critical 0')
  })

  it('offers the incident log and creation only when incidents are available', async () => {
    state.incidents = true
    renderWithProviders(<AlertsPage />)
    await userEvent.click(screen.getByRole('button', { name: 'Incident log' }))
    await userEvent.click(screen.getByRole('button', { name: 'Inbox' }))
    await userEvent.click(screen.getByRole('button', { name: 'Link incident' }))
    expect(screen.getByRole('button', { name: 'Create incident' })).toBeInTheDocument()
    expect(screen.getByText('Link to an open incident')).toBeInTheDocument()
  })
})
