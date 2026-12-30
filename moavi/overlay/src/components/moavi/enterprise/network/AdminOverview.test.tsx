import { expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@/__tests__/setup/renderWithProviders'
import { installFreshMocks, vm, web, db } from '@/app/(dashboard)/automation/network/components/microseg/policyTestKit'
import {
  GUESTS_ROUTE,
  mock,
  policy,
  renderTab,
  reply,
  REVISION_HEAD,
  calls,
} from '@/app/(dashboard)/automation/network/components/microseg/microsegTestKit'
import { flowOf, wouldBlock, SUGGESTIONS } from '@/app/(dashboard)/automation/network/components/microseg/zoneMapTestKit'
import MicrosegTab from '@/app/(dashboard)/automation/network/components/microseg/MicrosegTab'
import { AdminContext } from './NetworkShell'

installFreshMocks()
function mount(empty = false) {
  mock.routes['GET /policy'] = () =>
    reply(
      200,
      empty ? policy({ zones: [], flows: [] }) : policy({ zones: [web(), db()], flows: [flowOf('f1')], last_revision: REVISION_HEAD })
    )
  mock.routes['GET ' + GUESTS_ROUTE] = () => reply(200, { data: { vms: [vm(100, 'web-1', ['zone-web']), vm(200, 'db-1', ['zone-db'])] } })
  mock.routes[SUGGESTIONS] = () => reply(200, { suggestions: empty ? [] : [wouldBlock('s1')], limit: 200, offset: 0 })
  renderTab(
    <AdminContext.Provider value={{ value: 0, ipsets: [], command: null, request: vi.fn(), navigate: vi.fn(), flowsLicensed: true }}>
      <MicrosegTab connectionId='c1' subTab='overview' onSubTabChange={vi.fn()} />
    </AdminContext.Provider>
  )
}
it('starts the guide only for an empty policy and lets the reader skip it', async () => {
  mount(true)
  fireEvent.click(await screen.findByRole('button', { name: /Skip/ }))
  expect(await screen.findByRole('button', { name: 'Blast radius' })).toBeDisabled()
})
it('keeps the start across map views and asks before drafting a removal', async () => {
  mount()
  expect(await screen.findByRole('button', { name: 'Blast radius' })).toBeEnabled()
  expect(screen.queryByText(/Initial setup/)).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Blast radius' }))
  fireEvent.click(screen.getByRole('button', { name: 'VM' }))
  expect(await screen.findByText('web-1')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Flow volume' }))
  await waitFor(() => expect(screen.getByRole('button', { name: 'Draft rule removal' })).toBeEnabled())
  fireEvent.click(screen.getByRole('button', { name: 'Draft rule removal' }))
  expect(await screen.findByRole('dialog')).toBeTruthy()
  expect(calls('DELETE /flows/f1')).toHaveLength(0)
})
