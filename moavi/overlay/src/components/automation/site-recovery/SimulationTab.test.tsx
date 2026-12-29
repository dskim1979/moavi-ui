import { afterEach, expect, it, vi } from 'vitest'
import { cleanup } from '@testing-library/react'

import { renderWithProviders, screen, userEvent, within } from '@/__tests__/setup/renderWithProviders'
import SimulationTab from './SimulationTab'

vi.mock('@/hooks/useRefreshInterval', () => ({ useRefreshInterval: () => 30000 }))
vi.mock('swr', async importOriginal => ({ ...await importOriginal<typeof import('swr')>(), default: (key: string) => key !== '/api/v1/inventory' ? {} : {
  data: { data: { clusters: [{ id: 'src', nodes: ['node-a','node-b'].map((node,i) => ({
    node, status: 'online', maxcpu: 8, cpu: 0.1, maxmem: 8 * 1024 ** 3, mem: 1024 ** 3,
    guests: i ? [] : [{ vmid: 101, name: 'vm-a', status: 'running', type: 'qemu', maxcpu: 2, maxmem: 2 * 1024 ** 3 }]
  })) }] } }
} }))

afterEach(cleanup)

it('compares placement after a node outage, filters lost VMs and resets the scenario', async () => {
  renderWithProviders(<SimulationTab connections={[{ id: 'src', name: 'Source' }]} isEnterprise />)
  await userEvent.click(screen.getByRole('combobox'))
  await userEvent.click(await screen.findByRole('option', { name: 'Source' }))
  const first = screen.getByRole('button', { name: 'node-a' })
  expect(screen.queryByRole('table')).toBeNull()
  first.focus()
  await userEvent.keyboard('{Enter}')
  expect(first).toHaveAttribute('aria-pressed','true')
  const table = screen.getByRole('table')
  expect(within(table).getByText('vm-a').closest('tr')).toHaveTextContent('node-b')
  await userEvent.click(within(table).getByText('vm-a'))
  expect(within(table).getByText('node-a → node-b')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: /Search and filters/ }))
  await userEvent.click(screen.getByRole('button', { name: /Lost VMs/ }))
  expect(within(table).queryByText('vm-a')).not.toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'node-b' }))
  expect(within(table).getByText('vm-a')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Reset all' }))
  expect(first).toHaveAttribute('aria-pressed','false')
  expect(screen.queryByRole('table')).not.toBeInTheDocument()
})
