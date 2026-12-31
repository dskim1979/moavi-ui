// MOAVI VMware 모니터링 — 계산 · 트리 묶음 · 호스트 화면 · 알림 행
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/vmware/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { SWRConfig } from 'swr'

import { renderWithProviders, screen } from '@/__tests__/setup/renderWithProviders'

vi.mock('@/contexts/RBACContext', () => ({ useRBAC: () => ({ hasPermission: () => true }) }))
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: () => {} }) }))

import MoaviVmwareHostView from './MoaviVmwareHostView'
import MoaviVmwareVmView from './MoaviVmwareVmView'
import { actionEnabled } from './MoaviVmwareActions'
import { ReplicaDialog, ReplicaPanel, replicaPhase } from './MoaviVmwareReplica'
import { isReplicaAlertId, replicaAlertRows } from './replicaAlerts'
import MoaviVmwareTreeSection from './MoaviVmwareTreeSection'
import { hostState, isVmwareAlertId, VMW_ALL_URL, vmCpuPct, vmwareAlertRows, vmwareTotals, type VmwConn } from './vmwareModel'

const GB = 1024 ** 3
const host = (mor: string, name: string, over: Record<string, unknown> = {}) => ({
  mor, name, cluster: 'Prod', connection: 'connected', power: 'poweredOn', maintenance: false, status: 'ok', cpuUsedMhz: 20_000, cpuTotalMhz: 40_000, cores: 16,
  memUsedBytes: 64 * GB, memTotalBytes: 128 * GB, uptimeS: 86_400 * 3, vendor: 'Dell', model: 'R750', product: 'VMware ESXi 8.0.3 build-1', ...over,
})
const vm = (mor: string, name: string, h: string, over: Record<string, unknown> = {}) => ({ mor, name, host: h, power: 'poweredOn', cpuUsedMhz: 1000, cpuMaxMhz: 4000, memUsedMb: 2048, memMb: 4096, vcpu: 2, uptimeS: 100, guestOs: 'Oracle Linux 8', ip: '10.0.0.5', tools: 'guestToolsRunning', committed: 50 * GB, provisioned: 100 * GB, disks: 2, nics: 1, datastores: ['ds-1'], ...over })
const conn: VmwConn = {
  id: 'c1', name: 'HQ vCenter', ok: true,
  monitor: {
    isVcenter: true, version: '8.0.3', fetchedAt: '2026-12-04T00:00:00Z',
    hosts: [host('host-1', 'esxi-01'), host('host-2', 'esxi-02', { maintenance: true })] as any,
    vms: [vm('vm-1', 'erp-db', 'host-1'), vm('vm-2', 'web', 'host-1', { power: 'poweredOff' }), vm('vm-3', 'idle', 'host-2')] as any,
    datastores: [{ mor: 'ds-1', name: 'ssd01', type: 'VMFS', capacity: 100 * GB, free: 10 * GB, accessible: true, hosts: ['host-1'] }],
    alarms: [{ key: 'a.host-1', entityType: 'HostSystem', entity: 'host-1', entityName: 'esxi-01', alarm: 'a', name: 'Host CPU usage', status: 'red', time: '2026-12-04T00:00:00Z', acknowledged: false }],
  },
}

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ data: [conn] }), { status: 200 })))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

// 화면이 읽는 '/api/v1/moavi/vmware' 응답을 미리 넣어 둠
const withData = (ui: ReactNode) => <SWRConfig value={{ fallback: { [VMW_ALL_URL]: { data: [conn] } } }}>{ui}</SWRConfig>

