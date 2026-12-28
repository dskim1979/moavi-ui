import { NextResponse } from "next/server"
import { getServerSession } from "next-auth"

import { authOptions } from "@/lib/auth/config"
import { requireSuperAdminCaller, setUserRequire2faFlag } from "@/lib/auth/totp-admin"
import { withAudit } from "@/lib/audit/withAudit"
import { requireAdminReauth } from "@/lib/moavi/auth/adminReauth" // MOAVI: 관리 작업 재인증

export const runtime = "nodejs"

async function handlePost(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const denied = await requireSuperAdminCaller()
  if (denied) return denied
  // MOAVI: 다른 사용자의 2FA 를 바꿀 때도 본인 비밀번호 재확인 (TTA-26-03298 3차 결함 6)
  const reauthDenied = await requireAdminReauth(await req.json().catch(() => null), "user_2fa_clear_requirement")
  if (reauthDenied) return reauthDenied

  const session = await getServerSession(authOptions)
  const { id: targetId } = await ctx.params
  return setUserRequire2faFlag(targetId, false, {
    id: session?.user.id,
    email: session?.user.email,
  })
}

export const POST = withAudit({ category: "users", resourceType: "user", resourceParam: "id" }, handlePost)
