// MOAVI: 사용자 정보를 바꾸는 관리 작업의 재인증 (TTA-26-03298 3차 결함 6, 보안성)
//  사용자 추가 · 수정(비밀번호 · 역할 · 활성 여부 등) · 삭제, 역할 할당, 2FA 관리, 세션 종료를 저장할 때마다
//  화면 로그인(세션)으로 부른 사람은 본인 비밀번호를 다시 넣어야 함. 2FA 를 켠 계정은 인증 코드(또는 복구 코드)도.
//  흐름: 본인 확인 창 → POST /api/v1/moavi/auth/reauth (비밀번호 · 코드 확인) → 확인표(60초) →
//        그 저장의 요청들이 본문 reauth: { ticket } 로 들고 감 → 각 API 가 requireAdminReauth 로 확인
//  - 확인표를 쓰는 까닭: 저장 한 번에 요청이 여럿(역할 빼기 + 넣기)일 수 있는데 2FA 코드는 한 번만 쓸 수 있음
//  - 확인표는 그 계정에만, 60초 동안만 맞음. 화면은 저장할 때마다 새로 받음(이어 쓰지 않음)
//  - 틀리면 403 E_REAUTH (401 은 화면이 로그인 만료로 읽음), 횟수 제한은 2FA 재인증과 같은 바닥(withTotpThrottle)
//  - API 토큰 호출은 토큰이 요청마다 비밀값이라 묻지 않음. 로컬 비밀번호도 2FA 도 없는 계정(SSO)은 이미 IdP 로 확인된 것으로 봄
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/auth/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { randomBytes } from "node:crypto"

import { NextResponse } from "next/server"

import { prisma } from "@/lib/db/prisma"
import { getPrincipal } from "@/lib/auth/principal"
import { verifyPassword } from "@/lib/auth/password"
import { withTotpThrottle } from "@/lib/auth/totpThrottle"
import { verifyReauthCredentials } from "@/lib/auth/totp-admin"

export const REAUTH_ERROR_CODE = "E_REAUTH"
export const REAUTH_TICKET_TTL_MS = 60_000

type Ticket = { userId: string; expiresAt: number }
const g = globalThis as unknown as { __moaviReauthTickets?: Map<string, Ticket> }
function tickets(): Map<string, Ticket> {
  if (!g.__moaviReauthTickets) g.__moaviReauthTickets = new Map()
  return g.__moaviReauthTickets
}
function sweep(now: number) {
  for (const [k, v] of tickets()) if (v.expiresAt <= now) tickets().delete(k)
}

/** 본문에서 재인증 값을 뺀 나머지 (뒤 처리에 흘러가지 않게) */
export function withoutReauth<T extends Record<string, unknown>>(body: T): Omit<T, "reauth"> {
  if (!body || typeof body !== "object") return body
  const { reauth: _drop, ...rest } = body as T & { reauth?: unknown }
  return rest
}

async function auditFailure(userId: string, operation: string) {
  try {
    const { audit } = await import("@/lib/audit")
    await audit({ action: "reauth_failed", category: "auth", userId, status: "failure", details: { reason: "invalid_reauth", context: "admin_reauth", operation } })
  } catch {}
}

type Caller = { userId: string; password: string | null; totpEnabled: boolean } | null

/** 화면 로그인으로 부른 사람. 토큰 호출 · 로그인 없음 · 계정 없음은 null (묻지 않음, 권한 확인은 각 API 가 함) */
async function sessionCaller(): Promise<Caller> {
  const result = await getPrincipal()
  if (!result.ok) return null
  const principal = result.principal
  if (!principal || principal.kind === "token" || !principal.userId) return null
  const user = await prisma.user.findUnique({ where: { id: principal.userId }, select: { password: true, totpEnabled: true } })
  if (!user) return null
  return { userId: principal.userId, password: user.password, totpEnabled: !!user.totpEnabled }
}

function reauthRequired(totp: boolean) {
  return NextResponse.json({ error: "Re-authentication required", code: REAUTH_ERROR_CODE, totp }, { status: 403 })
}

/**
 * POST /api/v1/moavi/auth/reauth 의 본체: 비밀번호(와 코드)를 확인하고 확인표를 줌.
 * 본문 { password, totpCode? }. 맞으면 { ticket, expiresIn }, 틀리면 403 E_REAUTH.
 */
export async function issueReauthTicket(body: { password?: unknown; totpCode?: unknown } | null, operation: string, now = Date.now()): Promise<NextResponse> {
  const caller = await sessionCaller()
  if (!caller) return NextResponse.json({ error: "Re-authentication is only for signed-in users" }, { status: 400 })
  const input = body && typeof body === "object" ? body : {}

  let ok: boolean
  if (caller.totpEnabled) {
    ok = await verifyReauthCredentials(caller.userId, caller.password, input, operation)
  } else if (caller.password) {
    const hash = caller.password
    const password = typeof input.password === "string" ? input.password : ""
    const outcome = await withTotpThrottle(caller.userId, "reauth", async () => password !== "" && verifyPassword(password, hash))
    ok = outcome === "ok"
    if (outcome === "invalid") await auditFailure(caller.userId, operation)
  } else {
    ok = true
  }
  if (!ok) return reauthRequired(caller.totpEnabled)

  sweep(now)
  const ticket = randomBytes(32).toString("base64url")
  tickets().set(ticket, { userId: caller.userId, expiresAt: now + REAUTH_TICKET_TTL_MS })
  return NextResponse.json({ ticket, expiresIn: Math.round(REAUTH_TICKET_TTL_MS / 1000) })
}

/**
 * GET /api/v1/moavi/auth/reauth 의 본체: 창에서 무엇을 물을지.
 *  none = 다시 물을 비밀값이 없음(로컬 비밀번호 · 2FA 없는 SSO 계정, 창 없이 확인표를 받음), password, totp(비밀번호 + 코드)
 */
export async function reauthMode(): Promise<NextResponse> {
  const caller = await sessionCaller()
  if (!caller) return NextResponse.json({ error: "Re-authentication is only for signed-in users" }, { status: 400 })
  return NextResponse.json({ ask: caller.totpEnabled ? "totp" : caller.password ? "password" : "none" })
}

type ReauthBody = { reauth?: { ticket?: unknown } } | null | undefined

/**
 * 관리 작업 전에 부름. 통과면 null, 아니면 돌려줄 응답(403 E_REAUTH).
 * @param operation 감사 기록 · 오류에 남길 작업 이름 (예: "user_update")
 */
export async function requireAdminReauth(body: ReauthBody, _operation: string, now = Date.now()): Promise<NextResponse | null> {
  const caller = await sessionCaller()
  if (!caller) return null
  if (!caller.password && !caller.totpEnabled) return null // SSO 전용 계정: 다시 물을 비밀값이 없음

  const raw = body && typeof body === "object" && body.reauth && typeof body.reauth === "object" ? body.reauth.ticket : undefined
  if (typeof raw === "string" && raw !== "") {
    const t = tickets().get(raw)
    if (t && t.userId === caller.userId && t.expiresAt > now) return null
  }
  return reauthRequired(caller.totpEnabled)
}
