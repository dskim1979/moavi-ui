// MOAVI VM 상태 감시 결과·설정 — /api/v1/moavi/vm-health
//   GET              정상 실행이 아닌 VM 과 점검 중·감시 끔 VM 만
//                    { "<connId>:<vmid>": { state, since, by?, task?, agent?, cause?, causeLine?, restart?, maintenance?, watch? } }
//   GET ?all=1       'VM 상태 현황' 위젯용: 볼 수 있는 VM 전체(이름·노드·상태·CPU·메모리·IP) + 그 VM 이 있는 노드의 CPU·메모리
//                    + 최근 기록 + 의심 기준 + 권한. IP 는 인벤토리와 같은 백그라운드 색인을 읽기만 함 (lib/moavi/vmhealth/ips.ts)
//   POST ?action=vm  { connId, vmid, maintenance?: boolean, note?, until?: ms|null, watch?: boolean } — 점검 중 표시(자동 해제)·감시 끄기 (그 VM 의 설정 변경 권한)
//   POST ?action=settings { suspectMinutes?, agentMinutes? } — 응답 없음 의심 기준(분)·게스트 에이전트 확인 주기(분) (설정 관리 권한)
//  maintenance: { by, at, note?, until? } — 작업 전에 직접 표시, until 이 지나면 저절로 풀림
//  볼 수 있는 VM 만 (VM 조회 권한), provider 테넌트. 감시 결과가 90초보다 오래됐으면 한 번 돌림. 변경은 감사 로그
//  감시: lib/moavi/vmhealth/monitor.ts (클러스터마다 1분에 API 2회 + 의심 VM 만 에이전트 확인)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/api/v1/moavi/vm-health/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { withAudit } from "@/lib/audit/withAudit"
import { NextResponse } from "next/server"

import { getPrincipal } from "@/lib/auth/principal"
import { checkPermission, filterVmsByPermission, PERMISSIONS } from "@/lib/rbac"
import { getCurrentTenantId } from "@/lib/tenant"
import { audit } from "@/lib/audit"
import { getVmHealthCfg, maintenanceOf, readVmHealth, runVmHealth, saveVmHealthCfg, vmKey } from "@/lib/moavi/vmhealth/monitor"
import { vmHealthIps } from "@/lib/moavi/vmhealth/ips"
import { pick, requestIsEnglish } from "@/lib/moavi/i18n"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

let kicking: Promise<any> | null = null
const MAX_UNTIL = 31 * 24 * 3600_000

async function who() {
  const denied = await checkPermission(PERMISSIONS.VM_VIEW)
  if (denied) return null
  const w = await getPrincipal()
  const p = w.ok ? w.principal : undefined
  if (!p) return null
  if ((await getCurrentTenantId()) !== "default") return null
  return p
}

const subject = (p: any) => (p.kind === "token" ? p : p.userId)

async function visible(p: any, list: { connId: string; node: string; type: string; vmid: number }[], perm: string) {
  return new Set(
    (await filterVmsByPermission(subject(p), list.map(v => ({ connId: v.connId, node: v.node, type: v.type, vmid: String(v.vmid) })), perm, p.tenantId))
      .map((v: any) => `${v.connId}:${v.vmid}`),
  )
}

export async function GET(req: Request) {
  try {
    const p = await who()
    if (!p) return NextResponse.json({ vms: {} })
    let st = await readVmHealth()
    if (!st.lastRunAt || Date.now() - st.lastRunAt > 90_000) {
      kicking = kicking || runVmHealth().catch(() => null).finally(() => { kicking = null })
      if (!st.lastRunAt) { await kicking; st = await readVmHealth() }
    }
    const cfg = await getVmHealthCfg()
    const now = Date.now()
    const all = new URL(req.url).searchParams.get("all") === "1"
    const list = Object.values(st.vms)
    const maintOf = (v: any) => maintenanceOf(cfg, vmKey(v.connId, v.vmid), now)
    const pickList = all ? list : list.filter(v => v.state !== "running" || cfg.vms[vmKey(v.connId, v.vmid)] || maintOf(v) || (v.restart && now - v.restart.at < 30 * 60_000))
    const ok = await visible(p, pickList, PERMISSIONS.VM_VIEW)
    // IP: 색인 갱신 범위가 연결 전체여야 해서 감시 대상 전부를 넘기고, 볼 수 있는 VM 것만 씀
    const ips = all ? await vmHealthIps(list, (p as any).tenantId).catch(() => new Map()) : new Map()
    const vms: Record<string, any> = {}
    for (const v of pickList) {
      const k = vmKey(v.connId, v.vmid)
      if (!ok.has(k)) continue
      const m = maintOf(v)
      vms[k] = {
        state: v.state, since: v.since, by: v.by, task: v.task, agent: v.agent,
        ...(v.agentOn !== undefined ? { agentOn: v.agentOn } : {}), ...(v.agentFails ? { agentFails: v.agentFails } : {}),
        ...(v.cause ? { cause: v.cause, causeLine: v.causeLine } : {}),
        ...(v.restart && now - v.restart.at < 30 * 60_000 ? { restart: v.restart } : {}),
        ...(m ? { maintenance: m } : {}), ...(cfg.vms[k]?.watch === false ? { watch: false } : {}),
        ...(all ? { name: v.name, node: v.node, type: v.type, vmid: v.vmid, connId: v.connId, cluster: v.cluster } : {}),
        ...(all && v.state !== "admin-stop" && v.state !== "unexpected-stop" && v.state !== "stopped"
          ? { cpu: v.cpu, maxcpu: v.maxcpu, mem: v.mem, maxmem: v.maxmem, uptime: v.uptime } : {}),
        ...(all && ips.get(k) ? { ip: ips.get(k)!.ip, ...(ips.get(k)!.stale ? { ipStale: true } : {}) } : {}),
      }
    }
    if (!all) return NextResponse.json({ vms, lastRunAt: st.lastRunAt || null })
    const canSettings = !(await checkPermission(PERMISSIONS.ADMIN_SETTINGS))
    const canEdit = !(await checkPermission(PERMISSIONS.VM_CONFIG))
    const events = st.events.filter(e => ok.has(e.key)).slice(0, 100)
    // 노드 CPU·메모리: 볼 수 있는 VM 이 있는 노드만
    const seen = new Set(Object.values(vms).map((v: any) => `${v.connId}:${v.node}`))
    const nodes: Record<string, any> = {}
    for (const [k, n] of Object.entries(st.nodes || {})) if (seen.has(k)) nodes[k] = n
    return NextResponse.json({
      vms, nodes, events, lastRunAt: st.lastRunAt || null, suspectMinutes: cfg.suspectMinutes, agentMinutes: cfg.agentMinutes, canSettings, canEdit,
      errors: Object.keys(st.errors || {}).length,
    })
  } catch (e: any) {
    return NextResponse.json({ error: String(e?.message || e) }, { status: 500 })
  }
}

