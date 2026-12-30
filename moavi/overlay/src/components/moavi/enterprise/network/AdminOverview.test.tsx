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
import { within } from '@testing-library/react'
import NetworkShell, { AdminContext } from './NetworkShell'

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
  mock.routes['DELETE /flows/f1'] = () => reply(200, { version: 4 })
  fireEvent.click(screen.getByRole('button', { name: 'Save draft' }))
  await waitFor(() => expect(calls('DELETE /flows/f1')).toHaveLength(1))
  expect(JSON.parse(String(calls('DELETE /flows/f1')[0][1]?.body))).toEqual({ version: 3 })
  expect(calls('POST /apply')).toHaveLength(0)
})

it('opens the shared rule dialog, previews the selected VM and removes it from the draft input', async () => {
  mock.routes['GET /policy'] = () => reply(200, policy({ zones: [web(), db()], last_revision: REVISION_HEAD }))
  mock.routes['GET ' + GUESTS_ROUTE] = () => reply(200, { data: { vms: [vm(100, 'web-1', ['zone-web'], { ips: ['10.0.0.1'] })] } })
  mock.routes[SUGGESTIONS] = () => reply(200, { suggestions: [wouldBlock('s1')], limit: 200, offset: 0 })
  renderTab(
    <NetworkShell
      title='Network'
      connectionId='c1'
      ipsets={[]}
      value={0}
      onChange={vi.fn()}
      refresh={vi.fn()}
      flowsLicensed
      loading={false}
      actions={null}
    >
      <MicrosegTab connectionId='c1' subTab='overview' onSubTabChange={vi.fn()} />
    </NetworkShell>
  )
  await screen.findByRole('button', { name: 'Blast radius' })
  fireEvent.click(screen.getByRole('button', { name: 'Create rule' }))
  const dialog = within(await screen.findByRole('dialog'))
  fireEvent.click(dialog.getAllByRole('button', { name: 'VM' })[0])
  const box = await dialog.findByRole('checkbox', { name: /web-1/ })
  fireEvent.click(box)
  expect(box).toBeChecked()
  expect(dialog.getAllByText('10.0.0.1/32').length).toBeGreaterThan(0)
  fireEvent.mouseDown(dialog.getAllByRole('combobox')[0])
  fireEvent.click(await screen.findByRole('option', { name: /db/ }))
  expect(await dialog.findByText(/10.0.0.1 → 10.0.0.2/)).toBeTruthy()
  fireEvent.click(dialog.getByTestId('CancelIcon'))
  expect(box).not.toBeChecked()
  expect(dialog.getByRole('button', { name: 'Save draft' })).toBeDisabled()
  expect(calls('POST /flows')).toHaveLength(0)
})

it('returns from monitoring to the same selected map without exposing legacy views',async()=>{
  mock.routes['GET /traffic*'] = () => reply(200, { buckets: [] })
  mock.routes['GET /events*'] = () => reply(200, { events: [] })
  mount()
  fireEvent.click(await screen.findByRole('button',{name:'VM'}))
  fireEvent.keyDown(window,{key:'f'})
  fireEvent.keyDown(await screen.findByTestId('pulse-noc'),{key:'Escape'})
  await waitFor(()=>expect(screen.queryByTestId('pulse-noc')).toBeNull())
  expect(screen.getByRole('button',{name:'VM'})).toHaveAttribute('aria-pressed','true')
})
