// MOAVI 국가용 보안요구사항(보안기능 확인서) 1단계 — 인증·세션
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/auth/ 로 복사합니다. 수정은 moavi/overlay 에서.
//
// 근거: 국가용 공통보안요구사항(서버) V3.0 R1 — 「14. 적합 조사 결과」의 개발 항목 (괄호 안은 기능명세 번호)
//  ① 비밀번호 조합(1.3.1·1.3.2): 9자리 이상, 영문 대문자·소문자·숫자·특수문자 모두 — 보안 정책 값과 상관없이 항상 지킴(바닥값)
//     + 아이디와 같은 비밀번호, 같은 문자 3번 이상 연속, 키보드·숫자·알파벳 순서 4자 이상 금지
//  ② 직전 비밀번호 재사용 금지(1.3.1) — 지금 비밀번호와 최근 PASSWORD_HISTORY 개
//  ③ 동시 접속 제한(1.4.1·6.2.1) — '최대 동시 세션'(1 이상)을 넘으면 오래된 세션부터 종료(새 로그인 유지), 읽기 전용 역할은 예외
//     감사 session_duplicate, 끊긴 세션 쿠키를 다시 쓰면 session_reuse_denied(세션당 1번)
//  ④ 접속 허용 IP(2.3.1) — 등록한 단일 IP 에서만 모든 요청(proxy 관문). 등록이 없으면 모두 차단
//     새 설치는 설치 마법사 접속 IP, 업그레이드한 설치는 첫 관리자 로그인 IP 를 자동 등록 (그 전까지는 제한 없음)
//  ⑤ 로그인 잠금 통보(1.2.2) — 상단 알림(종, 확인할 때까지 유지) + 메일, 통보 결과 감사 lock_notification
//  ⑥ 보안 정책 범위(1.2.1·2.1.1·6.1.1·6.2.1) — 범위 밖 저장은 400, DB CHECK 제약, 기존 설치 값은 처음 기동할 때 범위 안으로 이전
//  ⑦ 세션 무활동(6.1.1) — 사용자 입력(화면이 1분마다 알림)만 활동으로 셈. 시간이 지나면 세션 종료 + 감사 session_timeout

import { isIP } from "node:net"

import { prisma } from "@/lib/db/prisma"
import { getSecurityPolicies, type SecurityPolicies } from "@/lib/compliance/policies"
import { verifyPassword } from "@/lib/auth/password"
import { getTrustedProxies, resolveClientIp } from "@/lib/net/clientIp"

// ─────────────────────────────── ① 비밀번호 조합 ───────────────────────────────

/** 국가용 바닥값 — 보안 정책에서 더 낮게 저장해도 이 값은 지킴 */
export const NATIONAL_MIN_LENGTH = 9
export const NATIONAL_MIN_CLASSES = 4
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
      case "classes": return p.min >= 4
        ? (en ? "upper case, lower case, digits and special characters all included" : "영문 대문자·소문자·숫자·특수문자 모두 포함")
        : (en ? `at least ${p.min} of upper case, lower case, digits and special characters` : `영문 대문자·소문자·숫자·특수문자 중 ${p.min}종류 이상`)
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

/** 표 만들기 — proxy 와 API 경로가 모듈을 따로 가져 같은 표를 동시에 만들 수 있음.
 *  그때 나는 중복 오류(23505 pg_type, 42P07)는 다른 쪽이 먼저 만든 것이므로 한 번 더 확인하고 넘어감 */
async function ddl(sql: string): Promise<void> {
  try {
    await prisma.$executeRawUnsafe(sql)
  } catch (e: any) {
    const msg = String(e?.message ?? e)
    if (!/23505|42P07|already exists|duplicate key/.test(msg)) throw e
    await prisma.$executeRawUnsafe(sql)
  }
}

