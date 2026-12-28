// MOAVI: 사용자 초대 · 비밀번호 재설정 링크 메일 (TTA-26-03298 3차 결함 2 · 11)
//  - 관리자가 [보안 및 액세스 > 사용자] 에서 초대(쉼표로 여러 주소)하거나, 사용자 편집에서 재설정 링크를 보냄
//  - 링크 하나에 일회용 값(32바이트) 하나. 저장은 값의 SHA-256 만 (settings 표, 키 moavi_email_link:<종류>:<사용자 id>)
//    → 같은 사용자 · 같은 종류는 마지막 링크 하나만 맞음 (다시 보내면 앞의 링크는 못 씀)
//  - 초대 72시간, 재설정 1시간. 한 번 쓰면 지움. 받은 사람이 /invite/<값> · /reset-password/<값> 에서 비밀번호를 정함
//  - 메일은 엔진이 설정 > 알림 > 메일 의 SMTP 로 그 사람 한 명에게 보냄.
//    메일 알림이 꺼져 있거나 SMTP 서버가 없으면 만들지도 보내지도 않음 (mailReadiness 로 화면 · API 둘 다 막음)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/auth/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { createHash, randomBytes, timingSafeEqual } from "node:crypto"

import { prisma } from "@/lib/db/prisma"

export type EmailLinkKind = "invite" | "reset"

export const EMAIL_LINK_TTL_MS: Record<EmailLinkKind, number> = {
  invite: 72 * 60 * 60 * 1000,
  reset: 60 * 60 * 1000,
}

const KEY_PREFIX = "moavi_email_link:"
const TENANT = "default"
const keyOf = (kind: EmailLinkKind, userId: string) => `${KEY_PREFIX}${kind}:${userId}`

type Stored = { hash: string; userId: string; kind: EmailLinkKind; email: string; expiresAt: string; createdAt: string; createdBy: string | null }

const sha256 = (s: string) => createHash("sha256").update(s, "utf8").digest("hex")

function sameHash(a: string, b: string): boolean {
  const x = Buffer.from(a, "hex")
  const y = Buffer.from(b, "hex")
  return x.length === y.length && x.length > 0 && timingSafeEqual(x, y)
}

/* ---------------- 초대 주소 ---------------- */

export const MAX_INVITES = 20
const EMAIL_RE = /^[^\s@,;<>"]+@[^\s@.,;<>"][^\s@,;<>"]*\.[^\s@,;<>"]+$/

/** 입력을 주소 목록으로 (쉼표 · 세미콜론 · 줄바꿈), 소문자 · 중복 제거 */
export function splitInviteEmails(raw: unknown): string[] {
  const parts = (Array.isArray(raw) ? raw : [raw]).flatMap(x => String(x ?? "").split(/[,;\r\n]+/))
  return [...new Set(parts.map(x => x.trim().toLowerCase()).filter(Boolean))]
}

export function isInvitableEmail(email: string): boolean {
  return email.length <= 254 && EMAIL_RE.test(email)
}

/* ---------------- 메일 준비 상태 ---------------- */

export type MailReadiness = { ready: true } | { ready: false; reason: "engine" | "disabled" | "no_smtp" }

/** 설정 > 알림 > 메일 이 켜져 있고 SMTP 서버가 있는지. 아니면 초대 · 재설정 링크를 보내지 않음 */
export async function mailReadiness(): Promise<MailReadiness> {
  const { readMailSettings } = await import("@/lib/moavi/mail/smtp")
  const s = await readMailSettings()
  if (!s.available) return { ready: false, reason: "engine" }
  if (!s.enabled) return { ready: false, reason: "disabled" }
  if (!s.smtp || !s.smtp.host) return { ready: false, reason: "no_smtp" }
  return { ready: true }
}

export function mailNotReadyMessage(reason: string, en: boolean): string {
  if (reason === "disabled") return en
    ? "Email notifications are turned off. Turn on email in Settings > Notifications > Email first."
    : "메일 알림이 꺼져 있습니다. 설정 > 알림 > 메일 에서 메일을 먼저 켜 주세요."
  if (reason === "no_smtp") return en
    ? "No SMTP server is set. Set the SMTP server in Settings > Notifications > Email first."
    : "SMTP 서버가 설정되지 않았습니다. 설정 > 알림 > 메일 에서 SMTP 서버를 먼저 설정해 주세요."
  return en
    ? "Could not read the email settings, so no email can be sent."
    : "메일 설정을 읽지 못해 메일을 보낼 수 없습니다."
}

