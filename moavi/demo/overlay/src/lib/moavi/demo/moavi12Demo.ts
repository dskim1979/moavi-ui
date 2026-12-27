// MOAVI 데모 — 1.2 에서 생긴 화면의 가짜 응답 (쿠버네티스는 kubeDemo.ts)
//  SDN 편집 · 컨테이너 클러스터 간 이동 · VMware 호스트 이동(vMotion) · 초기 설정 파일(cloud-init)
//  바꾸는 요청(POST 등)은 moaviDemo.ts 에서 막힘 — 여기는 읽기만
import { NextResponse } from 'next/server'

const HDR = { 'Cache-Control': 'no-store' }
const ok = (data: any) => NextResponse.json({ data }, { headers: HDR })
const GiB = 1024 ** 3

// ---------------------------------------------------------------- SDN 편집 (클러스터 > SDN > 편집)
function sdn(connectionId: string | null) {
  if (connectionId !== 'demo-pve-cluster-001') return { zones: [], vnets: [], controllers: [] }
  return {
    zones: [
      { zone: 'svc', type: 'vlan', bridge: 'vmbr1', ipam: 'pve', managed: false },
      { zone: 'tenant', type: 'vxlan', peers: '10.10.10.1,10.10.10.2,10.10.10.8,10.10.10.12', mtu: 1450, ipam: 'pve', managed: true },
      { zone: 'evpn1', type: 'evpn', controller: 'evpn-ctl', 'vrf-vxlan': 10000, exitnodes: 'pve-node-01,pve-node-02', ipam: 'pve', managed: false },
    ],
    vnets: [
      { vnet: 'k8sprod', zone: 'svc', tag: 20, alias: '운영 쿠버네티스', managed: false, subnets: [{ subnet: 'svc-10.10.20.0-24', cidr: '10.10.20.0/24', gateway: '10.10.20.1', type: 'subnet' }] },
      { vnet: 'k8sdev', zone: 'svc', tag: 30, alias: '개발 k3s', managed: false, subnets: [{ subnet: 'svc-10.10.30.0-24', cidr: '10.10.30.0/24', gateway: '10.10.30.1', type: 'subnet' }] },
      { vnet: 'dmz', zone: 'svc', tag: 110, alias: 'DMZ 웹', managed: false, state: 'changed', subnets: [{ subnet: 'svc-172.16.110.0-24', cidr: '172.16.110.0/24', gateway: '172.16.110.1', type: 'subnet' }] },
      { vnet: 'tn001web', zone: 'tenant', tag: 10001, alias: '테넌트 ○○구청 웹', managed: true, subnets: [{ subnet: 'tenant-192.168.101.0-24', cidr: '192.168.101.0/24', gateway: '192.168.101.1', snat: 1, type: 'subnet', 'dhcp-range': ['start-address=192.168.101.100,end-address=192.168.101.200'] }] },
      { vnet: 'vrfapp', zone: 'evpn1', tag: 11000, alias: '업무망 (EVPN)', managed: false, subnets: [{ subnet: 'evpn1-10.50.0.0-16', cidr: '10.50.0.0/16', gateway: '10.50.0.1', type: 'subnet' }] },
    ],
    controllers: [{ controller: 'evpn-ctl', type: 'evpn' }],
  }
}

// ---------------------------------------------------------------- 컨테이너 이동 (다른 클러스터로)
function containerMove(q: URLSearchParams) {
  const vmid = Number(q.get('vmid') || 0)
  const data: Record<string, unknown> = {
    source: { name: `ct-${vmid || 300}`, running: true, storages: ['ceph-rbd'], bridges: ['vmbr0'] },
    blockers: [],
  }
  if (q.get('targetConnectionId')) {
    data.target = {
      nodes: ['pve-dr-01', 'pve-dr-02', 'pve-dr-03'],
      storages: [{ storage: 'ceph-dr', type: 'rbd', avail: 12.6 * 1024 * GiB }, { storage: 'local-lvm', type: 'lvmthin', avail: 820 * GiB }],
      bridges: ['vmbr0', 'vmbr1'], vmid: vmid || 300,
    }
  }
  return data
}