let historyReady: Promise<void> | null = null
function ensureHistoryTable(): Promise<void> {
  if (!historyReady) {
    historyReady = (async () => {
      await ddl(`CREATE TABLE IF NOT EXISTS moavi_password_history (
        user_id text NOT NULL,
        hash text NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now()
      )`)
      await ddl(`CREATE INDEX IF NOT EXISTS moavi_password_history_user ON moavi_password_history (user_id, created_at DESC)`)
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


// ─────────────────────────────── 공통: 감사 기록 ───────────────────────────────

async function auditSafe(entry: Record<string, any>): Promise<void> {
  try {
    const { audit } = await import("@/lib/audit")
    await audit(entry as any)
  } catch {}
}

// 세션 하나에 한 번만 남길 감사 기록(재사용 거부·무활동 종료) — 인스턴스가 여럿이어도 한 번
let eventsReady: Promise<void> | null = null
function ensureEventsTable(): Promise<void> {
  if (!eventsReady) {
    eventsReady = ddl(`CREATE TABLE IF NOT EXISTS moavi_session_events (
      sid text NOT NULL,
      kind text NOT NULL,
      at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (sid, kind)
    )`).then(() => undefined).catch((e) => { eventsReady = null; throw e })
  }
  return eventsReady
}

let eventsPruneAt = 0
/** 이 세션의 이 사건이 처음이면 true (기록함) */
export async function onceForSession(sid: string, kind: string): Promise<boolean> {
  await ensureEventsTable()
  const n = await prisma.$executeRawUnsafe(
    `INSERT INTO moavi_session_events (sid, kind) VALUES ($1, $2) ON CONFLICT DO NOTHING`, sid, kind)
  if (Date.now() - eventsPruneAt > 3_600_000) {
    eventsPruneAt = Date.now()
    await prisma.$executeRawUnsafe(`DELETE FROM moavi_session_events WHERE at < now() - interval '30 days'`).catch(() => {})
  }
  return Number(n) > 0
}

const sidLabel = (sid: string) => String(sid || "").slice(0, 8)

// ─────────────────────────────── ③ 동시 접속 제한 ───────────────────────────────

/** 읽기 전용 역할 — 동시 접속 제한 예외 (6.2.1: 감시 화면을 여러 곳에 띄워 두는 용도) */
export const READ_ONLY_ROLES = new Set(["role_viewer", "role_tenant_viewer"])
const ADMIN_ROLES = new Set(["role_super_admin", "role_provider_admin"])

/** RBAC 역할 + 예전 방식의 user.role (role_<이름>) */
async function roleIdsOf(userId: string): Promise<string[]> {
  const ids = new Set<string>()
  try {
    const rows = await (prisma as any).rbacUserRole.findMany({ where: { userId }, select: { roleId: true } })
    for (const r of rows) ids.add(String(r.roleId))
  } catch {}
  try {
    const u = await prisma.user.findUnique({ where: { id: userId }, select: { role: true } })
    if (u?.role) ids.add(`role_${u.role}`)
  } catch {}
  return [...ids]
}

/** 로그인 직후(새 세션 sid) — 최대 동시 세션을 넘는 이전 세션 종료(감사 session_duplicate). 종료한 수
 *  + 접속 허용 IP 가 아직 시작 전(업그레이드한 설치)이면 관리자 로그인의 IP 를 등록 */
export async function enforceConcurrentSessions(userId: string, newSid: string, tenantId = "default"): Promise<number> {
  const roles = await roleIdsOf(userId)
  if (roles.some((r) => ADMIN_ROLES.has(r))) {
    await bootstrapAccessIpFromRequest(userId).catch(() => {})
  }
  let max = 0
  try { max = Number((await getSecurityPolicies(tenantId)).session_max_concurrent) || 0 } catch { max = 0 }
  if (!(max > 0)) return 0
  if (roles.length > 0 && roles.every((r) => READ_ONLY_ROLES.has(r))) return 0
  const { aliveWhere } = await import("@/lib/auth/sessions")
  const others = await prisma.session.findMany({
    where: { userId, ...aliveWhere(), id: { not: newSid } },
    select: { id: true, ipAddress: true },
    orderBy: { createdAt: "desc" },
  })
  const victims = others.slice(Math.max(0, max - 1))
  if (!victims.length) return 0
  await prisma.session.updateMany({ where: { id: { in: victims.map((v) => v.id) }, revokedAt: null }, data: { revokedAt: new Date() } })
  for (const v of victims) await onceForSession(v.id, "duplicate").catch(() => false)
  await auditSafe({
    action: "session_duplicate",
    category: "auth",
    userId,
    resourceType: "user",
    resourceId: userId,
    status: "warning",
    details: { reason: "concurrent_session_limit", limit: max, revoked: victims.length, previousIps: victims.map((v) => v.ipAddress).filter(Boolean) },
  })
  return victims.length
}

/** 끊긴(revoked) 세션의 쿠키를 다시 쓰면 — 세션당 한 번 감사 session_reuse_denied (1.4.1) */
export async function auditSessionReuse(sid: string | null | undefined, userId: string | null | undefined): Promise<void> {
  if (!sid) return
  try {
    if (!(await onceForSession(sid, "reuse"))) return
    const ip = await requestClientIp()
    await auditSafe({
      action: "session_reuse_denied",
      category: "auth",
      userId: userId || undefined,
      ipAddress: ip ?? undefined,
      resourceType: "session",
      resourceId: sidLabel(sid),
      status: "failure",
      errorMessage: "Session not valid: revoked",
      details: { session: sidLabel(sid), ip },
    })
  } catch {}
}

// ─────────────────────────────── ⑦ 세션 무활동 ───────────────────────────────
// 열린 화면은 1분마다 세션을 확인하고 자동 새로 고침도 하므로 요청 시각으로는 '사용 중'을 알 수 없음
// → 화면(MoaviIdleLogout)이 마우스·키보드 입력이 있을 때만 1분에 한 번 POST /api/v1/moavi/session-policy 로 알림
//   서버는 그 시각(없으면 로그인 시각, 이 기능이 들어간 뒤 처음 기동한 시각 중 늦은 쪽)부터 시간 제한을 셈

let activityReady: Promise<void> | null = null
function ensureActivityTable(): Promise<void> {
  if (!activityReady) {
    activityReady = ddl(`CREATE TABLE IF NOT EXISTS moavi_session_activity (
      sid text PRIMARY KEY,
      at timestamptz NOT NULL DEFAULT now()
    )`).then(() => undefined).catch((e) => { activityReady = null; throw e })
  }
  return activityReady
}

const BOOT_AT = Date.now()
const activityCache = new Map<string, { at: number; read: number }>()
const ACTIVITY_READ_TTL_MS = 5_000

/** 사용자 입력이 있었음 — 세션의 마지막 활동 시각 */
export async function recordSessionActivity(sid: string): Promise<void> {
  await ensureActivityTable()
  await prisma.$executeRawUnsafe(
    `INSERT INTO moavi_session_activity (sid, at) VALUES ($1, now()) ON CONFLICT (sid) DO UPDATE SET at = now()`, sid)
  activityCache.set(sid, { at: Date.now(), read: Date.now() })
  if (activityCache.size > 5000) activityCache.clear()
}

async function lastActivity(sid: string): Promise<number | null> {
  const hit = activityCache.get(sid)
  if (hit && Date.now() - hit.read < ACTIVITY_READ_TTL_MS) return hit.at
  await ensureActivityTable()
  const rows: any[] = await prisma.$queryRawUnsafe(`SELECT at FROM moavi_session_activity WHERE sid = $1`, sid)
  const at = rows[0]?.at ? new Date(rows[0].at).getTime() : null
  if (at !== null) activityCache.set(sid, { at, read: Date.now() })
  return at
}

/** 보안 정책의 세션 시간 제한이 지났는지 (사용자 입력 기준). 지났으면 세션당 한 번 감사 session_timeout */
export async function sessionIdleExpired(
  sid: string | null | undefined,
  session: { createdAt: Date; userId?: string } | null | undefined,
  tenantId?: string | null,
): Promise<boolean> {
  if (!sid || !session) return false
  const { sessionTimeoutMinutes } = await import("@/lib/moavi/auth/session")
  const minutes = await sessionTimeoutMinutes(tenantId || "default")
  if (!(minutes > 0)) return false
  const since = (await lastActivity(sid)) ?? Math.max(new Date(session.createdAt).getTime(), BOOT_AT)
  const idleMs = Date.now() - since
  if (idleMs <= minutes * 60_000) return false
  if (await onceForSession(sid, "timeout").catch(() => false)) {
    await auditSafe({
      action: "session_timeout",
      category: "auth",
      userId: session.userId || undefined,
      resourceType: "session",
      resourceId: sidLabel(sid),
      status: "warning",
      details: { session: sidLabel(sid), timeoutMinutes: minutes, idleMinutes: Math.floor(idleMs / 60_000) },
    })
  }
  return true
}

// ─────────────────────────────── ④ 접속 허용 IP ───────────────────────────────

export const ACCESS_IP_MAX = 20

let accessReady: Promise<void> | null = null
function ensureAccessTable(): Promise<void> {
  if (!accessReady) {
    accessReady = (async () => {
      await ddl(`CREATE TABLE IF NOT EXISTS moavi_access_ips (
        ip text PRIMARY KEY,
        note text NOT NULL DEFAULT '',
        created_at timestamptz NOT NULL DEFAULT now()
      )`)
      // 행이 있으면 '시행 중' — 없으면 아직 시작 전(업그레이드한 설치): 첫 관리자 로그인 IP 를 등록하면서 시작
      await ddl(`CREATE TABLE IF NOT EXISTS moavi_access_ip_state (
        id int PRIMARY KEY CHECK (id = 1),
        started_at timestamptz NOT NULL DEFAULT now(),
        started_by text NOT NULL DEFAULT ''
      )`)
    })().catch((e) => { accessReady = null; throw e })
  }
  return accessReady
}

export type AccessIp = { ip: string; note: string }

const ACCESS_TTL_MS = 10_000
let accessCache: { at: number; enforce: boolean; ips: Set<string> } | null = null

export function invalidateAccessCache(): void {
  accessCache = null
}

export async function listAccessIps(): Promise<AccessIp[]> {
  await ensureAccessTable()
  return prisma.$queryRawUnsafe(`SELECT ip, note FROM moavi_access_ips ORDER BY created_at, ip`)
}

/** 시행 중인지 (첫 등록이 끝났는지) */
export async function accessIpEnforced(): Promise<boolean> {
  await ensureAccessTable()
  const rows: any[] = await prisma.$queryRawUnsafe(`SELECT 1 FROM moavi_access_ip_state WHERE id = 1`)
  return rows.length > 0
}

/** IPv4 매핑 IPv6(::ffff:10.0.0.1)는 IPv4 로 맞춤 */
export function normalizeIp(ip: string | null | undefined): string | null {
  const s = String(ip ?? "").trim().replace(/^\[|\]$/g, "").replace(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i, "$1")
  return isIP(s) ? s.toLowerCase() : null
}

export function isLoopback(ip: string | null | undefined): boolean {
  const n = normalizeIp(ip)
  return !!n && (n === "::1" || n.startsWith("127."))
}

/** 저장할 목록 확인 — 단일 IP 만, 최대 ACCESS_IP_MAX 개. 0.0.0.0·:: 같은 '모두' 주소 안 됨. 문제가 있으면 문구 */
export function validateAccessIps(list: AccessIp[], en = false): string | null {
  if (list.length > ACCESS_IP_MAX) return en ? `At most ${ACCESS_IP_MAX} addresses` : `최대 ${ACCESS_IP_MAX}개까지 등록할 수 있습니다`
  for (const e of list) {
    const n = normalizeIp(e.ip)
    if (!n || n === "0.0.0.0" || n === "::" || n === "255.255.255.255") {
      return en
        ? `${e.ip}: enter a single IP address (no range, mask, wildcard or 'any')`
        : `${e.ip}: IP 주소 하나만 넣어 주세요 (범위·대역·와일드카드·0.0.0.0 은 안 됨)`
    }
  }
  return null
}

/** 관리자가 목록을 저장 — 저장하면 시행 중 */
export async function saveAccessIps(list: AccessIp[], by = ""): Promise<void> {
  await ensureAccessTable()
  await prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe(`DELETE FROM moavi_access_ips`)
    for (const e of list) {
      await tx.$executeRawUnsafe(`INSERT INTO moavi_access_ips (ip, note) VALUES ($1, $2) ON CONFLICT (ip) DO UPDATE SET note = EXCLUDED.note`,
        normalizeIp(e.ip), String(e.note ?? "").slice(0, 100))
    }
    await tx.$executeRawUnsafe(`INSERT INTO moavi_access_ip_state (id, started_by) VALUES (1, $1) ON CONFLICT (id) DO NOTHING`, by)
  })
  accessCache = null
}

/** 아직 시작 전이면 이 IP 를 등록하고 시행 시작. 등록했으면 true */
export async function bootstrapAccessIp(ip: string | null | undefined, reason: "setup" | "first_admin_login", who = ""): Promise<boolean> {
  const n = normalizeIp(ip)
  if (!n || isLoopback(n)) return false
  await ensureAccessTable()
  const started = await prisma.$transaction(async (tx) => {
    const k = await tx.$executeRawUnsafe(`INSERT INTO moavi_access_ip_state (id, started_by) VALUES (1, $1) ON CONFLICT (id) DO NOTHING`, `${reason}:${who}`)
    if (Number(k) === 0) return false
    await tx.$executeRawUnsafe(`INSERT INTO moavi_access_ips (ip, note) VALUES ($1, $2) ON CONFLICT (ip) DO NOTHING`, n,
      reason === "setup" ? "설치할 때 자동 등록" : "첫 관리자 로그인 때 자동 등록")
    return true
  })
  accessCache = null
  if (started) {
    await auditSafe({
      action: "access_ip_registered",
      category: "security",
      userEmail: who || undefined,
      ipAddress: n,
      resourceType: "moavi_access_ips",
      resourceId: n,
      resourceName: n,
      status: "success",
      details: { reason, ip: n },
    })
  }
  return started
}

async function bootstrapAccessIpFromRequest(userId: string): Promise<void> {
  if (await accessIpEnforced()) return
  const ip = await requestClientIp()
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { email: true } })
  await bootstrapAccessIp(ip, "first_admin_login", u?.email || userId)
}

