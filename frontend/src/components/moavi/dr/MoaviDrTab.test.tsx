// MOAVI 사이트 복구 > 다른 하이퍼바이저 보호 — 그려지는지 · 테스트 VM 만들기 · 운영으로 전환 확인 입력
import { cleanup, fireEvent, waitFor, within } from '@testing-library/react'
import { createTheme, ThemeProvider } from '@mui/material/styles'
import { SWRConfig } from 'swr'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { renderWithProviders, screen } from '@/__tests__/setup/renderWithProviders'

vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn() }) }))

import MoaviDrTab from './MoaviDrTab'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const ago = (m: number) => new Date(Date.now() - m * 60_000).toISOString()
const replica = {
  id: 'r1', name: 'erp-db', engine: 'vmware', targetNode: 'pve-1', targetStorage: 'ceph-vm', targetVmid: 9101, hasCopy: true, active: true, diskBytes: 100 * 1024 ** 3,
  sourceConnectionId: 'vc1', sourceVmId: 'vm-9', storages: ['ceph-vm'], lastSyncAt: ago(30), lastError: null, scheduleText: 'daily at 02:00', nextRunAt: null, rpo: { ok: true, ageSec: 1800, reason: 'ok' }, failover: null, status: 'delta_sync', currentStep: 'replica_idle',
}
const data = {
  licensed: true, dashboard: null as any,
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
    if (!url.startsWith('/api/v1/moavi/dr')) return new Response(JSON.stringify({ data: [] }), { status: 200 })  // 복제 설정 창의 클러스터·노드 목록
    if (url.includes('sources=')) return new Response(JSON.stringify({ data: [{ id: 'vc1', name: 'vcenter-01', type: 'vmware', ok: true, vms: [{ mor: 'vm-7', name: 'web-01', power: 'poweredOn' }, { mor: 'vm-9', name: 'erp-db', power: 'poweredOn' }] }] }), { status: 200 })
    if (url.includes('options=')) return new Response(JSON.stringify({ data: options }), { status: 200 })
    if (url.includes('drill=')) return new Response(JSON.stringify({ data: { ...data.drills[0], tests: [] } }), { status: 200 })
    return new Response(JSON.stringify({ data }), { status: 200 })
  }))
  return posts
}
// newJob: 사이트 복구 머리의 '+ 복제 작업 생성' 을 누른 것처럼
const wrap = (view?: any, newJob = 0) => <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0, revalidateOnMount: true }}><MoaviDrTab view={view} newJobSignal={newJob} /></SWRConfig>

/** 위쪽 '+ 복제 작업 생성' 을 누른 것처럼: 0 으로 그린 뒤 1 로 */
function openNewJob() {
  const r = renderWithProviders(wrap('jobs', 0))
  r.rerender(wrap('jobs', 1))
  return r
}

