// MOAVI: 감사 로그 CSV 내보내기 기록 — 화면(보안 > 감사 로그)이 내려받기 직전에 부름 (국가용: 감사 기록 내보내기도 감사)
//  CSV 는 화면이 GET /api/v1/audit 를 쪽씩 읽어 만듦 (작업·분류·상태를 화면 말로 바꾸므로). 여기서는 몇 줄을 어떤 조건으로 내보냈는지만 남김
//  감사 권한(admin.audit)이 있어야 하고, 기록을 남기지 못하면 화면은 내려받지 않음

import { NextResponse } from "next/server"

import { audit } from "@/lib/audit"
import { withAudit } from "@/lib/audit/withAudit"
import { checkPermission, PERMISSIONS } from "@/lib/rbac"

export const runtime = "nodejs"

// 조건으로 남길 것 — 화면이 보내는 검색 조건 이름만, 값은 짧게
const FILTER_KEYS = ["search", "category", "status", "startDate", "endDate", "user", "ip", "actionText", "resource", "match", "sort", "order"]

const count = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0)

async function handlePost(req: Request) {
  const denied = await checkPermission(PERMISSIONS.ADMIN_AUDIT)
  if (denied) return denied

  const body = (await req.json().catch(() => null)) as { rows?: unknown; total?: unknown; filters?: Record<string, unknown> } | null
  const filters: Record<string, string> = {}
  for (const k of FILTER_KEYS) {
    const v = body?.filters?.[k]
    if (typeof v === "string" && v) filters[k] = v.slice(0, 200)
  }

  await audit({
    action: "export",
    category: "security",
    resourceType: "audit_log",
    resourceName: "audit log CSV",
    details: { format: "csv", rows: count(body?.rows), matched: count(body?.total), filters },
    status: "success",
  })

  return NextResponse.json({ ok: true })
}

export const POST = withAudit({ category: "security", action: "export", resourceType: "audit_log" }, handlePost)