async function gateState(): Promise<{ enforce: boolean; ips: Set<string> }> {
  if (accessCache && Date.now() - accessCache.at < ACCESS_TTL_MS) return accessCache
  try {
    const enforce = await accessIpEnforced()
    const ips = new Set((await listAccessIps()).map((r) => normalizeIp(r.ip)).filter(Boolean) as string[])
    accessCache = { at: Date.now(), enforce, ips }
  } catch (e: any) {
    // 표를 읽지 못하면(DB 장애) 직전 상태를 계속 씀, 처음이면 제한 없음 — DB 장애는 어차피 모든 화면을 멈춤
    if (accessCache) return accessCache
    console.error("[moavi-access-ip] 접속 허용 IP 를 읽지 못함:", e?.message ?? e)
    return { enforce: false, ips: new Set() }
  }
  return accessCache
}

/** 이 IP 에서 접속해도 되는지. 시행 전이면 true, 시행 중이면 목록에 있어야 함(목록이 비면 모두 차단). 이 서버 안(loopback)은 항상 true */
export async function isAccessAllowed(ip: string | null | undefined): Promise<boolean> {
  if (isLoopback(ip)) return true
  const st = await gateState()
  if (!st.enforce) return true
  const n = normalizeIp(ip)
  return !!n && st.ips.has(n)
}

