// MOAVI: 사용자 한 명에게 초대 다시 보내기 · 비밀번호 재설정 링크 보내기 (TTA-26-03298 3차 결함 2 · 11)
//  POST { kind: "invite" | "reset", reauth } → { sent: true, expiresAt }
//   - invite: 아직 비밀번호를 정하지 않은(초대 수락 전) 계정에만. 앞서 보낸 초대 링크는 못 쓰게 됨
//   - reset : 로컬 비밀번호 계정(OIDC · LDAP 가 아닌)에만, 1시간 · 한 번. 새 비밀번호를 정하면 그 계정의 세션을 모두 끊음
//   - 메일 알림이 꺼져 있거나 SMTP 서버가 없으면 409 E_MAIL_NOT_READY (링크를 만들지 않음)
//   - admin.users 권한, 화면 로그인만 (API 토큰 불가), 관리자 본인 확인(재인증),
//     대상 확인은 사용자 편집(PATCH /api/v1/users/[id])과 같음: 테넌트 안 · 보호 계정 · 다른 테넌트와 공유한 계정
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/api/v1/moavi/users/[id]/email-link/ 로 복사합니다. 수정은 moavi/overlay 에서.
import { NextResponse } from "next/server"

import { prisma } from "@/lib/db/prisma"
import { getActingSession, getTokenCaller } from "@/lib/auth/actingUser"
import { checkPermission, PERMISSIONS } from "@/lib/rbac"
import { denyIfTargetIsProtectedAndCallerIsNot, findUserInTenant } from "@/lib/rbac/userTargetGuards"
import { isServiceDeskAccount, SERVICE_DESK_ACCOUNT_ERROR } from "@/lib/rbac/serviceDesk"
import { isExternalProvider } from "@/lib/auth/localLogin"
import { DEFAULT_TENANT_ID, getCurrentTenantId } from "@/lib/tenant"
import { withAudit } from "@/lib/audit/withAudit"
import { requestIsEnglish } from "@/lib/moavi/i18n"
import { requireAdminReauth, withoutReauth } from "@/lib/moavi/auth/adminReauth"
import {
  buildLinkMail, createEmailLink, deleteEmailLinks, linkBaseUrl, mailNotReadyMessage, mailReadiness, sendUserMail, type EmailLinkKind,
} from "@/lib/moavi/auth/emailLinks"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

async function handlePost(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const en = requestIsEnglish(req)
  const denied = await checkPermission(PERMISSIONS.ADMIN_USERS)
  if (denied) return denied
  if (await getTokenCaller()) {
    return NextResponse.json({ error: en ? "Sign-in links are sent from the console, not with an API token" : "링크 메일은 화면에서만 보낼 수 있습니다 (API 토큰 불가)" }, { status: 403 })
  }
  const { id } = await params
  const rawBody = await req.json().catch(() => ({}))
  const kind: EmailLinkKind | null = rawBody?.kind === "invite" || rawBody?.kind === "reset" ? rawBody.kind : null
  if (!kind) return NextResponse.json({ error: "kind must be invite or reset" }, { status: 400 })
  const reauthDenied = await requireAdminReauth(rawBody, kind === "invite" ? "user_invite_resend" : "user_password_reset_link")
  if (reauthDenied) return reauthDenied
  withoutReauth(rawBody)

  const session = await getActingSession()
  const callerId = session?.user?.id ?? null
  const blocked = await denyIfTargetIsProtectedAndCallerIsNot(id, callerId ?? undefined)
  if (blocked) return blocked

  const tenantId = await getCurrentTenantId()
  const isProviderView = tenantId === DEFAULT_TENANT_ID
  const user = isProviderView ? await prisma.user.findUnique({ where: { id } }) : await findUserInTenant(id, tenantId)
  if (!user || user.serviceAccount) return NextResponse.json({ error: "User not found" }, { status: 404 })
  if (!isProviderView && callerId !== id && (await isServiceDeskAccount(id))) return NextResponse.json(SERVICE_DESK_ACCOUNT_ERROR, { status: 403 })
  if (!isProviderView && callerId !== id) {
    const elsewhere = await prisma.userTenant.count({ where: { userId: id, tenantId: { not: tenantId } } })
    if (elsewhere > 0) return NextResponse.json({ error: "This user also belongs to other tenants; their account is managed by the provider", code: "SHARED_ACCOUNT" }, { status: 403 })
  }
  if (!user.enabled) return NextResponse.json({ error: en ? "The account is disabled" : "비활성 계정입니다. 먼저 활성으로 바꿔 주세요", code: "USER_DISABLED" }, { status: 400 })

  if (kind === "invite" && (user.password || user.lastLoginAt || isExternalProvider(user.authProvider))) {
    return NextResponse.json({ error: en ? "This user has already accepted the invitation" : "이미 초대를 수락한 사용자입니다", code: "NOT_PENDING" }, { status: 400 })
  }
  if (kind === "reset" && (isExternalProvider(user.authProvider) || user.authProvider !== "credentials")) {
    return NextResponse.json({ error: en ? "The password is managed by the identity provider (OIDC/LDAP)" : "이 계정의 비밀번호는 ID 공급자(OIDC/LDAP)가 관리합니다", code: "EXTERNAL_PROVIDER" }, { status: 400 })
  }
  if (kind === "reset" && !user.password) {
    return NextResponse.json({ error: en ? "This user has not accepted the invitation yet: resend the invitation instead" : "아직 초대를 수락하지 않은 사용자입니다. 초대를 다시 보내 주세요", code: "INVITE_PENDING" }, { status: 400 })
  }

  const ready = await mailReadiness()
  if (!ready.ready) return NextResponse.json({ error: mailNotReadyMessage((ready as { reason: string }).reason, en), code: "E_MAIL_NOT_READY", reason: (ready as { reason: string }).reason }, { status: 409 })

  const inviter = callerId ? await prisma.user.findUnique({ where: { id: callerId }, select: { email: true, name: true } }) : null
  const { audit } = await import("@/lib/audit")
  const action = kind === "invite" ? "user_invited" : "password_reset_link_sent"
  try {
    const { token, expiresAt } = await createEmailLink({ kind, userId: id, email: user.email, createdBy: callerId })
    const path = kind === "invite" ? "invite" : "reset-password"
    const mail = buildLinkMail({ kind, url: `${linkBaseUrl(req)}/${path}/${token}`, email: user.email, inviter: inviter?.name || inviter?.email || null, expiresAt, en })
    await sendUserMail(user.email, mail)
    await audit({ action, category: "users", resourceType: "user", resourceId: id, resourceName: user.email, details: { expiresAt: expiresAt.toISOString(), resend: kind === "invite" }, status: "success" })
    return NextResponse.json({ sent: true, expiresAt: expiresAt.toISOString() })
  } catch (e: any) {
    await deleteEmailLinks(id, kind).catch(() => {})
    const msg = String(e?.message || e).slice(0, 300)
    await audit({ action, category: "users", resourceType: "user", resourceId: id, resourceName: user.email, details: { reason: "mail_failed", error: msg }, status: "failure" })
    return NextResponse.json({ error: en ? `Could not send the email: ${msg}` : `메일을 보내지 못했습니다: ${msg}`, code: "E_MAIL_FAILED" }, { status: 502 })
  }
}

export const POST = withAudit({ category: "users", resourceType: "user", resourceParam: "id" }, handlePost)
