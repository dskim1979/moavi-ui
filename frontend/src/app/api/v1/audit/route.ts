// src/app/api/v1/audit/route.ts
import { NextResponse } from "next/server"

import { getAuditLogs, type AuditCategory, type AuditAction, type AuditStatus } from "@/lib/audit"
import { checkPermission, PERMISSIONS } from "@/lib/rbac"
import { getCurrentTenantId } from "@/lib/tenant"
import { textParam } from "@/lib/moavi/audit/query" // MOAVI: 국가용 7.2.2

export const runtime = "nodejs"

// The audit page asks for 25, 50 or 100 rows per page. A larger page is a
// mistake or a probe, and an unbounded one would hand the whole journal to a
// single query; absent or unparseable values fall back to the page default.
const DEFAULT_LIMIT = 100
const MAX_LIMIT = 500

function pageLimit(raw: string | null): number {
  const n = Number.parseInt(raw ?? "", 10)

  if (!Number.isFinite(n) || n < 1) return DEFAULT_LIMIT

  return Math.min(n, MAX_LIMIT)
}

// MOAVI: 화면이 작업 이름(한국어 등)으로 찾은 작업 코드 목록 — "a,b,c". 코드 모양만 받고 개수를 제한
const ACTION_CODE = /^[A-Za-z0-9_.:-]{1,64}$/
function actionCodesParam(raw: string | null): string[] | undefined {
  if (!raw) return undefined
  const codes = Array.from(new Set(raw.split(",").map(s => s.trim()).filter(s => ACTION_CODE.test(s)))).slice(0, 300)
  return codes.length ? codes : undefined
}

// MOAVI: 기간이 날짜로 읽히지 않으면 500 이 아니라 400 (코드 E_AUDIT_DATE)
function badDate(raw: string | null): boolean {
  return !!raw && Number.isNaN(new Date(raw).getTime())
}

function pageOffset(raw: string | null): number {
  const n = Number.parseInt(raw ?? "", 10)

  return Number.isFinite(n) && n > 0 ? n : 0
}

export async function GET(req: Request) {
  try {
    // RBAC: Check admin.audit permission
    const denied = await checkPermission(PERMISSIONS.ADMIN_AUDIT)

    if (denied) return denied

    const { searchParams } = new URL(req.url)
    if (badDate(searchParams.get("startDate")) || badDate(searchParams.get("endDate"))) {
      return NextResponse.json({ error: "Invalid date", code: "E_AUDIT_DATE" }, { status: 400 })
    }
    const tenantId = await getCurrentTenantId()

    const options = {
      tenantId,
      limit: pageLimit(searchParams.get("limit")),
      offset: pageOffset(searchParams.get("offset")),
      category: searchParams.get("category") as AuditCategory | undefined,
      action: searchParams.get("action") as AuditAction | undefined,
      userId: searchParams.get("userId") || undefined,
      resourceType: searchParams.get("resourceType") || undefined,
      resourceId: searchParams.get("resourceId") || undefined,
      status: searchParams.get("status") as AuditStatus | undefined,
      startDate: searchParams.get("startDate") || undefined,
      endDate: searchParams.get("endDate") || undefined,
      search: searchParams.get("search") || undefined,
      // MOAVI: 국가용 7.2.2 — 사용자·IP·작업·대상(부분 일치), 결합 방식, 정렬
      userText: textParam(searchParams.get("user")),
      ipText: textParam(searchParams.get("ip"), 64),
      actionText: textParam(searchParams.get("actionText")),
      resourceText: textParam(searchParams.get("resource")),
      actionCodes: actionCodesParam(searchParams.get("actionCodes")),
      searchActions: actionCodesParam(searchParams.get("searchActions")),
      match: searchParams.get("match") === "any" ? ("any" as const) : undefined,
      sort: textParam(searchParams.get("sort"), 40),
      order: searchParams.get("order") === "asc" ? "asc" : undefined,
    }

    // Nettoyer les undefined
    Object.keys(options).forEach(key => {
      if (options[key as keyof typeof options] === undefined) {
        delete options[key as keyof typeof options]
      }
    })

    const result = await getAuditLogs(options)

    return NextResponse.json(result)
  } catch (error: any) {
    console.error("GET audit error:", error)

return NextResponse.json({ error: error?.message || "Server error" }, { status: 500 })
  }
}
