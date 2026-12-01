// MOAVI 외부 MCP 서버 관리 — /api/v1/moavi/ai/mcp-servers
//   GET                 목록 (토큰 제외)
//   POST                등록
//   POST ?action=test   연결 시험 + 도구 목록 (저장하지 않음, id 를 주면 비워 둔 토큰은 기존 값)
//   PUT ?id=            수정 (토큰을 비워 두면 유지, clearToken: true 면 삭제)
//   DELETE ?id=         삭제
//  권한: provider 테넌트의 설정 관리 권한 — 여기서 판단. 저장·연결 시험·감사는 MOAVI 엔진 (moavi/docs/engine-separation.md 5b-2)
//  오류 문구: 화면 언어(NEXT_LOCALE)가 English 면 영문
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/api/v1/moavi/ai/mcp-servers/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { withAudit } from "@/lib/audit/withAudit"
import { NextRequest, NextResponse } from "next/server"

import { checkPermission, PERMISSIONS } from "@/lib/rbac"
import { getCurrentTenantId } from "@/lib/tenant"
import { MCP_TENANT } from "@/lib/moavi/ai/mcpStore"
import { pick, requestIsEnglish } from "@/lib/moavi/i18n"
import { engineRelay } from "@/lib/moavi/engineProxy"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

async function guard(req: Request) {
  const denied = await checkPermission(PERMISSIONS.ADMIN_SETTINGS)
  if (denied) return denied
  if ((await getCurrentTenantId()) !== MCP_TENANT) {
    const t = pick(requestIsEnglish(req))
    return NextResponse.json({ error: t("MCP 연동은 기본(provider) 테넌트에서만 관리할 수 있습니다", "MCP integrations can only be managed in the default (provider) tenant") }, { status: 403 })
  }
  return null
}

const relay = (req: NextRequest) => engineRelay(req, "/moavi/ai/mcp-servers", { en: requestIsEnglish(req) })

export async function GET(req: NextRequest) {
  const denied = await guard(req)
  if (denied) return denied
  return relay(req)
}

async function handlePost(req: NextRequest) {
  const denied = await guard(req)
  if (denied) return denied
  return relay(req)
}

async function handlePut(req: NextRequest) {
  const denied = await guard(req)
  if (denied) return denied
  return relay(req)
}

async function handleDelete(req: NextRequest) {
  const denied = await guard(req)
  if (denied) return denied
  return relay(req)
}

export const POST = withAudit({ category: "settings", resourceType: "moavi_mcp_server" }, handlePost)

export const PUT = withAudit({ category: "settings", resourceType: "moavi_mcp_server" }, handlePut)

export const DELETE = withAudit({ category: "settings", resourceType: "moavi_mcp_server" }, handleDelete)
