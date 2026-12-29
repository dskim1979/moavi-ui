import { expect, it } from 'vitest'
import { pairSnapshots } from './SnapshotsTab'
import type { ReplicationJob } from '@/lib/orchestrator/site-recovery.types'

const job = { id: 'job', vm_ids: [105], vmid_prefix: 9, source_cluster: 'a', target_cluster: 'b' } as ReplicationJob
const source = {
  job_id: 'job', cluster_id: 'a', side: 'source', pool: 'one', image: 'vm-105-disk-0', snapshot: 'mirror',
  cluster_name: 'A', is_orphan: false, created_ts: 100, created_iso: '', provisioned_bytes: 1024
} as const
const target = { ...source, cluster_id: 'b', side: 'target', pool: 'two', image: 'vm-9105-disk-0', created_ts: 101 } as const

it('pairs the same job, disk and snapshot even when timestamps differ', () => {
  expect(pairSnapshots([source, target, { ...source, job_id: 'other' }, { ...target, is_orphan: true }], job)).toEqual([[source, target]])
})
it('keeps ambiguous disks and single sides separate even at the same time', () => {
  const rows = [source, target, { ...target, pool: 'other' }, { ...source, image: 'vm-105-disk-1' }, { ...source, snapshot: 'old' }]
  expect(pairSnapshots(rows, job)).toEqual(rows.map(row => [row]))
})

import { afterEach, vi } from 'vitest'
import { cleanup, fireEvent, screen, within } from '@testing-library/react'
import { renderWithProviders } from '@/__tests__/setup/renderWithProviders'
import SnapshotsTab from './SnapshotsTab'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it('shows two accessible checks, reveals only the chosen side and never offers deletion', async () => {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => new Response(JSON.stringify(url.includes('/usage?') ? { used_bytes: 256 } : [target, source]))))
  renderWithProviders(<SnapshotsTab job={{ ...job, name: 'Production' }} connections={[{ id: 'a', name: 'Origin' }, { id: 'b', name: 'Backup' }]} />)
  const table = await screen.findByRole('table')
  expect(within(table).getAllByRole('row')).toHaveLength(2)
  expect(screen.queryByText('mirror')).toBeNull()
  fireEvent.click(within(table).getByRole('button', { name: 'Recovery target' }))
  expect(await screen.findByText('two/vm-9105-disk-0')).toBeInTheDocument()
  fireEvent.click(within(table).getByRole('button', { name: 'Source' }))
  expect(screen.getByText('one/vm-105-disk-0')).toBeInTheDocument()
  expect(screen.queryByText('two/vm-9105-disk-0')).toBeNull()
  expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull()
})
