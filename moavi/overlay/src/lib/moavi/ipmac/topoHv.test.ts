import { describe, expect, it } from 'vitest'

import type { IpMacHvConn } from './merge'
import { buildHvInfra, buildHvNetwork, vmStatusOf, withHvTopology } from './topoHv'

const nic = (network: string, ips: string[], mac = '00:50:56:00:00:01') => ({ mac, ips, network, label: '' })

const vmw: IpMacHvConn = {
  id: 'c1', name: 'vcenter', type: 'vmware', label: 'VMware', ok: true,
  hosts: [
    { id: 'host-1', name: 'esx1', cluster: 'cl', status: 'ok', power: 'poweredOn', maintenance: false, cpuPct: 20, memPct: 95, nics: [{ ...nic('Management', ['10.0.0.1']), role: 'mgmt' }] },
    { id: 'host-2', name: 'esx2', cluster: 'cl', status: 'ok', power: 'poweredOn', maintenance: false, cpuPct: 10, memPct: 10, nics: [] },
  ],
  vms: [
    { id: 'vm-1', name: 'web', hostId: 'host-1', power: 'poweredOn', cpuPct: 5, memPct: 30, guestOs: 'Ubuntu', tools: '', nics: [nic('VM Network', ['10.0.0.10']), nic('Backup', ['10.1.0.10'])] },
    { id: 'vm-2', name: 'db', hostId: 'host-1', power: 'poweredOff', cpuPct: null, memPct: null, guestOs: '', tools: '', nics: [nic('VM Network', [])] },
    { id: 'vm-3', name: 'lost', hostId: 'host-9', power: 'poweredOn', cpuPct: null, memPct: null, guestOs: '', tools: '', nics: [] },
  ],
}
const hv: IpMacHvConn = { id: 'c2', name: 'hyperv', type: 'hyperv', label: 'Hyper-V', ok: false, error: 'timeout', hosts: [], vms: [] }

describe('topoHv', () => {
  it('전원 값을 상태로', () => {
    expect(vmStatusOf('poweredOn')).toBe('running')
    expect(vmStatusOf('poweredOff')).toBe('stopped')
    expect(vmStatusOf('suspended')).toBe('paused')
    expect(vmStatusOf('')).toBe('unknown')
  })

  it('구성도: 연결 → 호스트 → VM, 호스트 없는 VM 은 연결 아래 요약', () => {
    const g = buildHvInfra([vmw, hv], { vmThreshold: 8 })
    const ids = g.nodes.map(n => n.id)
    expect(ids).toEqual(expect.arrayContaining(['hvconn-c1', 'hvhost-c1-host-1', 'hvhost-c1-host-2', 'hvvm-c1-vm-1', 'hvvm-c1-vm-2', 'hvsum-c1-orphan', 'hvconn-c2']))
    expect(g.edges.find(e => e.target === 'hvvm-c1-vm-1')?.source).toBe('hvhost-c1-host-1')
    expect(g.edges.find(e => e.target === 'hvsum-c1-orphan')?.source).toBe('hvconn-c1')
    const host1 = g.nodes.find(n => n.id === 'hvhost-c1-host-1')!.data as any
    expect(host1.health).toBe('critical') // 메모리 95%
    expect(host1.ips).toEqual(['10.0.0.1'])
    const conn2 = g.nodes.find(n => n.id === 'hvconn-c2')!.data as any
    expect(conn2.health).toBe('offline')
    expect(conn2.error).toBe('timeout')
    expect(g.hosts).toBe(2)
    expect(g.vms).toBe(3)
  })

  it('구성도: 기준보다 많으면 요약, 상태·연결 거르기', () => {
    const g = buildHvInfra([vmw], { vmThreshold: 1 })
    expect(g.nodes.some(n => n.id === 'hvsum-c1-host-1')).toBe(true)
    expect(g.nodes.some(n => n.type === 'moaviHvVm')).toBe(false)
    const r = buildHvInfra([vmw], { vmThreshold: 8, vmStatus: 'running' })
    expect(r.nodes.filter(n => n.type === 'moaviHvVm').map(n => (n.data as any).label)).toEqual(['web'])
    expect(buildHvInfra([vmw, hv], { vmThreshold: 8, connectionId: 'c2' }).nodes.map(n => n.id)).toEqual(['hvconn-c2'])
  })

  it('네트워크: 카드가 붙은 네트워크마다 VM, 네트워크 모름은 맨 뒤', () => {
    const g = buildHvNetwork([vmw], { vmThreshold: 8 }, '모름')
    const nets = g.nodes.filter(n => n.type === 'moaviHvNet').map(n => n.data as any)
    expect(nets.map(n => n.label)).toEqual(['Backup', 'VM Network', '모름'])
    expect(nets[1].vms.map((v: any) => [v.name, v.ip])).toEqual([['db', null], ['web', '10.0.0.10']])
    expect(nets[2].known).toBe(false)
    expect(nets[2].vms.map((v: any) => v.name)).toEqual(['lost'])
  })

  it('원래 그래프에 붙이기: MOAVI 상자 수 더하기 / 없으면 새로', () => {
    const base = { nodes: [{ id: 'proxcenter', type: 'proxcenter', position: { x: 0, y: 0 }, data: { clusterCount: 1, totalNodes: 3, totalVms: 10 } }], edges: [] }
    const r = withHvTopology(base, [vmw], { vmThreshold: 8 }, '모름')
    expect(r.added).toBe(true)
    expect((r.nodes.find(n => n.id === 'proxcenter')!.data as any)).toMatchObject({ clusterCount: 2, totalNodes: 5, totalVms: 13 })
    expect(r.edges.some(e => e.source === 'proxcenter' && e.target === 'hvconn-c1')).toBe(true)
    const empty = withHvTopology({ nodes: [], edges: [] }, [vmw], { vmThreshold: 8, viewMode: 'network' }, '모름')
    expect(empty.nodes.filter(n => n.id === 'proxcenter')).toHaveLength(1)
    expect(withHvTopology(base, [], { vmThreshold: 8 }, '모름').added).toBe(false)
    expect(withHvTopology(base, [vmw], { vmThreshold: 8, connectionId: 'pve1' }, '모름').added).toBe(false)
  })
})