/* ---------------- 링크 만들기 · 확인 · 쓰기 ---------------- */

/** 새 링크 값(평문)을 만들어 해시만 저장. 같은 사용자 · 종류의 앞 링크는 덮어써서 못 쓰게 됨 */
export async function createEmailLink(args: { kind: EmailLinkKind; userId: string; email: string; createdBy?: string | null; now?: Date }): Promise<{ token: string; expiresAt: Date }> {
  const now = args.now ?? new Date()
  const token = randomBytes(32).toString("base64url")
  const expiresAt = new Date(now.getTime() + EMAIL_LINK_TTL_MS[args.kind])
  const value: Stored = {
    hash: sha256(token),
    userId: args.userId,
    kind: args.kind,
    email: args.email,
    expiresAt: expiresAt.toISOString(),
    createdAt: now.toISOString(),
    createdBy: args.createdBy ?? null,
  }
  const key = keyOf(args.kind, args.userId)
  await prisma.setting.upsert({
    where: { key_tenantId: { key, tenantId: TENANT } },
    create: { key, tenantId: TENANT, value: value as any, updatedAt: now },
    update: { value: value as any, updatedAt: now },
  })
  return { token, expiresAt }
}

/** 링크를 없앰 (보내기 실패 · 초대 취소 · 사용자 삭제) */
export async function deleteEmailLinks(userId: string, kind?: EmailLinkKind): Promise<void> {
  const keys = kind ? [keyOf(kind, userId)] : [keyOf("invite", userId), keyOf("reset", userId)]
  await prisma.setting.deleteMany({ where: { tenantId: TENANT, key: { in: keys } } })
}

export type LinkLookup =
  | { ok: true; kind: EmailLinkKind; userId: string; email: string; expiresAt: Date; key: string }
  | { ok: false; reason: "invalid" | "expired" }

/** 링크 값으로 찾기 (지우지 않음) */
export async function lookupEmailLink(token: unknown, now = new Date()): Promise<LinkLookup> {
  if (typeof token !== "string" || token.length < 20 || token.length > 200) return { ok: false, reason: "invalid" }
  const hash = sha256(token)
  const row = await prisma.setting.findFirst({
    where: { tenantId: TENANT, key: { startsWith: KEY_PREFIX }, value: { path: ["hash"], equals: hash } },
  })
  const v = row?.value as Stored | undefined
  if (!row || !v || !sameHash(v.hash, hash)) return { ok: false, reason: "invalid" }
  const expiresAt = new Date(v.expiresAt)
  if (!(expiresAt.getTime() > now.getTime())) return { ok: false, reason: "expired" }
  return { ok: true, kind: v.kind, userId: v.userId, email: v.email, expiresAt, key: row.key }
}

/** 한 번만 쓰게 지움. 동시에 두 번 써도 하나만 true */
export async function consumeEmailLink(key: string): Promise<boolean> {
  const r = await prisma.setting.deleteMany({ where: { tenantId: TENANT, key } })
  return r.count === 1
}

/** 사용자 목록에 '초대 수락 대기'를 붙이기 위한 맞는 초대 (사용자 id → 만료 시각) */
export async function pendingInvites(userIds: string[], now = new Date()): Promise<Map<string, string>> {
  const out = new Map<string, string>()
  if (userIds.length === 0) return out
  const rows = await prisma.setting.findMany({
    where: { tenantId: TENANT, key: { in: userIds.map(id => keyOf("invite", id)) } },
    select: { value: true },
  })
  for (const r of rows) {
    const v = r.value as Stored
    if (v?.userId && new Date(v.expiresAt).getTime() > now.getTime()) out.set(v.userId, v.expiresAt)
  }
  return out
}

/* ---------------- 메일 ---------------- */

