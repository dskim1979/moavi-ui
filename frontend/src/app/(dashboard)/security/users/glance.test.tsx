vi.mock('@/components/moavi/security/glance.css', () => ({}))
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup } from '@testing-library/react'
import { renderWithProviders, screen, fireEvent } from '@/__tests__/setup/renderWithProviders'
import UsersPage from './page'
import * as auth from 'next-auth/react'

const state = vi.hoisted(() => ({ admin: true, load: vi.fn(() => ({ data: { data: [] } })) }))
vi.mock('@/contexts/PageTitleContext', () => ({ usePageTitle: () => ({ setPageInfo: vi.fn() }) }))
vi.mock('@/contexts/RBACContext', () => ({ useRBAC: () => ({ isAdmin: state.admin }) }))
vi.mock('@/contexts/LicenseContext', () => ({ Features: {}, useLicense: () => ({ hasFeature: () => false }) }))
vi.mock('@/hooks/useUsers', () => {
  const accounts = {
    data: [
      {
        id: '1',
        email: 'a@x',
        name: 'Ada',
        auth_provider: 'credentials',
        enabled: true,
        password_set: false,
        active_session_count: 0
      },
      { id: 'self', email: 'b@x', name: 'Ben', auth_provider: 'oidc', enabled: true, active_session_count: 2 }
    ]
  }
  return {
    useUsers: () => ({ data: accounts }),
    useAdminSessions: state.load,
    useRbacAssignments: () => ({}),
    useRbacRoles: () => ({}),
    useTenants: () => ({})
  }
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.clearAllMocks()
  window.history.replaceState({}, '', '/')
})
it('keeps pending accounts out of the active count and filters the list from the summary', async () => {
  vi.spyOn(auth, 'useSession').mockReturnValue({ data: { user: { id: 'self' } }, status: 'authenticated' } as any)
  state.admin = false
  window.history.replaceState({}, '', '/?tab=sessions')
  renderWithProviders(<UsersPage />)
  expect(screen.getByTestId('user-invite-status')).toHaveTextContent('Expired')
  fireEvent.click(screen.getByRole('button', { name: /Active accounts/ }))
  expect(screen.queryByText('Ada')).toBeNull()
  expect(screen.getByText('Ben')).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'More' })).toBeNull()
  expect(state.load).not.toHaveBeenCalled()
  expect(screen.queryByText('Manage sessions')).toBeNull()
})
it('opens the sessions card for an administrator following the old tab number', async () => {
  state.admin = true
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response('{"ready":true}'))
  )
  window.history.replaceState({}, '', '/?tab=1')
  renderWithProviders(<UsersPage />)
  expect(await screen.findByText('Connected devices')).toBeTruthy()
  expect(state.load).toHaveBeenCalledWith(true)
})
