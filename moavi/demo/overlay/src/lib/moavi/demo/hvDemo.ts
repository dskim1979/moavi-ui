// MOAVI 데모 — 다른 하이퍼바이저(Hyper-V · Nutanix · Citrix XenServer) 가짜 자료와 모든 하이퍼바이저의 MAC·IP
//  VMware 는 moaviDemo.ts 의 vmwareDemo() 를 받아 앞에 붙임 → 대시보드 · 인벤토리 · 네트워크 구성 · IP·MAC 관리가 같은 자료를 봄
//  연결 id·이름은 apply-demo.py 의 HV_CONNS(연결 목록)와 같아야 함
import { mergeHv, type IpMacHvConn } from '@/lib/moavi/ipmac/merge'
import type { HvAddresses, HvNic } from '@/lib/moavi/ipmac/types'
import type { VmwMonitor } from '@/lib/moavi/vmware/monitor'

const GB = 1024 ** 3
const DAY = 86_400

type Conn = { id: string; name: string; type: string; label: string; url: string; capabilities: Record<string, boolean>; ok: boolean; monitor: VmwMonitor }
type HostDef = { id: string; name: string; ip: string; cores: number; memGB: number; cpu: number; mem: number; warn?: boolean }
/** [이름, 호스트 순번, vCPU, 메모리 GB, CPU %, 메모리 %, 게스트 OS, 네트워크 순번, 전원(기본 켜짐)] */
type VmDef = [string, number, number, number, number, number, string, number, ('off' | 'suspended')?]
type ConnDef = {
  id: string; name: string; type: 'hyperv' | 'nutanix' | 'xcpng'; label: string; url: string; clone: boolean; replica: boolean
  cluster: string; version: string; vendor: string; model: string; product: string
  hosts: HostDef[]; vms: VmDef[]; nets: { name: string; subnet: string }[]; store: { name: string; type: string; tb: number; freeTb: number }
  macPrefix: string; mgmtNic: string; nic: string
  alarm?: { name: string; host: number; minutes: number }
}

const WIN22 = 'Windows Server 2022 Datacenter'
const WIN19 = 'Windows Server 2019 Standard'
const RHEL9 = 'Red Hat Enterprise Linux 9'
const UBU24 = 'Ubuntu 24.04 LTS'
const ROCKY = 'Rocky Linux 9'

