vi.mock('@/components/moavi/security/glance.css', () => ({}))
import { afterEach, it, expect, vi } from 'vitest'
import { cleanup } from '@testing-library/react'
import { renderWithProviders, screen, fireEvent } from '@/__tests__/setup/renderWithProviders'
import RBACPage from './page'

vi.mock('@/contexts/PageTitleContext', () => ({ usePageTitle: () => ({ setPageInfo: vi.fn() }) }))
vi.mock('@/contexts/LicenseContext', () => ({
  Features: { RBAC: 'rbac', MULTI_TENANCY: 'multi' },
  useLicense: () => ({ hasFeature: () => true })
}))
vi.mock('@/contexts/RBACContext', () => ({ useRBAC: () => ({ isAdmin: false }) }))
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  window.history.replaceState({}, '', '/')
})
it('counts individual targets once, excludes derived grants and opens the old permissions tab', async () => {
  window.history.replaceState({}, '', '/?tab=permissions')
  const user = { id: 'u', name: 'Ada', email: 'a@x' }
  const role = { id: 'r', name: 'Audit viewer', user_count: 1, permissions: [], color: '#245678' }
  const perm = { id: 'vm.x', name: 'vm.x', description: 'View settings', is_dangerous: true }
  const grant = { user, role, scope_type: 'node' }
  const data = {
    'rbac/roles': { data: [role] },
    'rbac/permissions': { data: [perm], categories: [{ id: 'vm', permissions: [perm] }] },
    'rbac/assignments': {
      data: [
        { ...grant, scope_target: 'a' },
        { ...grant, scope_target: 'b' },
        { ...grant, managed_by: 'service_desk' }
      ]
    },
    'rbac/service-desk-assignments': { data: [{ id: 'sd', user, role, tenants: [] }] },
    users: { data: [user] }
  }
  vi.stubGlobal(
    'fetch',
    vi.fn(async url => new Response(JSON.stringify(data[url.slice(8)] || { data: [] })))
  )
  renderWithProviders(<RBACPage />)
  expect(await screen.findByText('View settings')).toBeTruthy()
  expect(screen.getByText('2 scope groups').parentElement).toHaveTextContent('3')
  expect(screen.queryByText('Add role')).toBeNull()
  fireEvent.click(screen.getByText('Show details'))
  expect(screen.getAllByText('Audit viewer').length).toBeGreaterThan(1)
})
