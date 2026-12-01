import { NextRequest } from "next/server"
import NextAuth from "next-auth"

import { getAuthOptions } from "@/lib/auth/config"
import { applyRememberChoice, readRememberChoice } from "@/lib/moavi/auth/session" // MOAVI

async function handler(req: NextRequest, ctx: { params: Promise<{ nextauth: string[] }> }) {
  const opts = await getAuthOptions(req)
  // MOAVI: '로그인 상태 유지'를 체크하지 않으면 로그인 쿠키를 브라우저 세션 쿠키로 (본문은 next-auth 가 읽기 전에)
  const remember = await readRememberChoice(req)
  return applyRememberChoice(req, await NextAuth(opts)(req as any, ctx as any), remember)
}

export { handler as GET, handler as POST }