describe('vmwareModel', () => {
  it('adds up hosts, VMs and alarms over the connections, once per datastore', () => {
    const t = vmwareTotals([conn, { id: 'c2', name: 'down', ok: false, error: 'x' }])
    expect(t).toMatchObject({ conns: 1, hosts: 2, vms: 3, vmsOn: 2, alarms: 1, alarmsRed: 1, dsTotal: 100 * GB })
    // 유지보수 호스트는 사용량 합계에서 뺌
    expect(t.cpuTotal).toBe(40_000)
  })

  it('tells the host state and the VM usage', () => {
    expect(hostState(conn.monitor!.hosts[1])).toBe('maintenance')
    expect(hostState({ ...conn.monitor!.hosts[0], connection: 'notResponding' })).toBe('crit')
    expect(vmCpuPct(conn.monitor!.vms[0])).toBe(25)
  })

  it('turns vCenter alarms into alert rows the alerts page can show', () => {
    const [row] = vmwareAlertRows([conn])
    expect(row).toMatchObject({ severity: 'critical', status: 'active', resource: 'esxi-01', resource_type: 'node' })
    expect(isVmwareAlertId(row.id)).toBe(true)
  })

  it('shows the default vCenter alarm names in Korean and keeps custom names as they are', () => {
    const named = (name: string) => ({ ...conn, monitor: { ...conn.monitor!, alarms: [{ ...conn.monitor!.alarms[0], name }] } })
    expect(vmwareAlertRows([named('Datastore usage on disk')], false, true)[0].message).toMatch(/^데이터스토어 디스크 사용률 \(/)
    expect(vmwareAlertRows([named('Datastore usage on disk')])[0].message).toMatch(/^Datastore usage on disk \(/)
    expect(vmwareAlertRows([named('우리 경보')], false, true)[0].message).toMatch(/^우리 경보 \(/)
  })
})

describe('MoaviVmwareTreeSection', () => {
  it('puts the VMware hosts and VMs under one section and picks a host', async () => {
    const onPick = vi.fn()
    renderWithProviders(withData(<MoaviVmwareTreeSection extConns={[{ id: 'c1', name: 'HQ vCenter', type: 'vmware', vms: [] }, { id: 'h', name: 'hv', type: 'hyperv' }]} selectedItemId={null} search='' onPick={onPick} />))
    expect(screen.getByText('VMware vSphere')).toBeInTheDocument()
    await waitFor(() => expect(screen.getAllByText('(2 hosts, 3 VMs)')).toHaveLength(2))
    fireEvent.click(screen.getByText('HQ vCenter'))
    expect(onPick).toHaveBeenCalledWith('ext:c1')
  })

  // MOAVI: Hyper-V·XCP-ng 단독 호스트는 '연결 → 같은 호스트' 로 두 번 나오지 않게, 연결 줄이 곧 그 호스트
  it('folds a single-host connection into one row that opens the host view', async () => {
    const hv: VmwConn = { id: 'h1', name: 'HV01', ok: true, monitor: { ...conn.monitor!, isVcenter: false, hosts: [host('HV01', 'HV01', { cluster: null })] as any, vms: [vm('vm-9', 'web', 'HV01')] as any, alarms: [] } }
    const onPick = vi.fn()
    renderWithProviders(<SWRConfig value={{ fallback: { [VMW_ALL_URL]: { data: [hv] } } }}>
      <MoaviVmwareTreeSection kind='hyperv' extConns={[{ id: 'h1', name: 'HV01', type: 'hyperv', vms: [] }]} selectedItemId={null} search='' onPick={onPick} />
    </SWRConfig>)
    await waitFor(() => expect(screen.getByText('(1 VMs · CPU 50%)')).toBeInTheDocument())
    expect(screen.getAllByText('HV01')).toHaveLength(1)
    fireEvent.click(screen.getByText('HV01'))
    expect(onPick).toHaveBeenCalledWith('exthost:h1:HV01')
  })

  // MOAVI: 한국어 화면은 'VM 1개 · CPU 50%' 처럼 이름 뒤에 수
  it('counts in Korean order on a Korean screen', async () => {
    const ko = (await import('@/messages/ko.json')).default as Record<string, unknown>
    const hv: VmwConn = { id: 'h1', name: 'HV01', ok: true, monitor: { ...conn.monitor!, isVcenter: false, hosts: [host('HV01', 'HV01', { cluster: null })] as any, vms: [vm('vm-9', 'web', 'HV01')] as any, alarms: [] } }
    renderWithProviders(<SWRConfig value={{ fallback: { [VMW_ALL_URL]: { data: [hv] } } }}>
      <MoaviVmwareTreeSection kind='hyperv' extConns={[{ id: 'h1', name: 'HV01', type: 'hyperv', vms: [] }]} selectedItemId={null} search='' onPick={() => {}} />
    </SWRConfig>, { locale: 'ko', messages: ko })
    await waitFor(() => expect(screen.getByText('(VM 1개 · CPU 50%)')).toBeInTheDocument())
    expect(screen.getByText('(호스트 1대, VM 1개)')).toBeInTheDocument()
  })

  it('shows nothing without a VMware connection', () => {
    renderWithProviders(<MoaviVmwareTreeSection extConns={[{ id: 'h', name: 'hv', type: 'hyperv' }]} selectedItemId={null} search='' onPick={() => {}} />)
    expect(screen.queryByText('VMware vSphere')).toBeNull()
  })
})

describe('MoaviVmwareHostView', () => {
  it('shows the host like a Proxmox node, view only, and opens a VM', async () => {
    const onOpenVm = vi.fn()
    renderWithProviders(withData(<MoaviVmwareHostView connId='c1' hostMor='host-1' onOpenVm={onOpenVm} />))
    await waitFor(() => expect(screen.getByTestId('vmw-host-view')).toBeInTheDocument())
    expect(screen.getAllByText('esxi-01').length).toBeGreaterThan(0)
    expect(screen.getByTestId('vmw-readonly')).toBeInTheDocument()
    expect(screen.getAllByTestId('vmw-alarm')).toHaveLength(1)
    expect(screen.getByTestId('vmw-ds-ds-1')).toBeInTheDocument()
    expect(screen.queryByTestId('vmw-vm-vm-3')).toBeNull()
    fireEvent.click(screen.getByTestId('vmw-vm-vm-1'))
    expect(onOpenVm).toHaveBeenCalledWith('c1', 'vm-1')
  })
})

describe('VMware VM management', () => {
  it('allows only what the power state permits', () => {
    const t = (power: string, tools = 'guestToolsRunning') => ({ connId: 'c1', vm: { mor: 'vm-1', name: 'x', power, tools }, isVcenter: false })
    expect(actionEnabled('powerOn', t('poweredOn'))).toBe(false)
    expect(actionEnabled('shutdownGuest', t('poweredOn', 'guestToolsNotRunning'))).toBe(false)
    expect(actionEnabled('powerOff', t('suspended'))).toBe(true)
    expect(actionEnabled('clone', t('poweredOn'))).toBe(false)
  })

  it('shows a VMware VM like VMware: state, summary, snapshots and the migration tab', async () => {
    renderWithProviders(withData(<MoaviVmwareVmView connId='c1' vmMor='vm-1' migration={<div data-testid='old-migration'>migration</div>} />))
    await waitFor(() => expect(screen.getByTestId('vmw-vm-view')).toBeInTheDocument())
    expect(screen.getByText('Oracle Linux 8')).toBeInTheDocument()
    expect(screen.getByText('10.0.0.5')).toBeInTheDocument()
    expect(screen.queryByTestId('old-migration')).toBeNull()
    fireEvent.click(screen.getByTestId('vmw-tab-migrate'))
    expect(screen.getByTestId('old-migration')).toBeInTheDocument()
  })

  it('asks before powering a VM off and posts the action', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ data: { state: 'done' } }), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    renderWithProviders(withData(<MoaviVmwareVmView connId='c1' vmMor='vm-1' migration={null} />))
    await waitFor(() => expect(screen.getByTestId('vmw-btn-stop')).toBeInTheDocument())
    fireEvent.click(screen.getByTestId('vmw-btn-stop'))
    fireEvent.click(await screen.findByTestId('vmw-act-run'))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/v1/moavi/hv/c1/vms/vm-1', expect.objectContaining({ method: 'POST' })))
    const call = (fetchMock.mock.calls as any[]).find(c => c[0] === '/api/v1/moavi/hv/c1/vms/vm-1' && c[1]?.method === 'POST')
    const body = JSON.parse(call[1].body)
    expect(body).toMatchObject({ action: 'shutdownGuest', vmName: 'erp-db' })
  })

  it('shows the console preview on the summary and opens the VMware console window (no ticket in the URL)', async () => {
    const fetchMock = vi.fn(async () => new Response('x', { status: 502 }))
    vi.stubGlobal('fetch', fetchMock)
    const open = vi.fn()
    vi.stubGlobal('open', open)
    renderWithProviders(withData(<MoaviVmwareVmView connId='c1' vmMor='vm-1' migration={null} />))
    await waitFor(() => expect(screen.getByTestId('vmw-console-preview')).toBeInTheDocument())
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/v1/moavi/hv/c1/vms/vm-1/screenshot', expect.anything()))
    fireEvent.click(screen.getByTestId('vmw-console-open'))
    expect(open).toHaveBeenCalledWith('/novnc/vmware-console.html?connId=c1&vm=vm-1&name=erp-db', 'vmw-console-c1-vm-1', expect.any(String))
    fireEvent.click(screen.getByTestId('vmw-btn-console'))
    expect(open).toHaveBeenCalledTimes(2)
  })
})

