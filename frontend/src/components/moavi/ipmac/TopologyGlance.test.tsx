import { cleanup } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { within, fireEvent, renderWithProviders, screen } from '@/__tests__/setup/renderWithProviders'
import MoaviIpMacTab from './MoaviIpMacTab'
import { viewOf } from './MoaviTopologyTabs'

vi.mock('@/hooks/useSWRFetch', () => ({
  useSWRFetch: () => ({ data: { data: { clusters: [{ id: 'c', name: 'Lab', nodes: [{node:'node1'}] }] } } })
}))

afterEach(() => {cleanup(); vi.unstubAllGlobals()})

it('keeps old network and IP links, with the retired map pointing to infrastructure', () => {
  expect(['network','ipam','geo','other'].map(viewOf)).toEqual(['network','ipam','infra','infra'])
})

it('shares the search fields, compares duplicates and switches to missing addresses', async () => {
  const vms = ['first','second','third'].map((name,i)=>({vmid:i+1, name, node:'node1', connId:'c', ips:i===2?[]:['10.0.0.1']}))
  vi.stubGlobal('fetch', async (url:string) => Response.json({data:url.includes('/vms')?{vms}:[]}))
  renderWithProviders(<MoaviIpMacTab>{()=> <div id='infra'/>}</MoaviIpMacTab>)
  fireEvent.click(await screen.findByText('Compare'))
  expect(screen.getAllByDisplayValue('10.0.0.1')).toHaveLength(2)
  expect(within(screen.getByRole('table')).queryByText('third')).toBeNull()
  fireEvent.click(screen.getByText('View list'))
  expect(within(screen.getByRole('table')).getByText('third')).toBeTruthy()
  expect(screen.queryByText('first')).toBeNull()
})
