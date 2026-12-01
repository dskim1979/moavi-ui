// MOAVI 디스크 수명·SMART API — /api/v1/moavi/disks
//  GET                    노드별 디스크 상태 (노드 조회 권한이 있는 노드만, 15분 캐시 — 오래됐으면 저장값을 주고 뒤에서 새로 읽음) + 관리자면 설정
//  GET ?connId=&node=     노드 하나 (인벤토리 노드 요약) — 저장값이 없으면 읽을 때까지 기다림
//  GET ?refresh=1         관리자: 캐시를 비우고 다시 읽음 (기다림)
//  PUT                    설정 저장 { enabled, warnPct, critPct, rules[] } — 설정 관리 권한, provider 테넌트
//  값은 Proxmox 노드 API(disks/list·disks/smart)로 읽기만 (lib/moavi/disks)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/api/v1/moavi/disks/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { withAudit } from "@/lib/audit/withAudit"
import { NextResponse } from "next/server"

import { getServerSession } from "next-auth"

import { authOptions } from "@/lib/auth/config"
import { checkPermission, filterNodesByPermission, PERMISSIONS } from "@/lib/rbac"
import { getCurrentTenantId } from "@/lib/tenant"
import { audit } from "@/lib/audit"
import { actorCan, mcpActor } from "@/lib/moavi/mcp/actor"
import { BMC_TENANT } from "@/lib/moavi/bmc/store"
import { getMonitorState } from "@/lib/moavi/bmc/monitor"
import { biText, errText, pick, requestIsEnglish } from "@/lib/moavi/i18n"
import { DEFAULT_RULES } from "@/lib/moavi/disks/smart"
import { allNodeDisks, clearDiskCache, getDiskConfig, nodeDisks, saveDiskConfig, type NodeDisks } from "@/lib/moavi/disks/status"
import { diskRows } from "@/lib/moavi/disks/view"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

function nodeView(n: NodeDisks, st: any, en: boolean) {
  const rows = diskRows(n, st?.servers?.[`disk:${n.connId}:${n.node}`]?.diskBase, en)
  return {
    connId: n.connId, connName: n.connName, node: n.node, checkedAt: n.at,
    error: n.disks ? null : biText(n.error, en),
    state: !n.disks ? "unknown" : rows.some(r => r.state === "critical") ? "critical" : rows.some(r => r.state === "warning") ? "warning" : "ok",
    disks: rows,
  }
}

export async function GET(req: Request) {
  const en = requestIsEnglish(req)
  try {
    // MOAVI MCP 서버(AI 도구 hardware_health)가 같은 요청 안에서 부를 때는 로그인 세션 대신 토큰 발급자 권한 (lib/moavi/mcp/actor)
    const actor = mcpActor()
    if (actor && !(await actorCan(actor, PERMISSIONS.NODE_VIEW))) return NextResponse.json({ error: "Forbidden" }, { status: 403 })
    let userId = actor?.userId
    if (!actor) {
      const denied = await checkPermission(PERMISSIONS.NODE_VIEW)
      if (denied) return denied
      const session = await getServerSession(authOptions)
      if (!session?.user?.id) return NextResponse.json({ error: "Not authenticated" }, { status: 401 })
      userId = session.user.id
    }
    const tenantId = actor ? actor.tenantId : await getCurrentTenantId()
    if (tenantId !== BMC_TENANT) return NextResponse.json({ enabled: false, nodes: [] })
    const canManage = actor ? await actorCan(actor, PERMISSIONS.ADMIN_SETTINGS) : !(await checkPermission(PERMISSIONS.ADMIN_SETTINGS))
    const config = await getDiskConfig()
    const cfgOut = canManage ? { config, defaultRules: DEFAULT_RULES } : {}
    if (!config.enabled) return NextResponse.json({ enabled: false, canManage, nodes: [], ...cfgOut })

    const url = new URL(req.url)
    const connId = url.searchParams.get("connId") || ""
    const node = url.searchParams.get("node") || ""
    const st = await getMonitorState().catch(() => null)

    if (connId && node) {
      const ok = await filterNodesByPermission(userId!, [{ connId, node }], PERMISSIONS.NODE_VIEW, tenantId)
      if (!ok.length) return NextResponse.json({ enabled: true, nodes: [] })
      const n = await nodeDisks(connId, node, { stale: true })
      return NextResponse.json({ enabled: true, canManage, nodes: [nodeView(n, st, en)] })
    }

    if (url.searchParams.get("refresh") === "1" && canManage) clearDiskCache()
    const all = await allNodeDisks({ stale: url.searchParams.get("refresh") !== "1" })
    const allowed = await filterNodesByPermission(userId!, all.map(n => ({ connId: n.connId, node: n.node })), PERMISSIONS.NODE_VIEW, tenantId)
    const keep = new Set(allowed.map((x: any) => `${x.connId}|${x.node}`))
    const nodes = all.filter(n => keep.has(`${n.connId}|${n.node}`)).map(n => nodeView(n, st, en))
      .sort((a, b) => a.connName.localeCompare(b.connName) || a.node.localeCompare(b.node))
    return NextResponse.json({ enabled: true, canManage, thresholds: { warnPct: config.warnPct, critPct: config.critPct }, nodes, ...cfgOut })
  } catch (e: any) {
    return NextResponse.json({ error: errText(e, en) }, { status: 500 })
  }
}

async function handlePut(req: Request) {
  const en = requestIsEnglish(req)
  const denied = await checkPermission(PERMISSIONS.ADMIN_SETTINGS)
  if (denied) return denied
  if ((await getCurrentTenantId()) !== BMC_TENANT) {
    return NextResponse.json({ error: pick(en)("기본 테넌트에서만 설정할 수 있습니다", "Only available in the default tenant") }, { status: 403 })
  }
  try {
    const config = await saveDiskConfig(await req.json().catch(() => ({})))
    await audit({ action: "update", category: "settings", resourceType: "moavi_disk_monitor", resourceId: "disk", resourceName: "disk monitor", details: { enabled: config.enabled, warnPct: config.warnPct, critPct: config.critPct, rules: config.rules.length } })
    return NextResponse.json({ config })
  } catch (e: any) {
    return NextResponse.json({ error: errText(e, en) }, { status: 400 })
  }
}

export const PUT = withAudit({ category: "storage", resourceType: "moavi_disk" }, handlePut)
