// MOAVI: 사용자 초대 (TTA-26-03298 3차 결함 2)
//  POST { emails: "a@x.kr, b@x.kr" | string[], name?, reauth } → { data: [{ email, status, id?, error? }] }
//   - 쉼표 · 세미콜론 · 줄바꿈으로 여러 주소 (한 번에 20개까지)
//   - 주소마다: 비밀번호 없는 계정(credentials)을 만들고 초대 링크(72시간, 한 번)를 그 주소로 메일 보냄
//     받은 사람이 링크에서 비밀번호를 정해야 로그인할 수 있음. 메일을 못 보내면 그 계정은 만들지 않음(되돌림)
//   - 메일 알림이 꺼져 있거나 SMTP 서버가 없으면 아무것도 만들지 않고 409 E_MAIL_NOT_READY
//   - admin.users 권한, 화면 로그인만 (API 토큰 불가), 관리자 본인 확인(재인증) 필요
//   - 역할은 만든 뒤 사용자 편집 · RBAC 에서 줌 (사용자 추가와 같음: Community 판은 처음 계정처럼 전체 관리자)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/api/v1/moavi/users/invite/ 로 복사합니다. 수정은 moavi/overlay 에서.
import { NextResponse } from "next/server"

import { nanoid } from "nanoid"

import { prisma } from "@/lib/db/prisma"
import { getActingSession, getTokenCaller } from "@/lib/auth/actingUser"
import { checkPermission, PERMISSIONS } from "@/lib/rbac"
import { DEFAULT_TENANT_ID, getCurrentTenantId } from "@/lib/tenant"
import { getServerLicense } from "@/lib/auth/requireEnterprise"
import { isCommunityDeployment, hasNonDefaultTenant } from "@/lib/auth/communitySuperAdmin"
import { isServiceAccountEmail } from "@/lib/service-accounts"
import { withAudit } from "@/lib/audit/withAudit"
import { requestIsEnglish } from "@/lib/moavi/i18n"
import { requireAdminReauth, withoutReauth } from "@/lib/moavi/auth/adminReauth"
import {
  MAX_INVITES, isInvitableEmail, splitInviteEmails,
  buildLinkMail, createEmailLink, deleteEmailLinks, linkBaseUrl, mailNotReadyMessage, mailReadiness, sendUserMail,
} from "@/lib/moavi/auth/emailLinks"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

type Result = { email: string; status: "sent" | "exists" | "invalid" | "failed"; id?: string; error?: string }

async function handlePost(req: Request) {
  const en = requestIsEnglish(req)
  const denied = await checkPermission(PERMISSIONS.ADMIN_USERS)
  if (denied) return denied
  if (await getTokenCaller()) {
    return NextResponse.json({ error: en ? "Invitations are sent from the console, not with an API token" : "초대는 화면에서만 보낼 수 있습니다 (API 토큰 불가)" }, { status: 403 })
  }

  const rawBody = await req.json().catch(() => ({}))
  const reauthDenied = await requireAdminReauth(rawBody, "user_invite")
  if (reauthDenied) return reauthDenied
  const body = withoutReauth(rawBody) as { emails?: unknown; name?: unknown }

  const emails = splitInviteEmails(body.emails)
  if (emails.length === 0) return NextResponse.json({ error: en ? "Enter at least one email address" : "이메일 주소를 하나 이상 넣어 주세요", code: "EMAIL_REQUIRED" }, { status: 400 })
  if (emails.length > MAX_INVITES) return NextResponse.json({ error: en ? `Up to ${MAX_INVITES} addresses at a time` : `한 번에 ${MAX_INVITES}개 주소까지 초대할 수 있습니다`, code: "TOO_MANY" }, { status: 400 })

  // SMTP · 메일 알림이 준비되지 않았으면 계정을 하나도 만들지 않음
  const ready = await mailReadiness()
  if (!ready.ready) return NextResponse.json({ error: mailNotReadyMessage((ready as { reason: string }).reason, en), code: "E_MAIL_NOT_READY", reason: (ready as { reason: string }).reason }, { status: 409 })

  const session = await getActingSession()
  const inviterId = session?.user?.id ?? null
  const inviter = inviterId ? await prisma.user.findUnique({ where: { id: inviterId }, select: { email: true, name: true } }) : null
  const name = typeof body.name === "string" && body.name.trim() && emails.length === 1 ? body.name.trim().slice(0, 200) : null
  const tenantId = await getCurrentTenantId()
  const license = await getServerLicense()
  const grantSuperAdmin = isCommunityDeployment(license) && !(await hasNonDefaultTenant())
  const base = linkBaseUrl(req)
  const { audit } = await import("@/lib/audit")

  const results: Result[] = []
  for (const email of emails) {
    if (!isInvitableEmail(email) || isServiceAccountEmail(email)) {
      results.push({ email, status: "invalid", error: en ? "Not a valid address" : "올바른 주소가 아닙니다" })
      continue
    }
    if (await prisma.user.findUnique({ where: { email }, select: { id: true } })) {
      results.push({ email, status: "exists", error: en ? "Already a user" : "이미 있는 사용자입니다" })
      continue
    }

    const id = nanoid()
    const now = new Date()
    try {
      await prisma.$transaction([
        prisma.user.create({
          data: { id, email, password: null, name, role: grantSuperAdmin ? "super_admin" : "user", authProvider: "credentials", enabled: true, createdAt: now, updatedAt: now },
        }),
        prisma.userTenant.create({ data: { userId: id, tenantId, isDefault: true, joinedAt: now } }),
        ...(grantSuperAdmin
          ? [prisma.rbacUserRole.create({ data: { id: nanoid(), userId: id, roleId: "role_super_admin", scopeType: "global", scopeTarget: null, tenantId: tenantId || DEFAULT_TENANT_ID, grantedAt: now } })]
          : []),
      ])
    } catch (e: any) {
      results.push({ email, status: "failed", error: String(e?.message || e).slice(0, 200) })
      continue
    }

    try {
      const { token, expiresAt } = await createEmailLink({ kind: "invite", userId: id, email, createdBy: inviterId, now })
      const mail = buildLinkMail({ kind: "invite", url: `${base}/invite/${token}`, email, inviter: inviter?.name || inviter?.email || null, expiresAt, en })
      await sendUserMail(email, mail)
      results.push({ email, status: "sent", id })
      await audit({
        action: "user_invited", category: "users", resourceType: "user", resourceId: id, resourceName: email,
        details: { expiresAt: expiresAt.toISOString(), superAdminGranted: grantSuperAdmin }, status: "success",
      })
    } catch (e: any) {
      // 메일이 안 갔으면 받은 사람이 쓸 길이 없음 → 만든 계정 · 링크를 되돌림
      await deleteEmailLinks(id).catch(() => {})
      await prisma.user.delete({ where: { id } }).catch(() => {})
      const msg = String(e?.message || e).slice(0, 300)
      results.push({ email, status: "failed", error: en ? `Could not send the email: ${msg}` : `메일을 보내지 못했습니다: ${msg}` })
      await audit({ action: "user_invited", category: "users", resourceType: "user", resourceName: email, details: { reason: "mail_failed", error: msg }, status: "failure" })
    }
  }

  return NextResponse.json({ data: results, meta: { sent: results.filter(r => r.status === "sent").length, total: results.length } })
}

export const POST = withAudit({ category: "users", resourceType: "user", action: "user_invited" }, handlePost)
