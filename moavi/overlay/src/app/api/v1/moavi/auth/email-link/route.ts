// MOAVI: 초대 수락 · 비밀번호 재설정 링크에서 비밀번호 정하기 (TTA-26-03298 3차 결함 2 · 11) — 로그인 없이 부름 (proxy 공개 API)
//  GET  ?token=… → { ok, kind, email } — 링크가 맞는지 (지우지 않음). 틀리거나 지났으면 { ok:false, reason }
//  POST { token, password, name? } → { ok:true, kind } — 비밀번호 규칙(국가용 포함) 확인 → 링크 지움(한 번) → 비밀번호 저장
//   · 초대: 아직 비밀번호가 없는 계정만. 이름을 넣으면 함께 저장
//   · 재설정: 로컬 비밀번호 계정만. 앞 비밀번호는 재사용 금지 기록에 넣고, 그 계정의 세션을 모두 끊음
//   · 틀린 링크는 IP 마다 10분에 20번까지 (값은 32바이트라 맞히기는 사실상 불가, 두드리기만 막음)
//  본문(비밀번호)은 감사 기록에 넣지 않음 — 성공 · 실패는 audit() 로 이 라우트가 남김
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/api/v1/moavi/auth/email-link/ 로 복사합니다. 수정은 moavi/overlay 에서.
import { NextResponse } from "next/server"

import { prisma } from "@/lib/db/prisma"
import { hashPassword } from "@/lib/auth/password"
import { isExternalProvider } from "@/lib/auth/localLogin"
import { newPasswordError, rememberCurrentPassword } from "@/lib/moavi/auth/national"
import { requestIsEnglish } from "@/lib/moavi/i18n"
import { consumeEmailLink, deleteEmailLinks, lookupEmailLink } from "@/lib/moavi/auth/emailLinks"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const WINDOW_MS = 10 * 60 * 1000
const MAX_MISSES = 20
const g = globalThis as unknown as { __moaviEmailLinkMisses?: Map<string, { n: number; until: number }> }
const misses = () => (g.__moaviEmailLinkMisses ??= new Map())

function clientIp(req: Request): string {
  return (req.headers.get("x-forwarded-for") || req.headers.get("x-real-ip") || "?").split(",")[0].trim()
}
function tooMany(ip: string, now: number): boolean {
  const m = misses().get(ip)
  return !!m && m.until > now && m.n >= MAX_MISSES
}
function miss(ip: string, now: number) {
  const m = misses().get(ip)
  if (!m || m.until <= now) misses().set(ip, { n: 1, until: now + WINDOW_MS })
  else m.n += 1
}

const say = (en: boolean, ko: string, e: string) => (en ? e : ko)

function badLink(en: boolean, reason: string) {
  return NextResponse.json({
    ok: false,
    reason,
    error: reason === "expired"
      ? say(en, "링크 사용 기간이 지났습니다. 관리자에게 다시 보내 달라고 요청해 주세요.", "This link has expired. Ask your administrator to send a new one.")
      : say(en, "맞지 않거나 이미 쓴 링크입니다. 관리자에게 다시 보내 달라고 요청해 주세요.", "This link is not valid or was already used. Ask your administrator to send a new one."),
  }, { status: 400 })
}

/** 링크가 가리키는 계정이 지금도 그 일을 할 수 있는지 */
async function targetFor(link: { kind: "invite" | "reset"; userId: string }) {
  const user = await prisma.user.findUnique({ where: { id: link.userId } })
  if (!user || user.serviceAccount || !user.enabled) return null
  if (link.kind === "invite" && (user.password || isExternalProvider(user.authProvider))) return null
  if (link.kind === "reset" && (user.authProvider !== "credentials" || !user.password)) return null
  return user
}

export async function GET(req: Request) {
  const en = requestIsEnglish(req)
  const ip = clientIp(req)
  const now = Date.now()
  if (tooMany(ip, now)) return NextResponse.json({ ok: false, reason: "throttled", error: say(en, "잠시 뒤에 다시 해 주세요.", "Try again in a few minutes.") }, { status: 429 })
  const token = new URL(req.url).searchParams.get("token")
  const link = await lookupEmailLink(token)
  if (!link.ok) { miss(ip, now); return badLink(en, (link as { reason: string }).reason) }
  if (!(await targetFor(link))) return badLink(en, "invalid")
  return NextResponse.json({ ok: true, kind: link.kind, email: link.email, expiresAt: link.expiresAt.toISOString() })
}

export async function POST(req: Request) {
  const en = requestIsEnglish(req)
  const ip = clientIp(req)
  const now = Date.now()
  if (tooMany(ip, now)) return NextResponse.json({ ok: false, reason: "throttled", error: say(en, "잠시 뒤에 다시 해 주세요.", "Try again in a few minutes.") }, { status: 429 })
  const body = await req.json().catch(() => null) as { token?: unknown; password?: unknown; name?: unknown } | null
  const { audit } = await import("@/lib/audit")

  const link = await lookupEmailLink(body?.token)
  if (!link.ok) { miss(ip, now); return badLink(en, (link as { reason: string }).reason) }
  const user = await targetFor(link)
  if (!user) return badLink(en, "invalid")

  const password = typeof body?.password === "string" ? body.password : ""
  const pwError = password
    ? await newPasswordError({ password, identifiers: [user.email], userId: user.id, en })
    : say(en, "비밀번호를 넣어 주세요.", "Enter a password.")
  if (pwError) return NextResponse.json({ ok: false, reason: "password", error: pwError }, { status: 400 })

  // 한 번만: 지우기에 성공한 요청 하나만 비밀번호를 저장
  if (!(await consumeEmailLink(link.key))) return badLink(en, "invalid")

  const action = link.kind === "invite" ? "invite_accepted" : "password_reset_by_link"
  try {
    if (link.kind === "reset") await rememberCurrentPassword(user.id)
    const name = link.kind === "invite" && typeof body?.name === "string" && body.name.trim() ? body.name.trim().slice(0, 200) : undefined
    await prisma.user.update({
      where: { id: user.id },
      data: { password: await hashPassword(password), ...(name ? { name } : {}), updatedAt: new Date() },
    })
    await deleteEmailLinks(user.id).catch(() => {})
    try {
      const { revokeAllSessions } = await import("@/lib/auth/sessions")
      await revokeAllSessions(user.id)
    } catch (e: any) {
      console.error("[email-link] session revocation failed:", e?.message ?? e)
    }
    await audit({ action, category: "auth", userId: user.id, userEmail: user.email, resourceType: "user", resourceId: user.id, resourceName: user.email, details: { via: "email_link" }, status: "success" })
    return NextResponse.json({ ok: true, kind: link.kind })
  } catch (e: any) {
    await audit({ action, category: "auth", userId: user.id, resourceType: "user", resourceId: user.id, resourceName: user.email, details: { error: String(e?.message || e).slice(0, 200) }, status: "failure" })
    return NextResponse.json({ ok: false, reason: "server", error: say(en, "저장하지 못했습니다. 관리자에게 다시 보내 달라고 요청해 주세요.", "Could not save. Ask your administrator to send a new link.") }, { status: 500 })
  }
}
