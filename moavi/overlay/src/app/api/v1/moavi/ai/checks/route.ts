// MOAVI AI 정기 점검 (운영 현황 보고서 반영) — /api/v1/moavi/ai/checks
//   GET                설정·상태(마지막 결과·기록)
//   PUT                설정 저장 { enabled, intervalMinutes, serverIds, warnPct, critPct, extra, locale }
//   POST ?action=run   지금 점검 (백그라운드, 진행 상황은 GET 의 state.running)
//  화면: 설정 > MCP 연동 > Pure Storage 카드. 설정 관리 권한, 기본(provider) 테넌트만 — 여기서 판단
//  설정·상태·실행·주기·감사는 MOAVI 엔진 (moavi/docs/engine-separation.md 5b-2)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/api/v1/moavi/ai/checks/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { withAudit } from "@/lib/audit/withAudit"
import { NextRequest, NextResponse } from "next/server"

import { checkPermission, PERMISSIONS } from "@/lib/rbac"
import { getCurrentTenantId } from "@/lib/tenant"
import { pick, requestIsEnglish } from "@/lib/moavi/i18n"
import { engineRelay } from "@/lib/moavi/engineProxy"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

async function guard(req: Request) {
  const denied = await checkPermission(PERMISSIONS.ADMIN_SETTINGS)
  if (denied) return denied
  if ((await getCurrentTenantId()) === "default") return null
  const t = pick(requestIsEnglish(req))
  return NextResponse.json({ error: t("AI 정기 점검은 기본(provider) 테넌트에서만 쓸 수 있습니다", "AI scheduled checks are only available in the default (provider) tenant") }, { status: 403 })
}

const relay = (req: NextRequest) => engineRelay(req, "/moavi/ai/checks", { en: requestIsEnglish(req) })

export async function GET(req: NextRequest) {
  const denied = await guard(req)
  if (denied) return denied
  return relay(req)
}

async function handlePut(req: NextRequest) {
  const denied = await guard(req)
  if (denied) return denied
  return relay(req)
}

async function handlePost(req: NextRequest) {
  if (req.nextUrl.searchParams.get("action") !== "run") return NextResponse.json({ error: "Unsupported action" }, { status: 400 })
  const denied = await guard(req)
  if (denied) return denied
  return relay(req)
}

export const PUT = withAudit({ category: "settings", resourceType: "moavi_ai_checks" }, handlePut)

export const POST = withAudit({ category: "settings", resourceType: "moavi_ai_checks" }, handlePost)