/** 링크 주소의 앞부분: 관리자가 연 화면 주소(요청의 Origin). 없으면 Host, 그다음 설치의 NEXTAUTH_URL
 *  (설치값은 http://<IP>:3000 처럼 TLS 앞단을 거치지 않은 주소일 수 있어 맨 뒤) */
export function linkBaseUrl(req: Request): string {
  const origin = req.headers.get("origin")
  if (origin && /^https?:\/\/[^/\s]+$/i.test(origin)) return origin
  const host = (req.headers.get("x-forwarded-host") || req.headers.get("host") || "").split(",")[0].trim()
  if (host && /^[A-Za-z0-9.\-\[\]:]+$/.test(host)) {
    const proto = (req.headers.get("x-forwarded-proto") || "https").split(",")[0].trim()
    return `${proto === "http" ? "http" : "https"}://${host}`
  }
  return String(process.env.NEXTAUTH_URL || process.env.AUTH_URL || "").replace(/\/+$/, "")
}

const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string)

export function buildLinkMail(args: { kind: EmailLinkKind; url: string; email: string; inviter?: string | null; expiresAt: Date; en: boolean }) {
  const { kind, url, email, en } = args
  const when = args.expiresAt.toLocaleString(en ? "en-US" : "ko-KR", { timeZone: process.env.TZ || "Asia/Seoul" })
  const by = args.inviter ? (en ? ` by ${args.inviter}` : ` (${args.inviter} 님이 보냄)`) : ""
  const subject = kind === "invite"
    ? (en ? "[MOAVI] You are invited to MOAVI" : "[MOAVI] MOAVI 사용자로 초대되었습니다")
    : (en ? "[MOAVI] Reset your password" : "[MOAVI] 비밀번호 재설정 안내")
  const lead = kind === "invite"
    ? (en ? `You have been invited to MOAVI as ${email}${by}. Open the link below and set your password to finish.` : `${email} 계정으로 MOAVI 에 초대되었습니다${by}. 아래 링크를 열어 비밀번호를 정하면 가입이 끝납니다.`)
    : (en ? `A password reset was requested for ${email}${by}. Open the link below and set a new password.` : `${email} 계정의 비밀번호 재설정을 요청받았습니다${by}. 아래 링크를 열어 새 비밀번호를 정해 주세요.`)
  const tail = kind === "invite"
    ? (en ? `The link works once, until ${when}.` : `링크는 한 번만, ${when} 까지 쓸 수 있습니다.`)
    : (en ? `The link works once, until ${when}. Setting a new password signs this account out everywhere. If you did not ask for this, tell your administrator.` : `링크는 한 번만, ${when} 까지 쓸 수 있습니다. 새 비밀번호를 정하면 이 계정의 모든 로그인이 끊어집니다. 요청한 적이 없으면 관리자에게 알려 주세요.`)
  const button = kind === "invite" ? (en ? "Accept invitation" : "초대 수락") : (en ? "Set a new password" : "새 비밀번호 정하기")
  const text = `${lead}\n\n${url}\n\n${tail}\n\n— MOAVI`
  const html = `<div style="font-family:sans-serif;font-size:14px;line-height:1.6;color:#1f2937">`
    + `<p>${esc(lead)}</p>`
    + `<p><a href="${esc(url)}" style="display:inline-block;padding:10px 18px;background:#1565c0;color:#fff;border-radius:6px;text-decoration:none">${esc(button)}</a></p>`
    + `<p style="font-size:12px;color:#6b7280;word-break:break-all">${esc(url)}</p>`
    + `<p style="font-size:12px;color:#6b7280">${esc(tail)}</p><p>— MOAVI</p></div>`
  return { subject, text, html }
}

/** 그 사람 한 명에게 보냄 (엔진 POST /notifications/mail/user). 실패하면 던짐 */
export async function sendUserMail(to: string, mail: { subject: string; text: string; html: string }): Promise<void> {
  if (!process.env.ORCHESTRATOR_URL) throw new Error("engine")
  const { orchestratorFetch } = await import("@/lib/orchestrator")
  await orchestratorFetch("/notifications/mail/user", { method: "POST", body: { to, ...mail }, timeout: 90_000 })
}
