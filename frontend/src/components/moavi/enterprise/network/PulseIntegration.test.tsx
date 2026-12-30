import { expect, it } from 'vitest'
import { fireEvent, screen, waitFor } from '@/__tests__/setup/renderWithProviders'
import { installFreshMocks, vm } from '@/app/(dashboard)/automation/network/components/microseg/policyTestKit'
import { flowOf, setup, wouldBlock } from '@/app/(dashboard)/automation/network/components/microseg/zoneMapTestKit'

installFreshMocks()

it('keeps zone and guest panels, the target lock and path search reachable from the map', async () => {
  localStorage.setItem('microseg.map.view', 'pulse')
  setup({
    vms: [vm(101, 'web-1', ['zone-web'], { ips: ['10.0.0.1'] }), vm(201, 'db-1', ['zone-db'], { ips: ['10.0.0.2'] })],
    flows: [flowOf('f1')],
    suggestions: [wouldBlock('s1', { kind: 'blocked', src_ip: '10.0.0.1', dst_ip: '10.0.0.2', dport: '22', hits: 7 })],
  })
  await screen.findByTestId('pulse-vm-qemu/101')
  fireEvent.click(screen.getByRole('button', { name: /^web — / }))
  expect(await screen.findByTestId('zone-panel-controls')).toBeTruthy()
  fireEvent.click(screen.getByTestId('pulse-vm-qemu/101'))
  expect(await screen.findByRole('complementary', { name: 'Guest web-1' })).toBeTruthy()
  fireEvent.click(screen.getByTestId('pulse-link-0'))
  expect(await screen.findByTestId('pulse-detail')).toHaveTextContent('SSH 22')
  expect(screen.queryByRole('complementary', { name: 'Guest web-1' })).toBeNull()
  expect(screen.getByText(/^Targeting web-1/)).toBeTruthy()
  fireEvent.click(screen.getByRole('checkbox', { name: 'Blocked' }))
  await waitFor(() => expect(screen.queryByTestId('pulse-detail')).toBeNull())
  expect(JSON.parse(localStorage.getItem('microseg.map.flows')!).blocked).toBe(false)
  fireEvent.change(screen.getByRole('combobox', { name: 'Last seen' }), { target: { value: '1h' } })
  expect(localStorage.getItem('microseg.map.seen')).toBe('1h')
  fireEvent.click(screen.getByTestId('path-open'))
  expect(await screen.findByTestId('path-search')).toBeTruthy()
})
