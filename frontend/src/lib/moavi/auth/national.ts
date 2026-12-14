// MOAVI 국가용 보안요구사항(보안기능 확인서) 1단계 — 인증·세션
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/auth/ 로 복사합니다. 수정은 moavi/overlay 에서.
//
// 근거: 정보보호시스템 보안기능 점검표(행정규칙 별지 24호), 국정원 서버 공통보안요구사항 V3.0 해설
//  ① 비밀번호 조합: 9자리 이상, 영문 대문자·소문자·숫자·특수문자 중 3종 이상 — 보안 정책 값과 상관없이 항상 지킴(바닥값)
//     + 아이디와 같은 비밀번호, 같은 문자 3번 이상 연속, 키보드·숫자·알파벳 순서 4자 이상 금지
//  ② 직전 비밀번호 재사용 금지 — 지금 비밀번호와 최근 PASSWORD_HISTORY 개
//  ③ 동시 접속 제한 — 보안 정책 '최대 동시 세션'(0 = 제한 없음)을 넘으면 오래된 세션부터 종료(새 로그인 유지)
//  ④ 접속 허용 IP — 목록이 있으면 목록의 IP 에서만 로그인·접속 (없으면 제한 없음). 단일 IP 만(범위·와일드카드 안 됨)
//  ⑤ 로그인 잠금이 걸리면 관리자에게 메일 (설정 > 알림의 메일 받는 사람)
//  ⑥ 새 설치의 보안 정책은 국가용 기본값으로 (설치 마법사에서 첫 관리자를 만들 때)

import { isIP } from "node:net"

import { prisma } from "@/lib/db/prisma"
import { getSecurityPolicies, type SecurityPolicies } from "@/lib/compliance/policies"
import { verifyPassword } from "@/lib/auth/password"
import { getTrustedProxies, resolveClientIp } from "@/lib/net/clientIp"

// ─────────────────────────────── ① 비밀번호 조합 ───────────────────────────────

/** 국가용 바닥값 — 보안 정책에서 더 낮게 저장해도 이 값은 지킴 */
export const NATIONAL_MIN_LENGTH = 9
export const NATIONAL_MIN_CLASSES = 3
export const PASSWORD_HISTORY = 3

const SEQUENCES = [
  "0123456789",
  "abcdefghijklmnopqrstuvwxyz",
  "qwertyuiop",
  "asdfghjkl",
  "zxcvbnm",
  "1qaz2wsx3edc4rfv5tgb6yhn7ujm",
]

export type PasswordProblem =
  | { code: "min_length"; min: number }
  | { code: "classes"; min: number }
  | { code: "require_uppercase" | "require_lowercase" | "require_numbers" | "require_special" }
  | { code: "same_as_id" | "repeated" | "sequence" | "reused" }

function hasSequence(pw: string, run = 4): boolean {
  const s = pw.toLowerCase()
  for (const seq of SEQUENCES) {
    for (const src of [seq, [...seq].reverse().join("")]) {
      for (let i = 0; i + run <= src.length; i++) {
        if (s.includes(src.slice(i, i + run))) return true
      }
    }
  }
  return false
}

