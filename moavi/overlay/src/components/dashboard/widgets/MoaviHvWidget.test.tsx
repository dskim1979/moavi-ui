// MOAVI '하이퍼바이저 현황' 위젯 — 연결마다 요약 · 끊긴 연결 · 한 종류만 · 빈 상태
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/dashboard/widgets/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent } from '@testing-library/react'

import { renderWithProviders, screen, within } from '@/__tests__/setup/renderWithProviders'

const swr = vi.hoisted(() => ({ value: {} as any }))
vi.mock('@/hooks/useSWRFetch', () => ({ useSWRFetch: () => swr.value }))
vi.mock('@/hooks/useRefreshInterval', () => ({ useRefreshInterval: () => 30000 }))

import MoaviHvWidget, { hvSummary } from './MoaviHvWidget'

const GB = 1024 ** 3
const host = (name: string, cpu: number, mem: number) => ({ name, cpuUsedMhz: cpu, cpuTotalMhz: 100, memUsedBytes: mem * GB, memTotalBytes: 100 * GB, product: 'VMware ESXi 8.0.3' })
const CONNS = [
  { id: 'vc', name: 'vcenter-hq', type: 'vmware', ok: true, monitor: {
    hosts: [host('esx1', 50, 90), host('esx2', 74, 72)],
    vms: [{ power: 'poweredOn' }, { power: 'poweredOn' }, { power: 'poweredOff' }, { power: 'poweredOn', template: true }],
    datastores: [{ capacity: 1000, free: 450 }], alarms: [{ acknowledged: false }, { acknowledged: true }],
  } },
  { id: 'hv', name: 'hyperv-01', type: 'hyperv', ok: true, monitor: { hosts: [host('hv1', 35, 58)], vms: [{ power: 'Running' }], datastores: [], alarms: [] } },
  { id: 'xcp', name: 'xcp-pool', type: 'xcpng', ok: false, error: 'timeout' },
]

beforeEach(() => { swr.value = { data: { data: CONNS }, error: null, isLoading: false } })
afterEach(cleanup)

describe('hvSummary', () => {
  it('adds up hosts, running VMs (no templates), usage and open alarms', () => {
    expect(hvSummary(CONNS[0])).toMatchObject({ ok: true, hosts: 2, vmsOn: 2, vms: 3, cpu: 62, mem: 81, storage: 55, alarms: 1, version: 'VMware ESXi 8.0.3' })
    expect(hvSummary(CONNS[0]).top[0].name).toBe('esx1')
    expect(hvSummary(CONNS[2])).toMatchObject({ ok: false, error: 'timeout' })
  })
})

describe('MoaviHvWidget', () => {
  it('shows every connection with totals, and the unreachable one in red', () => {
    renderWithProviders(<MoaviHvWidget config={{ w: 6 }} onUpdateSettings={undefined} />)
    expect(screen.getByText('vcenter-hq')).toBeInTheDocument()
    expect(within(screen.getByTestId('hv-row-vc')).getByText('81%')).toBeInTheDocument()
    expect(within(screen.getByTestId('hv-row-xcp')).getByText(/연결할 수 없음|unreachable/)).toBeInTheDocument()
    expect(screen.getByText(/1 끊김|1 down/)).toBeInTheDocument()
    // 넓게 두면 많이 쓰는 호스트
    expect(screen.getByText(/많이 쓰는 호스트|Busiest hosts/)).toBeInTheDocument()
  })
  it('shows one kind only and saves the choice in the widget settings', () => {
    const save = vi.fn()
    renderWithProviders(<MoaviHvWidget config={{ w: 4, settings: { kind: 'hyperv' } }} onUpdateSettings={save} />)
    expect(screen.getByText('hyperv-01')).toBeInTheDocument()
    expect(screen.queryByText('vcenter-hq')).toBeNull()
    fireEvent.mouseDown(screen.getByRole('combobox'))
    fireEvent.click(screen.getByRole('option', { name: 'VMware' }))
    expect(save).toHaveBeenCalledWith({ kind: 'vmware' })
  })
  it('names a server that has not answered yet instead of calling it disconnected', () => {
    swr.value = { data: { data: [], reading: [{ id: 'h', name: 'hyperv-01', type: 'hyperv' }], refreshing: true }, error: null, isLoading: false }
    renderWithProviders(<MoaviHvWidget config={{ w: 6 }} onUpdateSettings={vi.fn()} />, { locale: 'ko' } as any)
    expect(screen.getByTestId('hv-reading').textContent).toContain('hyperv-01')
    expect(screen.queryByText(/등록된 하이퍼바이저가 없습니다|No hypervisor connected/)).toBeNull()
  })

  it('explains when no hypervisor is connected', () => {
    swr.value = { data: { data: [] }, error: null, isLoading: false }
    renderWithProviders(<MoaviHvWidget config={{ w: 4 }} onUpdateSettings={undefined} />)
    expect(screen.getByText(/등록된 하이퍼바이저가 없습니다|No hypervisor connected/)).toBeInTheDocument()
  })
})
