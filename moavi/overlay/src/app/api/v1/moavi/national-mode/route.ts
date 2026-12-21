// MOAVI 국가용 모드 (설정 > 보안 정책) — lib/moavi/national/mode.ts
//  GET  : 로그인한 사용자 { on } · 보안 정책 관리자에게는 켠 때·사람, ?check=1 이면 켜기 전 점검 결과도
//  POST : { on: true, accept: true } 켜기 — 최고 관리자만. 끄기는 받지 않음 (서버 콘솔: sudo moavi-keys national off)
//         점검에서 막힐 것이 있으면 accept 없이는 409, 지금 로그인한 계정이 LDAP·SSO 이고 그 로그인이 막히면 accept 여도 거절
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/api/v1/moavi/national-mode/ 로 복사합니다.

import { NextResponse } from "next/server"

import { withAudit } from "@/lib/audit/withAudit"
import { prisma } from "@/lib/db/prisma"
import { pick, requestIsEnglish } from "@/lib/moavi/i18n"
import { enableNationalMode, nationalMode, nationalSetting } from "@/lib/moavi/national/mode"
import { nationalPreflight } from "@/lib/moavi/national/preflight"
import { checkPermission, getRBACContext, PERMISSIONS } from "@/lib/rbac"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function GET(req: Request) {
  const ctx = await getRBACContext()
  if (!ctx) return NextResponse.json({ error: pick(requestIsEnglish(req))("로그인이 필요합니다", "Sign-in required") }, { status: 401 })
  if (await checkPermission(PERMISSIONS.ADMIN_COMPLIANCE)) return NextResponse.json({ data: { on: await nationalMode() } })
  const check = new URL(req.url).searchParams.get("check") === "1"
  return NextResponse.json({ data: { ...(await nationalSetting()), canEnable: ctx.isAdmin, ...(check ? { findings: await nationalPreflight() } : {}) } })
}

async function handlePost(req: Request) {
  const denied = await checkPermission(PERMISSIONS.ADMIN_COMPLIANCE)
  if (denied) return denied
  const t = pick(requestIsEnglish(req))
  const ctx = await getRBACContext()
  if (!ctx?.isAdmin || !ctx.userId) {
    return NextResponse.json({ error: t("최고 관리자만 켤 수 있습니다", "Only a super admin can turn this on") }, { status: 403 })
  }
  const body = await req.json().catch(() => ({} as any))
  if (body?.on !== true) {
    return NextResponse.json({
      error: t("국가용 모드는 화면에서 끌 수 없습니다. MOAVI 서버에서 sudo moavi-keys national off 를 실행하세요",
        "National mode cannot be turned off here. Run sudo moavi-keys national off on the MOAVI server"),
      code: "CONSOLE_ONLY",
    }, { status: 403 })
  }
  const me = await prisma.user.findUnique({ where: { id: ctx.userId }, select: { email: true, authProvider: true } })
  const findings = await nationalPreflight()
  const mine = me?.authProvider === "ldap" ? "ldap" : me?.authProvider === "oidc" ? "oidc" : null
  if (mine && findings.some((f) => f.kind === mine)) {
    return NextResponse.json({
      error: t("지금 로그인한 계정의 로그인 방식이 막혀 다시 들어올 수 없게 됩니다. MOAVI 자체 최고 관리자 계정으로 로그인해서 켜세요",
        "Your own sign-in method would be blocked. Sign in with a local super admin account to turn this on"),
      code: "SELF_LOCKOUT", findings,
    }, { status: 409 })
  }
  if (findings.length && body.accept !== true) {
    return NextResponse.json({ error: t("켜면 멈추는 항목이 있습니다", "Some items will stop working"), code: "FINDINGS", findings }, { status: 409 })
  }
  return NextResponse.json({ data: await enableNationalMode(me?.email || "unknown") })
}

// 켠 기록(national_mode_changed)은 enableNationalMode 가 남김 — 거절·오류는 withAudit 이 실패로 남김
export const POST = withAudit({ category: "security", resourceType: "national_mode" }, handlePost)
