// MOAVI MCP 서버 접속 토큰·보안 정책 관리 — /api/v1/moavi/ai/mcp-tokens  (설정 > MCP 연동 > MOAVI MCP 서버)
//   GET            토큰 목록(해시 제외) + 보안 정책 + 내 접속 IP·2단계 인증 여부
//   POST           발급 { name, scopes, expiresDays, allowedIps } → { token(원문, 이번 한 번만), record }
//   PUT ?policy=1  보안 정책 저장 { enabled, allowOps, allowedCidrs, require2fa, notify }
//   DELETE ?id=    폐기 (즉시 효력)
//  권한: provider 테넌트의 설정 관리 권한. 권한·테넌트·로그인 사용자(2단계 인증 여부)·접속 IP 는 여기서,
//  토큰 저장·정책·감사·관리자 알림 메일은 MOAVI 엔진 (moavi/docs/engine-separation.md 5b-2)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/api/v1/moavi/ai/mcp-tokens/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { withAudit } from "@/lib/audit/withAudit"
import { NextRequest, NextResponse } from "next/server"

import { getPrincipal } from "@/lib/auth/principal"
import { prisma } from "@/lib/db/prisma"
import { checkPermission, PERMISSIONS } from "@/lib/rbac"
import { getCurrentTenantId } from "@/lib/tenant"
import { MCP_TOKEN_TENANT } from "@/lib/moavi/mcp/tokens"
import { requestIp } from "@/lib/moavi/mcp/policy"
import { pick, requestIsEnglish } from "@/lib/moavi/i18n"
import { engineRelay } from "@/lib/moavi/engineProxy"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

async function guard(req: Request) {
  const denied = await checkPermission(PERMISSIONS.ADMIN_SETTINGS)
  if (denied) return denied
  if ((await getCurrentTenantId()) !== MCP_TOKEN_TENANT) {
    const t = pick(requestIsEnglish(req))
    return NextResponse.json({ error: t("MOAVI MCP 서버는 기본(provider) 테넌트에서만 관리할 수 있습니다", "The MOAVI MCP server can only be managed in the default (provider) tenant") }, { status: 403 })
  }
  return null
}

async function me() {
  const who = await getPrincipal()
  const u = who.ok ? who.principal : undefined
  if (!u?.userId || u.kind !== "session") return null
  const row = await prisma.user.findUnique({ where: { id: u.userId }, select: { totpEnabled: true } }).catch(() => null)
  return { userId: u.userId, email: u.userEmail, totp: !!row?.totpEnabled }
}

async function relay(req: NextRequest, user?: Awaited<ReturnType<typeof me>>) {
  return engineRelay(req, "/moavi/ai/mcp-tokens", { en: requestIsEnglish(req), ip: requestIp(req), me: user === undefined ? await me() : user })
}

export async function GET(req: NextRequest) {
  const denied = await guard(req)
  if (denied) return denied
  return relay(req)
}

async function handlePost(req: NextRequest) {
  const denied = await guard(req)
  if (denied) return denied
  const u = await me()
  if (!u) return NextResponse.json({ error: "Not authenticated" }, { status: 401 })
  return relay(req, u)
}

async function handlePut(req: NextRequest) {
  const denied = await guard(req)
  if (denied) return denied
  if (!req.nextUrl.searchParams.get("policy")) return NextResponse.json({ error: "Unknown action" }, { status: 400 })
  return relay(req)
}

async function handleDelete(req: NextRequest) {
  const denied = await guard(req)
  if (denied) return denied
  return relay(req)
}

export const POST = withAudit({ category: "api_tokens", resourceType: "moavi_mcp_token" }, handlePost)

export const PUT = withAudit({ category: "api_tokens", resourceType: "moavi_mcp_token" }, handlePut)

export const DELETE = withAudit({ category: "api_tokens", resourceType: "moavi_mcp_token" }, handleDelete)