async function handlePost(req: Request) {
  const t = pick(requestIsEnglish(req))
  try {
    const p = await who()
    if (!p) return NextResponse.json({ error: "Not authenticated" }, { status: 401 })
    const action = new URL(req.url).searchParams.get("action")
    const body = await req.json().catch(() => ({}))
    const cfg = await getVmHealthCfg()
    const by = String((p as any).userEmail || (p as any).userId || "unknown")
    const now = Date.now()

    if (action === "settings") {
      if (await checkPermission(PERMISSIONS.ADMIN_SETTINGS)) return NextResponse.json({ error: t("설정 관리 권한이 필요합니다", "Settings permission required") }, { status: 403 })
      const m = body?.suspectMinutes == null ? cfg.suspectMinutes : Math.round(Number(body.suspectMinutes))
      const a = body?.agentMinutes == null ? cfg.agentMinutes : Math.round(Number(body.agentMinutes))
      if (!(m >= 2 && m <= 120)) return NextResponse.json({ error: t("의심 기준은 2~120분", "The threshold must be 2-120 minutes") }, { status: 400 })
      if (!(a >= 1 && a <= 30)) return NextResponse.json({ error: t("에이전트 확인 주기는 1~30분", "The agent check interval must be 1-30 minutes") }, { status: 400 })
      await saveVmHealthCfg({ ...cfg, suspectMinutes: m, agentMinutes: a })
      await audit({ action: "update", category: "settings", resourceType: "moavi_vm_health", resourceName: "VM 상태 감시", details: { suspectMinutes: m, agentMinutes: a } }).catch(() => {})
      return NextResponse.json({ ok: true, suspectMinutes: m, agentMinutes: a })
    }

    if (action === "vm") {
      const st = await readVmHealth()
      const k = vmKey(String(body?.connId || ""), String(body?.vmid || ""))
      const v = st.vms[k]
      if (!v) return NextResponse.json({ error: t("VM 을 찾지 못했습니다", "VM not found") }, { status: 404 })
      if (!(await visible(p, [v], PERMISSIONS.VM_CONFIG)).has(k)) return NextResponse.json({ error: t("이 VM 의 설정 변경 권한이 없습니다", "No permission to change this VM") }, { status: 403 })
      const cur = { ...(cfg.vms[k] || {}) }
      if (typeof body?.maintenance === "boolean") {
        const until = body?.until == null ? undefined : Number(body.until)
        if (until !== undefined && !(until > now && until <= now + MAX_UNTIL)) return NextResponse.json({ error: t("자동 해제 시각이 올바르지 않습니다", "Invalid auto-end time") }, { status: 400 })
        cur.maintenance = body.maintenance ? { by, at: now, note: String(body?.note || "").slice(0, 200) || undefined, until } : null
      }
      if (typeof body?.watch === "boolean") cur.watch = body.watch
      cfg.vms[k] = cur
      await saveVmHealthCfg(cfg)
      await audit({
        action: "update", category: "system", resourceType: "vm", resourceId: String(v.vmid), resourceName: v.name,
        details: { op: "vm-health", maintenance: body?.maintenance, note: body?.note, until: body?.until ? new Date(Number(body.until)).toISOString() : undefined, watch: body?.watch, cluster: v.cluster, node: v.node },
      }).catch(() => {})
      return NextResponse.json({ ok: true })
    }

    return NextResponse.json({ error: "Unknown action" }, { status: 400 })
  } catch (e: any) {
    return NextResponse.json({ error: String(e?.message || e) }, { status: 500 })
  }
}

export const POST = withAudit({ category: "vms", resourceType: "moavi_vm_health" }, handlePost)
