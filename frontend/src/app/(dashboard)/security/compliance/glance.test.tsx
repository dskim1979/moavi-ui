vi.mock('@/components/moavi/security/glance.css', () => ({}))
import { afterEach, it, expect, vi } from 'vitest'
import { cleanup } from '@testing-library/react'
import { renderWithProviders, screen, fireEvent, within } from '@/__tests__/setup/renderWithProviders'
import CompliancePage from './page'

const state = vi.hoisted(() => ({ audit: true, allowed: true }))
vi.mock('@/contexts/PageTitleContext', () => ({ usePageTitle: () => ({ setPageInfo: vi.fn() }) }))
vi.mock('@/contexts/LicenseContext', () => ({
  Features: { COMPLIANCE: 'compliance' },
  useLicense: () => ({ hasFeature: () => true })
}))
vi.mock('@/contexts/RBACContext', () => ({
  useRBAC: () => ({ hasPermission: (p: string) => (p === 'admin.audit' ? state.audit : state.allowed) })
}))
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  state.audit = true
  state.allowed = true
})

it('shows four metrics, filters policy edits and merges both role actions into six-row pages', async () => {
  const calls: string[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      calls.push(url)
      if (!url.startsWith('/api/v1/audit?')) return new Response(JSON.stringify({ data: [] }))
      const params = new URL(url, 'http://x').searchParams
      const action = params.get('action')!
      const total = action.startsWith('rbac_') ? 4 : 0
      return new Response(
        JSON.stringify({
          data: Array.from({ length: total }, (_, i) => ({
            id: action + i,
            timestamp: new Date(1000 * i).toISOString(),
            action,
            user_email: 'demo@x',
            status: 'success'
          })),
          meta: { total }
        })
      )
    })
  )
  const { container } = renderWithProviders(<CompliancePage />)
  await screen.findByText('Review role assignments and edits.')
  expect(container.querySelectorAll('.sg-summary > *')).toHaveLength(4)
  expect(container.querySelector('.sg-summary')?.firstElementChild).toHaveTextContent('8')
  expect(calls.some(c => c.includes('action=update') && c.includes('resourceType=security_policies'))).toBe(true)
  fireEvent.click(screen.getByText('Review records'))
  const dialog = within(await screen.findByRole('dialog'))
  expect(dialog.getAllByText('demo@x')).toHaveLength(6)
  fireEvent.click(dialog.getByText('Next'))
  expect(dialog.getAllByText('demo@x')).toHaveLength(2)
  fireEvent.click(dialog.getAllByRole('button', { name: /Details/ })[0])
  expect(dialog.getByText(/rbac_role_/)).toBeTruthy()
  fireEvent.click(dialog.getByText('Back to list'))
  expect(dialog.getAllByText('demo@x')).toHaveLength(2)
})
it('distinguishes an empty lock list from no audit access', async () => {
  state.audit = false
  const get = vi.fn(async () => new Response('{"data":[]}'))
  vi.stubGlobal('fetch', get)
  renderWithProviders(<CompliancePage />)
  fireEvent.click(screen.getByText('Active login lockouts'))
  expect(await screen.findByText('No active lockouts.')).toBeTruthy()
  expect(screen.getByText(/do not have permission/)).toBeTruthy()
  expect(get).toHaveBeenCalledTimes(2)
})
it('does not fetch when the compliance permission is missing', () => {
  state.allowed = false
  const get = vi.fn()
  vi.stubGlobal('fetch', get)
  renderWithProviders(<CompliancePage />)
  expect(screen.getByText(/do not have permission/)).toBeTruthy()
  expect(get).not.toHaveBeenCalled()
})
