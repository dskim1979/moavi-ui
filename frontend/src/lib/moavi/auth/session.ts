// MOAVI 로그인 세션 — '로그인 상태 유지'와 보안 정책의 세션 시간 제한
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/auth/ 로 복사하고,
// app/api/auth/[...nextauth]/route.ts(쿠키)와 lib/auth/config.ts 의 jwt 콜백(시간 제한)에서 씁니다.
//
// 1) 로그인 상태 유지
//    원래는 체크박스가 화면에만 있고, 로그인 쿠키는 항상 만료일(최대 7일)이 있는 쿠키라 창을 닫아도 로그인이 남았음.
//    체크하지 않으면 로그인 쿠키에서 만료일(Expires·Max-Age)을 빼 '브라우저 세션 쿠키'로 → 브라우저를 닫으면 사라짐.
//    선택은 로그인할 때 moavi-remember 쿠키에 기억 — next-auth 가 세션을 다시 읽을 때마다(1분마다) 쿠키를 새로 쓰므로
//    그때마다 같은 선택을 적용. SSO(OIDC) 로그인은 선택이 없어 '유지 안 함'.
// 2) 세션 시간 제한 (설정 > 보안 정책, 분, 0 = 제한 없음)
//    원래는 저장만 되고 적용되지 않았음. 마지막 요청 후 이 시간이 지나면 세션 만료(창을 닫아 둔 경우 등).
//    열린 화면은 1분마다 세션을 확인해 요청이 이어지므로, 화면을 열어 둔 채 쓰지 않는 경우는 MoaviIdleLogout(화면)이 처리.

import type { NextRequest } from "next/server"

import { getSecurityPolicies } from "@/lib/compliance/policies"
import { resolveCookieSecure, sessionCookieName } from "@/lib/auth/cookies"
import { sessionDurations } from "@/lib/auth/durations"

export const REMEMBER_COOKIE = "moavi-remember"

/** 로그인(아이디·비밀번호, LDAP) 요청이면 '로그인 상태 유지' 선택, 아니면 null. next-auth 가 본문을 읽기 전에 부를 것 */
export async function readRememberChoice(req: NextRequest): Promise<boolean | null> {
  if (req.method !== "POST" || !/\/callback\/(credentials|ldap)\/?$/.test(req.nextUrl.pathname)) return null
  try {
    const body = new URLSearchParams(await req.clone().text())
    return body.get("remember") === "1"
  } catch {
    return null
  }
}

// 지우는 쿠키(Max-Age=0·빈 값)는 그대로 둠
const isDeletion = (c: string) => /;\s*max-age=0(;|$)/i.test(c) || /^[^=]+=(;|$)/.test(c)
const stripExpiry = (c: string) => c.replace(/;\s*max-age=[^;]*/gi, "").replace(/;\s*expires=[^;]*/gi, "")

/** next-auth 응답의 로그인 쿠키에 '로그인 상태 유지' 선택을 적용 */
export function applyRememberChoice(req: NextRequest, res: Response, choice: boolean | null): Response {
  const signingOut = req.method === "POST" && /\/signout\/?$/.test(req.nextUrl.pathname)
  const remember = choice ?? req.cookies.get(REMEMBER_COOKIE)?.value === "1"
  const setCookies: string[] = (res.headers as any).getSetCookie?.() ?? []
  if (choice === null && !signingOut && (remember || setCookies.length === 0)) return res

  const name = sessionCookieName()
  const headers = new Headers(res.headers)
  headers.delete("set-cookie")
  for (const c of setCookies) {
    // 큰 토큰은 name.0, name.1 … 로 나뉘어 저장됨
    const isSessionToken = c.startsWith(`${name}=`) || c.startsWith(`${name}.`)
    headers.append("set-cookie", isSessionToken && !remember && !isDeletion(c) ? stripExpiry(c) : c)
  }

  const secure = resolveCookieSecure(req.headers) ? "; Secure" : ""
  if (choice !== null) {
    headers.append("set-cookie", choice
      ? `${REMEMBER_COOKIE}=1; Path=/; Max-Age=${Math.ceil(sessionDurations().absoluteMs / 1000)}; HttpOnly; SameSite=Lax${secure}`
      : `${REMEMBER_COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax${secure}`)
  }
  if (signingOut) headers.append("set-cookie", `${REMEMBER_COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax${secure}`)

  return new Response(res.body, { status: res.status, statusText: res.statusText, headers })
}

// 보안 정책은 요청마다 읽지 않게 1분 보관 (저장한 값은 1분 안에 적용)
const POLICY_TTL_MS = 60_000
const policyCache = new Map<string, { at: number; minutes: number }>()

/** 보안 정책의 세션 시간 제한(분). 0 = 제한 없음. 읽지 못하면 0(기존 동작) */
export async function sessionTimeoutMinutes(tenantId: string = "default"): Promise<number> {
  const hit = policyCache.get(tenantId)
  if (hit && Date.now() - hit.at < POLICY_TTL_MS) return hit.minutes
  let minutes = 0
  try {
    const n = Number((await getSecurityPolicies(tenantId)).session_timeout_minutes)
    minutes = Number.isFinite(n) && n > 0 ? n : 0
  } catch {
    minutes = 0
  }
  policyCache.set(tenantId, { at: Date.now(), minutes })
  return minutes
}

/** 마지막 요청 후 보안 정책의 세션 시간 제한이 지났는지 */
export async function isPastPolicyTimeout(lastSeenAt: Date | null | undefined, tenantId?: string | null): Promise<boolean> {
  if (!lastSeenAt) return false
  const minutes = await sessionTimeoutMinutes(tenantId || "default")
  return minutes > 0 && Date.now() - new Date(lastSeenAt).getTime() > minutes * 60_000
}