const DEFS: ConnDef[] = [
  {
    id: 'demo-hyperv-001', name: '행정업무 Hyper-V 클러스터', type: 'hyperv', label: 'Hyper-V', url: 'https://10.10.10.70:5986', clone: false, replica: false,
    cluster: 'HV-CLUSTER01', version: '10.0.20348', vendor: 'HPE', model: 'ProLiant DL380 Gen10', product: 'Microsoft Windows Server 2022 Datacenter 10.0.20348',
    hosts: [
      { id: 'HV-NODE01', name: 'hv-node-01', ip: '10.10.10.71', cores: 32, memGB: 384, cpu: 34, mem: 58 },
      { id: 'HV-NODE02', name: 'hv-node-02', ip: '10.10.10.72', cores: 32, memGB: 384, cpu: 27, mem: 49 },
    ],
    nets: [{ name: 'vSwitch-업무망', subnet: '10.10.70' }, { name: 'vSwitch-관리망', subnet: '10.10.71' }],
    vms: [
      ['gw-groupware-01', 0, 8, 32, 41, 67, WIN22, 0], ['gw-groupware-02', 1, 8, 32, 36, 63, WIN22, 0], ['hr-payroll-01', 0, 4, 16, 18, 52, WIN19, 0],
      ['edms-doc-01', 1, 4, 24, 29, 71, WIN22, 0], ['mssql-admin-01', 0, 8, 64, 47, 82, WIN22, 0], ['wsus-01', 1, 2, 8, 6, 44, WIN22, 1], ['print-server-01', 1, 2, 4, 0, 0, WIN19, 1, 'off'],
    ],
    store: { name: 'CSV-Volume1', type: 'CSVFS', tb: 24, freeTb: 9.7 }, macPrefix: '00:15:5D:46', mgmtNic: 'vEthernet (Mgmt)', nic: 'Network Adapter',
  },
  {
    id: 'demo-nutanix-001', name: '민원서비스 Nutanix 클러스터', type: 'nutanix', label: 'Nutanix AHV', url: 'https://10.10.10.80:9440', clone: true, replica: false,
    cluster: 'NTNX-CLUSTER01', version: '6.10', vendor: 'Nutanix', model: 'NX-3170-G8', product: 'Nutanix AHV 20230302.102005',
    hosts: [
      { id: 'ntnx-host-1', name: 'ahv-node-01', ip: '10.10.10.81', cores: 48, memGB: 768, cpu: 38, mem: 61 },
      { id: 'ntnx-host-2', name: 'ahv-node-02', ip: '10.10.10.82', cores: 48, memGB: 768, cpu: 44, mem: 79, warn: true },
      { id: 'ntnx-host-3', name: 'ahv-node-03', ip: '10.10.10.83', cores: 48, memGB: 768, cpu: 31, mem: 55 },
    ],
    nets: [{ name: '민원-웹 (VLAN 180)', subnet: '10.10.80' }, { name: '민원-DB (VLAN 181)', subnet: '10.10.81' }],
    vms: [
      ['minwon-web-01', 0, 4, 16, 33, 58, ROCKY, 0], ['minwon-web-02', 1, 4, 16, 37, 61, ROCKY, 0], ['minwon-web-03', 2, 4, 16, 29, 55, ROCKY, 0],
      ['minwon-was-01', 0, 8, 32, 48, 72, RHEL9, 0], ['minwon-was-02', 1, 8, 32, 52, 76, RHEL9, 0], ['minwon-db-01', 1, 16, 128, 61, 84, RHEL9, 1],
      ['minwon-db-02', 2, 16, 128, 22, 69, RHEL9, 1], ['kiosk-api-01', 2, 4, 8, 17, 46, UBU24, 0], ['minwon-test-01', 0, 2, 8, 0, 0, UBU24, 0, 'off'],
    ],
    store: { name: 'default-container', type: 'NutanixContainer', tb: 61, freeTb: 28.4 }, macPrefix: '50:6B:8D:50', mgmtNic: 'br0', nic: 'nic0',
    alarm: { name: 'Host memory usage high', host: 1, minutes: 52 },
  },
  {
    id: 'demo-xcpng-001', name: '교육지원 XenServer 풀', type: 'xcpng', label: 'XenServer', url: 'https://10.10.10.90', clone: true, replica: true,
    cluster: 'XEN-POOL01', version: '8.4.0', vendor: 'Lenovo', model: 'ThinkSystem SR650', product: 'XenServer 8.4.0',
    hosts: [
      { id: 'xen-host-1', name: 'xen-node-01', ip: '10.10.10.91', cores: 32, memGB: 256, cpu: 25, mem: 47 },
      { id: 'xen-host-2', name: 'xen-node-02', ip: '10.10.10.92', cores: 32, memGB: 256, cpu: 21, mem: 42 },
    ],
    nets: [{ name: 'Pool-wide network 0', subnet: '10.10.90' }],
    vms: [
      ['vdi-broker-01', 0, 4, 16, 24, 51, WIN22, 0], ['vdi-pool-01', 0, 4, 8, 35, 64, 'Windows 11 Enterprise', 0], ['vdi-pool-02', 1, 4, 8, 28, 60, 'Windows 11 Enterprise', 0],
      ['lms-web-01', 1, 4, 16, 19, 48, UBU24, 0], ['lms-db-01', 0, 8, 32, 31, 70, UBU24, 0], ['edu-archive-01', 1, 2, 8, 0, 0, ROCKY, 0, 'suspended'],
    ],
    store: { name: 'iSCSI-SR01', type: 'LVMoISCSI', tb: 16, freeTb: 7.2 }, macPrefix: '2A:5C:10:5A', mgmtNic: 'xenbr0', nic: 'eth0',
  },
]

const hex = (n: number) => (n & 255).toString(16).padStart(2, '0').toUpperCase()
const vmId = (d: ConnDef, i: number) => `${d.type}-vm-${101 + i}`
const vmIp = (d: ConnDef, i: number) => `${d.nets[d.vms[i][7]].subnet}.${101 + i}`

