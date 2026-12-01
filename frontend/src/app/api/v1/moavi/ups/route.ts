// MOAVI UPS 상태 API — GET /api/v1/moavi/ups
//  등록된 UPS(SNMP v2c)의 상태 (UPS 별 60초 캐시 — lib/moavi/ups/status.ts, 하드웨어 감시와 공유)
//  볼 수 있는 범위: provider 테넌트에서 노드 조회 권한이 있는 사용자 (UPS 는 노드에 묶이지 않는 설비 정보)
//  문구: 화면 언어(NEXT_LOCALE)가 English 면 영문. 커뮤니티 문자열은 내보내지 않음
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/api/v1/moavi/ups/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { NextResponse } from "next/server"

import { actorCan, mcpActor } from "@/lib/moavi/mcp/actor"
import { checkPermission, PERMISSIONS } from "@/lib/rbac"
import { getCurrentTenantId } from "@/lib/tenant"
import { mapLimited } from "@/lib/moavi/bmc/status"
import { getMonitorState } from "@/lib/moavi/bmc/monitor"
import { listUps, UPS_TENANT } from "@/lib/moavi/ups/store"
import { upsStatusOf } from "@/lib/moavi/ups/status"
import { biText, requestIsEnglish } from "@/lib/moavi/i18n"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function GET(req: Request) {
  const en = requestIsEnglish(req)
  try {
    const actor = mcpActor()
    if (actor && !(await actorCan(actor, PERMISSIONS.NODE_VIEW))) return NextResponse.json({ error: "Forbidden" }, { status: 403 })
    if (!actor) {
      const denied = await checkPermission(PERMISSIONS.NODE_VIEW)
      if (denied) return denied
    }
    const tenantId = actor ? actor.tenantId : await getCurrentTenantId()
    if (tenantId !== UPS_TENANT) return NextResponse.json({ summary: { total: 0 }, devices: [], configured: false })
    const canManage = actor ? await actorCan(actor, PERMISSIONS.ADMIN_SETTINGS) : !(await checkPermission(PERMISSIONS.ADMIN_SETTINGS))

    const devices = await listUps()
    const results = await mapLimited(devices, 8, d => upsStatusOf(d, undefined, { stale: true }))
    const mon = await getMonitorState().catch(() => null)
    const rows = devices.map((d, i) => {
      const st = results[i].status
      return {
        id: d.id, name: d.name, host: d.host, port: d.port, location: d.location || null,
        status: st ? { ...st, alarms: undefined, issues: st.issues.map(x => biText(x, en)!) } : null,
        error: biText(results[i].error, en),
        checkedAt: new Date(results[i].at).toISOString(),
        // 감시가 알고 있는 이상 시작 시각 (화면의 '언제부터')
        since: Object.values(mon?.servers?.[d.id]?.active || {}).reduce<number | null>((a, x: any) => (a === null || x.since < a ? x.since : a), null),
      }
    })
    const count = (h: string) => rows.filter(r => r.status?.health === h).length
    return NextResponse.json({
      summary: { total: rows.length, ok: count("OK"), warning: count("Warning"), critical: count("Critical"), unreachable: rows.filter(r => !r.status).length, onBattery: rows.filter(r => r.status?.source === "battery").length },
      devices: rows,
      configured: devices.length > 0,
      canManage,
    })
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || String(e) }, { status: 500 })
  }
}
