// MOAVI vGPU 호스트 준비 — /api/v1/moavi/gpu/host  (Proxmox 노드에 SSH 로 접속 — 엔진이 함)
//
//   GET  ?connId&node        준비 상태 점검 (읽기만) — 엔진 GET /moavi/gpu/host
//   POST ?connId&node        자동 설정 시작 (백그라운드, 진행 로그는 GET 으로) — 엔진 POST /moavi/gpu/host
//
//  - 권한: 점검은 노드 조회(node.view), 설정은 연결 관리(connection.manage). 기본(provider) 테넌트만 — 여기서 판단
//  - 노드 SSH 점검·설정·감사는 MOAVI 엔진 (moavi/docs/engine-separation.md 5b-1)
//  - 메시지 언어: 화면 언어(NEXT_LOCALE)가 English 면 영문
//
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/api/v1/moavi/gpu/host/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { withAudit } from "@/lib/audit/withAudit"
import { NextRequest, NextResponse } from "next/server"

import { requireFeature } from "@/lib/auth/requireEnterprise"
import { MOAVI_ENTERPRISE_FEATURE } from "@/lib/moavi/edition"

import { checkPermission, PERMISSIONS } from "@/lib/rbac"
import { getCurrentTenantId } from "@/lib/tenant"
import { pick, requestIsEnglish } from "@/lib/moavi/i18n"
import { engineRelay } from "@/lib/moavi/engineProxy"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const PROVIDER_TENANT = "default"

async function context(req: NextRequest, write: boolean): Promise<{ error: Response } | { connId: string; node: string }> {
  const t = pick(requestIsEnglish(req))
  const unlicensed = await requireFeature(MOAVI_ENTERPRISE_FEATURE)   // Enterprise 전용
  if (unlicensed) return { error: unlicensed }
  const connId = req.nextUrl.searchParams.get("connId") || ""
  const node = req.nextUrl.searchParams.get("node") || ""
  if (!connId || !node || !/^[A-Za-z0-9._-]+$/.test(node)) {
    return { error: NextResponse.json({ error: t("연결과 노드를 지정하세요", "Specify the connection and node") }, { status: 400 }) }
  }
  const denied = await checkPermission(write ? PERMISSIONS.CONNECTION_MANAGE : PERMISSIONS.NODE_VIEW, "connection", connId)
  if (denied) return { error: denied }
  if ((await getCurrentTenantId()) !== PROVIDER_TENANT) {
    return { error: NextResponse.json({ error: t("vGPU 호스트 준비는 기본(provider) 테넌트에서만 할 수 있습니다", "vGPU host preparation is only available in the default (provider) tenant") }, { status: 403 }) }
  }
  return { connId, node }
}

export async function GET(req: NextRequest) {
  const c = await context(req, false)
  if ("error" in c) return c.error
  const canSetup = !(await checkPermission(PERMISSIONS.CONNECTION_MANAGE, "connection", c.connId))
  return engineRelay(req, "/moavi/gpu/host", { en: requestIsEnglish(req), canSetup })
}

async function handlePost(req: NextRequest) {
  const c = await context(req, true)
  if ("error" in c) return c.error
  return engineRelay(req, "/moavi/gpu/host", { en: requestIsEnglish(req) })
}

export const POST = withAudit({ category: "nodes", resourceType: "moavi_gpu_host" }, handlePost)
