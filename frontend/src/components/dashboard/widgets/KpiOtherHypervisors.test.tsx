// MOAVI 대시보드 카드: Proxmox 가 아닌 하이퍼바이저를 모두 'VMware' 라고 적지 않고, 아직 읽는 중이면 그렇다고 적음
import { cleanup, fireEvent, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { renderWithProviders } from '@/__tests__/setup/renderWithProviders'

const hv = vi.hoisted(() => ({ data: undefined as any, isLoading: false }))

vi.mock('swr', async o => ({ ...(await o<object>()), default: () => ({ ...hv, mutate: vi.fn() }) }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }))

import KpiAlertsWidget from './KpiAlertsWidget'
import KpiClustersWidget from './KpiClustersWidget'
import KpiVmsWidget from './KpiVmsWidget'

const data = { summary: { clusters: 1, nodes: 3, nodesOnline: 3, vmsRunning: 92, vmsTotal: 103 }, alertsSummary: { crit: 2, warn: 1, complete: true }, alerts: [] }
const show = () => renderWithProviders(<><KpiVmsWidget data={data} loading={false} /><KpiClustersWidget data={data} loading={false} /><KpiAlertsWidget data={data} loading={false} /></>)

afterEach(cleanup)

describe('dashboard cards with other hypervisors', () => {
  it('calls them Other, whatever they are', () => {
    hv.isLoading = false
    hv.data = { data: [{ id: 'h', name: 'hv01', type: 'hyperv', ok: true, monitor: { hosts: [{ connection: 'connected', power: 'poweredOn' }], vms: [{ power: 'poweredOn' }, { power: 'poweredOff' }, { power: 'poweredOff', template: true }], datastores: [], alarms: [] } }] }
    show()
    expect(screen.getByText('Proxmox 92/103 · Other 1/2')).toBeInTheDocument()
    expect(screen.getByText('93 / 105')).toBeInTheDocument()
    expect(screen.getByText('Proxmox 3 · Other 1')).toBeInTheDocument()
    expect(document.body.textContent).not.toContain('VMware')
  })

  it('lists each kind on hover, Citrix XenServer for every XAPI host', async () => {
    const c = (id: string, type: string, product: string) => ({ id, name: id, type, ok: true, monitor: { hosts: [{ connection: 'connected', power: 'poweredOn', product }], vms: [{ power: 'poweredOn' }], datastores: [], alarms: [] } })
    hv.isLoading = false
    hv.data = { data: [c('a', 'vmware', 'VMware ESXi'), c('b', 'vmware', 'VMware ESXi'), c('x', 'xcpng', 'XenServer 8.3.0'), c('z', 'xcpng', 'XenServer 7.1.0')] }
    show()
    fireEvent.mouseOver(screen.getByText('Proxmox 3 · Other 4'))
    expect(await screen.findByText('VMware 2 · Citrix XenServer 2')).toBeInTheDocument()
  })

  it('shows what has arrived and that a slow server is still being read', () => {
    hv.isLoading = false
    hv.data = { data: [{ id: 'a', name: 'a', type: 'vmware', ok: true, monitor: { hosts: [{ connection: 'connected', power: 'poweredOn' }], vms: [], datastores: [], alarms: [] } }], reading: [{ id: 'h', name: 'hv01' }], refreshing: true }
    show()
    expect(screen.getByText('Proxmox 3 · Other 1 · loading')).toBeInTheDocument()
  })

  it('says the figures are partial while they are still loading', () => {
    hv.isLoading = true
    hv.data = undefined
    show()
    expect(screen.getByText('Proxmox 92/103 · Other loading')).toBeInTheDocument()
    expect(screen.getByText(/2 Critical .* Other loading/)).toBeInTheDocument()
  })

  it('keeps the usual line when there are none', () => {
    hv.isLoading = false
    hv.data = { data: [] }
    show()
    expect(screen.getByText(/CPU 0%/)).toBeInTheDocument()
    expect(screen.queryByText(/Other/)).toBeNull()
  })
})
