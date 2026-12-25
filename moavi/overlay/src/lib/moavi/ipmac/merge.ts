// MOAVI IP·MAC 관리 — 하이퍼바이저 현황(이름·전원·CPU·메모리)과 주소(MAC·IP)를 id 로 합침 (/api/v1/moavi/ipmac 이 씀)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/ipmac/ 로 복사합니다. 수정은 moavi/overlay 에서.

import type { VmwMonitor } from '../vmware/monitor'
import type { HvAddresses, HvNic } from './types'

const pct = (used: number, total: number) => (total > 0 ? Math.round((used / total) * 1000) / 10 : null)

export type IpMacHvHost = {
  id: string; name: string; cluster: string | null; status: string; power: string; maintenance: boolean
  cpuPct: number | null; memPct: number | null; nics: HvNic[]
}
export type IpMacHvVm = {
  id: string; name: string; hostId: string; power: string; cpuPct: number | null; memPct: number | null
  guestOs: string; tools: string; nics: HvNic[]
}
export type IpMacHvConn = {
  id: string; name: string; type: string; label: string
  ok: boolean; error?: string; reading?: boolean; addrError?: string
  hosts: IpMacHvHost[]; vms: IpMacHvVm[]
}

/** 현황 + 주소 → 화면 한 연결 (둘 중 하나만 있어도 보이는 만큼) */
export function mergeHv(base: Pick<IpMacHvConn, 'id' | 'name' | 'type' | 'label'>, m: VmwMonitor | undefined, a: HvAddresses | undefined): Omit<IpMacHvConn, 'ok'> {
  const hostNics = new Map((a?.hosts ?? []).map(h => [h.id, h]))
  const vmNics = new Map((a?.vms ?? []).map(v => [v.id, v]))
  const hosts: IpMacHvHost[] = (m?.hosts ?? []).map(h => ({
    id: h.mor, name: h.name, cluster: h.cluster, status: h.connection === 'connected' ? h.status : 'offline', power: h.power,
    maintenance: h.maintenance, cpuPct: pct(h.cpuUsedMhz, h.cpuTotalMhz), memPct: pct(h.memUsedBytes, h.memTotalBytes),
    nics: hostNics.get(h.mor)?.nics ?? [],
  }))
  const knownHosts = new Set(hosts.map(h => h.id))
  for (const h of a?.hosts ?? []) {
    if (!knownHosts.has(h.id)) hosts.push({ id: h.id, name: h.name, cluster: null, status: 'unknown', power: 'unknown', maintenance: false, cpuPct: null, memPct: null, nics: h.nics })
  }
  const vms: IpMacHvVm[] = (m?.vms ?? []).map(v => {
    const nics = vmNics.get(v.mor)?.nics ?? []
    return {
      id: v.mor, name: v.name, hostId: v.host, power: v.power, cpuPct: pct(v.cpuUsedMhz, v.cpuMaxMhz), memPct: pct(v.memUsedMb, v.memMb),
      guestOs: v.guestOs, tools: v.tools,
      // 주소를 아직 못 읽었으면 현황의 대표 IP 하나라도
      nics: nics.length || !v.ip ? nics : [{ mac: '', ips: [v.ip], network: '', label: '' }],
    }
  })
  const knownVms = new Set(vms.map(v => v.id))
  for (const v of a?.vms ?? []) {
    if (!knownVms.has(v.id)) vms.push({ id: v.id, name: v.name, hostId: v.hostId, power: 'unknown', cpuPct: null, memPct: null, guestOs: '', tools: '', nics: v.nics })
  }
  return { ...base, hosts, vms }
}