describe('Proxmox replica', () => {
  const rep = { id: 'r1', status: 'delta_sync', currentStep: 'delta_3', error: null, progress: 90, targetConnectionId: 'p', targetNode: 'pve1', targetStorage: 'ceph', targetVmid: 9103, syncIntervalSec: 14400, startedAt: '', completedAt: null, firstCopyAt: '2026-12-01T00:00:00Z', lastSyncAt: new Date(Date.now() - 30 * 60_000).toISOString(), lastSyncBytes: 1024 ** 3, passes: 3, lastError: null, lastErrorAt: null, hasCopy: true, diskBytes: 100 * GB, failover: null, running: true, retryScheduled: false }
  const replicaKey = '/api/v1/moavi/replicas?connId=c1&vmId=vm-1'

  it('names the phase of a replica', () => {
    expect(replicaPhase(rep as any).key).toBe('protect')
    expect(replicaPhase({ ...rep, hasCopy: false } as any).key).toBe('first')
    expect(replicaPhase({ ...rep, currentStep: 'replica_retry', lastError: 'x' } as any).key).toBe('retry')
    expect(replicaPhase({ ...rep, status: 'completed', currentStep: 'failover' } as any).key).toBe('failedOver')
  })

  it('shows a protected replica and fails over with the network down after a confirmation', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ data: { state: 'started' } }), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    renderWithProviders(<SWRConfig value={{ fallback: { [replicaKey]: { data: rep } } }}><ReplicaPanel connId='c1' vm={{ mor: 'vm-1', name: 'erp-db' }} /></SWRConfig>)
    await waitFor(() => expect(screen.getByTestId('rep-panel')).toBeInTheDocument())
    expect(screen.getByText('Protected')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('rep-failover'))
    fireEvent.click(await screen.findByTestId('rep-confirm'))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/v1/moavi/replicas/r1', expect.objectContaining({ method: 'POST' })))
    expect(JSON.parse((fetchMock.mock.calls[0] as any)[1].body)).toEqual({ action: 'failover', networkDown: true })
  })

  it('after a failover: protects again from VMware only once the VM name is typed', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ data: { state: 'started' } }), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    const fo = { ...rep, status: 'completed', currentStep: 'failover', running: false, sourceVmName: 'erp-db', engine: 'vmware', failover: { at: '2026-12-21T00:00:00Z', networkDown: true } }
    renderWithProviders(<SWRConfig value={{ fallback: { [replicaKey]: { data: fo } } }}><ReplicaPanel connId='c1' vm={{ mor: 'vm-1', name: 'erp-db' }} /></SWRConfig>)
    expect(await screen.findByTestId('rep-reprotect-hint')).toHaveTextContent(/9103/)
    fireEvent.click(screen.getByTestId('rep-reprotect'))
    expect(await screen.findByTestId('rep-confirm')).toBeDisabled()
    fireEvent.change(screen.getByTestId('rep-reprotect-confirm'), { target: { value: 'erp-db' } })
    fireEvent.click(screen.getByTestId('rep-confirm'))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/v1/moavi/replicas/r1', expect.objectContaining({ method: 'POST' })))
    expect(JSON.parse((fetchMock.mock.calls as any[]).find(c => c[1]?.method === 'POST')[1].body)).toEqual({ action: 'reprotect', confirm: 'erp-db' })
  })

  it('a failed-over XenServer replica is not offered to be protected again from VMware', async () => {
    const fo = { ...rep, status: 'completed', currentStep: 'failover', running: false, engine: 'xcpng', failover: { at: '2026-12-21T00:00:00Z', networkDown: true } }
    renderWithProviders(<SWRConfig value={{ fallback: { [replicaKey]: { data: fo } } }}><ReplicaPanel connId='c1' vm={{ mor: 'vm-1', name: 'erp-db' }} /></SWRConfig>)
    await waitFor(() => expect(screen.getByTestId('rep-panel')).toBeInTheDocument())
    expect(screen.queryByTestId('rep-reprotect')).toBeNull()
  })

  it('shows only VMware requirements and an empty target hint for a site recovery job', () => {
    renderWithProviders(<SWRConfig value={{ fallback: { '/api/v1/connections?type=pve': { data: [] } } }}>
      <ReplicaDialog open onClose={() => {}} connId='c1' vm={{ mor: 'vm-1', name: 'erp-db' }} job={{ name: 'ERP', schedule: null }} />
    </SWRConfig>, { locale: 'ko' })
    expect(screen.getByText(/VMware 원본은/)).toBeInTheDocument()
    expect(screen.queryByText(/Citrix XenServer/)).toBeNull()
    expect(screen.getByText(/사용할 수 있는 Proxmox 연결/)).toBeInTheDocument()
  })

  it('offers to start a replica when there is none', async () => {
    renderWithProviders(<SWRConfig value={{ fallback: { [replicaKey]: { data: null } } }}><ReplicaPanel connId='c1' vm={{ mor: 'vm-1', name: 'erp-db' }} /></SWRConfig>)
    await waitFor(() => expect(screen.getByTestId('rep-open')).toBeInTheDocument())
  })
})

