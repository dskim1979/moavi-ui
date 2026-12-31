import { cleanup } from '@testing-library/react'
import { afterEach, it, expect, vi } from 'vitest'
import { renderWithProviders, screen, fireEvent, within, waitFor } from '@/__tests__/setup/renderWithProviders'
import TemplateOverview from './TemplateOverview'

vi.mock('@/contexts/TenantContext', () => ({
  useTenant: () => ({ currentTenant: { id: 'default' }, isProvider: true, loading: false })
}))
vi.mock('@/contexts/RBACContext', () => ({ useRBAC: () => ({ hasPermission: () => false }) }))
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: vi.fn() }) }))
vi.mock('./CreateBlueprintDialog', () => ({ default: () => null }))
vi.mock('./CustomImageDialog', () => ({ default: () => null }))
vi.mock('./DeploymentDetailDialog', () => ({ default: () => null }))

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it('opens the linked blueprint panel and filters real deployment rows without granting retry', async () => {
  const rows = ['creating', 'failed', 'completed'].map((status, i) => ({
    id: 'job' + i,
    vmName: 'worker' + i,
    node: 'node1',
    status,
    vmid: i
  }))
  vi.stubGlobal('fetch', async (url: string) =>
    Response.json({ data: url.includes('/deployments') ? rows : url.endsWith('/catalog') ? { images: [] } : [] })
  )
  const resume = vi.fn()
  renderWithProviders(
    <TemplateOverview
      revision={0}
      tab='blueprints'
      reload={vi.fn()}
      resume={resume}
      onImage={undefined}
      onBlueprint={undefined}
      onRetry={undefined}
    />
  )
  await screen.findByText('Deploying worker0')
  await waitFor(() => expect(document.activeElement?.id).toBe('blueprints'))
  expect(screen.queryByText('Retry')).toBeNull()
  fireEvent.click(screen.getByText('Deploying worker0'))
  expect(resume).toHaveBeenCalledWith('job0')
  fireEvent.click(screen.getByText('View list'))
  const table = within(document.getElementById('deployments')!)
  expect(await table.findByText('worker1')).toBeTruthy()
  expect(table.queryByText('worker0')).toBeNull()
  expect(table.queryByText('worker2')).toBeNull()
})