function headerOf(req: any, name: string): string | null {
  // Headers 를 바로 받은 경우(signIn 콜백의 next/headers)와 req.headers 를 가진 요청 둘 다
  const h = typeof req?.get === "function" ? req : req?.headers
  if (!h) return null
  if (typeof h.get === "function") return h.get(name)
  const v = h[name] ?? h[name.toLowerCase()]
  return Array.isArray(v) ? v.join(",") : (v ?? null)
}

/**
 * 클라이언트 IP — 앞단 프록시(신뢰 프록시 수) 가 있고 X-Forwarded-For 가 있으면 그 기준,
 * 아니면 start.js 가 넣는 x-moavi-peer(소켓 상대 주소, 클라이언트가 보낸 값은 지우고 덮어씀).
 * 프록시 없이 바로 열어 둔 설치(--no-https)는 신뢰 프록시 수를 0 으로 둘 것 (X-Forwarded-For 를 믿지 않게)
 */
export async function clientIpOfHeaders(get: (name: string) => string | null): Promise<string | null> {
  const trusted = await getTrustedProxies()
  const xff = get("x-forwarded-for")
  if (trusted > 0 && xff) return normalizeIp(resolveClientIp(xff, trusted))
  return normalizeIp(get("x-moavi-peer"))
}

/** next-auth authorize(credentials, req) 의 req 또는 Request 에서 클라이언트 IP */
export async function clientIpOf(req: any): Promise<string | null> {
  return clientIpOfHeaders((name) => headerOf(req, name))
}

