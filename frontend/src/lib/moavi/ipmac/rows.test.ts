import { describe, expect, it } from 'vitest'

import type { IpMacHvConn } from './merge'
import {
  buildIpMac, formatMac, fromHv, fromProxmox, groupIpMac, inventoryHref, ipMacCsv, macKey, summarize,
  type PveGuest, type PveInventory,
} from './rows'

const inv: PveInventory = {
  clusters: [{
    id: 'c1', name: 'PVE',
    nodes: [
      { node: 'pve1', status: 'online', cpu: 0.25, mem: 4, maxmem: 16, ip: '192.168.0.11', ips: ['192.168.0.11', '10.10.0.11'] },
      { node: 'pve2', status: 'online', maintenance: 'maintenance', ip: '192.168.0.12', ips: ['192.168.0.12'] },
    ],
  }],
}
const g = (over: Partial<PveGuest>): PveGuest => ({ connId: 'c1', connectionName: 'PVE', node: 'pve1', vmid: 100, name: 'web', type: 'qemu', status: 'running', cpu: 3.5, ram: 40, ...over })

const hv: IpMacHvConn[] = [{
  id: 'v1', name: 'vCenter', type: 'vmware', label: 'VMware vSphere', ok: true,
  hosts: [{ id: 'host-1', name: 'esxi1', cluster: 'C1', status: 'ok', power: 'poweredOn', maintenance: false, cpuPct: 10, memPct: 50,
    nics: [{ mac: '00:50:56:aa:00:01', ips: ['192.168.0.21'], network: 'Management Network', label: 'vmk0', role: 'mgmt' },
      { mac: '3c:ec:ef:00:00:01', ips: [], network: '', label: 'vmnic0', role: 'phys' }] }],
  vms: [{ id: 'vm-10', name: 'app', hostId: 'host-1', power: 'poweredOn', cpuPct: 5, memPct: 20, guestOs: 'Linux', tools: 'guestToolsRunning',
    nics: [{ mac: '00:50:56:bb:00:01', ips: ['192.168.0.11'], network: 'VM Network', label: 'Network adapter 1' }] },
  { id: 'vm-11', name: 'notools', hostId: 'host-1', power: 'poweredOff', cpuPct: null, memPct: null, guestOs: '', tools: '',
    nics: [{ mac: '00:50:56:bb:00:02', ips: [], network: 'VM Network', label: 'Network adapter 1' }] }],
}]

describe('MAC 형식', () => {
  it('구분자·대소문자를 무시한 열쇠와 표시 형식', () => {
    expect(macKey('BC-24-11:aa.bb:cc')).toBe('bc2411aabbcc')
    expect(formatMac('bc2411aabbcc')).toBe('BC:24:11:AA:BB:CC')
  })
})

describe('Proxmox', () => {
  it('노드: 관리 IP 먼저, CPU·메모리 %, 점검 중', () => {
    const d = fromProxmox(inv, [])
    expect(d.hosts[0]).toMatchObject({ name: 'pve1', status: 'online', cpuPct: 25, memPct: 25, ips: ['192.168.0.11', '10.10.0.11'], macs: [] })
    expect(d.hosts[1].status).toBe('maintenance')
    expect(d.hosts[0].href).toBe('/infrastructure/inventory?selectType=node&selectId=c1%3Apve1')
  })

  it('VM: 현재 IP 와 마지막 확인 IP 를 나눔, 노드에 붙음', () => {
    const d = fromProxmox(inv, [g({ ips: ['10.0.0.5', '10.0.0.9'], staleIps: ['10.0.0.9'], macs: ['bc:24:11:00:00:01'] })])
    expect(d.vms[0]).toMatchObject({ hostKey: 'pve:c1:pve1', ips: ['10.0.0.5'], staleIps: ['10.0.0.9'], macs: ['BC:24:11:00:00:01'], cpuPct: 3.5, memPct: 40 })
  })
})