/** 조합 규칙 검사 (이력 제외). identifiers: 이메일·아이디 등 — 비밀번호에 그대로 들어 있으면 안 됨 */
export function checkPasswordComposition(
  password: string,
  identifiers: Array<string | null | undefined>,
  policy?: Pick<SecurityPolicies,
    "password_min_length" | "password_require_uppercase" | "password_require_lowercase" |
    "password_require_numbers" | "password_require_special"> | null,
): PasswordProblem[] {
  const problems: PasswordProblem[] = []
  const min = Math.max(NATIONAL_MIN_LENGTH, Number(policy?.password_min_length) || 0)
  if ([...password].length < min) problems.push({ code: "min_length", min })

  const upper = /[A-Z]/.test(password)
  const lower = /[a-z]/.test(password)
  const digit = /\d/.test(password)
  const special = /[^A-Za-z0-9]/.test(password)
  if ([upper, lower, digit, special].filter(Boolean).length < NATIONAL_MIN_CLASSES) {
    problems.push({ code: "classes", min: NATIONAL_MIN_CLASSES })
  }
  if (policy?.password_require_uppercase && !upper) problems.push({ code: "require_uppercase" })
  if (policy?.password_require_lowercase && !lower) problems.push({ code: "require_lowercase" })
  if (policy?.password_require_numbers && !digit) problems.push({ code: "require_numbers" })
  if (policy?.password_require_special && !special) problems.push({ code: "require_special" })

  const pw = password.toLowerCase()
  const ids = new Set<string>()
  for (const raw of identifiers) {
    const id = String(raw ?? "").trim().toLowerCase()
    if (!id) continue
    ids.add(id)
    const local = id.split("@")[0]
    if (local) ids.add(local)
  }
  if ([...ids].some((id) => id.length >= 3 && pw.includes(id))) problems.push({ code: "same_as_id" })
  if (/(.)\1\1/.test(password)) problems.push({ code: "repeated" })
  if (hasSequence(password)) problems.push({ code: "sequence" })
  return problems
}

export function passwordProblemText(problems: PasswordProblem[], en = false): string {
  const parts = problems.map((p) => {
    switch (p.code) {
      case "min_length": return en ? `at least ${p.min} characters` : `${p.min}자 이상`
      case "classes": return en
        ? `at least ${p.min} of upper case, lower case, digits and special characters`
        : `영문 대문자·소문자·숫자·특수문자 중 ${p.min}종류 이상`
      case "require_uppercase": return en ? "an upper case letter" : "영문 대문자 포함"
      case "require_lowercase": return en ? "a lower case letter" : "영문 소문자 포함"
      case "require_numbers": return en ? "a digit" : "숫자 포함"
      case "require_special": return en ? "a special character" : "특수문자 포함"
      case "same_as_id": return en ? "must not contain the user ID" : "아이디(이메일)를 넣을 수 없음"
      case "repeated": return en ? "no character repeated 3 times in a row" : "같은 문자 3번 이상 연속 금지"
      case "sequence": return en ? "no keyboard or alphabetical sequence (e.g. 1234, abcd, qwer)" : "연속된 문자·키보드 배열 금지 (예: 1234, abcd, qwer)"
      case "reused": return en ? `must differ from the current and last ${PASSWORD_HISTORY} passwords` : `지금 비밀번호와 최근 ${PASSWORD_HISTORY}개는 다시 쓸 수 없음`
    }
  })
  return (en ? "Password rule: " : "비밀번호 규칙: ") + parts.join(", ")
}

// ─────────────────────────────── ② 비밀번호 이력 ───────────────────────────────

let historyReady: Promise<void> | null = null
function ensureHistoryTable(): Promise<void> {
  if (!historyReady) {
    historyReady = (async () => {
      await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS moavi_password_history (
        user_id text NOT NULL,
        hash text NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now()
      )`)
      await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS moavi_password_history_user ON moavi_password_history (user_id, created_at DESC)`)
    })().catch((e) => { historyReady = null; throw e })
  }
  return historyReady
}

/** 새 비밀번호가 지금 비밀번호 또는 최근 이력과 같으면 true */
export async function isReusedPassword(userId: string, password: string): Promise<boolean> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { password: true } })
  if (user?.password && await verifyPassword(password, user.password)) return true
  await ensureHistoryTable()
  const rows: Array<{ hash: string }> = await prisma.$queryRawUnsafe(
    `SELECT hash FROM moavi_password_history WHERE user_id = $1 ORDER BY created_at DESC LIMIT ${PASSWORD_HISTORY}`, userId)
  for (const r of rows) {
    if (await verifyPassword(password, r.hash)) return true
  }
  return false
}

