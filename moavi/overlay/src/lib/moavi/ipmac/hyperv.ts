// MOAVI IP·MAC 관리 — Hyper-V 주소 읽기 (호스트 관리 OS 카드 · VM 네트워크 카드의 MAC · IP · 가상 스위치)
//  접속·실행은 현황(lib/moavi/hv/hyperv.ts monitor)과 같음: WinRM 으로 PowerShell 한 번, 읽기(Get-*)만
//  id 는 monitor 와 같게: 호스트 = Get-VMHost 이름(없으면 COMPUTERNAME) · 클러스터 다른 노드 = 노드 이름, VM = VMId(GUID 소문자), VM 의 hostId = VM 의 ComputerName
//  VM 은 monitor 처럼 접속한 호스트의 VM 만 (다른 노드에 다시 접속하는 것은 WinRM 이중 홉이라 막힘). 다른 노드의 호스트 IP 는 클러스터 네트워크 인터페이스에서
//  VM IP 는 통합 서비스가 알려 준 것만. 없으면 빈 값
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/ipmac/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { WinRMClient } from '@/lib/hyperv/winrm'
import { isSearchableIp } from '@/lib/net/ip'
import { packPs, parseJson, winrmOf } from '../hv/hyperv'
import type { HvConnRow } from '../hv/types'
import { formatMac, macKey } from './rows'
import type { HvAddrHost, HvAddrVm, HvAddresses, HvNic } from './types'

/** 주소 읽기 스크립트 — Get-* 만. 클러스터 조각만 실패해도 넘어감, 나머지 실패는 오류로 */
export const ADDR_PS = String.raw`
$ErrorActionPreference = 'Stop'
$vmh = Get-VMHost
$me = if ($vmh.Name) { [string]$vmh.Name } else { [string]$env:COMPUTERNAME }
$adapters = @(Get-NetAdapter | ForEach-Object {
  @{ Name = [string]$_.Name; Desc = [string]$_.InterfaceDescription; Mac = [string]$_.MacAddress; Hw = [bool]$_.HardwareInterface; Idx = [int]$_.ifIndex }
})
$ips = @(Get-NetIPAddress | ForEach-Object { @{ Idx = [int]$_.InterfaceIndex; Ip = [string]$_.IPAddress } })
$mgmt = @(Get-VMNetworkAdapter -ManagementOS | ForEach-Object { @{ Name = [string]$_.Name; Mac = [string]$_.MacAddress; Switch = [string]$_.SwitchName } })
$switches = @(Get-VMSwitch | ForEach-Object {
  @{ Name = [string]$_.Name; Descs = @(@($_.NetAdapterInterfaceDescriptions) + @($_.NetAdapterInterfaceDescription) | Where-Object { $_ } | ForEach-Object { [string]$_ }) }
})
$all = @(Get-VM)
$vms = @($all | ForEach-Object { @{ Id = $_.VMId.ToString(); Name = [string]$_.Name; Host = [string]$_.ComputerName } })
$vmNics = @($all | Get-VMNetworkAdapter | ForEach-Object {
  @{ VmId = [string]$_.VMId; VmName = [string]$_.VMName; Host = [string]$_.ComputerName; Name = [string]$_.Name; Mac = [string]$_.MacAddress; Switch = [string]$_.SwitchName; Ips = @($_.IPAddresses | ForEach-Object { [string]$_ }) }
})
$nodes = @(); $clusterNics = @()
try {
  $null = Get-Cluster -ErrorAction Stop
  $nodes = @(Get-ClusterNode -ErrorAction Stop | ForEach-Object { [string]$_.Name })
  $clusterNics = @(Get-ClusterNetworkInterface -ErrorAction Stop | ForEach-Object {
    @{ Node = [string]$_.Node; Name = [string]$_.Name; Adapter = [string]$_.Adapter; Network = [string]$_.Network; Ips = @(@($_.Ipv4Addresses) + @($_.Ipv6Addresses) + @($_.Address) | Where-Object { $_ } | ForEach-Object { [string]$_ }) }
  })
} catch {}
@{ Me = $me; Adapters = $adapters; Ips = $ips; Mgmt = $mgmt; Switches = $switches; Vms = $vms; VmNics = $vmNics; Nodes = $nodes; ClusterNics = $clusterNics } | ConvertTo-Json -Depth 5 -Compress
`.trim()

/** ConvertTo-Json 은 하나면 개체, 여럿이면 배열, 없으면 null */
const arr = (v: unknown): any[] => (Array.isArray(v) ? v : v == null || v === '' ? [] : [v])
const str = (v: unknown) => (v == null ? '' : String(v))