/** 지금 요청(라우트·jwt 콜백 안)의 클라이언트 IP. 요청 밖이면 null */
export async function requestClientIp(): Promise<string | null> {
  try {
    const { headers } = await import("next/headers")
    const h = await headers() as unknown as Headers
    return clientIpOfHeaders((name) => h.get(name))
  } catch {
    return null
  }
}

/** 로그인 단계 확인 — 허용되지 않으면 감사 기록을 남기고 false */
export async function checkLoginIp(req: any, who: string, provider: string): Promise<boolean> {
  const ip = await clientIpOf(req)
  if (await isAccessAllowed(ip)) return true
  await auditSafe({
    action: "login_failed",
    category: "auth",
    userEmail: who || undefined,
    ipAddress: ip ?? undefined,
    status: "failure",
    errorMessage: "IP not allowed",
    details: { reason: "IP not allowed", provider, ip },
  })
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
  return isAccessAllowed(await clientIpOfHeaders((name) => h.get(name)))
}

// 요청 관문(proxy.ts) — 모든 요청. 제외: 상태 확인·HA·인증서 발급·내부 호출(이 서버 안에서 오는 것)
// /api/v1/moavi/ha/enroll: 이중화 대기 서버 등록 — 관리용 단말기가 아닌 대기 서버가 부름. 라우트가 일회용 코드와 등록한 대기 서버 IP 를 확인
const GATE_EXEMPT = [/^\/api\/v1\/moavi\/ha\/enroll$/, /^\/api\/health(\/|$)/, /^\/api\/v1\/ha\//, /^\/\.well-known\/acme-challenge\//, /^\/api\/acme\/challenge\//, /^\/api\/internal\//]
const deniedAuditAt = new Map<string, number>()
const DENIED_AUDIT_EVERY_MS = 10 * 60_000

/** 막아야 하면 403 응답, 아니면 null. proxy.ts 가 맨 앞에서 부름 */
export async function accessGate(request: { headers: Headers; nextUrl: { pathname: string } }): Promise<Response | null> {
  const pathname = request.nextUrl.pathname
  if (GATE_EXEMPT.some((re) => re.test(pathname))) return null
  void ensureNationalPolicy()
  const ip = await clientIpOfHeaders((name) => request.headers.get(name))
  if (await isAccessAllowed(ip)) return null

  const key = ip || "unknown"
  const last = deniedAuditAt.get(key) || 0
  if (Date.now() - last > DENIED_AUDIT_EVERY_MS) {
    deniedAuditAt.set(key, Date.now())
    if (deniedAuditAt.size > 2000) deniedAuditAt.clear()
    void auditSafe({
      action: "access_denied",
      category: "security",
      ipAddress: ip ?? undefined,
      resourceType: "moavi_access_ips",
      resourceId: ip ?? "unknown",
      status: "failure",
      errorMessage: "IP not allowed",
      details: { reason: "IP not allowed", ip, path: pathname.slice(0, 200), note: "같은 IP 는 10분에 한 번만 기록" },
    })
  }
  const en = /(^|;\s*)NEXT_LOCALE=en/.test(request.headers.get("cookie") || "")
  if (pathname.startsWith("/api/")) {
    return new Response(JSON.stringify({ error: en ? "Access from this IP address is not allowed" : "허용되지 않은 IP 에서 접속했습니다", code: "E_IP_NOT_ALLOWED" }),
      { status: 403, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } })
  }
  const title = en ? "Access denied" : "접속이 허용되지 않았습니다"
  const body = en
    ? `This address (${esc(ip || "unknown")}) is not on the list of administrator terminals allowed to reach MOAVI. Ask an administrator to register it.`
    : `이 주소(${esc(ip || "알 수 없음")})는 MOAVI 에 접속할 수 있는 관리용 단말기 목록에 없습니다. 관리자에게 등록을 요청하세요.`
  return new Response(`<!doctype html><html lang="${en ? "en" : "ko"}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>MOAVI — ${title}</title></head>`
    + `<body style="font-family:sans-serif;max-width:560px;margin:15vh auto;padding:0 16px;color:#333"><h2>${title}</h2><p>${body}</p></body></html>`,
    { status: 403, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } })
}

