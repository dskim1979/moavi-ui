import { NextResponse } from "next/server"
import { getServerSession } from "next-auth"

import { authOptions } from "@/lib/auth/config"
import { prisma } from "@/lib/db/prisma"
import { audit } from "@/lib/audit"
import { isEnrollmentRequiredFor } from "@/lib/auth/enforce-2fa"
import { clearUserTotp, requireSuperAdminCaller } from "@/lib/auth/totp-admin"
import { withAudit } from "@/lib/audit/withAudit"
import { requireAdminReauth } from "@/lib/moavi/auth/adminReauth" // MOAVI: 관리 작업 재인증

export const runtime = "nodejs"

async function handlePost(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const denied = await requireSuperAdminCaller()
  if (denied) return denied
  // MOAVI: 다른 사용자의 2FA 를 바꿀 때도 본인 비밀번호 재확인 (TTA-26-03298 3차 결함 6)
  const reauthDenied = await requireAdminReauth(await req.json().catch(() => null), "user_2fa_disable")
  if (reauthDenied) return reauthDenied

  const session = await getServerSession(authOptions)
  const { id: targetId } = await ctx.params

  if (targetId === session.user.id && (await isEnrollmentRequiredFor(session.user.id))) {
    return NextResponse.json({ error: "POLICY_LOCK" }, { status: 409 })
  }

  const target = await prisma.user.findUnique({
    where: { id: targetId },
    select: { email: true, totpEnabled: true },
  })

  if (!target?.totpEnabled) {
    return NextResponse.json({ error: "2FA is not enabled on this user" }, { status: 400 })
  }

  await prisma.$transaction(async (tx) => {
    await clearUserTotp(tx, targetId)
  })

  await audit({
    action: "2fa_disabled",
    category: "auth",
    userId: session.user.id,
    userEmail: session.user.email ?? undefined,
    resourceType: "user",
    resourceId: targetId,
    resourceName: target.email,
    status: "success",
    details: { by: "admin" },
  })

  return NextResponse.json({ data: { ok: true } })
}

export const POST = withAudit({ category: "users", resourceType: "user", resourceParam: "id" }, handlePost)
