// MOAVI VMware 호스트 이동 창 — 고를 수 없는 호스트, 호스트별 데이터스토어, 사전 검사 통과 전에는 이동 버튼 꺼짐, 작업 센터 등록
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/vmware/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, waitFor } from '@testing-library/react'

import { renderWithProviders, screen } from '@/__tests__/setup/renderWithProviders'

const addTask = vi.fn()
vi.mock('@/contexts/ProxCenterTasksContext', () => ({ useProxCenterTasks: () => ({ addTask }) }))
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: () => {} }) }))

import MoaviVmwareHostMove, { defaultDatastore, usableDatastores } from './MoaviVmwareHostMove'
import { canHostMove } from './MoaviVmwareActions'

const GB = 1024 ** 3
const h = (mor: string, over: Record<string, unknown> = {}) => ({ mor, name: `esx-${mor}`, cluster: 'Prod', connection: 'connected', maintenance: false, memFreeBytes: 32 * GB, memTotalBytes: 64 * GB, vmotion: true, current: false, blockers: [], datastores: ['ds-1'], ...over })
const options = {
  vm: { mor: 'vm-42', name: 'web01', power: 'poweredOn', host: 'host-1', hostName: 'esx-host-1', memMb: 4096, datastores: ['ds-1'] },
  hosts: [h('host-1', { current: true, blockers: ['current'] }), h('host-2', { datastores: ['ds-2', 'ds-3'] }), h('host-3', { maintenance: true, blockers: ['maintenance'] })],
  datastores: [
    { mor: 'ds-1', name: 'local-1', type: 'VMFS', free: 10 * GB, capacity: 100 * GB, accessible: true },
    { mor: 'ds-2', name: 'local-2', type: 'VMFS', free: 50 * GB, capacity: 100 * GB, accessible: true },
    { mor: 'ds-3', name: 'gone', type: 'NFS', free: 90 * GB, capacity: 100 * GB, accessible: false },
  ],
  running: null,
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); addTask.mockReset() })

describe('helpers', () => {
  it('lists only datastores reachable from the host, defaulting to the current one or the freest', () => {
    expect(usableDatastores(options, 'host-2').map(d => d.mor)).toEqual(['ds-2'])
    expect(defaultDatastore(usableDatastores(options, 'host-1'), ['ds-1'])).toBe('ds-1')
    expect(defaultDatastore(usableDatastores(options, 'host-2'), ['ds-1'])).toBe('ds-2')
  })
  it('offers host move only for vCenter VMware VMs, never vCLS', () => {
    const t = (o: object) => ({ connId: 'c', vm: { mor: 'vm-1', name: 'web', power: 'poweredOn', tools: '' }, isVcenter: true, kind: 'vmware' as const, ...o })
    expect(canHostMove(t({}))).toBe(true)
    expect(canHostMove(t({ isVcenter: false }))).toBe(false)
    expect(canHostMove(t({ kind: 'nutanix' }))).toBe(false)
    expect(canHostMove(t({ vm: { mor: 'vm-2', name: 'vCLS-12ab', power: 'poweredOn', tools: '' } }))).toBe(false)
  })
})

describe('MoaviVmwareHostMove', () => {
  it('needs a passed pre-check before the move button turns on, then puts the move in the Task Center', async () => {
    const fetchMock = vi.fn(async (_u: string, init?: RequestInit) => {
      const body = init?.body ? JSON.parse(String(init.body)) : null
      if (!body) return new Response(JSON.stringify({ data: options }), { status: 200 })
      if (body.action === 'check') return new Response(JSON.stringify({ data: { ok: true, errors: [], warnings: ['slow disk copy'] } }), { status: 200 })
      return new Response(JSON.stringify({ data: { task: 'task-9', vm: 'web01', from: 'esx-host-1', to: 'esx-host-2' } }), { status: 200 })
    })
    vi.stubGlobal('fetch', fetchMock)
    const onClose = vi.fn()
    renderWithProviders(<MoaviVmwareHostMove open connId='c1' vm={{ mor: 'vm-42', name: 'web01' }} onClose={onClose} />)
    await screen.findByTestId('hostmove-hosts')
    const move = screen.getByTestId('hostmove-move-btn')
    expect(move).toBeDisabled()
    fireEvent.click(screen.getByTestId('hostmove-host-host-3')) // 유지보수 — 고를 수 없음
    expect(screen.getByTestId('hostmove-check-btn')).toBeDisabled()
    fireEvent.click(screen.getByTestId('hostmove-host-host-2'))
    fireEvent.click(screen.getByTestId('hostmove-check-btn'))
    await screen.findByText(/slow disk copy/)
    expect(JSON.parse(String(fetchMock.mock.calls[1][1]?.body))).toEqual({ action: 'check', host: 'host-2', datastore: 'ds-2' })
    await waitFor(() => expect(screen.getByTestId('hostmove-move-btn')).not.toBeDisabled())
    fireEvent.click(screen.getByTestId('hostmove-move-btn'))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(addTask).toHaveBeenCalledWith(expect.objectContaining({ id: 'moavi-vmw-move-c1-task-9', status: 'running', statusUrl: '/api/v1/moavi/hv/c1/vms/vm-42/host-move?task=task-9&host=host-2' }))
  })

  it('keeps the move off when the pre-check reports an error', async () => {
    vi.stubGlobal('fetch', vi.fn(async (_u: string, init?: RequestInit) => init?.body
      ? new Response(JSON.stringify({ data: { ok: false, errors: ['Insufficient memory'], warnings: [] } }), { status: 200 })
      : new Response(JSON.stringify({ data: options }), { status: 200 })))
    renderWithProviders(<MoaviVmwareHostMove open connId='c1' vm={{ mor: 'vm-42', name: 'web01' }} onClose={() => {}} />)
    await screen.findByTestId('hostmove-hosts')
    fireEvent.click(screen.getByTestId('hostmove-host-host-2'))
    fireEvent.click(screen.getByTestId('hostmove-check-btn'))
    await screen.findByText(/Insufficient memory/)
    expect(screen.getByTestId('hostmove-move-btn')).toBeDisabled()
  })
})
