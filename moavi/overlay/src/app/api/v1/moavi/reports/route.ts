// MOAVI 한국형 보고서 — POST /api/v1/moavi/reports
//   본문: { type: 'ops'|'resource'|'asset', from, to, connectionIds?, meta?, thresholds?, format?: "pdf"|"html"|"hwpx"|"docx"|"xlsx", locale?: "ko"|"en" }
//   style?: "public"(공공기관, 기본)|"corporate"(민간기업), detail?: "full"(기본)|"brief"(요약 1~2쪽)
//   locale 이 없으면 화면 언어(NEXT_LOCALE 쿠키) — 'en' 이면 영문 보고서
//   수집·작성·변환(PDF·HWPX·DOCX·XLSX)·감사는 MOAVI 엔진 (moavi/docs/engine-separation.md 5b-2)
//   여기서는 권한·연결 범위·노드/VM 조회 권한과 하드웨어(BMC, 무료 기능) 부분만 만들어 넘김
//   화면은 [보고서 만들기]를 눌렀을 때만 요청함 (자동 생성 없음)
//
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/api/v1/moavi/reports/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { withAudit } from "@/lib/audit/withAudit"
import { markAuditExplicit } from "@/lib/audit/scope"
import { NextRequest, NextResponse } from "next/server"

import { getServerSession } from "next-auth"

import { authOptions } from "@/lib/auth/config"
import { checkPermission, filterNodesByPermission, filterVmsByPermission, PERMISSIONS } from "@/lib/rbac"
import { allowedConnections, connMeta, reportHardware } from "@/lib/moavi/scope"
import { engineRelayBuffered } from "@/lib/moavi/engineProxy"
import { errText } from "@/lib/moavi/i18n"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/**
 * 엔진에 새 본문으로 요청 (X-MOAVI-Context·사용자 헤더 포함), 엔진의 답(파일·오류)을 그대로.
 * engineRelayBuffered: 본문을 끝까지 버퍼링·검증하고, 유휴 뒤 소켓 유실로 비거나 잘리면 한 번
 * 재시도한 뒤 그래도 비면 502 로 — '200 + 0바이트 파일'이 조용히 나가는 것을 막는다.
 */
/**
 * 엔진의 보고서 모듈이 답했으면 감사 기록은 엔진이 이미 남김(분류 system, 대상 moavi_report — 미리보기 create, 내려받기 export, 실패도).
 * 같은 요청이 두 줄로 남지 않게 여기서는 쓰지 않음. 모듈에 닿기 전에 끝난 경우(라이선스 403·없는 주소 404·
 * 응답 유실 502·엔진 없음 503)만 withAudit 이 실패로 남김.
 */
const ENGINE_DID_NOT_AUDIT = new Set([403, 404, 502, 503])
function engineAudited(res: Response, scopeStep: boolean): boolean {
  // 후보 단계(scope)는 실패일 때만 엔진이 기록 (성공은 다음 만들기 단계가 기록)
  if (scopeStep) return !res.ok && (res.status === 400 || res.status === 500)
  return !ENGINE_DID_NOT_AUDIT.has(res.status)
}

function relayWithBody(req: Request, path: string, body: unknown, context: Record<string, unknown>) {
  return engineRelayBuffered(new Request(req.url, { method: "POST", headers: { "content-type": "application/json", cookie: req.headers.get("cookie") || "" }, body: JSON.stringify(body) }), path, context)
}

async function handlePost(request: NextRequest) {
  const en = request.cookies.get("NEXT_LOCALE")?.value === "en"
  try {
    const denied = await checkPermission(PERMISSIONS.REPORTS_VIEW)
    if (denied) return denied

    const session = await getServerSession(authOptions)
    if (!session?.user?.id) return NextResponse.json({ error: "Not authenticated" }, { status: 401 })
    const tenantId = (session as any).user?.tenantId || "default"

    const body: any = await request.json().catch(() => ({}))
    // 보고서 언어: 요청의 locale, 없으면 화면 언어 쿠키 — 영어 화면이면 영문 보고서, 그 밖에는 한국어
    const locale = (body?.locale || request.cookies.get("NEXT_LOCALE")?.value) === "en" ? "en" : "ko"

    // 노드·VM 권한이 수집한 데이터에 달려 있어 두 번 — 후보를 묻고(/moavi/reports/scope), RBAC 로 거른 목록을 본문에 실어 넘김 (목록이 커서 헤더 대신 본문)
    //  locale: 보고서 언어, en: 오류 문구 언어(화면 언어 쿠키)
    const context = { en, locale, tenantId }
    const connections = (await allowedConnections(tenantId)).map(connMeta)
    const sc = await relayWithBody(request, "/moavi/reports/scope", { ...body, connections }, context)
    if (!sc.ok) {
      if (engineAudited(sc, true)) markAuditExplicit()
      return sc
    }
    const cand = await sc.json()
    const allowedNodes = (await filterNodesByPermission(session.user.id, cand?.nodes || [], PERMISSIONS.NODE_VIEW, tenantId)).map((n: any) => `${n.connId}/${n.node}`)
    const allowedVms = (await filterVmsByPermission(session.user.id, cand?.vms || [], PERMISSIONS.VM_VIEW, tenantId)).map((v: any) => `${v.connId}/${v.vmid}`)
    const hardware = await reportHardware(cand?.type, tenantId, Number(cand?.fromMs), Number(cand?.toMs))
    const res = await relayWithBody(request, "/moavi/reports", { ...body, scope: { connections, allowedNodes, allowedVms, hardware } }, context)
    if (engineAudited(res, false)) markAuditExplicit()
    return res
  } catch (e: any) {
    // 엔진이 없으면 503 (ENGINE_UNAVAILABLE)
    return NextResponse.json({ error: errText(e, en), ...(e?.code ? { code: e.code } : {}) }, { status: e?.status === 503 ? 503 : 500 })
  }
}

// 엔진과 같은 분류·대상. 보고서는 아무것도 바꾸지 않으므로 변경 기록 알림(poke)은 없음
export const POST = withAudit({ category: "system", resourceType: "moavi_report", readOnly: true }, handlePost)
