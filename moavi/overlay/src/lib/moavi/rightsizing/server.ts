// MOAVI 줄일 수 있는 VM — 서버 쪽 판단 (API 라우트·리소스 보고서가 함께 씀)
//  범위: 연결(allowedConnections — 대시보드와 같은 규칙) × VM 조회 권한으로 거른 실행 중 Proxmox VM
//  판단은 엔진(사용 기록의 평균·p95·최대). 엔진이 없거나 보고서 기능이 없어 기록이 없으면 지금 사용률로 대체 (mode 'now')
//
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/rightsizing/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { NextResponse } from "next/server"

import { getPrincipal } from "@/lib/auth/principal"
import { getConnectionById } from "@/lib/connections/getConnection"
import { pveFetch } from "@/lib/proxmox/client"
import { filterVmsByPermission, PERMISSIONS } from "@/lib/rbac"
import { engineRelayBuffered } from "@/lib/moavi/engineProxy"
import { allowedConnections } from "@/lib/moavi/scope"
import { judgeNow, RS_DEFAULT, type RsPolicy, type RsResult, type RsVm } from "./model"

type Guest = { connId: string; connName: string; node: string; type: string; vmid: string; id: string; name: string; cpus: number; memBytes: number; tags: string[]; cpuNow: number | null; memNow: number | null }

/** 엔진에 새 본문으로 (사용자·테넌트 헤더 포함) */
export async function engine(req: Request, method: string, path: string, body: unknown, context: Record<string, unknown>) {
  const init: RequestInit = { method, headers: { "content-type": "application/json", cookie: req.headers.get("cookie") || "" } }
  if (method !== "GET") init.body = JSON.stringify(body ?? {})
  const url = new URL(req.url)
  return engineRelayBuffered(new Request(`${url.origin}${url.pathname}`, init), path, context)
}

/** 실행 중 Proxmox VM (템플릿 제외) — 연결마다 /cluster/resources */
async function runningGuests(tenantId: string): Promise<Guest[]> {
  const conns = await allowedConnections(tenantId)
  const lists = await Promise.all(conns.map(async (c: any) => {
    try {
      const conn = await getConnectionById(c.id)
      const rows = await pveFetch<any[]>(conn, "/cluster/resources?type=vm", {}, { timeoutMs: 15_000 })
      return (rows || [])
        .filter(r => r && r.status === "running" && r.template !== 1 && (r.type === "qemu" || r.type === "lxc"))
        .map(r => ({
          connId: c.id, connName: c.name, node: String(r.node || ""), type: String(r.type), vmid: String(r.vmid),
          id: `${c.id}:${r.type}:${r.node}:${r.vmid}`, name: String(r.name || r.vmid),
          cpus: Number(r.maxcpu) || 0, memBytes: Number(r.maxmem) || 0,
          tags: String(r.tags || "").split(/[;,\s]+/).map((t: string) => t.trim()).filter(Boolean),
          cpuNow: Number.isFinite(Number(r.cpu)) ? Number(r.cpu) * (Number(r.maxcpu) || 0) : null,
          memNow: Number.isFinite(Number(r.mem)) ? Number(r.mem) : null,
        }))
    } catch {
      return [] as Guest[]
    }
  }))
  return lists.flat()
}

export async function who(req: Request) {
  const r = await getPrincipal()
  if (!r.ok) return null
  return r.principal
}

export async function judge(req: Request, en: boolean, policyPreview?: unknown, onlyConn?: string): Promise<RsResult | Response> {
  const principal = await who(req)
  if (!principal) return NextResponse.json({ error: "Not authenticated" }, { status: 401 })
  const tenantId = principal.tenantId
  const ctx = { en, tenantId }
  const all = (await runningGuests(tenantId)).filter(g => !onlyConn || g.connId === onlyConn)
  const guests = await filterVmsByPermission(principal, all, PERMISSIONS.VM_VIEW, tenantId)
  const vms = guests.map(({ cpuNow: _c, memNow: _m, id: _i, ...g }) => g)

  const ev = await engine(req, "POST", "/moavi/rightsizing/evaluate", { vms, policy: policyPreview }, ctx).catch(() => null)
  let policy: RsPolicy = (policyPreview as RsPolicy) || RS_DEFAULT
  let known = false
  if (ev?.ok) {
    const j = await ev.json()
    // 사용 기록이 한 대도 없으면(막 설치·기록 시작 전) 모두 '판단 보류'가 되므로 지금 사용률로
    if (!vms.length || Number(j.historyVms) > 0) return { policy: j.policy, results: j.results, mode: "history" }
    policy = { ...policy, ...j.policy }
    known = true
  }
  // 기록이 없는 판·엔진 없음 → 지금 사용률로 (정책은 저장된 것, 없으면 표준)
  if (!policyPreview && !known) {
    const pr = await engine(req, "GET", "/moavi/rightsizing/policy", undefined, ctx).catch(() => null)
    if (pr?.ok) policy = await pr.json()
  }
  const results: RsVm[] = guests.map(({ id: _i, ...g }) => judgeNow(g, policy))
  return {
    policy, results, mode: "now",
    note: en ? "No usage history yet (it builds up with the Reports feature) — judged on current usage."
      : "사용 기록이 없어(보고서 기능에서 쌓임) 지금 사용률로 판단했습니다.",
  }
}