// ─────────────────────────────── ⑤ 잠금 통보 ───────────────────────────────

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!))
}

/** login_locked 감사 기록이 생기면 부름 (lib/audit). 상단 알림(종)은 감사 기록에서 바로 보여 주고, 메일은 설정이 있으면 보냄.
 *  어떻게 통보했는지 감사 lock_notification */
export async function notifyLoginLocked(entry: { userEmail?: string | null; ipAddress?: string | null; resourceType?: string | null; resourceId?: string | null; resourceName?: string | null; details?: any }): Promise<void> {
  const kind = entry.resourceType === "login_ip" ? "ip" : entry.resourceType === "login_totp" ? "totp" : "account"
  const target = String(entry.resourceName ?? entry.userEmail ?? entry.resourceId ?? "-")
  let mailResult: "sent" | "failed" | "not_configured" = "not_configured"
  let mailError: string | undefined
  try {
    const { readMailSettings, sendMail } = await import("@/lib/moavi/mail/smtp")
    const mail = await readMailSettings()
    if (mail.available && mail.enabled && mail.smtp && mail.recipients.length) {
      const what = kind === "ip" ? "IP" : kind === "totp" ? "계정(2단계 인증)" : "계정"
      const until = entry.details?.lockedUntil ? new Date(entry.details.lockedUntil).toLocaleString("ko-KR", { timeZone: "Asia/Seoul" }) : "-"
      const count = entry.details?.failedAttempts ?? "-"
      const ip = entry.ipAddress || "-"
      const subject = `[MOAVI] 로그인 잠금 — ${what} ${target}`
      const lines = [
        `로그인에 연속 ${count}번 실패해 ${what}을 잠갔습니다.`,
        `대상: ${target}`,
        `접속 IP: ${ip}`,
        `잠금 해제 예정: ${until}`,
        "본인이 아니라면 설정 > 접속 · 인증서 > 잠긴 계정·IP 와 감사 로그를 확인하세요.",
      ]
      await sendMail(mail.smtp, mail.recipients, subject,
        `<div style="font-family:sans-serif;font-size:14px">${lines.map((l) => `<p>${esc(l)}</p>`).join("")}</div>`,
        lines.join("\n"))
      mailResult = "sent"
    }
  } catch (e: any) {
    mailResult = "failed"
    mailError = String(e?.message ?? e).slice(0, 200)
    console.warn("[moavi-lock-notify] 잠금 알림 메일을 보내지 못함:", mailError)
  }
  await auditSafe({
    action: "lock_notification",
    category: "security",
    userEmail: entry.userEmail || undefined,
    ipAddress: entry.ipAddress || undefined,
    resourceType: entry.resourceType || "login_account",
    resourceId: entry.resourceId || undefined,
    resourceName: target,
    status: mailResult === "failed" ? "warning" : "success",
    errorMessage: mailError,
    details: { kind, target, bell: "raised", mail: mailResult },
  })
}

const SEC_ALERT_DAYS = 7