describe('replica alerts', () => {
  it('turns a failing, a late and a healthy replica into alert rows', () => {
    const now = Date.parse('2026-12-04T12:00:00Z')
    const base = { status: 'delta_sync', sourceVmId: 'vm-1', sourceVmName: 'erp', targetNode: 'pve1', targetVmid: 9, targetConnectionId: 'p', lastError: null, lastErrorAt: null, hasCopy: true, startedAt: '2026-12-01T00:00:00Z' }
    const rows = replicaAlertRows([
      { ...base, id: 'a', lastError: 'host unreachable', lastErrorAt: '2026-12-04T02:00:00Z', lastSyncAt: '2026-12-03T17:00:00Z', nextRunAt: '2026-12-04T17:00:00Z' },
      { ...base, id: 'b', lastSyncAt: '2026-12-02T17:00:00Z', nextRunAt: '2026-12-03T17:00:00Z' },
      { ...base, id: 'c', lastSyncAt: '2026-12-03T17:00:00Z', nextRunAt: '2026-12-04T17:00:00Z' },
    ] as any, now)
    expect(rows.map(r => [r.id, r.severity])).toEqual([['rep-a', 'critical'], ['rep-b', 'warning']])
    expect(isReplicaAlertId(rows[0].id)).toBe(true)
  })
})

