// MOAVI 사이드바 메뉴 숨김 — /api/v1/moavi/menu-visibility
//   GET                  숨긴 메뉴 주소 목록 (로그인한 모든 사용자 — 사이드바가 씀)
//   POST ?action=verify  관리 키 확인 (숨김 설정 창을 열기 전)
//   PUT                  숨긴 메뉴 저장 { key, hidden: ['/infrastructure/topology', …] }
//  숨김 설정 창은 화면에 버튼이 없고 단축키(Ctrl+Alt+Shift+M) + 관리 키로만 열림 (MoaviMenuVisibility.jsx)
//  관리 키는 서버에서만 비교 (화면 코드에 넣지 않음) — 기본값은 아래 DEFAULT_KEY, 바꾸려면 .env 의 MOAVI_MENU_KEY
//  저장·확인은 설정 관리 권한(admin.settings)도 필요. 모든 테넌트에 같이 적용 (기본 테넌트 settings 한 행)
//  → 저장·확인은 기본(provider) 테넌트에서만 (고객 테넌트 관리자가 모든 테넌트의 메뉴를 바꾸지 못하게)
//  관리 키를 계정당 15분에 5번 틀리면 15분 동안 확인하지 않음 (429)
//  메뉴만 숨김 — 주소로 직접 들어가는 것은 막지 않음 (권한은 RBAC 로)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/api/v1/moavi/menu-visibility/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { withAudit } from "@/lib/audit/withAudit"
import crypto from "crypto"

import { NextRequest, NextResponse } from "next/server"

import { getServerSession } from "next-auth"

import { authOptions } from "@/lib/auth/config"
import { checkPermission, PERMISSIONS } from "@/lib/rbac"
import { getSetting, setSetting } from "@/lib/db/settings"
import { DEFAULT_TENANT_ID, getCurrentTenantId } from "@/lib/tenant"
import { audit } from "@/lib/audit"
import { pick, requestIsEnglish } from "@/lib/moavi/i18n"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const SETTING_KEY = "moavi_hidden_menus"
const SETTING_TENANT = "default"
const DEFAULT_KEY = "proxcenter" // 설치에 이미 알려 준 값이라 그대로 둠 (화면·문서에는 쓰지 않음). 바꾸려면 MOAVI_MENU_KEY
const MAX_ITEMS = 200

// 관리 키 시도 제한 — 계정당 (HA 의 두 서버는 따로 셈). 시험은 globalThis.__moaviMenuKeyFailures 를 비움
const KEY_MAX_FAILURES = 5
const KEY_WINDOW_MS = 15 * 60_000
const KEY_LOCK_MS = 15 * 60_000
type KeyFailures = { count: number; first: number; lockedUntil: number }
const G = globalThis as unknown as { __moaviMenuKeyFailures?: Map<string, KeyFailures> }
const keyFailures = (G.__moaviMenuKeyFailures ??= new Map())

function keyLocked(who: string, now = Date.now()): boolean {
  const f = keyFailures.get(who)
  return !!f && f.lockedUntil > now
}
function recordKeyFailure(who: string, now = Date.now()): void {
  let f = keyFailures.get(who)
  if (!f || now - f.first > KEY_WINDOW_MS || (f.lockedUntil && f.lockedUntil <= now)) f = { count: 0, first: now, lockedUntil: 0 }
  f.count += 1
  if (f.count >= KEY_MAX_FAILURES) f.lockedUntil = now + KEY_LOCK_MS
  keyFailures.set(who, f)
  if (keyFailures.size > 5000) keyFailures.clear()
}

const sha = (s: string) => crypto.createHash("sha256").update(s).digest()

/** 관리 키 비교 (대소문자·앞뒤 공백 무시, 시간 차이로 알아내지 못하게 해시 비교) */
function keyMatches(input: unknown): boolean {
  const want = (process.env.MOAVI_MENU_KEY || DEFAULT_KEY).trim().toLowerCase()
  const got = String(input ?? "").trim().toLowerCase()
  return crypto.timingSafeEqual(sha(want), sha(got))
}

async function readHidden(): Promise<string[]> {
  const v = await getSetting<{ hidden?: unknown }>(SETTING_KEY, SETTING_TENANT)
  return Array.isArray(v?.hidden) ? (v!.hidden as unknown[]).filter((h): h is string => typeof h === "string") : []
}

/** 설정 관리 권한 + 기본 테넌트 + 관리 키 (틀린 횟수 제한) */
async function guard(req: Request, key: unknown) {
  const denied = await checkPermission(PERMISSIONS.ADMIN_SETTINGS)
  if (denied) return denied
  const t = pick(requestIsEnglish(req))
  if ((await getCurrentTenantId()) !== DEFAULT_TENANT_ID) {
    return NextResponse.json({ error: t("메뉴 숨김은 기본(provider) 테넌트에서만 바꿀 수 있습니다", "Menu visibility can only be changed in the default (provider) tenant"), code: "PROVIDER_TENANT_ONLY" }, { status: 403 })
  }
  const session = await getServerSession(authOptions)
  const who = String((session?.user as any)?.id || "anonymous")
  if (keyLocked(who)) {
    return NextResponse.json({ error: t("관리 키를 여러 번 틀렸습니다. 15분 뒤에 다시 시도하세요", "Too many wrong keys. Try again in 15 minutes"), code: "KEY_LOCKED" }, { status: 429 })
  }
  if (!keyMatches(key)) {
    recordKeyFailure(who)
    return NextResponse.json({ error: t("관리 키가 맞지 않습니다", "The key is incorrect") }, { status: 403 })
  }
  keyFailures.delete(who)
  return null
}

export async function GET(req: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session?.user) {
    return NextResponse.json({ error: pick(requestIsEnglish(req))("로그인이 필요합니다", "Sign-in required") }, { status: 401 })
  }
  return NextResponse.json({ hidden: await readHidden() })
}

async function handlePost(req: NextRequest) {
  if (req.nextUrl.searchParams.get("action") !== "verify") {
    return NextResponse.json({ error: "Unsupported action" }, { status: 400 })
  }
  const body = await req.json().catch(() => ({}))
  const denied = await guard(req, body?.key)
  if (denied) return denied
  return NextResponse.json({ ok: true, hidden: await readHidden() })
}

async function handlePut(req: NextRequest) {
  const body = await req.json().catch(() => ({}))
  const denied = await guard(req, body?.key)
  if (denied) return denied
  if (!Array.isArray(body?.hidden)) {
    return NextResponse.json({ error: pick(requestIsEnglish(req))("숨길 메뉴 목록이 없습니다", "The list of hidden menus is missing") }, { status: 400 })
  }
  const hidden = Array.from(new Set(
    (body.hidden as unknown[]).filter((h): h is string => typeof h === "string" && h.startsWith("/") && h.length <= 200)
  )).slice(0, MAX_ITEMS)
  await setSetting(SETTING_KEY, SETTING_TENANT, { hidden })
  await audit({ action: "update", category: "settings", resourceType: "moavi_menu_visibility", resourceId: SETTING_KEY, resourceName: "Sidebar menu visibility", details: { hidden } })
  return NextResponse.json({ hidden })
}

export const POST = withAudit({ category: "settings", resourceType: "moavi_menu_visibility" }, handlePost)

export const PUT = withAudit({ category: "settings", resourceType: "moavi_menu_visibility" }, handlePut)
