import { moaviSecretOptional } from "@/lib/moavi/keys/keyring" // MOAVI: 키 관리 (국가용 8.3.1)
// MOAVI 세션 시간 제한 조회 — 화면의 자동 로그아웃(MoaviIdleLogout)이 씀. 로그인한 모든 사용자
// (보안 정책 API 는 관리자 전용이라 시간 제한 값만 따로 제공)
// POST — 화면에서 키보드·마우스 입력이 있었음(1분에 한 번). 서버 쪽 무활동 판정의 기준 (lib/moavi/auth/national.ts ⑦)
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

export async function POST(req: Request) {
  // getServerSession 이 jwt 콜백에서 무활동·IP·세션 상태를 먼저 확인 — 이미 끝난 세션은 여기서 401
  const session = await getServerSession(authOptions)
  if (!session?.user) {
    return NextResponse.json({ error: pick(requestIsEnglish(req))("로그인이 필요합니다", "Sign-in required") }, { status: 401 })
  }
  const { getToken } = await import("next-auth/jwt")
  const { sessionCookieName } = await import("@/lib/auth/cookies")
  const token: any = await getToken({ req: req as any, secret: moaviSecretOptional("NEXTAUTH_SECRET"), cookieName: sessionCookieName() })
  if (token?.sid) {
    const { recordSessionActivity } = await import("@/lib/moavi/auth/national")
    await recordSessionActivity(String(token.sid))
  }
  return NextResponse.json({ ok: true })
}
