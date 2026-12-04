// MOAVI 사이트 복구 > 다른 하이퍼바이저 보호 — 그려지는지 · 테스트 VM 만들기 · 운영으로 전환 확인 입력
import { cleanup, fireEvent, waitFor } from '@testing-library/react'
import { SWRConfig } from 'swr'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { renderWithProviders, screen } from '@/__tests__/setup/renderWithProviders'

vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn() }) }))

import MoaviDrTab from './MoaviDrTab'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const ago = (m: number) => new Date(Date.now() - m * 60_000).toISOString()
const replica = {
  id: 'r1', name: 'erp-db', engine: 'vmware', targetNode: 'pve-1', targetStorage: 'ceph-vm', targetVmid: 9101, hasCopy: true, active: true, diskBytes: 100 * 1024 ** 3,
  storages: ['ceph-vm'], lastSyncAt: ago(30), lastError: null, scheduleText: 'daily at 02:00', nextRunAt: null, rpo: { ok: true, ageSec: 1800, reason: 'ok' }, failover: null, status: 'delta_sync', currentStep: 'replica_idle',
}
const data = {
  licensed: true,
  kpis: { protected: 1, vmware: 1, xcpng: 0, rpoOk: 1, lastDrill: { id: 'd1', state: 'passed', at: ago(60), group: 'ERP', vms: 1, passed: 1 }, nextDrillAt: null, testsRunning: 1, nextExpiry: null },
  groups: [{
    id: 'g1', name: 'ERP', members: [{ jobId: 'r1', delaySec: 0, identity: null, replica }], testNetwork: { mode: 'down' }, testKeepHours: 8, copyStorage: null,
    drill: { enabled: false, schedule: null, network: { mode: 'down' }, keepMinutes: 0, bootTimeoutMin: 10, useIdentity: true }, nextDrillAt: null,
    rpoOk: 1, lastSyncAt: ago(30), lastDrill: { id: 'd1', state: 'passed', at: ago(60) }, drillRunning: false,
  }],
  replicas: [replica],
  tests: [{
    id: 't1', jobId: 'r1', groupId: 'g1', drillId: null, kind: 'test', vmName: 'erp-db-test-1204', node: 'pve-1', vmid: 9201, state: 'ready', phase: 'running', progress: null,
    network: { mode: 'bridge', bridge: 'vmbr9', vlan: 99 }, method: 'rbd', expiresAt: ago(-120), createdAt: ago(10), createdBy: 'admin', error: null, lastLog: null,
  }],
  drills: [{ id: 'd1', groupId: 'g1', groupName: 'ERP', trigger: 'schedule', state: 'passed', startedAt: ago(70), finishedAt: ago(60), results: [{ jobId: 'r1', vmName: 'erp-db', ok: true, bootSec: 40, agent: true, note: null }], error: null }],
}
const options = {
  name: 'erp-db', isWindows: false, guestOs: 'Rocky 9', diskBytes: 100 * 1024 ** 3, replicaStorages: [{ id: 'ceph-vm', type: 'rbd', method: 'rbd' }],
  storages: [{ id: 'ceph-vm', type: 'rbd', shared: true, availBytes: 1e12, volumeChain: false }, { id: 'san-lvm', type: 'lvm', shared: true, availBytes: 1e12, volumeChain: true }],
  bridges: ['vmbr0', 'vmbr9'], nics: [{ index: 0, mac: '00:50:56:00:00:01', bridge: 'vmbr0', vlan: null }],
}

function stub() {
  const posts: any[] = []
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === 'POST') { posts.push(JSON.parse(String(init.body))); return new Response(JSON.stringify({ data: { id: 'x' } }), { status: 200 }) }
    if (url.includes('options=')) return new Response(JSON.stringify({ data: options }), { status: 200 })
    if (url.includes('drill=')) return new Response(JSON.stringify({ data: { ...data.drills[0], tests: [] } }), { status: 200 })
    return new Response(JSON.stringify({ data }), { status: 200 })
  }))
  return posts
}
const wrap = () => <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0, revalidateOnMount: true }}><MoaviDrTab /></SWRConfig>

describe('MoaviDrTab', () => {
  it('shows groups, test VMs and drills, and opens the drill report', async () => {
    stub()
    renderWithProviders(wrap())
    expect(await screen.findByText(/erp-db-test-1204/)).toBeInTheDocument()
    expect(screen.getAllByText('ERP').length).toBeGreaterThan(0)
    fireEvent.click(screen.getAllByRole('button', { name: /보고서|Report/ })[0])
    expect(await screen.findByText(/1대 중 1대 통과|1 of 1 passed/)).toBeInTheDocument()
  })

  it('creates a test VM for one replica with the chosen network', async () => {
    const posts = stub()
    renderWithProviders(wrap())
    await screen.findByText(/erp-db-test-1204/)
    // 그룹 줄의 '테스트 VM'
    fireEvent.click(screen.getAllByRole('button', { name: /^(테스트 VM|Test VM)$/ })[0])
    await screen.findByText(/그룹 전체|whole group/)
    fireEvent.click(screen.getByRole('button', { name: /^(만들기|Create)$/ }))
    await waitFor(() => expect(posts[0]).toMatchObject({ action: 'groupTest', groupId: 'g1', network: { mode: 'down' }, keepHours: 8 }))
  })

  it('asks for the VM id before promoting a test VM', async () => {
    const posts = stub()
    renderWithProviders(wrap())
    await screen.findByText(/erp-db-test-1204/)
    fireEvent.click(screen.getByRole('button', { name: /운영으로 전환|Promote to production/ }))
    const go = await screen.findAllByRole('button', { name: /운영으로 전환|Promote to production/ })
    const confirmBtn = go[go.length - 1]
    expect(confirmBtn).toBeDisabled()
    fireEvent.change(screen.getByLabelText(/9201/), { target: { value: '9201' } })
    expect(confirmBtn).not.toBeDisabled()
    fireEvent.click(confirmBtn)
    await waitFor(() => expect(posts[0]).toMatchObject({ action: 'promoteTest', id: 't1', confirm: '9201' }))
  })
})