describe('다른 하이퍼바이저', () => {
  it('호스트 IP·MAC 은 카드에서, 관리 카드 IP 먼저. VM 은 카드별', () => {
    const d = fromHv(hv)
    expect(d.hosts[0]).toMatchObject({ kind: 'vmware', name: 'esxi1', status: 'online', ips: ['192.168.0.21'], macs: ['00:50:56:AA:00:01', '3C:EC:EF:00:00:01'] })
    expect(d.hosts[0].href).toBe('/infrastructure/inventory?selectType=exthost&selectId=v1%3Ahost-1')
    expect(d.vms[0]).toMatchObject({ hostKey: 'vmware:v1:host-1', status: 'running', ips: ['192.168.0.11'], macs: ['00:50:56:BB:00:01'] })
    expect(d.vms[0].nics[0].network).toBe('VM Network')
    expect(d.vms[1]).toMatchObject({ status: 'stopped', ips: [] })
  })
})

describe('겹침 · 요약', () => {
  it('하이퍼바이저가 달라도, 노드와 VM 사이에도 겹침', () => {
    const d = buildIpMac(fromProxmox(inv, [g({ macs: ['BC:24:11:00:00:01'], ips: ['10.0.0.5'] })]), fromHv(hv))
    const pve1 = d.hosts.find(h => h.name === 'pve1')!
    const app = d.vms.find(v => v.name === 'app')!
    expect(pve1.dupIps).toEqual(['192.168.0.11'])
    expect(app.dupIps).toEqual(['192.168.0.11'])
    expect(summarize(d)).toMatchObject({ hosts: 3, guests: 3, dupIps: 1, dupMacs: 0, noIp: 1 })
  })

  it('템플릿과 VM 안 가상 브리지 기본 주소는 겹침으로 세지 않음', () => {
    const d = buildIpMac(fromProxmox(inv, [
      g({ vmid: 100, macs: ['BC:24:11:00:00:01'], ips: ['172.17.0.1', '10.0.0.5'] }),
      g({ vmid: 101, macs: ['BC:24:11:00:00:01'], template: true }),
      g({ vmid: 102, ips: ['172.17.0.1', '10.0.0.6'] }),
    ]))
    expect(d.vms.flatMap(r => [...r.dupMacs, ...r.dupIps])).toEqual([])
  })
})

describe('groupIpMac', () => {
  const data = buildIpMac(fromProxmox(inv, [
    g({ vmid: 100, name: 'web', macs: ['BC:24:11:AA:BB:CC'], ips: ['192.168.0.50'] }),
    g({ vmid: 101, name: 'db', node: 'pve2', macs: ['BC:24:11:00:00:02'], ips: ['192.168.0.51'] }),
    g({ vmid: 102, name: 'dup', macs: ['BC:24:11:00:00:02'] }),
  ]), fromHv(hv))

  it('노드 아래 VM, Proxmox 먼저', () => {
    const gs = groupIpMac(data)
    expect(gs.map(x => x.host.name)).toEqual(['pve1', 'pve2', 'esxi1'])
    expect(gs[0].vms.map(v => v.vmid)).toEqual(['100', '102'])
  })

  it('MAC 은 구분자 상관없이, 맞는 VM 만', () => {
    const gs = groupIpMac(data, { q: 'aa-bb-cc' })
    expect(gs.map(x => [x.host.name, x.vms.map(v => v.name)])).toEqual([['pve1', ['web']]])
  })

  it('노드 IP 로 찾으면 그 노드의 VM 전부', () => {
    const gs = groupIpMac(data, { q: '192.168.0.21' })
    expect(gs.map(x => [x.host.name, x.vms.length])).toEqual([['esxi1', 2]])
  })

  it('네트워크 이름으로도', () => {
    expect(groupIpMac(data, { q: 'vm network' }).flatMap(x => x.vms.map(v => v.name))).toEqual(['app', 'notools'])
  })

  it('겹침만 · IP 없음만 · 하이퍼바이저 종류', () => {
    expect(groupIpMac(data, { onlyDup: true }).flatMap(x => x.vms.map(v => v.name))).toEqual(['dup', 'db', 'app'])
    expect(groupIpMac(data, { onlyNoIp: true }).flatMap(x => x.vms.map(v => v.name))).toEqual(['dup', 'notools'])
    expect(groupIpMac(data, { kind: 'vmware' }).map(x => x.host.name)).toEqual(['esxi1'])
  })

  it('노드 목록에 없는 VM 도 자리를 만들어 보여 줌', () => {
    const gs = groupIpMac(buildIpMac(fromProxmox({ clusters: [] }, [g({ node: 'pve9' })])))
    expect(gs[0].host.name).toBe('pve9')
    expect(gs[0].vms).toHaveLength(1)
  })
})