/** 비밀번호를 바꾸기 직전에 부름 — 지금 비밀번호(해시)를 이력에 남기고 오래된 것은 지움 */
export async function rememberCurrentPassword(userId: string): Promise<void> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { password: true } })
  if (!user?.password) return
  await ensureHistoryTable()
  await prisma.$executeRawUnsafe(`INSERT INTO moavi_password_history (user_id, hash) VALUES ($1, $2)`, userId, user.password)
  await prisma.$executeRawUnsafe(
    `DELETE FROM moavi_password_history WHERE user_id = $1 AND ctid NOT IN (
       SELECT ctid FROM moavi_password_history WHERE user_id = $1 ORDER BY created_at DESC LIMIT ${PASSWORD_HISTORY})`, userId)
}

/**
 * 비밀번호를 정할 때 한 번에 검사 — 문제가 없으면 null, 있으면 화면에 보낼 문구.
 * userId 가 있으면(기존 계정) 재사용도 확인.
 */
export async function newPasswordError(args: {
  password: string
  identifiers: Array<string | null | undefined>
  userId?: string | null
  tenantId?: string
  en?: boolean
}): Promise<string | null> {
  let policy: SecurityPolicies | null = null
  try { policy = await getSecurityPolicies(args.tenantId || "default") } catch { policy = null }
  const identifiers = [...args.identifiers]
  if (args.userId) {
    const u = await prisma.user.findUnique({ where: { id: args.userId }, select: { email: true } })
    identifiers.push(u?.email)
  }
  const problems = checkPasswordComposition(args.password, identifiers, policy)
  if (args.userId && await isReusedPassword(args.userId, args.password)) problems.push({ code: "reused" })
  return problems.length ? passwordProblemText(problems, args.en) : null
}

/** 본인 비밀번호를 바꿀 때 현재 비밀번호 확인. 로컬 비밀번호가 없는 계정(처음 정함)은 true */
export async function verifyCurrentPassword(userId: string, current: unknown): Promise<boolean> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { password: true } })
  if (!user?.password) return true
  if (typeof current !== "string" || !current) return false
  return verifyPassword(current, user.password)
}

// ─────────────────────────────── ③ 동시 접속 제한 ───────────────────────────────

/** 로그인 직후(새 세션 sid) — 최대 동시 세션을 넘는 오래된 세션 종료. 종료한 수 */
export async function enforceConcurrentSessions(userId: string, newSid: string, tenantId = "default"): Promise<number> {
  let max = 0
  try { max = Number((await getSecurityPolicies(tenantId)).session_max_concurrent) || 0 } catch { max = 0 }
  if (!(max > 0)) return 0
  const { aliveWhere } = await import("@/lib/auth/sessions")
  const others = await prisma.session.findMany({
    where: { userId, ...aliveWhere(), id: { not: newSid } },
    select: { id: true, ipAddress: true },
    orderBy: { createdAt: "desc" },
  })
  const victims = others.slice(Math.max(0, max - 1))
  if (!victims.length) return 0
  await prisma.session.updateMany({ where: { id: { in: victims.map((v) => v.id) }, revokedAt: null }, data: { revokedAt: new Date() } })
  try {
    const { audit } = await import("@/lib/audit")
    await audit({
      action: "sessions_revoked",
      category: "auth",
      userId,
      resourceType: "user",
      resourceId: userId,
      status: "warning",
      details: { reason: "concurrent_session_limit", limit: max, revoked: victims.length, previousIps: victims.map((v) => v.ipAddress).filter(Boolean) },
    })
  } catch {}
  return victims.length
}

// ─────────────────────────────── ④ 접속 허용 IP ───────────────────────────────

export const ACCESS_IP_MAX = 20

