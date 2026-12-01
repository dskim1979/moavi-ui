// MOAVI 하드웨어 상태 API — GET /api/v1/moavi/hardware
//  등록된 BMC(Redfish)에서 서버 상태를 모아 대시보드 위젯에 제공 (서버별 60초 캐시 — lib/moavi/bmc/status.ts, 하드웨어 감시와 공유)
//  monitor: 하드웨어 감시의 마지막 실행 시각·현재 이상 건수 (위젯에 '감시 중' 표시)
//  events: 보이는 서버의 최근 감시 기록 200건 (발생·등급 상승·복구) — 모니터링 > 하드웨어 상태 화면 (infrastructure/hardware)
//  볼 수 있는 범위: provider 테넌트 사용자 중
//   - 노드와 연결된 BMC → 해당 노드 조회 권한이 있을 때
//   - 노드와 연결되지 않은 BMC → 설정 관리 권한(관리자)이 있을 때
//  오류·이상 항목 문구: 화면 언어(NEXT_LOCALE)가 English 면 영문
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/api/v1/moavi/hardware/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { NextResponse } from "next/server"

import { getPrincipal } from "@/lib/auth/principal"
import { actorCan, mcpActor } from "@/lib/moavi/mcp/actor"
import { checkPermission, filterNodesByPermission, PERMISSIONS } from "@/lib/rbac"
import { getCurrentTenantId } from "@/lib/tenant"
import { BMC_TENANT, listServers } from "@/lib/moavi/bmc/store"
import { CONCURRENCY, mapLimited, statusOf } from "@/lib/moavi/bmc/status"
import { getMonitorState } from "@/lib/moavi/bmc/monitor"
import { biText, requestIsEnglish } from "@/lib/moavi/i18n"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function GET(req: Request) {
  const en = requestIsEnglish(req)
  try {
    // MOAVI MCP 서버가 같은 요청 안에서 부를 때는 로그인 세션 대신 토큰 발급자 권한 (lib/moavi/mcp/actor)
    const actor = mcpActor()
    if (actor && !(await actorCan(actor, PERMISSIONS.NODE_VIEW))) return NextResponse.json({ error: "Forbidden" }, { status: 403 })
    if (!actor) {
      const denied = await checkPermission(PERMISSIONS.NODE_VIEW)
      if (denied) return denied
    }
    const who = actor ? null : await getPrincipal()
    const principal = actor ? actor.userId : who?.ok ? who.principal : undefined
    if (!principal) return NextResponse.json({ error: "Not authenticated" }, { status: 401 })

    const tenantId = actor ? actor.tenantId : await getCurrentTenantId()
    if (tenantId !== BMC_TENANT) return NextResponse.json({ summary: { total: 0 }, servers: [], configured: false })

    let servers = await listServers()
    const isAdmin = actor ? await actorCan(actor, PERMISSIONS.ADMIN_SETTINGS) : !(await checkPermission(PERMISSIONS.ADMIN_SETTINGS))
    const linked = servers.filter(s => s.connId && s.node)
    const allowed = new Set(
      (await filterNodesByPermission(principal, linked.map(s => ({ connId: s.connId!, node: s.node! })), PERMISSIONS.NODE_VIEW, tenantId))
        .map((n: any) => `${n.connId}/${n.node}`),
    )
    servers = servers.filter(s => (s.connId && s.node ? allowed.has(`${s.connId}/${s.node}`) : isAdmin))

    // 화면용: 저장값을 바로 돌려주고 오래됐으면 뒤에서 갱신 (구형 BMC 응답을 기다리지 않음)
    const results = await mapLimited(servers, CONCURRENCY, s => statusOf(s, undefined, { stale: true }))
    const rows = servers.map((s, i) => ({
      id: s.id,
      name: s.name,
      host: s.host,
      node: s.node || null,
      connId: s.connId || null,
      status: results[i].status ? { ...results[i].status!, alarms: undefined, issues: results[i].status!.issues.map(x => biText(x, en)!) } : null,
      error: biText(results[i].error, en),
      checkedAt: new Date(results[i].at).toISOString(),
    }))
    const count = (h: string) => rows.filter(r => r.status?.health === h).length
    const summary = {
      total: rows.length,
      ok: count("OK"),
      warning: count("Warning"),
      critical: count("Critical"),
      unreachable: rows.filter(r => !r.status).length,
      powerWatts: rows.reduce((a, r) => a + (r.status?.powerWatts || 0), 0) || null,
    }
    const mon = await getMonitorState().catch(() => null)
    const monitor = mon ? { enabled: mon.enabled, lastRunAt: mon.lastRunAt || null } : null
    const visible = new Set(servers.map(s => s.id))
    const events = (mon?.events || [])
      .filter(e => e.kind !== "merged" && visible.has(e.serverId))
      .slice(0, 200)
      .map(e => ({ at: new Date(e.at).toISOString(), serverId: e.serverId, name: e.name, kind: e.kind, severity: e.severity, text: biText(e.text, en) }))
    return NextResponse.json({ summary, servers: rows, configured: (await listServers()).length > 0, canManage: isAdmin, monitor, events })
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || String(e) }, { status: 500 })
  }
}