describe('inventoryHref · CSV', () => {
  it('인벤토리 주소는 상단 검색창과 같은 형식', () => {
    expect(inventoryHref({ vmid: '100', connId: 'c1', node: 'pve1', type: 'lxc' })).toBe('/infrastructure/inventory?vmid=100&connId=c1&node=pve1&type=lxc')
  })

  it('대상 하나에 한 줄, 주소는 열로 나누고 여러 개는 칸 안 줄 바꿈, BOM, 수식 막기', () => {
    const d = buildIpMac(fromHv(hv), fromProxmox({ clusters: [] }, [g({ node: 'x', name: '=cmd', macs: ['BC:24:11:00:00:01'], ips: ['10.0.0.6'], staleIps: ['10.0.0.6'] })]))
    const csv = ipMacCsv(groupIpMac(d))
    expect(csv.startsWith('\ufeff하이퍼바이저,연결,노드,구분,이름,VMID,상태,CPU %,메모리 %,MAC 주소,IP 주소,마지막 확인 IP,네트워크,겹친 주소\r\n')).toBe(true)
    expect(csv).toContain('VMware,vCenter,esxi1,노드,esxi1,,온라인,10,50,"00:50:56:AA:00:01\n3C:EC:EF:00:00:01",192.168.0.21,,Management Network,')
    expect(csv).toContain('VMware,vCenter,esxi1,VM,app,,실행 중,5,20,00:50:56:BB:00:01,192.168.0.11,,VM Network,')
    expect(csv).toContain("'=cmd")
    expect(csv).toContain(',,10.0.0.6,,')
    expect(csv).toContain('\r\n\r\n') // 노드 사이 빈 줄
  })
})

describe('vCenter 와 ESXi 를 둘 다 등록한 경우', () => {
  it('같은 VMware 호스트·VM 이 두 연결에서 보여도 겹침 아님, 다른 VM 이 같은 MAC 을 쓰면 여전히 겹침', () => {
    const direct: IpMacHvConn = { ...hv[0], id: 'e1', name: 'ESXi 직접' }
    const other: IpMacHvConn = {
      ...hv[0], id: 'v2', name: 'vCenter2',
      hosts: [{ ...hv[0].hosts[0], id: 'host-9', name: 'esxi9', nics: [] }],
      vms: [{ ...hv[0].vms[0], id: 'vm-90', name: 'copy', hostId: 'host-9' }],
    }
    const d = buildIpMac(fromHv([hv[0], direct]))
    expect(d.hosts.every(h => h.dupMacs.length === 0 && h.dupIps.length === 0)).toBe(true)
    expect(d.vms.every(v => v.dupMacs.length === 0 && v.dupIps.length === 0)).toBe(true)
    expect(summarize(d).dupMacs).toBe(0)
    const d2 = buildIpMac(fromHv([hv[0], other]))
    expect(d2.vms.find(v => v.name === 'copy')!.dupMacs.map(macKey)).toEqual([macKey('00:50:56:bb:00:01')])
  })
})
