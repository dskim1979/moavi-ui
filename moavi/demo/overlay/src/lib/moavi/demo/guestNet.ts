// MOAVI 데모 — Proxmox VM 의 MAC · IP · 네트워크 (네트워크 구성 > 네트워크 탭, IP·MAC 관리)
//  MAC 은 데모 VM 설정(demo-api.ts net0)과 같은 계산, 쿠버네티스 노드 IP 는 kubeDemo 와 같음
//  꺼진 VM·템플릿은 IP 없음 (게스트 도구가 알려 준 것만 보이는 실제와 같게)
import { NextResponse } from 'next/server'

import mockDataJson from '@/lib/demo/mock-data.json'
import type { NicSegment } from '@/lib/proxmox/nicSegment'
import { kubeNodeIps } from './kubeDemo'

const MOCK = mockDataJson as Record<string, any>
type Zone = { test: RegExp; vlan: number; net: string; bridge: string }
const ZONES: Zone[] = [
  { test: /^(web|nginx|haproxy|traefik|proxy|waf)/, vlan: 10, net: '10.20.10', bridge: 'vmbr1' },
  { test: /^(app|api|erp|crm|rabbitmq|airflow|wiki|nextcloud|jitsi|power-bi)/, vlan: 20, net: '10.20.20', bridge: 'vmbr1' },
  { test: /^(db|nas|minio|nfs|backup|sftp)/, vlan: 30, net: '10.20.30', bridge: 'vmbr1' },
  { test: /^(monitoring|grafana|prometheus|elk|alertmanager|siem|log|ids|forti)/, vlan: 40, net: '10.20.40', bridge: 'vmbr0' },
  { test: /^(dns|dhcp|ntp|ldap|ad-|mail|keycloak|oauth|vault|certs|jump|bastion|firewall|vpn|opnsense)/, vlan: 50, net: '10.20.50', bridge: 'vmbr0' },
  { test: /^(win|exchange)/, vlan: 70, net: '10.20.70', bridge: 'vmbr1' },
]
const REST: Zone = { test: /./, vlan: 60, net: '10.20.60', bridge: 'vmbr1' }
const VNETS: Record<string, { tag: number; alias: string; zone: string; zoneType: string }> = {
  k8sprod: { tag: 20, alias: '운영 쿠버네티스', zone: 'svc', zoneType: 'vlan' },
  k8sdev: { tag: 30, alias: '개발 k3s', zone: 'svc', zoneType: 'vlan' },
  tn001web: { tag: 10001, alias: '테넌트 ○○구청 웹', zone: 'tenant', zoneType: 'vxlan' },
}
const KUBE = kubeNodeIps()

const two = (n: number) => (n % 256).toString(16).padStart(2, '0').toUpperCase()
/** demo-api.ts 의 net0 MAC 과 같은 식 (apply-demo.py 가 그쪽도 같은 식으로 맞춤) */
const macOf = (id: number) => `BC:24:11:${two(id * 7 + (id >> 8))}:${two(id * 13)}:${two(id)}`
const octet = (id: number) => (id < 254 ? id + 1 : 2 + (id % 97))

function place(id: number, name: string): { ip: string; bridge: string; vlan: number | null; segment: NicSegment } {
  const vnet = /^(k8s|rancher)/.test(name) ? 'k8sprod' : KUBE[id] ? 'k8sdev' : id >= 1100 && id < 1200 ? 'tn001web' : null
  if (vnet) {
    const v = VNETS[vnet]
    const vlan = v.zoneType === 'vlan' ? v.tag : null
    const ip = KUBE[id] ?? (vnet === 'tn001web' ? `192.168.101.${id - 1090}` : `10.10.20.${octet(id)}`)
    return { ip, bridge: vnet, vlan: null, segment: { key: `vnet-${vnet}`, label: v.alias, vlan, tag: v.tag, bridgeLabel: v.alias, vnet, zone: v.zone, zoneType: v.zoneType } }
  }
  const z = ZONES.find(x => x.test.test(name)) ?? REST
  return { ip: `${z.net}.${octet(id)}`, bridge: z.bridge, vlan: z.vlan, segment: { key: `vlan-${z.vlan}`, label: `VLAN ${z.vlan}`, vlan: z.vlan, tag: z.vlan, bridgeLabel: z.bridge } }
}

/** VM 목록(/api/v1/vms)에 더할 MAC·IP — 이미 IP 가 있으면(보안 영역 VM) 그대로. demo-api.ts 가 부름 */
export function demoGuestNet(r: any, known?: string[]): { macs: string[]; ips: string[] } {
  const id = Number(r.vmid)
  const on = r.status === 'running' && !r.template
  return { macs: [macOf(id)], ips: known?.length ? known : on ? [place(id, String(r.name || '')).ip] : [] }
}

/** POST /api/v1/vms/networks — VM 마다 브리지 · VLAN · SDN VNet (읽기) */
export async function guestNetworks(req: Request): Promise<Response> {
  const body = await req.json().catch(() => ({}))
  const data: Record<string, unknown> = {}
  for (const v of Array.isArray(body?.vms) ? body.vms : []) {
    const list = (MOCK[`/api/v1/connections/${v.connId}/resources`]?.data ?? []) as any[]
    const id = Number(v.vmid)
    const g = list.find(x => Number(x.vmid) === id)
    const p = place(id, String(g?.name ?? ''))
    const on = !!g && g.status === 'running' && !g.template
    data[`${v.connId}:${v.type}:${v.node}:${v.vmid}`] = { networks: [{ iface: 'net0', bridge: p.bridge, vlanTag: p.vlan, ip: on ? p.ip : null, cidr: on ? 24 : null, segment: p.segment }] }
  }
  return NextResponse.json({ data }, { headers: { 'Cache-Control': 'no-store' } })
}
