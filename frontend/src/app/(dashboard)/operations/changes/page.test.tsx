/**
 * Change journal writes: a purge or a retention change the server refused
 * keeps its dialog open and says why, instead of closing as if it was done.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup } from '@testing-library/react'
import type { ReactNode } from 'react'

import { renderWithProviders, screen, userEvent, waitFor, within } from '@/__tests__/setup/renderWithProviders'

const state = vi.hoisted(() => ({ toastError: vi.fn(), mutate: vi.fn(), mutateSettings: vi.fn(), tenant: 'default', perms: ['admin.settings'], total: 1, truncated: false }))

vi.mock('@/contexts/PageTitleContext', () => ({ usePageTitle: () => ({ setPageInfo: vi.fn() }) }))
vi.mock('@/contexts/LicenseContext', () => ({
  Features: { CHANGE_TRACKING: 'change_tracking' },
  useLicense: () => ({ hasFeature: () => true, loading: false }),
}))
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ error: state.toastError, success: vi.fn(), showToast: vi.fn() }) }))
vi.mock('@/components/guards/EnterpriseGuard', () => ({ default: ({ children }: { children: ReactNode }) => children }))
vi.mock('@/hooks/useRefreshInterval', () => ({ useRefreshInterval: () => 30000 }))
vi.mock('@/hooks/useChanges', () => ({
  CHANGES_MAX_RECORDS: 5000,
  useAllChanges: () => ({
    data: { data: [{ id: 'ch1', action: 'update', resourceType: 'vm', resourceId: '100', createdAt: '2026-10-31T08:00:00Z' }], total: state.total, truncated: state.truncated },
    isLoading: false, error: undefined, mutate: state.mutate,
  }),
}))
vi.mock('@/contexts/RBACContext', () => ({ useRBAC: () => ({ hasPermission: (p: string) => state.perms.includes(p) }) }))
vi.mock('@/contexts/TenantContext', () => ({ useTenant: () => ({ currentTenant: { id: state.tenant } }) }))
vi.mock('@/hooks/useGuestStatus', () => ({ useGuestStatus: () => ({}) }))
vi.mock('@/hooks/useSWRFetch', () => ({ useSWRFetch: () => ({ data: { retentionDays: 30 }, mutate: state.mutateSettings }) }))
vi.mock('@/components/changes/ChangeJournal', () => ({
  default: ({ changes, toolbar }: { changes: unknown[]; toolbar: (rows: unknown[]) => ReactNode }) => <div>{toolbar(changes)}</div>,
}))

import ChangesPage from './page'

let status = 200
let fetchMock: ReturnType<typeof vi.fn>

beforeEach(() => {
  vi.clearAllMocks()
  status = 200
  state.tenant = 'default'
  state.perms = ['admin.settings']
  state.total = 1
  state.truncated = false
  fetchMock = vi.fn(async () => new Response(JSON.stringify(status < 400 ? { success: true } : { error: 'journal locked' }), { status }))
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

async function openPurge() {
  renderWithProviders(<ChangesPage />)
  await userEvent.click(screen.getByRole('button', { name: 'Clear history' }))

  return within(screen.getByRole('dialog'))
}

async function openSettings() {
  renderWithProviders(<ChangesPage />)
  await userEvent.click(screen.getByRole('button', { name: 'Retention' }))

  return within(screen.getByRole('dialog'))
}

describe('change journal writes', () => {
  it('closes the purge dialog once the server purged', async () => {
    const dialog = await openPurge()
    await userEvent.click(dialog.getByRole('button', { name: 'Purge all' }))

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(fetchMock).toHaveBeenCalledWith('/api/v1/changes', { method: 'DELETE' })
    expect(state.toastError).not.toHaveBeenCalled()
  })

  it('keeps the purge dialog open with the reason when the server refused', async () => {
    status = 500
    const dialog = await openPurge()
    await userEvent.click(dialog.getByRole('button', { name: 'Purge all' }))

    await waitFor(() => expect(state.toastError).toHaveBeenCalledWith('Error: journal locked'))
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(state.mutate).not.toHaveBeenCalled()
  })

  it('keeps the retention dialog open with the reason when the server refused', async () => {
    status = 500
    const dialog = await openSettings()
    await userEvent.click(dialog.getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(state.toastError).toHaveBeenCalledWith('Error: journal locked'))
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(state.mutateSettings).not.toHaveBeenCalled()
  })

  it('saves the retention and closes', async () => {
    const dialog = await openSettings()
    await userEvent.click(dialog.getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(fetchMock).toHaveBeenCalledWith('/api/v1/changes/settings', expect.objectContaining({ method: 'PUT', body: '{"retentionDays":30}' }))
  })

  it('says a refused write is a permission matter, not the raw server text', async () => {
    status = 403
    const dialog = await openSettings()
    await userEvent.click(dialog.getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(state.toastError).toHaveBeenCalledWith('You do not have permission to change the change journal.'))
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  it('names every stored record in the purge dialog, not just the loaded ones', async () => {
    state.total = 7321
    state.truncated = true
    const dialog = await openPurge()

    expect(dialog.getByText(/all tenants/)).toBeVisible()
    expect(fetchMock).not.toHaveBeenCalled()
    expect(dialog.getByText(/7,?321/)).toBeInTheDocument()
  })

  it('says when older records were not loaded', () => {
    state.total = 7321
    state.truncated = true
    renderWithProviders(<ChangesPage />)

    expect(screen.getByText(/most recent 5,?000 of 7,?321/)).toBeInTheDocument()
  })

  it('hides settings and purge outside the provider tenant', () => {
    state.tenant = 'acme'
    renderWithProviders(<ChangesPage />)

    expect(screen.queryByRole('button', { name: 'Retention' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Clear history' })).not.toBeInTheDocument()
  })

  it('hides settings and purge without admin.settings', () => {
    state.perms = []
    renderWithProviders(<ChangesPage />)

    expect(screen.queryByRole('button', { name: 'Retention' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Clear history' })).not.toBeInTheDocument()
  })
})