describe('right click without monitoring data', () => {
  it('still opens the action menu on a VM of the plain list', async () => {
    renderWithProviders(<SWRConfig value={{ fallback: { [VMW_ALL_URL]: { data: [{ id: 'h1', name: 'HV', type: 'hyperv', ok: false, error: 'boom', capabilities: { clone: false, suspend: true, guestOps: true, replica: false } }] } } }}>
      <MoaviVmwareTreeSection kind='hyperv' extConns={[{ id: 'h1', name: 'HV', type: 'hyperv', vms: [{ vmid: '1b4e28ba-2fa1-11d2-883f-0016d3cca427', name: 'web', status: 'running' }] }]} selectedItemId={null} search='web' onPick={() => {}} />
    </SWRConfig>)
    // 검색하면 맞는 VM 까지 펼쳐짐
    fireEvent.contextMenu(await screen.findByText('web'))
    expect(await screen.findByTestId('vmw-act-shutdownGuest')).toBeInTheDocument()
    expect(screen.queryByTestId('vmw-act-clone')).toBeNull()
    expect(screen.queryByTestId('vmw-act-replica')).toBeNull()
  })
})

describe('MOAVI tree root', () => {
  it('adds up every hypervisor kind and shows one summary card per kind', async () => {
    const { aggregateByKind, MoaviHvSummary } = await import('./MoaviTreeRoot')
    const agg = aggregateByKind([conn, { id: 'h1', name: 'HV', type: 'hyperv', ok: false, error: 'x' }])
    expect(agg.map(a => [a.kind, a.hosts, a.vms, a.failed])).toEqual([['vmware', 2, 3, 0], ['hyperv', 0, 0, 1]])
    renderWithProviders(<SWRConfig value={{ fallback: { [VMW_ALL_URL]: { data: [conn] } } }}><MoaviHvSummary pve={{ clusters: 1, nodes: 3, nodesDown: 0, vms: 20, running: 18 }} /></SWRConfig>)
    expect(await screen.findByTestId('moavi-summary-proxmox')).toBeInTheDocument()
    expect(screen.getByTestId('moavi-summary-vmware')).toBeInTheDocument()
  })
})

