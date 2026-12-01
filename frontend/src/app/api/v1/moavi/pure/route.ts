// MOAVI Pure Storage 어레이 등록 — /api/v1/moavi/pure  (설정 > MCP 연동 > Pure Storage)
//   GET   등록된 어레이(토큰 제외)·마지막 적용 결과·연동 컨테이너 준비 여부
//   PUT   { arrays: [{ id?, type: "FA"|"FB", host, token? }], insecure }  저장하고 fusion-mcp 에 적용 (결과를 기다림)
//         토큰을 비워 두면 기존 토큰 유지. 빈 목록이면 설정 삭제
//  권한: 설정 관리(admin.settings), 기본(provider) 테넌트만. 변경은 감사 로그 (토큰 제외)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/api/v1/moavi/pure/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { withAudit } from "@/lib/audit/withAudit"
import { NextRequest, NextResponse } from "next/server"

import { audit } from "@/lib/audit"
import { checkPermission, PERMISSIONS } from "@/lib/rbac"
import { getCurrentTenantId } from "@/lib/tenant"
import { fusionAvailable, getPure, purePublic, savePure } from "@/lib/moavi/pure/store"
import { errText, pick, requestIsEnglish } from "@/lib/moavi/i18n"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const maxDuration = 120

async function guard(req: Request) {
  const denied = await checkPermission(PERMISSIONS.ADMIN_SETTINGS)
  if (denied) return denied
  if ((await getCurrentTenantId()) !== "default") {
    const t = pick(requestIsEnglish(req))
    return NextResponse.json({ error: t("Pure Storage 연동은 기본(provider) 테넌트에서만 관리할 수 있습니다", "Pure Storage can only be managed in the default (provider) tenant") }, { status: 403 })
  }
  return null
}

export async function GET(req: NextRequest) {
  const denied = await guard(req)
  if (denied) return denied
  return NextResponse.json({ ...purePublic(await getPure()), available: await fusionAvailable() })
}

async function handlePut(req: NextRequest) {
  const denied = await guard(req)
  if (denied) return denied
  const body = await req.json().catch(() => ({}))
  try {
    const saved = await savePure(body)
    await audit({
      action: "update", category: "settings", resourceType: "moavi_pure", resourceId: "moavi_pure", resourceName: "Pure Storage arrays",
      details: { arrays: saved.arrays.map(a => ({ type: a.type, host: a.host, name: a.name })), insecure: saved.insecure },
    })
    return NextResponse.json({ ...purePublic(saved), available: true })
  } catch (e: any) {
    const cur = await getPure().catch(() => null)
    return NextResponse.json({ error: errText(e, requestIsEnglish(req)), ...(cur ? purePublic(cur) : {}) }, { status: 400 })
  }
}

export const PUT = withAudit({ category: "storage", resourceType: "moavi_pure" }, handlePut)
