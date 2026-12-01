// MOAVI 노드 하드웨어 상태 — GET /api/v1/moavi/hardware/node?connId=&node=
//  인벤토리 노드 요약의 '하드웨어 상태 (BMC)' 항목 (components/moavi/MoaviNodeHardware.jsx)
//  그 노드에 연결된 BMC 의 종합 상태·요약(온도·팬·전원공급장치·소비 전력)·이상 항목(원인 포함)·BMC 이벤트 로그
//  조회는 위젯·감시와 같은 캐시 (lib/moavi/bmc/status.ts) — 저장값을 바로 돌려주고 1분이 지났으면 뒤에서 새로 읽음 (기다리지 않음)
//  권한: 그 노드 조회 권한 (provider 테넌트). 연결된 BMC 가 없으면 registered: false (관리자에게만 등록 안내)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/api/v1/moavi/hardware/node/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { NextResponse } from "next/server"

import { getServerSession } from "next-auth"

import { authOptions } from "@/lib/auth/config"
import { checkPermission, filterNodesByPermission, PERMISSIONS } from "@/lib/rbac"
import { getCurrentTenantId } from "@/lib/tenant"
import { BMC_TENANT, listServers } from "@/lib/moavi/bmc/store"
import { statusOf } from "@/lib/moavi/bmc/status"
import { getMonitorState, type ActiveAlarm } from "@/lib/moavi/bmc/monitor"
import { biText, requestIsEnglish } from "@/lib/moavi/i18n"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function GET(req: Request) {
  const en = requestIsEnglish(req)
  try {
    const url = new URL(req.url)
    const connId = url.searchParams.get("connId") || ""
    const node = url.searchParams.get("node") || ""
    if (!connId || !node) return NextResponse.json({ registered: false })

    const denied = await checkPermission(PERMISSIONS.NODE_VIEW)
    if (denied) return NextResponse.json({ registered: false })
    const session = await getServerSession(authOptions)
    if (!session?.user?.id) return NextResponse.json({ error: "Not authenticated" }, { status: 401 })
    const tenantId = await getCurrentTenantId()
    if (tenantId !== BMC_TENANT) return NextResponse.json({ registered: false })
    const ok = await filterNodesByPermission(session.user.id, [{ connId, node }], PERMISSIONS.NODE_VIEW, tenantId)
    if (!ok.length) return NextResponse.json({ registered: false })
    const canManage = !(await checkPermission(PERMISSIONS.ADMIN_SETTINGS))

    const bmc = (await listServers()).find(s => s.connId === connId && s.node === node)
    if (!bmc) return NextResponse.json({ registered: false, canManage })

    // 화면용: 오래된 값이라도 바로 (새 값은 뒤에서 읽음)
    const r = await statusOf(bmc, undefined, { stale: true })
    const mon = await getMonitorState().catch(() => null)
    const ms = mon?.servers?.[bmc.id]
    const st = r.status
    // 감시가 알고 있는 현재 이상 항목 (타입을 분명히 — 빈 객체와 섞이면 unknown 이 됨)
    const active: ActiveAlarm[] = ms ? Object.values(ms.active) : []
    const present = st?.psus.filter(p => p.present) || []
    return NextResponse.json({
      registered: true,
      canManage,
      name: bmc.name,
      checkedAt: new Date(r.at).toISOString(),
      error: biText(r.error, en),
      health: st?.health || null,
      vendor: st?.vendor || null,
      model: st ? `${st.manufacturer} ${st.model}`.trim() : null,
      serial: st?.serial || null,
      bmcFirmware: st?.bmcFirmware || null,
      biosVersion: st?.biosVersion || null,
      powerState: st?.powerState || null,
      summary: st
        ? {
            maxTempC: st.temps.length ? Math.max(...st.temps.map(t => t.value ?? 0)) : null,
            fansOk: st.fans.filter(f => f.health === "OK" || f.health === "Unknown").length,
            fansTotal: st.fans.length,
            psuOk: present.filter(p => p.health === "OK" || p.health === "Unknown").length,
            psuTotal: present.length,
            watts: st.powerWatts,
          }
        : null,
      // 이상 항목: 지금 읽은 값 기준 (원인 포함). BMC 를 못 읽으면 감시가 마지막으로 알던 항목
      issues: st
        ? st.alarms.map(a => ({ severity: a.severity, text: biText(a.text, en) }))
        : active.map(a => ({ severity: a.severity, text: biText(a.text, en) })),
      since: active.reduce<number | null>((m, a) => (m === null || a.since < m ? a.since : m), null),
      log: st?.log?.length ? st.log : ms?.log || [],
    })
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || String(e) }, { status: 500 })
  }
}
