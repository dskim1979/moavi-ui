// MOAVI 세션 시간 제한 조회 — 화면의 자동 로그아웃(MoaviIdleLogout)이 씀. 로그인한 모든 사용자
// (보안 정책 API 는 관리자 전용이라 시간 제한 값만 따로 제공)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/api/v1/moavi/session-policy/ 로 복사합니다.

import { NextResponse } from "next/server"

import { getServerSession } from "next-auth"

import { authOptions } from "@/lib/auth/config"
import { sessionTimeoutMinutes } from "@/lib/moavi/auth/session"
import { pick, requestIsEnglish } from "@/lib/moavi/i18n"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function GET(req: Request) {
  const session = await getServerSession(authOptions)
  if (!session?.user) {
    return NextResponse.json({ error: pick(requestIsEnglish(req))("로그인이 필요합니다", "Sign-in required") }, { status: 401 })
  }
  const tenantId = (session.user as any).tenantId || "default"
  return NextResponse.json({ data: { timeoutMinutes: await sessionTimeoutMinutes(tenantId) } })
}
