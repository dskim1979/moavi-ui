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
  alerts: [] as Array<Record<string, unknown>>,
  rules: [] as Array<Record<string, unknown>>,
  canManage: true,
}))

vi.mock('@/contexts/PageTitleContext', () => ({ usePageTitle: () => ({ setPageInfo: vi.fn() }) }))
vi.mock('@/contexts/TenantContext', () => ({ useTenant: () => ({ currentTenant: { id: 'default' } }) }))
vi.mock('@/components/guards/EnterpriseGuard', () => ({ default: ({ children }: { children: ReactNode }) => children }))
vi.mock('@/contexts/LicenseContext', () => ({ Features: { ALERTS: 'alerts' }, useLicense: () => ({ isEnterprise: true, hasFeature: () => false }) }))
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: state.showToast }) }))
vi.mock('@/contexts/RBACContext', () => ({ useRBAC: () => ({ hasPermission: () => state.canManage }) }))
vi.mock('@/hooks/useConnections', () => ({ useConnections: () => ({ data: { data: [{ id: 'c1', name: 'Seoul' }] } }) }))
vi.mock('@/hooks/useAlerts', () => ({
  useOrchestratorAlerts: () => ({ data: { data: state.alerts }, error: undefined, isLoading: false, mutate: state.mutate }),
  useAlertsSummary: () => ({ data: { total_active: 3, critical: 1, warning: 2, info: 0, acknowledged: 1, resolved_today: 0 }, mutate: state.mutate }),
  useAlertRules: () => ({ data: state.rules, mutate: state.mutate }),
}))
vi.mock('@mui/x-data-grid', () => ({ DataGrid: () => <div data-testid='grid' />, useGridApiRef: () => ({ current: null }), gridPaginatedVisibleSortedGridRowIdsSelector: () => [] }))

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
  state.canManage = true
  fetchMock = vi.fn(async () => new Response(JSON.stringify({ status: 'ok' }), { status: 200 }))
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('MOAVI alert views', () => {
  it('opens on the summary and the inbox grouped by resource, the worst group first', async () => {
    renderWithProviders(<AlertsPage />)
    expect(screen.getByTestId('alerts-summary-title')).toHaveTextContent('1 critical alert waiting')
    expect(screen.queryByTestId('grid')).toBeNull()
    // opens on the open alerts: the acknowledged one waits under "All"
    expect(screen.getAllByTestId('alert-group')).toHaveLength(1)
    await userEvent.click(screen.getByRole('radio', { name: 'All' }))
    const groups = screen.getAllByTestId('alert-group')
    expect(groups).toHaveLength(2)
    expect(groups[0]).toHaveTextContent('pve2')
    expect(groups[1]).toHaveTextContent('web-01')
    expect(screen.getAllByTestId('alert-gauge').length).toBeGreaterThan(0)
  })

  it('acknowledges and resolves from the inbox rows', async () => {
    renderWithProviders(<AlertsPage />)
    await userEvent.click(screen.getByRole('radio', { name: 'All' }))
    const rows = screen.getAllByTestId('alert-row')
    await userEvent.click(within(rows[0]).getByRole('button', { name: 'Acknowledge' }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/v1/orchestrator/alerts/a1/acknowledge', expect.objectContaining({ method: 'POST' })))
    const acked = rows.find(r => r.textContent?.includes('Alert b1'))!
    await userEvent.click(within(acked).getByRole('button', { name: 'Resolve' }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/v1/orchestrator/alerts/b1/resolve', expect.objectContaining({ method: 'POST' })))
  })

  it('shows the inbox read-only without alerts.manage', async () => {
    state.canManage = false
    renderWithProviders(<AlertsPage />)
    await userEvent.click(screen.getByRole('radio', { name: 'All' }))
    for (const r of screen.getAllByTestId('alert-row')) {
      expect(within(r).queryByRole('button', { name: 'Acknowledge' })).toBeNull()
      expect(within(r).queryByRole('button', { name: 'Resolve' })).toBeNull()
      expect(within(r).queryByRole('button', { name: 'Mute' })).toBeNull()
      expect(within(r).queryByRole('button', { name: 'Delete' })).toBeNull()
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
    await userEvent.click(screen.getByRole('tab', { name: 'Rules' }))
    const card = screen.getByTestId('alert-rule-card')
    expect(card).toHaveTextContent('When vzdump task fails')
    expect(card).toHaveTextContent('3 open alerts')
    await userEvent.click(within(card).getByRole('switch', { name: 'Turn Backups failing on/off' }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/v1/orchestrator/alerts/rules/rule-1/toggle', expect.objectContaining({ method: 'POST' })))
  })
})
