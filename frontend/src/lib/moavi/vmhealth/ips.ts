// MOAVI VM 상태 현황(관제판)의 VM 별 IP — 인벤토리와 같은 백그라운드 IP 색인(lib/inventory/guestIpIndex)을 읽기만 함
//  색인 갱신은 그 모듈의 제한 그대로: 연결마다 5분에 한 번, VM 마다 15분에 한 번만 묻고, 노드 호출 슬롯·응답 없는 에이전트 쉬기
//  → 위젯 새로 고침(30초)은 PVE 를 부르지 않음. 인벤토리와 위젯이 같은 결과를 함께 씀
//  고르는 순서: 최신 IPv4 > 최신 IPv6 > (꺼짐·에이전트 무응답) 마지막으로 알던 IP — 마지막 것은 stale
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/vmhealth/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { getConnectionById } from "@/lib/connections/getConnection"
import { attachGuestIps } from "@/lib/inventory/guestIpIndex"

import type { VmHealth } from "./monitor"

export type VmIp = { ip: string; stale?: boolean }

const isV4 = (ip: string) => /^\d{1,3}(\.\d{1,3}){3}$/.test(ip)

/** 보여줄 IP 하나 — 최신 IPv4 > 최신 IPv6 > 오래된 IPv4 > 오래된 IPv6 */
export function pickIp(ips: string[] = [], staleIps: string[] = []): VmIp | null {
  const stale = new Set(staleIps)
  const fresh = ips.filter(ip => !stale.has(ip))
  const old = ips.filter(ip => stale.has(ip))
  const pick = fresh.find(isV4) ?? fresh[0]
  if (pick) return { ip: pick }
  const last = old.find(isV4) ?? old[0]
  return last ? { ip: last, stale: true } : null
}

const isOn = (v: Pick<VmHealth, "state">) => v.state === "running" || v.state === "hang-suspect" || v.state === "unresponsive"

const CONN_TTL_MS = 60_000
const connCache = new Map<string, { at: number; conn: any }>()

async function connOf(id: string, tenantId?: string) {
  const hit = connCache.get(id)
  if (hit && Date.now() - hit.at < CONN_TTL_MS) return hit.conn
  const conn = await getConnectionById(id, tenantId)
  connCache.set(id, { at: Date.now(), conn })
  return conn
}

/** 테스트용 */
export function resetVmHealthIpConnCache() {
  connCache.clear()
}

/**
 * VM 키('<connId>:<vmid>') → IP. vms 는 그 연결의 감시 대상 VM 전부여야 함
 * (색인 갱신은 넘긴 목록을 그 연결의 전체로 봄 — 인벤토리가 넘기는 목록과 같은 범위)
 */
export async function vmHealthIps(vms: VmHealth[], tenantId?: string): Promise<Map<string, VmIp>> {
  const out = new Map<string, VmIp>()
  const byConn = new Map<string, VmHealth[]>()
  for (const v of vms) {
    if (!byConn.has(v.connId)) byConn.set(v.connId, [])
    byConn.get(v.connId)!.push(v)
  }
  for (const [connId, list] of byConn) {
    try {
      const conn = await connOf(connId, tenantId)
      const guests = list.map(v => ({ vmid: v.vmid, node: v.node, type: v.type, status: isOn(v) ? "running" : "stopped", agentEnabled: v.agentOn === true, key: `${connId}:${v.vmid}` }))
      const { vms: withIps } = attachGuestIps(connId, conn, guests)
      for (const g of withIps) {
        const ip = pickIp(g.ips, g.staleIps)
        if (ip) out.set(g.key, ip)
      }
    } catch {
      // 연결을 못 읽으면 그 연결의 IP 만 비움 (상태 표시는 그대로)
    }
  }
  return out
}
