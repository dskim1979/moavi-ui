// MOAVI 사이드바 메뉴 숨김 — /api/v1/moavi/menu-visibility
//   GET                  숨긴 메뉴 주소 목록 (로그인한 모든 사용자 — 사이드바가 씀)
//   POST ?action=verify  관리 키 확인 (숨김 설정 창을 열기 전)
//   PUT                  숨긴 메뉴 저장 { key, hidden: ['/infrastructure/topology', …] }
//  숨김 설정 창은 화면에 버튼이 없고 단축키(Ctrl+Alt+Shift+M) + 관리 키로만 열림 (MoaviMenuVisibility.jsx)
//  관리 키는 서버에서만 비교 (화면 코드에 넣지 않음) — 기본값은 아래 DEFAULT_KEY, 바꾸려면 .env 의 MOAVI_MENU_KEY
//  저장·확인은 설정 관리 권한(admin.settings)도 필요. 모든 테넌트에 같이 적용 (기본 테넌트 settings 한 행)
//  메뉴만 숨김 — 주소로 직접 들어가는 것은 막지 않음 (권한은 RBAC 로)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/api/v1/moavi/menu-visibility/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { withAudit } from "@/lib/audit/withAudit"
import crypto from "crypto"

import { NextRequest, NextResponse } from "next/server"

import { getServerSession } from "next-auth"

import { authOptions } from "@/lib/auth/config"
import { checkPermission, PERMISSIONS } from "@/lib/rbac"
import { getSetting, setSetting } from "@/lib/db/settings"
import { audit } from "@/lib/audit"
import { pick, requestIsEnglish } from "@/lib/moavi/i18n"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const SETTING_KEY = "moavi_hidden_menus"
const SETTING_TENANT = "default"
const DEFAULT_KEY = "proxcenter"
const MAX_ITEMS = 200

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

/** 설정 관리 권한 + 관리 키 */
async function guard(req: Request, key: unknown) {
  const denied = await checkPermission(PERMISSIONS.ADMIN_SETTINGS)
  if (denied) return denied
  if (!keyMatches(key)) {
    return NextResponse.json({ error: pick(requestIsEnglish(req))("관리 키가 맞지 않습니다", "The key is incorrect") }, { status: 403 })
  }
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
