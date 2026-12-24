// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const trackTask = vi.fn()
vi.mock('next-intl', () => ({ useLocale: () => 'ko', useTranslations: () => (k: string) => k }))
vi.mock('@/hooks/useTaskTracker', () => ({ useTaskTracker: () => ({ trackTask }) }))
vi.mock('@/lib/tasks/taskViewer', () => ({ openTaskViewer: vi.fn() }))

import MoaviContainerMove from './MoaviContainerMove'

const source = { name: 'web', running: true, storages: ['local-zfs'], bridges: ['vmbr0'] }
let blockers: unknown[] = []
let postFails = false
const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
  const json = (data: unknown) => new Response(JSON.stringify({ data }), { status: 200 })
  if (url.startsWith('/api/v1/connections')) return json([{ id: 'a', type: 'pve', name: '본사' }, { id: 'b', type: 'pve', name: '재해복구' }])
  if (init?.method === 'POST' && postFails) return new Response(JSON.stringify({ error: 'Number 101 is already used on the target cluster', code: 'vmidUsed', vmid: 101 }), { status: 409 })
  if (init?.method === 'POST') return json({ upid: 'UPID:pve1:x' })
  const target = { nodes: [{ node: 'dr1', online: true }], storages: url.includes('targetNode') ? [{ storage: 'tank', type: 'zfspool', avail: 1e12 }] : [], bridges: url.includes('targetNode') ? ['vmbr0', 'vmbr1'] : [], vmid: 101 }

  return json({ source, blockers, ...(url.includes('targetConnectionId') ? { target } : {}) })
})

async function choose(label: string, option: RegExp) {
  fireEvent.mouseDown(await screen.findByRole('combobox', { name: label }))
  fireEvent.click(await screen.findByRole('option', { name: option }))
}

describe('container move', () => {
  afterEach(cleanup)
  beforeEach(() => { blockers = []; postFails = false; fetchMock.mockClear(); trackTask.mockClear(); vi.stubGlobal('fetch', fetchMock) })

  it('starts only after the downtime is acknowledged, with a target for each storage and network', async () => {
    render(<MoaviContainerMove connId='a' node='pve1' vmid='101' />)
    fireEvent.click(screen.getByRole('button', { name: '컨테이너 옮기기' }))
    await waitFor(() => expect(screen.queryByRole('progressbar')).toBeNull())
    await choose('대상 클러스터', /재해복구/)
    await choose('대상 서버', /dr1/)
    const agree = await screen.findByRole('checkbox', { name: /멈추는 것을 확인/ })
    const start = screen.getByRole('button', { name: '옮기기 시작' }) as HTMLButtonElement
    expect(start.disabled).toBe(true)
    fireEvent.click(agree)
    await waitFor(() => expect(start.disabled).toBe(false))
    fireEvent.click(start)
    await waitFor(() => expect(trackTask).toHaveBeenCalled())
    const body = JSON.parse(String(fetchMock.mock.calls.find(([, i]) => i?.method === 'POST')![1]!.body))
    expect(body).toMatchObject({ connectionId: 'a', targetConnectionId: 'b', targetNode: 'dr1', targetVmid: 101, storageMap: { 'local-zfs': 'tank' }, bridgeMap: { vmbr0: 'vmbr0' }, deleteSource: false })
  })

  it('shows what has to be cleared and offers no target', async () => {
    blockers = [{ code: 'snapshots', detail: 'before-update' }]
    render(<MoaviContainerMove connId='a' node='pve1' vmid='101' />)
    fireEvent.click(screen.getByRole('button', { name: '컨테이너 옮기기' }))
    expect(await screen.findByText(/스냅샷을 지워야 합니다: before-update/)).toBeTruthy()
    expect(screen.getByRole('combobox', { name: '대상 클러스터' }).getAttribute('aria-disabled')).toBe('true')
  })

  it('explains a taken number in Korean instead of the server sentence', async () => {
    postFails = true
    render(<MoaviContainerMove connId='a' node='pve1' vmid='101' />)
    fireEvent.click(screen.getByRole('button', { name: '컨테이너 옮기기' }))
    await waitFor(() => expect(screen.queryByRole('progressbar')).toBeNull())
    await choose('대상 클러스터', /재해복구/)
    await choose('대상 서버', /dr1/)
    fireEvent.click(await screen.findByRole('checkbox', { name: /멈추는 것을 확인/ }))
    const start = screen.getByRole('button', { name: '옮기기 시작' }) as HTMLButtonElement
    await waitFor(() => expect(start.disabled).toBe(false))
    fireEvent.click(start)
    expect(await screen.findByText(/이미 101번을 쓰고 있습니다/)).toBeTruthy()
    expect(screen.queryByText(/already used/)).toBeNull()
    expect(trackTask).not.toHaveBeenCalled()
  })
})
