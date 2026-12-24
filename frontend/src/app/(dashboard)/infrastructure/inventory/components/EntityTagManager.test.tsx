import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { fireEvent, screen, waitFor, cleanup } from '@testing-library/react'

import { renderWithProviders } from '@/__tests__/setup/renderWithProviders'

const rbac = { loading: false, hasPermission: vi.fn(), hasPermissionOn: vi.fn() }
const toast = { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() }

vi.mock('@/contexts/RBACContext', () => ({ useRBAC: () => rbac }))
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => toast }))

import EntityTagManager from './EntityTagManager'

beforeEach(() => {
  rbac.hasPermission.mockReset()
  rbac.hasPermissionOn.mockReset()
  toast.error.mockReset()
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('EntityTagManager', () => {
  it('shows a host\'s tags read-only without admin.settings', () => {
    rbac.hasPermission.mockReturnValue(false)
    renderWithProviders(<EntityTagManager tags={['prod']} entityType="host" entityId="h1" connectionId="c1" nodeName="pve1" onTagsChange={vi.fn()} />)

    expect(screen.getByText('prod')).toBeInTheDocument()
    expect(screen.queryByRole('button')).toBeNull()
    expect(rbac.hasPermission).toHaveBeenCalledWith('admin.settings')
  })

  it('tells a refused removal in a toast, not an alert', async () => {
    rbac.hasPermission.mockReturnValue(true)
    const alertSpy = vi.spyOn(window, 'alert').mockImplementation(() => {})
    vi.spyOn(global, 'fetch').mockResolvedValue({ ok: false, status: 403, json: async () => ({ error: 'Forbidden' }) } as any)
    const onTagsChange = vi.fn()
    const { container } = renderWithProviders(<EntityTagManager tags={['prod']} entityType="host" entityId="h1" connectionId="c1" nodeName="pve1" onTagsChange={onTagsChange} />)

    fireEvent.click(container.querySelector('.MuiChip-deleteIcon')!)

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('You do not have permission to change these tags.'))
    expect(onTagsChange).not.toHaveBeenCalled()
    expect(alertSpy).not.toHaveBeenCalled()
  })

  it('checks connection.manage on the connection for a cluster\'s tags', () => {
    rbac.hasPermissionOn.mockReturnValue(true)
    renderWithProviders(<EntityTagManager tags={[]} entityType="connection" entityId="c1" onTagsChange={vi.fn()} />)

    expect(rbac.hasPermissionOn).toHaveBeenCalledWith('connection.manage', 'connection', 'c1')
    expect(screen.getByRole('button')).toBeInTheDocument()
  })
})
