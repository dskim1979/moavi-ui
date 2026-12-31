import type { ReactNode } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup } from '@testing-library/react'
import { renderWithProviders, screen, fireEvent, within } from '@/__tests__/setup/renderWithProviders'
import JobsPage from '@/app/(dashboard)/operations/task-center/page'

vi.mock('@/contexts/PageTitleContext', () => ({ usePageTitle: () => ({ setPageInfo: vi.fn() }) }))
vi.mock('@/contexts/LicenseContext', () => ({
  Features: { TASK_CENTER: 'task_center' },
  useLicense: () => ({ hasFeature: () => true })
}))
vi.mock('@/components/guards/EnterpriseGuard', () => ({ default: ({ children }: { children: ReactNode }) => children }))
vi.mock('@/contexts/ProxCenterTasksContext', () => ({ useProxCenterTasks: () => ({ restoreTask: vi.fn() }) }))
vi.mock('@/contexts/RBACContext', () => ({ useRBAC: () => ({ hasPermission: () => false }) }))
vi.mock('@/components/tasks/JobDetailDialog', () => ({
  default: ({ open, job }: { open: boolean; job: { id: string } }) => (open ? <div>Job {job.id}</div> : null)
}))
vi.mock('@/components/TaskDetailDialog', () => ({
  default: ({ task }: { task: { node: string } }) => <div>Log {task.node}</div>
}))
const data = [
  {
    id: '1',
    type: 'rolling_update',
    name: 'Rolling',
    status: 'paused',
    metadata: { pendingApproval: 'n1', completedNodes: 1, totalNodes: 2 }
  },
  {
    id: '2',
    type: 'drs',
    name: 'DRS failure',
    status: 'failed',
    metadata: { error: 'No RAM', taskId: 'UPID:n2:1', connectionId: 'c' }
  },
  { id: '3', type: 'migration', name: 'First copy', status: 'pending', metadata: { replica: true } },
  { id: '4', type: 'migration', name: 'Move', status: 'queued' },
  { id: '5', type: 'replication', name: 'Cancelled sync', status: 'cancelled' }
]
vi.mock('@/hooks/useJobs', () => ({
  useJobs: () => ({
    data: { data, stats: { total: 123, running: 0, success: 118, failed: 2, paused: 1, pending: 2 } },
    mutate: vi.fn()
  })
}))
afterEach(cleanup)

it('keeps server totals separate from the loaded type counts and separates replicas from migrations', () => {
  renderWithProviders(<JobsPage />)
  expect(screen.getByText('123')).toBeVisible()
  expect(screen.getByText(/^Only the latest \d+ read: approvals unknown$/)).toBeVisible()
  expect(screen.getByText(/^Only the latest \d+ read: failed and cancelled not split$/)).toBeVisible()
  const grid = within(screen.getByRole('grid'))
  fireEvent.click(screen.getByRole('button', { name: /Proxmox replica 1/i }))
  expect(grid.getByText('First copy')).toBeInTheDocument()
  expect(grid.queryByText('Move')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: /Proxmox replica 1/i }))
  fireEvent.change(screen.getByRole('combobox', { name: 'Group by' }), { target: { value: 'type' } })
  expect(document.querySelector('[data-group="Proxmox replica"]')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: /Failed or cancelled 2/i }))
  expect(grid.getByText('No RAM')).toBeVisible()
  expect(grid.getByText('Cancelled sync')).toBeVisible()
  expect(grid.queryByText('Move')).toBeNull()
})
it('opens the UPID log and the rolling approval review without executing actions', () => {
  renderWithProviders(<JobsPage />)
  fireEvent.click(screen.getByRole('button', { name: /DRS failure.*No RAM/ }))
  expect(screen.getByText('Log n2')).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: /Review approval/ }))
  expect(screen.getByText('Job 1')).toBeVisible()
})