/** IP 목록 → 루프백·링크 로컬 등 빼고 중복 제거 */
export function cleanIps(list: unknown): string[] {
  return [...new Set(arr(list).map(x => str(x).trim()).filter(isSearchableIp))]
}

/** MAC(구분자 없는 12자리 · 00-15-5D-.. 등) → AA:BB:..  모르거나 아직 안 정해진(000000000000) 값은 '' */
export function hvMac(raw: unknown): string {
  const k = macKey(str(raw))
  if (k.length !== 12 || /^0+$/.test(k)) return ''
  return formatMac(k)
}

const HV_VNIC = /Hyper-V Virtual Ethernet/i

/** 접속한 호스트의 관리 OS 카드 — 물리 카드 'phys', 관리용 가상 카드(vEthernet · 팀 등 IP 가진 가상 카드) 'mgmt' */
function localNics(data: any): HvNic[] {
  const ipsByIdx = new Map<number, string[]>()
  for (const x of arr(data?.Ips)) {
    const i = Number(x?.Idx)
    ipsByIdx.set(i, [...(ipsByIdx.get(i) ?? []), str(x?.Ip)])
  }
  const mgmtByMac = new Map(arr(data?.Mgmt).map(m => [macKey(str(m?.Mac)), m] as const).filter(([k]) => k.length === 12))
  const switchOf = (desc: string) => desc ? str(arr(data?.Switches).find(s => arr(s?.Descs).some(d => str(d) === desc))?.Name) : ''
  const out: HvNic[] = []
  for (const a of arr(data?.Adapters)) {
    const ips = cleanIps(ipsByIdx.get(Number(a?.Idx)))
    const mac = hvMac(a?.Mac)
    const label = str(a?.Name)
    if (a?.Hw === true) { out.push({ mac, ips, network: switchOf(str(a?.Desc)), label, role: 'phys' }); continue }
    const m = mgmtByMac.get(macKey(str(a?.Mac)))
    if (m || HV_VNIC.test(str(a?.Desc))) { out.push({ mac, ips, network: str(m?.Switch), label, role: 'mgmt' }); continue }
    // 그 밖의 가상 카드(팀 · VPN 등)는 IP 가 있을 때만
    if (ips.length) out.push({ mac, ips, network: '', label, role: 'mgmt' })
  }
  return out
}

/** 스크립트 출력(JSON) → HvAddresses (id 는 hypervProvider.monitor 와 같은 값) */
export function toHypervAddresses(data: any): HvAddresses {
  const me = str(data?.Me) || 'hyperv'
  const hosts: HvAddrHost[] = [{ id: me, name: me, nics: localNics(data) }]
  // 클러스터의 다른 노드 — 클러스터 네트워크 인터페이스의 IP (MAC 은 여기서 모름)
  const clusterNics = arr(data?.ClusterNics)
  for (const n of arr(data?.Nodes)) {
    const name = str(n)
    if (!name || name.toLowerCase() === me.toLowerCase() || hosts.some(h => h.id === name)) continue
    const nics: HvNic[] = clusterNics.filter(c => str(c?.Node).toLowerCase() === name.toLowerCase()).map(c => ({
      mac: '', ips: cleanIps(c?.Ips), network: str(c?.Network),
      label: str(c?.Adapter) || str(c?.Name),
      role: HV_VNIC.test(str(c?.Adapter)) ? 'mgmt' : 'phys',
    }))
    hosts.push({ id: name, name, nics })
  }

  const vms = new Map<string, HvAddrVm>()
  const vmOf = (id: string, name: string, host: string) => {
    let v = vms.get(id)
    if (!v) { v = { id, name: name || id, hostId: host || me, nics: [] }; vms.set(id, v) }
    return v
  }
  for (const v of arr(data?.Vms)) {
    const id = str(v?.Id).toLowerCase()
    if (id) vmOf(id, str(v?.Name), str(v?.Host))
  }
  for (const n of arr(data?.VmNics)) {
    const id = str(n?.VmId).toLowerCase()
    if (!id) continue
    vmOf(id, str(n?.VmName), str(n?.Host)).nics.push({ mac: hvMac(n?.Mac), ips: cleanIps(n?.Ips), network: str(n?.Switch), label: str(n?.Name) })
  }
  return { hosts, vms: [...vms.values()] }
}

/** Hyper-V 연결의 호스트·VM 주소 읽기 — 실패하면 오류를 던짐 */
export async function readHypervAddresses(conn: HvConnRow): Promise<HvAddresses> {
  const raw = await new WinRMClient(winrmOf(conn)).execute(packPs(ADDR_PS))
  return toHypervAddresses(parseJson(raw))
}
