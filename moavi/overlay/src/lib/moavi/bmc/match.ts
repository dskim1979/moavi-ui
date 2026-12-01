// MOAVI BMC ↔ Proxmox 노드 자동 연결 — 같은 물리 서버인지 노드에서 직접 확인해 맞춤 (손으로 고르거나 쓰지 않음)
//  노드 쪽 (SSH, 연결 설정의 SSH 사용 시): SMBIOS UUID(/sys/class/dmi/id/product_uuid), 시스템·보드 일련번호,
//                                         ipmitool 이 있으면 BMC IP (ipmitool lan print)
//  BMC 쪽 (Redfish): Systems.UUID, SerialNumber, 등록한 BMC 주소
//  맞추는 순서: BMC IP 일치 → UUID 일치 → 일련번호 일치 (공장 기본값 같은 의미 없는 값은 쓰지 않음)
//  노드 정보는 30분 캐시. SSH 가 꺼진 연결의 노드는 확인할 수 없음 → 화면에서 직접 고름
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/bmc/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { prisma } from "@/lib/db/prisma"
import { pveFetch } from "@/lib/proxmox/client"
import { getConnectionById } from "@/lib/connections/getConnection"
import { executeSSH } from "@/lib/ssh/exec"
import { getNodeIp } from "@/lib/ssh/node-ip"

export type NodeIdentity = {
  connId: string
  connName: string
  node: string
  uuid: string
  serials: string[]
  bmcIp: string
  ssh: boolean // SSH 로 읽었는지 (false 면 확인 불가)
}
export type MatchResult = { connId: string; connName: string; node: string; by: "bmcip" | "uuid" | "serial" } | null

const TTL = 30 * 60_000
const CONCURRENCY = 6
// 한 줄에 key=value — 루트가 아니면 sudo 는 연결 설정을 따름 (executeSSH)
const CMD = [
  'echo "uuid=$(cat /sys/class/dmi/id/product_uuid 2>/dev/null)"',
  'echo "pserial=$(cat /sys/class/dmi/id/product_serial 2>/dev/null)"',
  'echo "bserial=$(cat /sys/class/dmi/id/board_serial 2>/dev/null)"',
  "echo \"bmcip=$(command -v ipmitool >/dev/null 2>&1 && timeout 8 ipmitool lan print 2>/dev/null | awk -F': *' '/^IP Address  /{print $2; exit}')\"",
].join("; ")

// 공장 기본값·빈 값 (여러 서버가 같은 값을 가짐) — 맞추는 데 쓰지 않음
const JUNK = /^(|0+|1234567890|0123456789|to be filled.*|default string|not specified|none|n\/a|system serial number|0{8}-0{4}-0{4}-0{4}-0{12}|f{8}-f{4}-f{4}-f{4}-f{12}|03000200-0400-0500-0006-000700080009)$/i
const clean = (v: unknown) => {
  const s = String(v ?? "").trim()
  return JUNK.test(s) ? "" : s.toLowerCase()
}

const g = globalThis as any
let inFlight: Promise<NodeIdentity[]> | null = null

async function mapLimited<T, R>(items: T[], fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length)
  let i = 0
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, items.length) }, async () => {
    while (i < items.length) {
      const idx = i++
      out[idx] = await fn(items[idx])
    }
  }))
  return out
}

async function collect(): Promise<NodeIdentity[]> {
  const conns = (await prisma.connection.findMany({ select: { id: true, name: true, type: true } })).filter((c: any) => c.type === "pve")
  const targets: { connId: string; connName: string; conn: any; node: string }[] = []
  for (const c of conns) {
    try {
      const conn = await getConnectionById(c.id)
      const nodes = (await pveFetch<any[]>(conn, "/nodes")) || []
      for (const n of nodes) if (n?.node && n.status !== "offline") targets.push({ connId: c.id, connName: c.name, conn, node: String(n.node) })
    } catch {}
  }
  return mapLimited(targets, async t => {
    const base: NodeIdentity = { connId: t.connId, connName: t.connName, node: t.node, uuid: "", serials: [], bmcIp: "", ssh: false }
    try {
      const ip = await getNodeIp(t.conn, t.node)
      const r = await executeSSH(t.connId, ip, CMD, 20_000)
      if (!r.success) return base
      const kv: Record<string, string> = {}
      for (const line of String(r.output || "").split("\n")) {
        const i = line.indexOf("=")
        if (i > 0) kv[line.slice(0, i).trim()] = line.slice(i + 1).trim()
      }
      return {
        ...base,
        ssh: true,
        uuid: clean(kv.uuid),
        serials: [...new Set([clean(kv.pserial), clean(kv.bserial)].filter(Boolean))],
        bmcIp: /^\d{1,3}(\.\d{1,3}){3}$/.test(kv.bmcip || "") && kv.bmcip !== "0.0.0.0" ? kv.bmcip : "",
      }
    } catch {
      return base
    }
  })
}

/** 모든 PVE 노드의 서버 식별 정보 (30분 캐시, refresh=true 면 새로 읽음) */
export async function nodeIdentities(refresh = false): Promise<NodeIdentity[]> {
  const c = g.__moaviBmcIdentities as { at: number; list: NodeIdentity[] } | undefined
  if (!refresh && c && Date.now() - c.at < TTL) return c.list
  if (!inFlight) {
    inFlight = collect()
      .then(list => { g.__moaviBmcIdentities = { at: Date.now(), list }; return list })
      .finally(() => { inFlight = null })
  }
  return inFlight
}

/** BMC 하나 → 같은 물리 서버의 노드 */
export function matchNode(ids: NodeIdentity[], bmc: { host: string; uuid?: string; serial?: string }): MatchResult {
  const host = String(bmc.host || "").replace(/:\d+$/, "").replace(/^\[|\]$/g, "")
  const pick = (x: NodeIdentity | undefined, by: "bmcip" | "uuid" | "serial"): MatchResult =>
    x ? { connId: x.connId, connName: x.connName, node: x.node, by } : null
  const uuid = clean(bmc.uuid)
  const serial = clean(bmc.serial)
  const one = (list: NodeIdentity[]) => (list.length === 1 ? list[0] : undefined) // 둘 이상이면 믿지 않음
  return pick(one(ids.filter(x => x.bmcIp && x.bmcIp === host)), "bmcip")
    || (uuid ? pick(one(ids.filter(x => x.uuid === uuid)), "uuid") : null)
    || (serial ? pick(one(ids.filter(x => x.serials.includes(serial))), "serial") : null)
}
