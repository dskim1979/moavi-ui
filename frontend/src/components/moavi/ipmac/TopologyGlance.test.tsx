import NetworkCards from './NetworkCards'
import type { InventoryCluster } from '@/app/(dashboard)/infrastructure/topology/types'

import { cleanup } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { within, fireEvent, renderWithProviders, screen } from '@/__tests__/setup/renderWithProviders'
import MoaviIpMacTab from './MoaviIpMacTab'
import { viewOf } from './MoaviTopologyTabs'

vi.mock('@/hooks/useSWRFetch', () => ({
  useSWRFetch: () => ({
    data: {
      data: {
        clusters: [{ id: 'c', name: 'Lab', nodes: [{ node: 'node1' }] }]
      }
    }
  })
}))

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it('keeps old network and IP links, with the retired map pointing to infrastructure', () => {
  expect(['network', 'ipam', 'geo', 'other'].map(viewOf)).toEqual(['network', 'ipam', 'infra', 'infra'])
})

it('shares the search fields, compares duplicates and switches to missing addresses', async () => {
  const vms = ['first', 'second', 'third'].map((name, i) => ({
    vmid: i + 1,
    name,
    node: 'node1',
    connId: 'c',
    ips: i === 2 ? [] : ['10.0.0.1']
  }))
  vi.stubGlobal('fetch', async (url: string) => Response.json({ data: url.includes('/vms') ? { vms } : [] }))
  renderWithProviders(<MoaviIpMacTab>{() => <div id='infra' />}</MoaviIpMacTab>)
  fireEvent.click(await screen.findByText('Compare'))
  expect(screen.getAllByDisplayValue('10.0.0.1')).toHaveLength(2)
  expect(within(screen.getByRole('table')).queryByText('third')).toBeNull()
  fireEvent.click(screen.getByText('View list'))
  expect(within(screen.getByRole('table')).getByText('third')).toBeTruthy()
  expect(screen.queryByText('first')).toBeNull()
})

it('counts each VM once per bridge, opens its addresses, and retains the network diagram', async () => {
  const connections: InventoryCluster[] = [
    {
      id: 'c',
      name: 'Lab',
      status: 'online',
      type: 'pve',
      isCluster: true,
      nodes: [
        {
          node: 'n',
          status: 'online',
          guests: [
            {
              node: 'n',
              name: 'one',
              vmid: 1,
              status: 'running',
              type: 'qemu'
            },
            {
              node: 'n',
              name: 'two',
              vmid: 2,
              status: 'stopped',
              type: 'qemu'
            }
          ]
        }
      ]
    }
  ]
  const networkMap = new Map([
    [
      'c:qemu:n:1',
      ['vmbr0', 'vmbr0', 'vmbr1'].map((bridge, i) => ({
        bridge,
        ip: '10.0.0.' + (i + 1),
        cidr: 24,
        vlanTag: 2,
        segment: {
          key: 'vlan-2',
          label: 'VLAN 2',
          tag: 2,
          vlan: 2,
          bridgeLabel: bridge
        }
      }))
    ]
  ])
  renderWithProviders(
    <NetworkCards
      connections={connections}
      hv={[]}
      networkMap={networkMap}
      filters={{ vmStatus: 'running', vmThreshold: 8 }}
      busy={false}
      toolbar={<span>Tools</span>}
    >
      <div>Flow</div>
    </NetworkCards>
  )
  expect(screen.getAllByText(/VMs 1/)).toHaveLength(2)
  expect(screen.queryByText('two')).toBeNull()
  fireEvent.click(screen.getByText('10.0.0.1, 10.0.0.2'))
  const dialog = within(screen.getByRole('dialog'))
  expect(dialog.getByText(/10.0.0.1, 10.0.0.2/)).toBeTruthy()
  expect(dialog.getByRole('link').getAttribute('href')).toContain('vmid=1')
  fireEvent.click(dialog.getByText('Close'))
  fireEvent.click(await screen.findByRole('button', { name: 'Show diagram' }))
  expect(screen.getByText('Flow')).toBeTruthy()
  expect(screen.getByText('Tools')).toBeTruthy()
})