/** 상단 알림(종)에 보일 로그인 잠금 — 최근 7일의 login_locked 감사 기록 (확인하면 종에서 빠짐, hardware/alerts 가 확인 기록 관리) */
export async function securityLockAlerts(en = false): Promise<any[]> {
  const since = new Date(Date.now() - SEC_ALERT_DAYS * 86_400_000)
  const rows = await prisma.auditLog.findMany({
    where: { action: "login_locked", timestamp: { gte: since } },
    orderBy: { timestamp: "desc" },
    take: 50,
    select: { id: true, timestamp: true, userEmail: true, ipAddress: true, resourceType: true, resourceId: true, resourceName: true, details: true },
  })
  return rows.map((r) => {
    const d: any = r.details || {}
    const kind = r.resourceType === "login_ip" ? "ip" : r.resourceType === "login_totp" ? "totp" : "account"
    const target = String(r.resourceName || r.userEmail || r.resourceId || "-")
    const until = d.lockedUntil ? new Date(d.lockedUntil).toLocaleString(en ? "en-US" : "ko-KR", { timeZone: "Asia/Seoul", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "-"
    const what = en ? (kind === "ip" ? "IP" : kind === "totp" ? "account (2FA)" : "account") : (kind === "ip" ? "IP" : kind === "totp" ? "계정(2단계 인증)" : "계정")
    const message = en
      ? `[Security] Sign-in locked — ${what} ${target} — ${d.failedAttempts ?? "?"} failures in a row from ${r.ipAddress || "unknown IP"}, unlocks ${until}`
      : `[보안] 로그인 잠금 — ${what} ${target} — ${r.ipAddress || "알 수 없는 IP"} 에서 연속 ${d.failedAttempts ?? "?"}번 실패, 해제 ${until}`
    return {
      bmcId: "sec",
      metric: r.id,
      severity: "crit",
      message,
      source: en ? "Security" : "보안",
      sourceType: "security",
      entityType: "security",
      entityId: target,
      time: new Date(r.timestamp).toISOString(),
    }
  })
}

// ─────────────────────────────── ⑥ 보안 정책 범위·기존 값 이전 ───────────────────────────────

/** 저장할 수 있는 범위 [최소, 최대] — 국가용 공통보안요구사항 */
export const NATIONAL_RANGES: Record<string, [number, number]> = {
  password_min_length: [9, 64],
  session_timeout_minutes: [1, 10],
  session_max_concurrent: [1, 10],
  login_max_failed_attempts: [1, 5],
  login_lockout_duration_minutes: [5, 1440],
}

/** 끌 수 없는 항목 (비밀번호 문자 종류) */
export const NATIONAL_ALWAYS_ON = ["password_require_uppercase", "password_require_lowercase", "password_require_numbers", "password_require_special"]

const RANGE_LABEL: Record<string, [string, string]> = {
  password_min_length: ["비밀번호 최소 길이", "Minimum password length"],
  session_timeout_minutes: ["세션 시간 제한(분)", "Session timeout (minutes)"],
  session_max_concurrent: ["최대 동시 세션", "Max concurrent sessions"],
  login_max_failed_attempts: ["로그인 실패 허용 횟수", "Failed sign-in attempts"],
  login_lockout_duration_minutes: ["잠금 시간(분)", "Lockout duration (minutes)"],
  password_require_uppercase: ["영문 대문자 필수", "Require upper case"],
  password_require_lowercase: ["영문 소문자 필수", "Require lower case"],
  password_require_numbers: ["숫자 필수", "Require digits"],
  password_require_special: ["특수문자 필수", "Require special characters"],
}

/** 보안 정책 저장 값 확인 — 범위 밖이면 문구 (보안 정책 API 가 400 으로 돌려줌) */
export function nationalPolicyError(body: Record<string, unknown> | null | undefined, en = false): string | null {
  if (!body || typeof body !== "object") return null
  const errs: string[] = []
  for (const [k, [min, max]] of Object.entries(NATIONAL_RANGES)) {
    if (!(k in body)) continue
    const v = body[k]
    const label = RANGE_LABEL[k][en ? 1 : 0]
    if (typeof v !== "number" || !Number.isInteger(v) || v < min || v > max) {
      errs.push(en ? `${label}: ${min}–${max}` : `${label}: ${min}~${max}`)
    }
  }
  for (const k of NATIONAL_ALWAYS_ON) {
    if (k in body && body[k] !== true) errs.push(en ? `${RANGE_LABEL[k][1]}: cannot be turned off` : `${RANGE_LABEL[k][0]}: 끌 수 없음`)
  }
  if (!errs.length) return null
  return (en ? "Outside the allowed range (national security requirements) — " : "허용 범위를 벗어났습니다 (국가용 보안요구사항) — ") + errs.join(", ")
}

/** 범위 밖 값 → 이전할 값 (0·범위 밖은 국가용 기본값, 범위 안은 그대로) */
export function clampNationalPolicy(p: Record<string, any>): Record<string, any> {
  const out: Record<string, any> = {}
  for (const [k, [min, max]] of Object.entries(NATIONAL_RANGES)) {
    const v = Number(p[k])
    if (Number.isInteger(v) && v >= min && v <= max) continue
    const def = (NATIONAL_POLICY_DEFAULTS as any)[k]
    out[k] = Number.isInteger(v) && v > max ? max : def
  }
  for (const k of NATIONAL_ALWAYS_ON) if (p[k] !== true) out[k] = true
  return out
}

let nationalPolicyReady: Promise<void> | null = null
/** 처음 한 번 — 기존 설치의 보안 정책을 범위 안으로(감사 security_policy_migrated) + DB CHECK 제약 */
export function ensureNationalPolicy(): Promise<void> {
  if (!nationalPolicyReady) {
    nationalPolicyReady = migrateNationalPolicy().catch((e) => {
      console.error("[moavi-policy] 보안 정책 이전 실패:", e?.message ?? e)
      nationalPolicyReady = null
    })
  }
  return nationalPolicyReady
}

async function migrateNationalPolicy(): Promise<void> {
  const rows = await prisma.securityPolicy.findMany({ select: { id: true, tenantId: true } })
  for (const r of rows) {
    const current = await getSecurityPolicies(r.tenantId) as unknown as Record<string, any>
    const patch = clampNationalPolicy(current)
    if (!Object.keys(patch).length) continue
    const { updateSecurityPolicies } = await import("@/lib/compliance/policies")
    await updateSecurityPolicies(patch, "system:national-migration", r.tenantId)
    const before: Record<string, any> = {}
    for (const k of Object.keys(patch)) before[k] = current[k]
    await auditSafe({
      action: "security_policy_migrated",
      category: "security",
      userEmail: "system:national-migration",
      resourceType: "security_policies",
      resourceId: r.id,
      resourceName: "Security Policies",
      status: "success",
      details: { reason: "국가용 공통보안요구사항 범위로 이전", before, after: patch },
    })
    console.log("[moavi-policy] 보안 정책을 국가용 범위로 이전:", JSON.stringify({ before, after: patch }))
  }
  const [[pmin, pmax], [tmin, tmax], [cmin, cmax], [amin, amax], [dmin, dmax]] = [
    NATIONAL_RANGES.password_min_length, NATIONAL_RANGES.session_timeout_minutes, NATIONAL_RANGES.session_max_concurrent,
    NATIONAL_RANGES.login_max_failed_attempts, NATIONAL_RANGES.login_lockout_duration_minutes,
  ]
  await prisma.$executeRawUnsafe(`DO $$ BEGIN
    ALTER TABLE security_policies ADD CONSTRAINT moavi_national_policy_range CHECK (
      password_min_length BETWEEN ${pmin} AND ${pmax}
      AND session_timeout_minutes BETWEEN ${tmin} AND ${tmax}
      AND session_max_concurrent BETWEEN ${cmin} AND ${cmax}
      AND login_max_failed_attempts BETWEEN ${amin} AND ${amax}
      AND login_lockout_duration_minutes BETWEEN ${dmin} AND ${dmax}
      AND password_require_uppercase AND password_require_lowercase AND password_require_numbers AND password_require_special
    );
  EXCEPTION WHEN duplicate_object THEN NULL; END $$`)
}

/** 보안 정책 변경 감사용 — 바뀐 항목만 { 항목: { before, after } } */
export function policyChanges(before: Record<string, any>, after: Record<string, any>): Record<string, { before: any; after: any }> {
  const out: Record<string, { before: any; after: any }> = {}
  for (const k of Object.keys(after || {})) {
    if (k === "updated_at" || k === "updated_by") continue
    if (JSON.stringify(before?.[k]) !== JSON.stringify(after[k])) out[k] = { before: before?.[k], after: after[k] }
  }
  return out
}

// ─────────────────────────────── 국가용 기본값 ───────────────────────────────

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

/** 새 설치(첫 관리자 생성) 때 한 번 — 보안 정책을 국가용 기본값으로 + 설치한 PC 의 IP 를 접속 허용 IP 로 */
export async function applyNationalDefaults(): Promise<void> {
  const { updateSecurityPolicies } = await import("@/lib/compliance/policies")
  await updateSecurityPolicies({ ...NATIONAL_POLICY_DEFAULTS } as any, "setup", "default")
  try {
    await bootstrapAccessIp(await requestClientIp(), "setup")
  } catch (e: any) {
    console.warn("[moavi-access-ip] 설치 IP 등록 실패:", e?.message ?? e)
  }
}