describe('MoaviDrTab', () => {
  it('shows groups, test VMs and drills, and opens the drill report', async () => {
    stub()
    renderWithProviders(wrap())
    fireEvent.click(await screen.findByTestId('dr-go-tests'))
    expect(await within(await screen.findByTestId('dr-test-row-t1')).findByText(/erp-db-test-1204/)).toBeInTheDocument()
    expect(screen.getAllByText('ERP').length).toBeGreaterThan(0)
    fireEvent.click(screen.getByTestId('dr-go-history'))
    fireEvent.click(screen.getAllByRole('button', { name: /보고서|Report/ })[0])
    const report = within(await screen.findByRole('dialog'))
    expect(await report.findByText(/1대 중 1대 통과|1 of 1 passed/)).toBeInTheDocument()
    expect(report.getByText(/VM별 부팅 시간|Boot time by VM/)).toBeInTheDocument()
    expect(report.getByRole('table')).toHaveTextContent('erp-db')
  })

  it('creates a test VM for one replica with the chosen network', async () => {
    const posts = stub()
    renderWithProviders(wrap('plans'))
    fireEvent.click(await screen.findByTestId('dr-plan-g1'))
    // 복구 계획 줄의 '테스트 VM' (작업 전체)
    fireEvent.click((await screen.findAllByRole('button', { name: /^(테스트 VM|Test VM)$/ }))[0])
    await screen.findByText(/작업 전체|whole job/)
    fireEvent.click(screen.getByRole('button', { name: /^(만들기|Create)$/ }))
    await waitFor(() => expect(posts[0]).toMatchObject({ action: 'groupTest', groupId: 'g1', network: { mode: 'down' }, keepHours: 8 }))
  })

  it('creates a single VM from a job in the Korean test list, using the existing replica defaults', async () => {
    const posts = stub()
    renderWithProviders(wrap('simulation'), { locale: 'ko' })
    fireEvent.click(await screen.findByRole('button', { name: '테스트 VM 만들기' }))
    fireEvent.click(await screen.findByRole('menuitem', { name: /ERP · 작업 전체/ }))
    const dialog = within(await screen.findByRole('dialog'))
    fireEvent.mouseDown(dialog.getByRole('combobox', { name: '대상' }))
    fireEvent.click(await screen.findByRole('option', { name: 'erp-db' }))
    expect(await dialog.findByText(/테스트 VM 만들기 — erp-db/)).toBeInTheDocument()
    const submit = dialog.getByRole('button', { name: '만들기' })
    await waitFor(() => expect(submit).toBeEnabled())
    fireEvent.click(submit)
    await waitFor(() => expect(posts[0]).toMatchObject({ action: 'createTest', jobId: 'r1', network: { mode: 'down' }, keepHours: 8, start: true }))
  })

  it('only applies retention after confirming it and keeps the selected test ID', async () => {
    const posts = stub()
    renderWithProviders(wrap('simulation'), { locale: 'ko' })
    fireEvent.click(await screen.findByTestId('dr-go-tests'))
    fireEvent.click(await screen.findByTestId('dr-test-row-t1'))
    fireEvent.mouseDown(await screen.findByRole('combobox', { name: '연장 시간' }))
    fireEvent.click(await screen.findByRole('option', { name: '4시간 뒤' }))
    expect(posts).toEqual([])
    fireEvent.click(screen.getByRole('button', { name: '연장' }))
    await waitFor(() => expect(posts).toEqual([{ action: 'keepTest', id: 't1', keepHours: 4 }]))
  })

  it('preserves the license restrictions for creation, promotion and retention and keeps cleanup available', async () => {
    stub()
    data.licensed = false
    try {
      renderWithProviders(wrap('simulation'), { locale: 'ko' })
      expect(await screen.findByRole('button', { name: '테스트 VM 만들기' })).toBeDisabled()
    fireEvent.click(await screen.findByTestId('dr-go-tests'))
    fireEvent.click(await screen.findByTestId('dr-test-row-t1'))
      expect(screen.getByRole('button', { name: '운영으로 전환' })).toBeDisabled()
      expect(screen.getByRole('button', { name: '연장' })).toBeDisabled()
      expect(screen.getByTestId('dr-test-remove-t1')).toBeEnabled()
    } finally {
      data.licensed = true
    }
  })

  it('searches jobs by node, filters by state and opens a matching row with the keyboard', async () => {
    stub()
    renderWithProviders(wrap('jobs'), { locale: 'ko' })
    fireEvent.click(await screen.findByRole('button', { name: /검색 및 필터|Search and filters/ }))
    const query = within(await screen.findByTestId('dr-job-search')).getByRole('searchbox')
    const filter = within(screen.getByTestId('dr-job-filter')).getByRole('combobox')
    fireEvent.change(query, { target: { value: 'missing' } })
    expect(screen.queryByTestId('dr-job-card-g1')).toBeNull()
    fireEvent.change(query, { target: { value: 'pve-1' } })
    expect(screen.getByTestId('dr-job-card-g1')).toHaveTextContent('ERP')
    fireEvent.change(filter, { target: { value: 'error' } })
    expect(screen.queryByTestId('dr-job-card-g1')).toBeNull()
    fireEvent.change(filter, { target: { value: 'good' } })
    fireEvent.keyDown(screen.getByTestId('dr-job-card-g1'), { key: 'Enter' })
    expect(await screen.findByTestId('dr-job-dialog')).toHaveTextContent('ERP')
  })

  it('removing a test VM asks in the product dialog and names the VM', async () => {
    const posts = stub()
    renderWithProviders(wrap())
    fireEvent.click(await screen.findByTestId('dr-go-tests'))
    fireEvent.click(await screen.findByTestId('dr-test-row-t1'))
    fireEvent.click(await screen.findByTestId('dr-test-remove-t1'))
    const ask = await screen.findByTestId('confirm-dialog')
    expect(ask).toHaveTextContent('Remove the test VM "erp-db-test-1204" (VMID 9201)?')
    fireEvent.click(within(ask).getByRole('button', { name: 'Cancel' }))
    expect(posts.some(p => p.action === 'removeTest')).toBe(false)
    fireEvent.click(screen.getByTestId('dr-test-remove-t1'))
    fireEvent.click(within(await screen.findByTestId('confirm-dialog')).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(posts.find(p => p.action === 'removeTest')).toEqual({ action: 'removeTest', id: 't1' }))
  })

  it('asks for the VM id before promoting a test VM', async () => {
    const posts = stub()
    renderWithProviders(wrap())
    fireEvent.click(await screen.findByTestId('dr-go-tests'))
    fireEvent.click(await screen.findByTestId('dr-test-row-t1'))
    await within(await screen.findByTestId('dr-test-row-t1')).findByText(/erp-db-test-1204/)
    fireEvent.click(screen.getByRole('button', { name: /운영으로 전환|Promote to production/ }))
    const go = await screen.findAllByRole('button', { name: /운영으로 전환|Promote to production/ })
    const confirmBtn = go[go.length - 1]
    expect(confirmBtn).toBeDisabled()
    expect(screen.getByRole('dialog')).toHaveTextContent(/복제는 계속됩니다|Replication from VMware continues/)
    fireEvent.change(screen.getByLabelText(/9201/), { target: { value: '9201' } })
    expect(confirmBtn).not.toBeDisabled()
    fireEvent.click(confirmBtn)
    await waitFor(() => expect(posts[0]).toMatchObject({ action: 'promoteTest', id: 't1', confirm: '9201' }))
  })

  it('there is no separate "protect a VM" button — VMs are added in a replication job', async () => {
    stub()
    renderWithProviders(wrap('jobs'))
    await screen.findByTestId('dr-job-card-g1')
    expect(screen.queryByTestId('dr-add-vm')).toBeNull()
    expect(screen.queryByText(/VM 보호 추가|Protect a VM/)).toBeNull()
  })

  it('in a replication job: picks a source hypervisor and VM, then asks for the target', async () => {
    stub()
    openNewJob()
    fireEvent.click(await screen.findByTestId('dr-group-addnew'))
    const src = await screen.findByTestId('dr-src')
    fireEvent.change(src, { target: { value: 'vc1' } })
    const rows = await screen.findAllByTestId('dr-vm')
    // erp-db 는 이미 복제 중이라 고를 수 없음
    expect(rows.map(r => r.textContent)).toEqual(expect.arrayContaining([expect.stringMatching(/erp-db.*(이미 복제 중|already)/)]))
    fireEvent.click(rows.find(r => /web-01/.test(r.textContent ?? ''))!)
    fireEvent.click(screen.getByTestId('dr-src-next'))
    expect(await screen.findByText(/web-01/)).toBeInTheDocument()
    expect(screen.getByTestId('rep-start')).toBeInTheDocument()
  })

  it('shows the same dashboard as site recovery when there are sites', async () => {
    stub()
    data.dashboard = {
      sites: [{ cluster_id: 'vc1', name: 'vcenter-01', platform: 'vmware', role: 'primary', status: 'online', node_count: 3, vm_count: 40 }, { cluster_id: 'pve', name: 'pve-dr', platform: 'proxmox', role: 'dr', status: 'online', node_count: 4, vm_count: 1 }],
      jobs: [{ id: 'r1', name: 'erp-db', vm_ids: [9101], vm_names: ['erp-db'], tags: [], source_cluster: 'vc1', target_cluster: 'pve', target_pool: 'ceph-vm', storage_engine: 'rbd', status: 'synced', schedule: '', schedule_spec: null, timezone: '', rpo_target: 86400, last_sync: ago(30), retry_count: 0, throughput_bps: 0, rate_limit_mbps: 0, bandwidth_windows: [], network_mapping: {}, progress_percent: 100, created_at: ago(100), updated_at: ago(30), vmid_prefix: 0 }],
      connectivity: 'connected',
      kpis: { protected_vms: 1, unprotected_vms: 39, avg_rpo_seconds: 1800, last_sync: ago(30), replicated_bytes: 0, error_count: 0, total_jobs: 1, rpo_compliance: 100, concurrent_jobs: 0, max_concurrent_jobs: 0 },
      summary: { synced: 1, syncing: 0, pending: 0, error: 0, paused: 0, no_match: 0, partial: 0 },
      activity: [{ timestamp: ago(30), type: 'sync', severity: 'success', message: 'erp-db: 복제 완료' }],
    }
    const theme = createTheme({ palette: { mode: 'dark' } })
    renderWithProviders(<ThemeProvider theme={theme}>{wrap()}</ThemeProvider>)
    // 보호 그룹 카드 — VMware(왼쪽, 원본)에서 Proxmox(오른쪽, DR)로. 양쪽에 같은 서버 아이콘을 쓴다.
    expect(await screen.findByTestId('drcards')).toBeInTheDocument()
    const board = screen.getByTestId('drcards')
    expect(getComputedStyle(board).getPropertyValue('--dash-ink')).toBe(theme.palette.text.primary)
    expect(screen.getByTestId('recovery-flow')).toHaveTextContent('vcenter-01')
    expect(screen.queryByTestId('drcards-panel')).toBeNull()
    fireEvent.click(within(board).getByRole('button', { name: /검색 및 필터|Search and filters/ }))
    fireEvent.click(screen.getByTestId('drcards-row-g1'))
    expect(screen.getByTestId('drcards-sum-total')).toHaveAttribute('aria-pressed', 'true')
    expect(board).toContainElement(document.getElementById('dr-overview-charts'))
    expect(board).toContainElement(screen.getByTestId('drcards-bw'))
    expect(screen.getByTestId('drcards-bw').querySelector('svg')).toBeNull()
    expect(screen.queryByTestId('drcards-view-cards')).toBeNull()
    expect(screen.getByTestId('drcards-act-planned')).toHaveTextContent(/원본은 자동으로 꺼지지 않음|VMware stays on if running/)
    expect(screen.getAllByText(/VMware vSphere/).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/Proxmox VE/).length).toBeGreaterThan(0)
    expect(screen.getByText('erp-db: 복제 완료')).toBeInTheDocument()
    fireEvent.change(within(screen.getByTestId('drcards')).getByRole('searchbox'), { target: { value: 'missing' } })
    expect(screen.queryByTestId('drcards-row-g1')).toBeNull()
    fireEvent.click(screen.getByTestId('drcards-sum-last'))
    expect(screen.getByTestId('drcards-row-g1')).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByTestId('drcards-detail')).toBeInTheDocument()
    data.dashboard = null
  })

  it('edits and deletes a protection group with labelled buttons', async () => {
    const posts = stub()
    renderWithProviders(wrap('jobs'))
    // 카드를 누르면 작업 창 — 편집 · 삭제는 창의 버튼 (Proxmox 복제 작업 창과 같은 자리)
    fireEvent.click(await screen.findByTestId('dr-job-card-g1'))
    expect(await screen.findByTestId('dr-job-dialog')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('dr-group-edit'))
    expect(await screen.findByText(/복제 작업 편집 — 복제 대상 · 복제 정책|Edit replication job/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /^(저장|Save)$/ }))
    await waitFor(() => expect(posts[0]).toMatchObject({ action: 'saveGroup', id: 'g1', name: 'ERP', members: [{ jobId: 'r1' }] }))
    fireEvent.click(screen.getByTestId('dr-group-del'))
    fireEvent.click(await screen.findByTestId('dr-group-del-confirm'))
    await waitFor(() => expect(posts[1]).toMatchObject({ action: 'deleteGroup', id: 'g1' }))
  })

  it('shows one part per tab, like the other protection tabs', async () => {
    stub()
    renderWithProviders(wrap('simulation'))
    fireEvent.click(await screen.findByTestId('dr-go-tests'))
    expect(await within(await screen.findByTestId('dr-test-row-t1')).findByText(/erp-db-test-1204/)).toBeInTheDocument()
    expect(screen.queryByTestId('dr-job-card-g1')).toBeNull()
    expect(screen.queryByTestId('dr-points')).toBeNull()
    cleanup()
    renderWithProviders(wrap('jobs'))
    expect(await screen.findByTestId('dr-job-card-g1')).toBeInTheDocument()
    expect(screen.queryByText(/erp-db-test-1204/)).toBeNull()
  })

  it('distinguishes an unavailable VMware source list from an empty one', async () => {
    stub()
    const fetchData = globalThis.fetch
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) => url.includes('sources=')
      ? Promise.resolve(new Response('{}', { status: 503 })) : fetchData(url, init))
    openNewJob()
    fireEvent.click(await screen.findByTestId('dr-group-addnew'))
    expect(await screen.findByText(/Could not load VMware connections/)).toBeInTheDocument()
    expect(screen.getByTestId('dr-src-next')).toBeDisabled()
  })

  it('protects several VMs at once with the same replica settings', async () => {
    stub()
    openNewJob()
    fireEvent.click(await screen.findByTestId('dr-group-addnew'))
    fireEvent.change(await screen.findByTestId('dr-src'), { target: { value: 'vc1' } })
    await screen.findAllByTestId('dr-vm')
    // erp-db 는 이미 복제 중 → '모두' 는 나머지(web-01)만
    fireEvent.click(screen.getByLabelText(/^(모두|All)$/))
    expect(screen.getByTestId('dr-src-next')).toHaveTextContent(/1/)
    fireEvent.click(screen.getByTestId('dr-src-next'))
    expect(await screen.findByTestId('rep-start')).toBeInTheDocument()
  })

  it('adds several replicated VMs to a group in one go', async () => {
    stub()
    data.replicas = [replica, { ...replica, id: 'r2', name: 'web-01', sourceVmId: 'vm-7' }, { ...replica, id: 'r3', name: 'app-01', sourceVmId: 'vm-8' }] as any
    openNewJob()
    fireEvent.click(await screen.findByTestId('dr-group-pick'))
    fireEvent.click(screen.getByRole('button', { name: /^(모두|All)$/ }))
    fireEvent.click(screen.getByTestId('dr-group-pick-add'))
    const dlg = screen.getByRole('dialog')
    await waitFor(() => expect(within(dlg).getByText('web-01')).toBeInTheDocument())
    expect(within(dlg).getByText('app-01')).toBeInTheDocument()
    data.replicas = [replica] as any
  })

  it('removes a VM from a group right on its row, keeping the rest of the group', async () => {
    const posts = stub()
    renderWithProviders(wrap('jobs'))
    fireEvent.click(within(await screen.findByTestId('dr-job-card-g1')).getByRole('button', { name: 'ERP' }))
    fireEvent.click(await screen.findByTestId('dr-member-remove-r1'))
    fireEvent.click(await screen.findByTestId('dr-member-remove-confirm'))
    await waitFor(() => expect(posts[0]).toMatchObject({ action: 'saveGroup', id: 'g1', name: 'ERP', members: [], testKeepHours: 8 }))
    // + VM 은 그룹 창을 엶
    fireEvent.click(screen.getByTestId('dr-member-add-g1'))
    expect(await screen.findByText(/복제 작업 편집 — 복제 대상 · 복제 정책|Edit replication job/)).toBeInTheDocument()
  })

  it('unprotects a replica (end it, optionally removing the Proxmox copy)', async () => {
    const posts: any[] = []
    stub()
    const base = vi.mocked(fetch).getMockImplementation()!
    vi.mocked(fetch).mockImplementation(async (url: any, init?: any) => {
      if (String(url).startsWith('/api/v1/moavi/replicas/')) { posts.push({ url: String(url), body: JSON.parse(String(init.body)) }); return new Response(JSON.stringify({ data: {} }), { status: 200 }) }
      return base(url, init)
    })
    const groups = data.groups
    data.groups = []
    renderWithProviders(wrap('jobs'))
    fireEvent.click(await screen.findByTestId('dr-free-r1'))
    fireEvent.click(await screen.findByTestId('dr-end-r1'))
    fireEvent.click(await screen.findByLabelText(/예비본|standby copy/))
    fireEvent.click(screen.getByTestId('dr-end-confirm'))
    await waitFor(() => expect(posts[0]).toEqual({ url: '/api/v1/moavi/replicas/r1', body: { action: 'end', removeTarget: true } }))
    data.groups = groups
  })

  it('powers a test VM off and on, and stops a running drill', async () => {
    const posts = stub()
    const drills = data.drills
    data.drills = [{ ...data.drills[0], id: 'd2', state: 'running', finishedAt: null }]
    renderWithProviders(wrap('simulation'))
    fireEvent.click(await screen.findByTestId('dr-go-tests'))
    fireEvent.click(await screen.findByTestId('dr-test-row-t1'))
    fireEvent.click(await screen.findByTestId('dr-test-off-t1'))
    await waitFor(() => expect(posts[0]).toMatchObject({ action: 'powerTest', id: 't1', op: 'shutdown' }))
    cleanup()
    renderWithProviders(wrap('simulation'))
    fireEvent.click((await screen.findAllByRole('button', { name: /훈련 멈추기|Stop drill/ }))[0])
    await waitFor(() => expect(posts.some(p => p.action === 'cancelDrill' && p.id === 'd2')).toBe(true))
    data.drills = drills
  })

  it('drills tab: explains when records appear, runs a drill and schedules it per group', async () => {
    const posts = stub()
    const keep = { drills: data.drills, g: data.groups[0] }
    data.drills = []
    data.groups = [{ ...keep.g, lastDrill: null, drill: { ...keep.g.drill, enabled: true, schedule: { kind: 'monthly', week: 'last', day: 0, time: '03:00', tz: 'Asia/Seoul' } }, nextDrillAt: ago(-600) }] as any
    renderWithProviders(wrap('simulation'))
    expect(await screen.findByTestId('dr-drills-empty')).toHaveTextContent(/지금 훈련|Drill now/)
    const row = screen.getByTestId('dr-drill-group-g1')
    expect(row).toHaveTextContent(/마지막 일요일 03:00|last Sunday of each month at 03:00/)
    fireEvent.click(row)
    fireEvent.click(screen.getByTestId('dr-drill-now-g1'))
    // 화면 확인 창 — 그룹 이름과 VM 수를 보여 주고, 확인해야 훈련을 보냄
    const ask = await screen.findByTestId('confirm-dialog')
    expect(ask).toHaveTextContent(/1 VM of group "ERP"/)
    expect(ask).toHaveTextContent(/Drill network/)
    expect(posts.some(p => p.action === 'drill')).toBe(false)
    fireEvent.click(within(ask).getByRole('button', { name: 'Drill now' }))
    await waitFor(() => expect(posts.some(p => p.action === 'drill' && p.groupId === 'g1')).toBe(true))
    fireEvent.click(screen.getByTestId('dr-drill-off-g1'))
    await waitFor(() => expect(posts.find(p => p.action === 'saveGroup')).toMatchObject({ id: 'g1', name: 'ERP', members: [{ jobId: 'r1' }], drill: { enabled: false } }))
    data.drills = keep.drills; data.groups = [keep.g]
  })

  it('drills tab without groups asks to create one first', async () => {
    stub()
    const keep = data.groups
    data.groups = []
    renderWithProviders(wrap('simulation'))
    expect(await screen.findByTestId('dr-drill-make-group')).toBeInTheDocument()
    data.groups = keep
  })

  it('a row of the replication jobs tab opens its protected VMs and policy; the policy is saved with the job', async () => {
    const posts = stub()
    renderWithProviders(wrap('jobs'))
    fireEvent.click(await screen.findByTestId('dr-job-edit-g1'))
    expect(await screen.findByText(/복제 작업 편집 — 복제 대상 · 복제 정책|Edit replication job/)).toBeInTheDocument()
    const pol = screen.getByTestId('dr-group-policy')
    fireEvent.mouseDown(within(pol).getAllByRole('combobox')[0])
    fireEvent.click(await screen.findByRole('option', { name: /몇 시간마다|Every few hours/ }))
    fireEvent.mouseDown(within(pol).getAllByRole('combobox')[2])
    fireEvent.click(await screen.findByRole('option', { name: /^1시간$|^1 h$/ }))
    fireEvent.click(screen.getByRole('button', { name: /^저장$|^Save$/ }))
    await waitFor(() => expect(posts.find(p => p.action === 'saveGroup')).toMatchObject({ id: 'g1', policy: { replicaSchedule: { kind: 'every', hours: 4 }, rpoTargetMin: 60, mail: 'fail' } }))
  })

  it('with several jobs: a VM in another job cannot be picked, a free VM joins an existing job or a new one', async () => {
    const posts = stub()
    const keep = { g: data.groups, r: data.replicas }
    const r2 = { ...replica, id: 'r2', name: 'web-01', sourceVmId: 'vm-7' }
    const r3 = { ...replica, id: 'r3', name: 'mail-01', sourceVmId: 'vm-8' }
    data.replicas = [replica, r2, r3, { ...r3, id: 'r4', engine: 'xcpng', name: 'other-source' }] as any
    data.groups = [keep.g[0], { ...keep.g[0], id: 'g2', name: 'WEB', members: [{ jobId: 'r2', delaySec: 0, identity: null, replica: r2 }], lastDrill: null }] as any
    renderWithProviders(wrap('jobs'))
    fireEvent.click(await screen.findByTestId('dr-job-edit-g1'))
    // 편집은 보호 정책 단계로 열림 → 첫 단계(VM · 순서)로
    fireEvent.click(await screen.findByTestId('dr-wz-step-0'))
    fireEvent.click(await screen.findByTestId('dr-group-pick'))
    expect(within(screen.getByRole('dialog')).queryByText(/other-source/)).toBeNull()
    expect(screen.getByText(/다른 복제 작업 'WEB'|in job 'WEB'/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /취소|Cancel/ }))
    // 작업에 안 든 mail-01 → WEB 에 넣기 (WEB 의 정책 그대로)
    fireEvent.click(await screen.findByTestId('dr-free-r4'))
    expect(screen.queryByTestId('dr-join-r4')).toBeNull()
    fireEvent.click(await screen.findByTestId('dr-free-r3'))
    fireEvent.click(await screen.findByTestId('dr-join-r3'))
    fireEvent.click(await screen.findByTestId('dr-join-to-g2'))
    await waitFor(() => expect(posts.find(p => p.action === 'saveGroup')).toMatchObject({ id: 'g2', name: 'WEB', members: [{ jobId: 'r2' }, { jobId: 'r3' }] }))
    // 새 복제 작업으로 — 그 VM 이 들어간 채로 창이 열림
    fireEvent.click(await screen.findByTestId('dr-join-r3'))
    fireEvent.click(await screen.findByTestId('dr-join-new'))
    expect(await screen.findByText(/복제 작업 만들기 —|New replication job —/)).toBeInTheDocument()
    expect(screen.getAllByText('mail-01').length).toBeGreaterThan(1)
    data.groups = keep.g; data.replicas = keep.r
  })

  it('new job: wizard starts with VMs (policy daily 02:00 by default); a new VM asks only for the target, using the job policy', async () => {
    stub()
    openNewJob()
    const dlg = await screen.findByRole('dialog')
    // 7단계 마법사 — 첫 단계는 VM · 순서, 다음은 이름과 VM 이 있어야
    expect(within(dlg).getAllByTestId(/^dr-wz-step-/)).toHaveLength(7)
    expect(within(dlg).getByTestId('dr-wz-next')).toBeDisabled()
    fireEvent.change(within(dlg).getByLabelText(/작업 이름|Job name/), { target: { value: 'WEB' } })
    fireEvent.click(within(dlg).getByTestId('dr-group-addnew'))
    fireEvent.mouseDown((await screen.findAllByRole('combobox')).at(-1)!)
    fireEvent.click(await screen.findByRole('option', { name: /vcenter-01/ }))
    fireEvent.click(await screen.findByText('web-01'))
    fireEvent.click(screen.getByTestId('dr-src-next'))
    expect(await screen.findByText(/보낼 노드 정하기 — 복제 작업 'WEB'|Choose the target — job 'WEB'/)).toBeInTheDocument()
    expect(screen.getByTestId('rep-job-policy')).toHaveTextContent(/02:00/)
  })

  it('wizard: per port group network, IP rules from the source IPs, recovery points and quiesce are saved with the job', async () => {
    const posts = stub()
    const base = vi.mocked(fetch).getMockImplementation()!
    vi.mocked(fetch).mockImplementation(async (u: any, init?: any) => {
      if (String(u).includes('preflight=')) return new Response(JSON.stringify({ data: { bridges: ['vmbr0', 'vmbr9'], members: [{
        jobId: 'r1', found: true, name: 'erp-db', engine: 'vmware', hasCopy: true, failedOver: false, lastError: null, cbt: true,
        networks: ['PG-DB'], storages: [{ id: 'local-zfs', type: 'zfspool', availBytes: 0, points: true }], diskBytes: 40 * 1024 ** 3, pointsSupported: true,
        guestIps: [{ index: 0, mac: '00:50:56:00:00:01', address: '10.10.30.11', prefix: 24, gateway: '10.10.30.1', dns: ['10.10.30.2'] }],
      }] } }), { status: 200 })
      return base(u, init)
    })
    renderWithProviders(wrap('jobs'))
    fireEvent.click(await screen.findByTestId('dr-job-edit-g1'))
    fireEvent.click(await screen.findByTestId('dr-wz-step-1'))
    expect(await screen.findByText('local-zfs')).toBeInTheDocument()
    expect(screen.getByText('0.0 GiB')).toBeInTheDocument()
    // ③ 네트워크
    fireEvent.click(await screen.findByTestId('dr-wz-step-2'))
    const nm = await screen.findByTestId('dr-wz-netmap')
    expect(within(nm).getByText('PG-DB')).toBeInTheDocument()
    fireEvent.mouseDown(within(nm).getAllByRole('combobox')[0])
    fireEvent.click(await screen.findByRole('option', { name: 'vmbr0' }))
    fireEvent.mouseDown(within(nm).getAllByRole('combobox')[1])
    fireEvent.click(await screen.findByRole('option', { name: 'vmbr9' }))
    // ④ IP 바꾸기 — 규칙을 원본 IP 에 적용
    fireEvent.click(screen.getByTestId('dr-wz-step-3'))
    fireEvent.click(await screen.findByRole('button', { name: /규칙 추가|Add rule/ }))
    fireEvent.change(screen.getByLabelText(/원본 앞자리|Source prefix/), { target: { value: '10.10.30.' } })
    fireEvent.change(screen.getByLabelText(/복구 사이트 앞자리|Recovery prefix/), { target: { value: '10.20.30.' } })
    fireEvent.click(screen.getByTestId('dr-wz-apply-ip'))
    // ⑤ 보호 정책 — 복구 지점 24개, 앱 일관성
    fireEvent.click(screen.getByTestId('dr-wz-step-4'))
    const prot = await screen.findByTestId('dr-wz-protect')
    fireEvent.mouseDown(within(prot).getAllByRole('combobox')[0])
    fireEvent.click(await screen.findByRole('option', { name: /최근 24개|Last 24/ }))
    fireEvent.click(within(prot).getByLabelText(/앱 일관성|Application consistency/))
    // ⑥ 사전 점검
    fireEvent.click(screen.getByTestId('dr-wz-step-5'))
    expect(await screen.findByText(/복구 지점을 남길 수 있는 저장소|Storage can keep recovery points/)).toBeInTheDocument()
    expect(screen.getByText(/여유 공간이 적습니다|Low free space/)).toHaveTextContent('0.0 GiB')
    // ⑦ 요약 → 저장
    fireEvent.click(screen.getByTestId('dr-wz-step-6'))
    expect(await screen.findByTestId('dr-wz-summary')).toHaveTextContent('10.20.30.11')
    expect(screen.getByTestId('dr-wz-summary')).toHaveTextContent('pve-1')
    fireEvent.click(await screen.findByTestId('dr-wz-save'))
    await waitFor(() => expect(posts.find(p => p.action === 'saveGroup')).toMatchObject({
      id: 'g1',
      members: [{ jobId: 'r1', identity: { nics: [{ index: 0, address: '10.20.30.11', prefix: 24, gateway: '10.10.30.1' }] } }],
      testNetwork: { mode: 'map', map: [{ source: 'PG-DB', mode: 'bridge', bridge: 'vmbr9' }] },
      policy: { points: { keep: 24 }, quiesce: true, networkMap: [{ source: 'PG-DB', bridge: 'vmbr0' }], ipRules: [{ from: '10.10.30.', to: '10.20.30.' }] },
    }))
  })

  it('shows each VM of a job: % · copied / total · left · speed · time left while copying, the last run otherwise', async () => {
    stub()
    const keep = { g: data.groups, r: data.replicas }
    const copying = { ...replica, transfer: { phase: 'delta', pct: 45, doneBytes: 9 * 1024 ** 3, totalBytes: 20 * 1024 ** 3, remainingBytes: 11 * 1024 ** 3, bps: 100 * 1024 ** 2, etaSec: 113 } }
    const idle = { ...replica, id: 'r2', name: 'web-01', transfer: null, recent: [{ at: ago(30), kind: 'delta', ok: true, bytes: 1.5 * 1024 ** 3, durationSec: 40, bps: Math.round(1.5 * 1024 ** 3 / 40) }] }
    data.replicas = [copying, idle] as any
    data.groups = [{ ...keep.g[0], members: [{ jobId: 'r1', delaySec: 0, identity: null, replica: copying }, { jobId: 'r2', delaySec: 0, identity: null, replica: idle }] }] as any
    renderWithProviders(wrap('jobs'))
    // 카드: 복제 중 · 45% / 작업 창: VM 마다 진행
    expect(await screen.findByTestId('dr-job-card-g1')).toHaveTextContent(/복제 중|Replicating/)
    fireEvent.click(screen.getByTestId('dr-job-card-g1'))
    const t = await screen.findByTestId('dr-transfer-r1')
    expect(t).toHaveTextContent(/45%/)
    expect(t).toHaveTextContent(/9\.0 GB \/ 20\.0 GB/)
    expect(t).toHaveTextContent(/(남은|left).*11\.0 GB|11\.0 GB left/)
    expect(t).toHaveTextContent(/100 MB\/s/)
    expect(t).toHaveTextContent(/1(분| min) 53(초| s)/)
    expect(screen.getByTestId('dr-lastrun-r2')).toHaveTextContent(/1\.5 GB · 40(초| s) · (평균|avg) 38 MB\/s/)
    data.groups = keep.g; data.replicas = keep.r
  })

  it('job window like the Proxmox one: sync now, pause and resume each VM of the job; recent logs under the whole window', async () => {
    const calls: any[] = []
    stub()
    const base = vi.mocked(fetch).getMockImplementation()!
    vi.mocked(fetch).mockImplementation(async (url: any, init?: any) => {
      if (String(url).startsWith('/api/v1/moavi/replicas/') && init?.method === 'POST') { calls.push({ url: String(url), body: JSON.parse(String(init.body)) }); return new Response(JSON.stringify({ data: {} }), { status: 200 }) }
      return base(url, init)
    })
    const keep = data.replicas
    const r = { ...replica, recent: [{ at: ago(30), kind: 'delta', ok: true, bytes: 1024 ** 3, durationSec: 20, bps: 1 }] }
    data.replicas = [r] as any
    const g = data.groups[0]
    data.groups = [{ ...g, members: [{ ...g.members[0], replica: r }] }] as any
    renderWithProviders(wrap('jobs'))
    fireEvent.click(await screen.findByTestId('dr-job-card-g1'))
    expect(await screen.findByTestId('dr-job-logs')).toHaveTextContent(/erp-db/)
    fireEvent.click(screen.getByTestId('dr-job-sync'))
    await waitFor(() => expect(calls[0]).toEqual({ url: '/api/v1/moavi/replicas/r1', body: { action: 'syncNow' } }))
    fireEvent.click(screen.getByTestId('dr-job-pause'))
    await waitFor(() => expect(calls[1]).toEqual({ url: '/api/v1/moavi/replicas/r1', body: { action: 'pause' } }))
    cleanup()
    const paused = { ...r, paused: true }
    data.replicas = [paused] as any
    data.groups = [{ ...g, members: [{ ...g.members[0], replica: paused }] }] as any
    renderWithProviders(wrap('jobs'))
    expect(await screen.findByTestId('dr-job-card-g1')).toHaveTextContent(/일시 중지됨|Paused/)
    fireEvent.click(screen.getByTestId('dr-job-card-g1'))
    fireEvent.click(await screen.findByTestId('dr-job-resume'))
    await waitFor(() => expect(calls[2]).toEqual({ url: '/api/v1/moavi/replicas/r1', body: { action: 'resume' } }))
    data.replicas = keep; data.groups = [g]
  })

  it('restore points, recovery plans and emergency recovery tabs, like the Proxmox cluster DR', async () => {
    stub()
    const keep = data.replicas
    data.replicas = [{ ...replica, points: [{ id: 'p1', at: ago(60), quiesced: true }, { id: 'p2', at: ago(120), quiesced: false }] }] as any
    renderWithProviders(wrap('jobs'))
    fireEvent.click(await screen.findByTestId('dr-job-card-g1'))
    expect(await screen.findByTestId('dr-points-r1')).toHaveTextContent(/ERP/)
    cleanup()
    // 장애 전환된 VM 도 지점을 보여 줌 (예전엔 빠졌음) — 테스트 VM 대신 다시 보호 안내
    data.replicas = [{ ...replica, active: false, failover: { at: ago(600) }, points: [{ id: 'p1', at: ago(900), quiesced: false }] }] as any
    renderWithProviders(wrap('jobs'))
    fireEvent.click(await screen.findByTestId('dr-job-card-g1'))
    expect(await screen.findByTestId('dr-points-r1')).toHaveTextContent(/다시 보호|Reprotect/)
    expect(screen.getByTestId('dr-points-fo-r1')).toHaveTextContent(/장애 전환됨|Failed over/)
    cleanup()
    renderWithProviders(wrap('plans'))
    expect(await screen.findByTestId('dr-plan-g1')).toHaveTextContent(/1\. erp-db/)
    cleanup()
    renderWithProviders(wrap('emergency'))
    // VMware 원본에는 손대지 않는다는 안내 · 복구는 기존 장애 전환 창
    expect((await screen.findByTestId('dr-emergency')).ownerDocument.body).toHaveTextContent(/원본 VM은 끄거나 바꾸지 않습니다|neither stopped nor changed/)
    cleanup()
    renderWithProviders(wrap('plans'))
    fireEvent.click(await screen.findByTestId('dr-plan-g1'))
    fireEvent.click(screen.getByTestId('dr-recover-g1'))
    expect(await screen.findByRole('dialog')).toBeInTheDocument()
    data.replicas = keep
  })

  it('coming back to this group does not reopen the new job window (only a press after it is drawn opens it)', async () => {
    stub()
    renderWithProviders(wrap('jobs', 3))
    await screen.findByTestId('dr-job-card-g1')
    expect(screen.queryByText(/복제 작업 만들기 —|New replication job —/)).toBeNull()
  })

  it('"+ New recovery plan" picks a replication job and opens it at the boot order step, like the Proxmox side', async () => {
    stub()
    const r = renderWithProviders(<SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0, revalidateOnMount: true }}><MoaviDrTab view='plans' newPlanSignal={0} /></SWRConfig>)
    await screen.findByTestId('dr-plan-g1')
    expect(screen.queryByTestId('dr-plan-pick')).toBeNull()
    r.rerender(<SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0, revalidateOnMount: true }}><MoaviDrTab view='plans' newPlanSignal={1} /></SWRConfig>)
    fireEvent.click(await screen.findByTestId('dr-plan-pick-g1'))
    expect(await screen.findByText(/복제 작업 편집 — 복제 대상 · 복제 정책|Edit replication job/)).toBeInTheDocument()
    // 첫 단계(VM · 순서) — 작업 이름 칸이 보임
    expect(screen.getByLabelText(/작업 이름|Job name/)).toHaveValue('ERP')
  })

  it('recovers one VM of a job: "This VM" opens the recovery window with only that VM picked and posts its job id', async () => {
    const posts = stub()
    const keepG = data.groups
    const r2 = { ...replica, id: 'r2', name: 'erp-web' }
    data.groups = [{ ...data.groups[0], members: [{ jobId: 'r1', delaySec: 60, identity: null, replica }, { jobId: 'r2', delaySec: 0, identity: null, replica: r2 }] }] as any
    renderWithProviders(wrap('emergency'))
    fireEvent.click(await screen.findByTestId('dr-recover-vm-r2'))
    await screen.findByRole('dialog')
    expect(screen.getByTestId('dr-failover-vm-r1')).not.toBeChecked()
    expect(screen.getByTestId('dr-failover-vm-r2')).toBeChecked()
    expect(screen.getByTestId('dr-recovery-selection')).toHaveTextContent('erp-web')
    expect(screen.getByTestId('dr-recovery-selection')).not.toHaveTextContent('erp-db')
    const dialog = within(screen.getByRole('dialog'))
    fireEvent.click(dialog.getByRole('button', { name: /전체 선택|Select all/ }))
    expect(screen.getByTestId('dr-failover-vm-r1')).toBeChecked()
    fireEvent.click(dialog.getByRole('button', { name: /전체 해제|Clear all/ }))
    expect(screen.getByTestId('dr-failover-vm-r2')).not.toBeChecked()
    expect(screen.getByTestId('dr-failover-run')).toBeDisabled()
    fireEvent.click(screen.getByTestId('dr-failover-vm-r2'))
    const network = screen.getByLabelText(/네트워크 연결을 끊고 시작|Start with the network disconnected/)
    expect(network).toBeChecked()
    fireEvent.click(network)
    expect(screen.getByRole('dialog')).toHaveTextContent(/IP가 충돌|IP conflicts/)
    fireEvent.click(network)
    fireEvent.change(screen.getByLabelText(/작업 이름 'ERP'|job name 'ERP'/), { target: { value: 'ERP' } })
    fireEvent.click(screen.getByTestId('dr-failover-run'))
    fireEvent.click(screen.getByTestId('dr-failover-run'))  // 두 번 눌러도 한 번만
    await waitFor(() => expect(posts.at(-1)).toMatchObject({ action: 'failover', groupId: 'g1', jobIds: ['r2'] }))
    expect(posts.filter(p => p.action === 'failover')).toHaveLength(1)
    data.groups = keepG
  })
  it('after a failover: "Protect again" (from VMware) asks for the job name and posts the reprotect of the failed-over VMs', async () => {
    const posts = stub()
    const keepG = data.groups
    const fo = { ...replica, status: 'completed', active: false, currentStep: 'failover', failover: { at: ago(30), networkDown: true } }
    data.groups = [{ ...data.groups[0], members: [{ jobId: 'r1', delaySec: 0, identity: null, replica: fo }] }] as any
    renderWithProviders(wrap('emergency'))
    fireEvent.click(await screen.findByTestId('dr-emergency-g1'))
    expect(screen.queryByTestId('dr-recover-vm-r1')).toBeNull()
    fireEvent.click(await screen.findByTestId('dr-reprotect-g1'))
    const dlg = await screen.findByRole('dialog')
    expect(dlg).toHaveTextContent(/DR에서 바뀐 데이터는 모두 사라집니다|data changed at DR since the failover is lost/)
    expect(screen.getByTestId('dr-reprotect-vms')).toHaveTextContent(/erp-db.*9101/)
    expect(screen.getByTestId('dr-reprotect-run')).toBeDisabled()
    fireEvent.change(screen.getByTestId('dr-reprotect-confirm'), { target: { value: 'ERP' } })
    fireEvent.click(screen.getByTestId('dr-reprotect-run'))
    await waitFor(() => expect(posts.at(-1)).toEqual({ action: 'reprotect', groupId: 'g1', confirm: 'ERP' }))
    data.groups = keepG
  })

  it('a job not failed over has no "Protect again"', async () => {
    stub()
    renderWithProviders(wrap('plans'))
    fireEvent.click(await screen.findByTestId('dr-plan-g1'))
    expect(await screen.findByTestId('dr-recover-g1')).toBeInTheDocument()
    expect(screen.queryByTestId('dr-reprotect-g1')).toBeNull()
  })

  it('the group card turns "planned failover" into "Protect again (from VMware)" once the VMs run at DR', async () => {
    stub()
    const keepG = data.groups, keepR = data.replicas
    const fo = { ...replica, intervalSec: 7200, rpo: { ...replica.rpo, ageSec: 27420, ok: false }, status: 'completed', active: false, currentStep: 'failover', failover: { at: ago(30), networkDown: true } }
    data.groups = [{ ...data.groups[0], members: [{ jobId: 'r1', delaySec: 0, identity: null, replica: fo }] }] as any
    data.replicas = [fo] as any
    data.dashboard = {
      sites: [{ cluster_id: 'vc1', name: 'vcenter-01', platform: 'vmware', role: 'primary', status: 'online', node_count: 1, vm_count: 4 }, { cluster_id: 'pve', name: 'pve-dr', platform: 'proxmox', role: 'dr', status: 'online', node_count: 1, vm_count: 1 }],
      jobs: [], connectivity: 'connected',
      kpis: { protected_vms: 0, unprotected_vms: 4, avg_rpo_seconds: 0, last_sync: ago(30), replicated_bytes: 0, error_count: 0, total_jobs: 1, rpo_compliance: 0, concurrent_jobs: 0, max_concurrent_jobs: 0 },
      summary: { synced: 0, syncing: 0, pending: 0, error: 0, paused: 0, no_match: 0, partial: 0 }, activity: [],
    }
    renderWithProviders(wrap())
    fireEvent.click(await screen.findByTestId('drcards-row-g1'))
    expect(screen.getByTestId('flow-rpo')).toHaveTextContent('7h 37m')
    expect(screen.getByTestId('recovery-flow')).toHaveTextContent('Target 3h')
    expect(screen.getByTestId('recovery-flow').querySelector('[data-moving]')).toHaveAttribute('data-moving', 'false')
    expect(screen.queryByTestId('flow-sync')).toBeNull()
    expect(screen.queryByTestId('drcards-act-sync')).toBeNull()
    const planned = await screen.findByTestId('drcards-act-planned')
    expect(planned).toHaveTextContent(/다시 보호 \(VMware 기준\)|Protect again \(from VMware\)/)
    fireEvent.click(planned)
    expect(await screen.findByTestId('dr-reprotect-vms')).toHaveTextContent(/erp-db/)
    data.groups = keepG; data.replicas = keepR; data.dashboard = null
  })
})

it('combines retained rounds before taking the latest 50, including more than 12 per replica', async () => {
  stub()
  const make = (id: string, offset: number) => ({
    ...replica, id, name: id, recent: Array.from({ length: 34 }, (_, i) => ({
      at: ago(offset + i), kind: 'delta', ok: true, bytes: 1000, durationSec: 10, bps: 100,
    })).reverse(),
  })
  const replicas = [make('older', 100), make('newer', 1)]
  const keep = { groups: data.groups, replicas: data.replicas }
  const group = data.groups[0]
  data.groups = [{ ...group, members: replicas.map(r => ({ ...group.members[0], jobId: r.id, replica: r })) }] as any
  data.replicas = replicas as any
  try {
    renderWithProviders(wrap('jobs'))
    fireEvent.click(await screen.findByTestId('dr-job-card-g1'))
    const logs = await screen.findByTestId('dr-job-logs')
    expect(screen.getByText('Latest 50 · 68 total')).toBeTruthy()
    expect(logs.children).toHaveLength(50)
    expect(logs.children[33]).toHaveTextContent('newer')
    expect(logs.children[34]).toHaveTextContent('older')
  } finally {
    Object.assign(data, keep)
  }
})