// ---------------------------------------------------------------- VMware 호스트 이동 (vMotion)
const ESXI = [
  { mor: 'host-11', name: 'esxi-01.demo.local', memTotal: 512, memFree: 188 },
  { mor: 'host-12', name: 'esxi-02.demo.local', memTotal: 512, memFree: 241 },
  { mor: 'host-13', name: 'esxi-03.demo.local', memTotal: 512, memFree: 302 },
  { mor: 'host-14', name: 'esxi-04.demo.local', memTotal: 384, memFree: 372, maintenance: true },
]
const VM_NAMES: Record<string, string> = { 'vm-101': 'legacy-erp-01', 'vm-102': 'legacy-fileserver', 'vm-103': 'legacy-oracle-db', 'vm-104': 'legacy-jenkins', 'vm-105': 'legacy-sharepoint', 'vm-106': 'legacy-monitoring' }
function hostMove(vmid: string) {
  const current = vmid === 'vm-103' || vmid === 'vm-104' ? 'host-12' : vmid === 'vm-105' || vmid === 'vm-106' ? 'host-13' : 'host-11'
  const datastores = [
    { mor: 'datastore-21', name: 'vsanDatastore', type: 'vsan', free: 14.2 * 1024 * GiB, capacity: 30 * 1024 * GiB, accessible: true },
    { mor: 'datastore-22', name: 'SAN-LUN-01', type: 'VMFS', free: 3.1 * 1024 * GiB, capacity: 8 * 1024 * GiB, accessible: true },
    { mor: 'datastore-23', name: 'NFS-backup', type: 'NFS', free: 22 * 1024 * GiB, capacity: 40 * 1024 * GiB, accessible: true },
  ]
  return {
    vm: { mor: vmid, name: VM_NAMES[vmid] ?? vmid, power: 'poweredOn', host: current, hostName: ESXI.find(h => h.mor === current)!.name, memMb: 16384, datastores: ['datastore-22'], computeResource: 'domain-c8' },
    hosts: ESXI.map(h => {
      const blockers: string[] = []
      if (h.mor === current) blockers.push('current')
      if (h.maintenance) blockers.push('maintenance')
      return {
        mor: h.mor, name: h.name, cluster: 'Demo-Cluster', computeResource: 'domain-c8', pool: 'resgroup-9', connection: 'connected', maintenance: !!h.maintenance,
        memFreeBytes: h.memFree * GiB, memTotalBytes: h.memTotal * GiB, vmotion: true, current: h.mor === current, blockers,
        datastores: h.mor === 'host-14' ? ['datastore-21'] : datastores.map(d => d.mor),
      }
    }),
    datastores,
    running: null,
  }
}

// ---------------------------------------------------------------- 초기 설정 파일 (cloud-init 스니펫)
const cloudInit = () => ({
  files: ['base-hardening.yaml', 'k8s-node.yaml', 'monitoring-agent.yaml'].map(name => ({ volid: `cephfs:snippets/${name}`, name, storage: 'cephfs', shared: true })),
  unread: [],
})

/** 1.2 화면의 읽기 요청이면 가짜 응답, 아니면 null */
export function moavi12DemoResponse(req: Request, path: string, method: string): Response | null {
  if (method !== 'GET') return null
  const q = new URL(req.url).searchParams
  if (path === '/api/v1/moavi/sdn') return ok(sdn(q.get('connectionId')))
  if (path === '/api/v1/moavi/container-move') return ok(containerMove(q))
  if (path === '/api/v1/moavi/cloudinit-files') return ok(cloudInit())
  const hm = /^\/api\/v1\/moavi\/hv\/[^/]+\/vms\/([^/]+)\/host-move$/.exec(path)
  if (hm) {
    if (q.get('task')) return ok({ status: 'done', progress: 100 })
    return ok(hostMove(decodeURIComponent(hm[1])))
  }
  return null
}
