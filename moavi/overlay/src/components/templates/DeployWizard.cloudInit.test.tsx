// MOAVI — VM 배포 창의 초기 설정: 마지막에 고친 주소가 그대로 나가고, 앞 VM 의 값이 남지 않음
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/templates/ 로 복사합니다. 수정은 moavi/overlay 에서.
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup } from '@testing-library/react'
import { renderWithProviders, screen, userEvent, waitFor } from '@/__tests__/setup/renderWithProviders'
import { server, http, HttpResponse } from '@/__tests__/setup/msw-server'

vi.mock('@/contexts/TenantContext', () => ({ useTenant: () => ({ currentTenant: { id: 'default', name: 'Provider' }, loading: false, isFullClusterView: true }) }))
vi.mock('@/contexts/RBACContext', () => ({ useRBAC: () => ({ hasPermission: () => true, hasPermissionOn: () => true, isAdmin: true, permissions: [] }) }))
vi.mock('./DeploymentProgress', () => ({ default: () => <div>started</div> }))
import DeployWizard from './DeployWizard'

const image = {
  slug: 'u', name: 'Ubuntu', vendor: 'ubuntu', version: '24.04', arch: 'amd64', format: 'qcow2', downloadUrl: '', checksumUrl: null,
  defaultDiskSize: '20G', minMemory: 128, recommendedMemory: 2048, minCores: 1, recommendedCores: 2, ostype: 'l26', tags: [],
} as any
afterEach(cleanup)

const next = async () => {
  const b = screen.getByRole('button', { name: 'Next' })
  await waitFor(() => expect(b).toBeEnabled())
  await userEvent.click(b)
}
const retype = async (label: string | RegExp, value: string) => {
  const f = screen.getByLabelText(label)
  await userEvent.clear(f)
  await userEvent.type(f, value)
}

it('sends the address typed last, and starts the next VM empty', async () => {
  let posted: any = null
  server.use(
    http.get('*/api/v1/connections', () => HttpResponse.json({ data: [{ id: 'c1', name: 'PVE' }] })),
    http.get('*/api/v1/admin/vdcs', () => HttpResponse.json({ data: [] })),
    http.get('*/api/v1/vdcs', () => HttpResponse.json({ data: [] })),
    http.get('*/api/v1/connections/:id/nodes', () => HttpResponse.json({ data: [{ node: 'pve1', status: 'online', cpu: 0.1, maxcpu: 4, mem: 1, maxmem: 10 }] })),
    http.get('*/api/v1/connections/:id/cluster/nextid', () => HttpResponse.json({ data: 120 })),
    http.get('*/api/v1/connections/:id/network-choices', () => HttpResponse.json({ data: [{ name: 'vmbr0', kind: 'bridge', displayName: 'vmbr0' }] })),
    http.get('*/api/v1/connections/:id/nodes/:node/storages', ({ request }) => HttpResponse.json({ data: new URL(request.url).searchParams.get('content') === 'iso' ? [] : [{ storage: 'local', type: 'dir', content: 'images', active: 1, enabled: 1, shared: 0, avail: 0, total: 0 }] })),
    http.post('*/api/v1/templates/deploy', async ({ request }) => { posted = await request.json(); return HttpResponse.json({ data: { deploymentId: 'd1', vmid: 120 } }) }),
  )
  const wizard = (open: boolean) => <DeployWizard open={open} image={image} onClose={() => {}} />
  const view = renderWithProviders(wizard(true))
  const toCloudInit = async (name: string) => {
    await next()
    await userEvent.type(await screen.findByLabelText('VM Name'), name)
    await next()
    await next()
    await screen.findByLabelText(/^IP/)
  }

  await toCloudInit('w01')
  await retype(/^IP/, '192.168.0.181/24')
  await retype('Gateway', '192.168.0.1')
  await retype(/^User/, 'ubuntu')
  // 주소만 마지막에 고침 — 예전에는 앞서 넣은 181 이 나갔음
  await retype(/^IP/, '192.168.0.182/24')
  await next()
  await userEvent.click(await screen.findByRole('button', { name: 'Deploy Now' }))
  await waitFor(() => expect(posted?.cloudInit?.ipconfig0).toBe('ip=192.168.0.182/24,gw=192.168.0.1'))

  view.rerender(wizard(false))
  view.rerender(wizard(true))
  await toCloudInit('w02')
  expect(screen.getByLabelText(/^IP/)).toHaveValue('')
  expect(screen.getByLabelText('Gateway')).toHaveValue('')
  expect(screen.getByLabelText(/^User/)).toHaveValue('')
})
