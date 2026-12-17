// MOAVI 이상 트래픽 "정상으로 표시" — 엔진 /sflow/acks 중계 (팀이 함께 보는 확인 기록, 기간이 지나면 다시 알림)
//  GET ?connection_id=  보기 권한(연결 보기) · PUT { id, connection_id, note?, days? } · DELETE ?id=&connection_id=  자동화 관리 권한
//  sFlow 는 테넌트를 모름 — 기존 /api/v1/orchestrator/sflow 처럼 공급자(프로바이더) 테넌트만
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/api/v1/moavi/sflow-acks/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { NextRequest, NextResponse } from "next/server"
import { withAudit } from '@/lib/audit/withAudit'

import { getServerSession } from "next-auth"

import { authOptions } from "@/lib/auth/config"
import { auditResource } from "@/lib/audit"
import { orchestratorFetch } from "@/lib/orchestrator"
import { checkPermission, PERMISSIONS } from "@/lib/rbac"
import { requireProviderTenant } from "@/lib/tenant"

export const runtime = "nodejs"

const fail = (e: any) => {
  const status = Number(e?.status) || 500
  return NextResponse.json({ error: String(e?.message || "sFlow acks failed") }, { status: status >= 400 && status < 600 ? status : 500 })
}

export async function GET(request: NextRequest) {
  try {
    const gate = await requireProviderTenant()
    if (gate) return gate
    const denied = await checkPermission(PERMISSIONS.CONNECTION_VIEW)
    if (denied) return denied
    const conn = new URL(request.url).searchParams.get("connection_id") || ""
    return NextResponse.json(await orchestratorFetch(`/sflow/acks?${new URLSearchParams({ connection_id: conn })}`))
  } catch (e: any) {
    return fail(e)
  }
}

async function handlePut(request: NextRequest) {
  try {
    const gate = await requireProviderTenant()
    if (gate) return gate
    const denied = await checkPermission(PERMISSIONS.AUTOMATION_MANAGE)
    if (denied) return denied
    const body = await request.json().catch(() => ({}))
    const session = await getServerSession(authOptions)
    const by = String((session?.user as any)?.name || session?.user?.email || "")
    const data = await orchestratorFetch("/sflow/acks", {
      method: "PUT",
      body: { id: String(body?.id || ""), connection_id: String(body?.connection_id || ""), note: String(body?.note || ""), days: Number(body?.days) || 7, by },
    })
    // MOAVI: 이상 트래픽 '정상으로 표시' 도 감사 기록에
    await auditResource("update", "firewall", "net_anomaly", String(body?.id || ""), "network anomaly", { what: "mark as normal", connectionId: String(body?.connection_id || ""), days: Number(body?.days) || 7 }).catch(() => {})
    return NextResponse.json(data)
  } catch (e: any) {
    return fail(e)
  }
}

async function handleDelete(request: NextRequest) {
  try {
    const gate = await requireProviderTenant()
    if (gate) return gate
    const denied = await checkPermission(PERMISSIONS.AUTOMATION_MANAGE)
    if (denied) return denied
    const q = new URL(request.url).searchParams
    const out = await orchestratorFetch(`/sflow/acks?${new URLSearchParams({ id: q.get("id") || "", connection_id: q.get("connection_id") || "" })}`, { method: "DELETE" })
    await auditResource("update", "firewall", "net_anomaly", q.get("id") || "", "network anomaly", { what: "undo mark as normal", connectionId: q.get("connection_id") || "" }).catch(() => {})
    return NextResponse.json(out)
  } catch (e: any) {
    return fail(e)
  }
}

// MOAVI: 성공한 작업은 위에서 스스로 감사 기록을 남김 — 권한 거절·검사 실패·오류처럼 그 전에 끝난 요청은 withAudit 이 실패로 남김
export const PUT = withAudit({ category: 'firewall', resourceType: 'net_anomaly' }, handlePut)
export const DELETE = withAudit({ category: 'firewall', resourceType: 'net_anomaly' }, handleDelete)
