// MOAVI 리소스 › 줄일 수 있는 VM — /api/v1/moavi/rightsizing
//   GET               정책과 판단 결과 { policy, results, mode, note? }
//   GET ?series=1&connId&vmid&days   한 VM 의 기간 그래프 (1시간마다 평균·최대)
//   POST { policy }   저장하지 않고 그 정책으로 미리 보기 (정책 편집 창)
//   PUT  { 정책 }      정책 저장 — 설정 관리(admin.settings) 권한, 감사 기록은 엔진이 남김
//  범위: 연결(allowedConnections — 대시보드와 같은 규칙) × VM 조회 권한으로 거른 실행 중 Proxmox VM
//  판단은 엔진(사용 기록의 평균·p95·최대). 엔진이 없거나 보고서 기능이 없어 기록이 없으면 지금 사용률로 대체 (mode 'now')
//
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/api/v1/moavi/rightsizing/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { NextResponse } from "next/server"

import { checkPermission, filterVmsByPermission, PERMISSIONS } from "@/lib/rbac"
import { errText, requestIsEnglish } from "@/lib/moavi/i18n"
import { RS_DEFAULT } from "@/lib/moavi/rightsizing/model"
import { engine, judge, who } from "@/lib/moavi/rightsizing/server"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function GET(req: Request) {
  const en = requestIsEnglish(req)
  try {
    const denied = await checkPermission(PERMISSIONS.CONNECTION_VIEW)
    if (denied) return denied
    const url = new URL(req.url)
    if (url.searchParams.get("series") === "1") {
      const principal = await who(req)
      if (!principal) return NextResponse.json({ error: "Not authenticated" }, { status: 401 })
      const connId = url.searchParams.get("connId") || ""
      const vmid = url.searchParams.get("vmid") || ""
      // 그 VM 을 볼 수 있어야 함
      const ok = await filterVmsByPermission(principal, [{ connId, vmid, node: url.searchParams.get("node") || "", type: url.searchParams.get("type") || "qemu" }], PERMISSIONS.VM_VIEW, principal.tenantId)
      if (!ok.length) return NextResponse.json({ error: "Forbidden" }, { status: 403 })
      const q = new URLSearchParams({ connId, vmid, days: url.searchParams.get("days") || "30" })
      return engine(new Request(`${url.origin}${url.pathname}?${q}`, { headers: req.headers }), "GET", `/moavi/rightsizing/series?${q}`, undefined, { en, tenantId: principal.tenantId })
    }
    const r = await judge(req, en, undefined, url.searchParams.get("connectionId") || undefined)
    return r instanceof Response ? r : NextResponse.json(r, { headers: { "Cache-Control": "no-store" } })
  } catch (e: any) {
    return NextResponse.json({ error: errText(e, en) }, { status: 500 })
  }
}

export async function POST(req: Request) {
  const en = requestIsEnglish(req)
  try {
    const denied = await checkPermission(PERMISSIONS.CONNECTION_VIEW)
    if (denied) return denied
    const body: any = await req.json().catch(() => ({}))
    const r = await judge(req, en, body?.policy || RS_DEFAULT, new URL(req.url).searchParams.get("connectionId") || undefined)
    return r instanceof Response ? r : NextResponse.json(r, { headers: { "Cache-Control": "no-store" } })
  } catch (e: any) {
    return NextResponse.json({ error: errText(e, en) }, { status: 500 })
  }
}

export async function PUT(req: Request) {
  const en = requestIsEnglish(req)
  try {
    const denied = await checkPermission(PERMISSIONS.ADMIN_SETTINGS)
    if (denied) return denied
    const principal = await who(req)
    if (!principal) return NextResponse.json({ error: "Not authenticated" }, { status: 401 })
    const body: any = await req.json().catch(() => ({}))
    return engine(req, "PUT", "/moavi/rightsizing/policy", body, { en, tenantId: principal.tenantId })
  } catch (e: any) {
    return NextResponse.json({ error: errText(e, en) }, { status: e?.status === 503 ? 503 : 500 })
  }
}