describe('replica failure details', () => {
  it('shows why a replica failed, a hint and the job log', async () => {
    const { ReplicaPanel, failureHint } = await import('./MoaviVmwareReplica')
    expect(failureHint('dpkg: dependency problems prevent configuration of nvidia-driver', true)).toMatch(/NVIDIA/)
    const failed = { id: 'r9', status: 'failed', currentStep: 'planning', error: 'Automatic node preparation failed: nvidia-kernel-dkms … Errors were encountered while processing', progress: 0, targetConnectionId: 'p', targetNode: 'pve1', targetStorage: 'ceph', targetVmid: null, syncIntervalSec: 3600, startedAt: '', completedAt: '', firstCopyAt: null, lastSyncAt: null, lastSyncBytes: null, passes: 0, lastError: null, lastErrorAt: null, hasCopy: false, diskBytes: 0, failover: null, running: false, retryScheduled: false, schedule: null, nextRunAt: null }
    renderWithProviders(<SWRConfig value={{ fallback: {
      '/api/v1/moavi/replicas?connId=c1&vmId=vm-1': { data: failed },
      '/api/v1/migrations/r9': { data: { logs: [{ ts: '2026-12-04T01:00:00Z', msg: 'Planning', level: 'step' }, { ts: '2026-12-04T01:00:05Z', msg: 'node lacks vddk-plugin', level: 'warn' }] } },
    } }}><ReplicaPanel connId='c1' vm={{ mor: 'vm-1', name: 'erp-db' }} /></SWRConfig>)
    expect(await screen.findByTestId('rep-error')).toHaveTextContent('Automatic node preparation failed')
    expect(screen.getByTestId('rep-log')).toHaveTextContent('node lacks vddk-plugin')
  })
})

describe('offline-only hypervisors', () => {
  it('warns on a running Hyper-V VM before the migration and greys the menu item', async () => {
    const hv = { ...conn, id: 'h1', type: 'hyperv' as const, capabilities: { clone: false, suspend: true, guestOps: true, replica: false } }
    renderWithProviders(<SWRConfig value={{ fallback: { [VMW_ALL_URL]: { data: [hv] } } }}><MoaviVmwareVmView connId='h1' vmMor='vm-1' migration={<div>old</div>} /></SWRConfig>)
    fireEvent.click(await screen.findByTestId('vmw-tab-migrate'))
    expect(screen.getByTestId('vmw-offline-warning')).toHaveTextContent(/shut it down first|먼저 끄세요/)
    expect(screen.queryByTestId('vmw-tab-replica')).toBeNull()
  })
})

describe('migration tab while replicating', () => {
  it('does not show a running replica as a migration and points to the replica tab', async () => {
    renderWithProviders(<SWRConfig value={{ fallback: {
      [VMW_ALL_URL]: { data: [conn] },
      '/api/v1/moavi/replicas?connId=c1&vmId=vm-1': { data: { id: 'r1', status: 'delta_sync' } },
    } }}><MoaviVmwareVmView connId='c1' vmMor='vm-1' migration={<div data-testid='old-migration'>old</div>} /></SWRConfig>)
    fireEvent.click(await screen.findByTestId('vmw-tab-migrate'))
    expect(await screen.findByTestId('vmw-replica-in-migrate')).toBeInTheDocument()
    expect(screen.queryByTestId('old-migration')).toBeNull()
  })
})