let accessReady: Promise<void> | null = null
function ensureAccessTable(): Promise<void> {
  if (!accessReady) {
    accessReady = prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS moavi_access_ips (
      ip text PRIMARY KEY,
      note text NOT NULL DEFAULT '',
      created_at timestamptz NOT NULL DEFAULT now()
    )`).then(() => undefined).catch((e) => { accessReady = null; throw e })
  }
  return accessReady
}

export type AccessIp = { ip: string; note: string }

const ACCESS_TTL_MS = 30_000
let accessCache: { at: number; ips: Set<string> } | null = null

export async function listAccessIps(): Promise<AccessIp[]> {
  await ensureAccessTable()
  return prisma.$queryRawUnsafe(`SELECT ip, note FROM moavi_access_ips ORDER BY created_at, ip`)
}

/** IPv4 매핑 IPv6(::ffff:10.0.0.1)는 IPv4 로 맞춤 */
export function normalizeIp(ip: string | null | undefined): string | null {
  const s = String(ip ?? "").trim().replace(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i, "$1")
  return isIP(s) ? s.toLowerCase() : null
}

/** 저장할 목록 확인 — 단일 IP 만, 최대 ACCESS_IP_MAX 개. 문제가 있으면 문구 */
export function validateAccessIps(list: AccessIp[], en = false): string | null {
  if (list.length > ACCESS_IP_MAX) return en ? `At most ${ACCESS_IP_MAX} addresses` : `최대 ${ACCESS_IP_MAX}개까지 등록할 수 있습니다`
  for (const e of list) {
    if (!normalizeIp(e.ip)) {
      return en
        ? `${e.ip}: enter a single IP address (no range, mask or wildcard)`
        : `${e.ip}: IP 주소 하나만 넣어 주세요 (범위·대역·와일드카드는 안 됨)`
    }
  }
  return null
}

export async function saveAccessIps(list: AccessIp[]): Promise<void> {
  await ensureAccessTable()
  await prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe(`DELETE FROM moavi_access_ips`)
    for (const e of list) {
      await tx.$executeRawUnsafe(`INSERT INTO moavi_access_ips (ip, note) VALUES ($1, $2) ON CONFLICT (ip) DO UPDATE SET note = EXCLUDED.note`,
        normalizeIp(e.ip), String(e.note ?? "").slice(0, 100))
    }
  })
  accessCache = null
}

async function allowedSet(): Promise<Set<string>> {
  if (accessCache && Date.now() - accessCache.at < ACCESS_TTL_MS) return accessCache.ips
  let ips = new Set<string>()
  try {
    ips = new Set((await listAccessIps()).map((r) => normalizeIp(r.ip)).filter(Boolean) as string[])
  } catch (e: any) {
    // 표를 읽지 못하면(DB 장애) 직전 목록을 계속 씀, 처음이면 제한 없음 — DB 장애는 어차피 모든 화면을 멈춤
    if (accessCache) return accessCache.ips
    console.error("[moavi-access-ip] 접속 허용 IP 를 읽지 못함:", e?.message ?? e)
  }
  accessCache = { at: Date.now(), ips }
  return ips
}

/** 이 IP 에서 접속해도 되는지. 목록이 비어 있으면 항상 true. IP 를 알 수 없으면(목록이 있을 때) false */
export async function isAccessAllowed(ip: string | null | undefined): Promise<boolean> {
  const set = await allowedSet()
  if (!set.size) return true
  const n = normalizeIp(ip)
  return !!n && set.has(n)
}

function headerOf(req: any, name: string): string | null {
  const h = req?.headers
  if (!h) return null
  if (typeof h.get === "function") return h.get(name)
  const v = h[name] ?? h[name.toLowerCase()]
  return Array.isArray(v) ? v.join(",") : (v ?? null)
}

/** next-auth authorize(credentials, req) 의 req 또는 Request 에서 클라이언트 IP (앞단 프록시 설정 기준) */
export async function clientIpOf(req: any): Promise<string | null> {
  return resolveClientIp(headerOf(req, "x-forwarded-for"), await getTrustedProxies())
}

/** 로그인 단계 확인 — 허용되지 않으면 감사 기록을 남기고 false */
export async function checkLoginIp(req: any, who: string, provider: string): Promise<boolean> {
  const ip = await clientIpOf(req)
  if (await isAccessAllowed(ip)) return true
  try {
    const { audit } = await import("@/lib/audit")
    await audit({
      action: "login_failed",
      category: "auth",
      userEmail: who || undefined,
      ipAddress: ip ?? undefined,
      status: "failure",
      errorMessage: "IP not allowed",
      details: { reason: "IP not allowed", provider, ip },
    })
  } catch {}
  return false
}

export const IP_DENIED_MESSAGE = "허용되지 않은 IP 에서 접속했습니다 (Access from this IP address is not allowed)"

/** 로그인 뒤 요청마다(jwt 콜백) — 지금 요청의 IP 가 허용되는지. 요청 밖(헤더를 읽을 수 없음)이면 true */
export async function requestIpAllowed(): Promise<boolean> {
  let h: Headers
  try {
    const { headers } = await import("next/headers")
    h = await headers() as unknown as Headers
  } catch {
    return true
  }
  return isAccessAllowed(resolveClientIp(h.get("x-forwarded-for"), await getTrustedProxies()))
}

// ─────────────────────────────── ⑤ 잠금 알림 ───────────────────────────────

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!))
}

/** login_locked 감사 기록이 생기면 부름 (lib/audit). 메일 설정이 없으면 아무것도 안 함 */
export async function notifyLoginLocked(entry: { userEmail?: string | null; ipAddress?: string | null; resourceType?: string | null; resourceId?: string | null; details?: any }): Promise<void> {
  try {
    const { readMailSettings, sendMail } = await import("@/lib/moavi/mail/smtp")
    const mail = await readMailSettings()
    if (!mail.available || !mail.enabled || !mail.smtp || !mail.recipients.length) return
    const isIpLock = entry.resourceType === "login_ip"
    const target = String(entry.resourceId || entry.userEmail || "-")
    const until = entry.details?.lockedUntil ? new Date(entry.details.lockedUntil).toLocaleString("ko-KR", { timeZone: "Asia/Seoul" }) : "-"
    const count = entry.details?.failedAttempts ?? "-"
    const ip = entry.ipAddress || "-"
    const subject = `[MOAVI] 로그인 잠금 — ${isIpLock ? "IP" : "계정"} ${target}`
    const lines = [
      `로그인에 연속 ${count}번 실패해 ${isIpLock ? "IP" : "계정"}을 잠갔습니다.`,
      `대상: ${target}`,
      `접속 IP: ${ip}`,
      `잠금 해제 예정: ${until}`,
      "본인이 아니라면 설정 > 보안 정책 > 잠긴 계정·IP 와 감사 로그를 확인하세요.",
    ]
    await sendMail(mail.smtp, mail.recipients, subject,
      `<div style="font-family:sans-serif;font-size:14px">${lines.map((l) => `<p>${esc(l)}</p>`).join("")}</div>`,
      lines.join("\n"))
  } catch (e: any) {
    console.warn("[moavi-lock-notify] 잠금 알림 메일을 보내지 못함:", e?.message ?? e)
  }
}

// ─────────────────────────────── ⑥ 국가용 기본값 ───────────────────────────────

/** 국가용 보안요구사항 기본값 (설정 > 보안 정책의 '국가용 기준 적용' 버튼과 새 설치) */
export const NATIONAL_POLICY_DEFAULTS = {
  password_min_length: 9,
  password_require_uppercase: true,
  password_require_lowercase: true,
  password_require_numbers: true,
  password_require_special: true,
  session_timeout_minutes: 10,
  session_max_concurrent: 1,
  login_max_failed_attempts: 5,
  login_lockout_duration_minutes: 15,
} as const

/** 새 설치(첫 관리자 생성) 때 한 번 — 보안 정책을 국가용 기본값으로 */
export async function applyNationalDefaults(): Promise<void> {
  const { updateSecurityPolicies } = await import("@/lib/compliance/policies")
  await updateSecurityPolicies({ ...NATIONAL_POLICY_DEFAULTS } as any, "setup", "default")
}