function monitorOf(d: ConnDef, seed: number): VmwMonitor {
  const t = Date.now() / 420_000
  const near = (base: number, i: number) => (base ? Math.max(1, Math.min(97, base + Math.sin(t + seed + i) * 3)) : 0)
  const hostIds = d.hosts.map(h => h.id)
  return {
    isVcenter: true, version: d.version, fetchedAt: new Date().toISOString(),
    hosts: d.hosts.map((h, i) => ({
      mor: h.id, name: h.name, cluster: d.cluster, connection: 'connected', power: 'poweredOn', maintenance: false, status: h.warn ? 'warn' : 'ok',
      cpuUsedMhz: Math.round(h.cores * 2600 * near(h.cpu, i) / 100), cpuTotalMhz: h.cores * 2600, cores: h.cores,
      memUsedBytes: Math.round(h.memGB * GB * h.mem / 100), memTotalBytes: h.memGB * GB, uptimeS: (64 + seed * 11 + i * 3) * DAY,
      vendor: d.vendor, model: d.model, product: d.product,
    })),
    vms: d.vms.map(([name, host, vcpu, memGB, cpu, mem, guestOs, , off], i) => ({
      mor: vmId(d, i), name, host: d.hosts[host].id, power: off === 'off' ? 'poweredOff' : off === 'suspended' ? 'suspended' : 'poweredOn',
      cpuUsedMhz: Math.round(vcpu * 2600 * near(cpu, i + 7) / 100), cpuMaxMhz: vcpu * 2600, memUsedMb: Math.round(memGB * 1024 * mem / 100), memMb: memGB * 1024, vcpu,
      uptimeS: off ? 0 : (23 + i * 2) * DAY, guestOs, ip: off ? '' : vmIp(d, i), tools: off ? 'guestToolsNotRunning' : 'guestToolsRunning',
      committed: (60 + memGB * 4) * GB, provisioned: (100 + memGB * 6) * GB, disks: memGB >= 32 ? 2 : 1, nics: 1, datastores: [`${d.id}-ds1`],
    })),
    datastores: [{ mor: `${d.id}-ds1`, name: d.store.name, type: d.store.type, capacity: d.store.tb * 1024 * GB, free: d.store.freeTb * 1024 * GB, accessible: true, hosts: hostIds }],
    alarms: d.alarm ? [{
      key: `${d.type}-alarm-1`, entityType: 'HostSystem', entity: d.hosts[d.alarm.host].id, entityName: d.hosts[d.alarm.host].name, alarm: `${d.type}-alarm-1`,
      name: d.alarm.name, status: 'yellow', time: new Date(Date.now() - d.alarm.minutes * 60_000).toISOString(), acknowledged: false,
    }] : [],
  }
}

/** 등록된 다른 하이퍼바이저 전부 (GET /api/v1/moavi/hv) */
export function hvDemoConns(vmware: any): Conn[] {
  return [vmware, ...DEFS.map((d, i) => ({
    id: d.id, name: d.name, type: d.type, label: d.label, url: d.url,
    capabilities: { clone: d.clone, suspend: true, guestOps: true, replica: d.replica }, ok: true, monitor: monitorOf(d, i),
  }))]
}

function vmwareAddresses(m: VmwMonitor): HvAddresses {
  const net = (mor: string) => (mor === 'vm-103' ? 'PG-DB-61' : 'PG-Server-60')
  return {
    hosts: m.hosts.map((h, i) => ({ id: h.mor, name: h.name, nics: [
      { mac: `00:50:56:6A:00:${hex(17 + i)}`, ips: [`10.10.10.${61 + i}`], network: 'Management Network', label: 'vmk0', role: 'mgmt' as const },
      { mac: `B8:CA:3A:6A:10:${hex(17 + i)}`, ips: [], network: '', label: 'vmnic0', role: 'phys' as const },
    ] })),
    vms: m.vms.map((v, i) => ({ id: v.mor, name: v.name, hostId: v.host, nics: [{ mac: `00:50:56:9C:3E:${hex(65 + i)}`, ips: v.ip ? [v.ip] : [], network: net(v.mor), label: 'Network adapter 1' }] })),
  }
}

function addressesOf(d: ConnDef): HvAddresses {
  const vmNic = (i: number): HvNic => ({ mac: `${d.macPrefix}:01:${hex(101 + i)}`, ips: d.vms[i][8] ? [] : [vmIp(d, i)], network: d.nets[d.vms[i][7]].name, label: d.nic })
  return {
    hosts: d.hosts.map((h, i) => ({ id: h.id, name: h.name, nics: [{ mac: `${d.macPrefix}:00:${hex(17 + i)}`, ips: [h.ip], network: '', label: d.mgmtNic, role: 'mgmt' as const }] })),
    vms: d.vms.map((v, i) => ({ id: vmId(d, i), name: v[0], hostId: d.hosts[v[1]].id, nics: [vmNic(i)] })),
  }
}

/** 네트워크 구성 · IP·MAC 관리 (GET /api/v1/moavi/ipmac) — 실제 API 와 같은 mergeHv 로 합침 */
export function hvDemoAddresses(vmware: any): IpMacHvConn[] {
  return hvDemoConns(vmware).map(c => {
    const d = DEFS.find(x => x.id === c.id)
    return { ...mergeHv({ id: c.id, name: c.name, type: c.type, label: c.label }, c.monitor, d ? addressesOf(d) : vmwareAddresses(c.monitor)), ok: true, reading: false }
  })
}
