// MOAVI 네트워크 보안 > 이상 탐지 — 기준·알림 설정과 알림 (서버가 5분마다 판정: lib/moavi/netanomaly/monitor.ts)
//  GET              : { settings, alerts, licensed }  (연결 보기 권한)
//  PUT  settings    : 탐지 기준 · 알림(켜기 · 기간 · 단계 · 메일)  (자동화 관리 권한)
//  POST { action }  : ack(확인 = 엔진에 7일 '정상으로 표시') · delete(목록에서 지움) · check(지금 판정)
//  sFlow 는 테넌트를 모름 — 기존 sFlow 화면처럼 공급자(프로바이더) 테넌트만
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/api/v1/moavi/net-anomaly/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'

import { authOptions } from '@/lib/auth/config'
import { hasServerFeature } from '@/lib/auth/requireEnterprise'
import { auditResource } from '@/lib/audit'
import { Features } from '@/lib/license/features'
import { checkPermission, PERMISSIONS } from '@/lib/rbac'
import { requireProviderTenant } from '@/lib/tenant'
import { ackAlerts, deleteAlerts, getSettings, listAlerts, runNetAnomalyCheck, saveSettings } from '@/lib/moavi/netanomaly/monitor'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const who = async () => {
  const s = await getServerSession(authOptions).catch(() => null)
  return String((s?.user as any)?.name || s?.user?.email || '') || 'unknown'
}

export async function GET() {
  const gate = await requireProviderTenant()
  if (gate) return gate
  const denied = await checkPermission(PERMISSIONS.CONNECTION_VIEW)
  if (denied) return denied
  const licensed = await hasServerFeature(Features.SFLOW_MONITORING)
  const [settings, alerts] = await Promise.all([getSettings(), listAlerts()])
  return NextResponse.json({ data: { licensed, settings, alerts } })
}

export async function PUT(req: Request) {
  const gate = await requireProviderTenant()
  if (gate) return gate
  const denied = await checkPermission(PERMISSIONS.AUTOMATION_MANAGE)
  if (denied) return denied
  if (!(await hasServerFeature(Features.SFLOW_MONITORING))) return NextResponse.json({ error: 'Traffic analysis needs an Enterprise license', feature: Features.SFLOW_MONITORING }, { status: 403 })
  const body = await req.json().catch(() => ({}))
  const by = await who()
  const settings = await saveSettings(body, by)
  await auditResource('update', 'settings', 'net_anomaly', 'settings', 'network anomaly detection', { thresholds: settings.thresholds, alerts: settings.alerts }).catch(() => {})
  return NextResponse.json({ data: settings })
}

export async function POST(req: Request) {
  const gate = await requireProviderTenant()
  if (gate) return gate
  const denied = await checkPermission(PERMISSIONS.AUTOMATION_MANAGE)
  if (denied) return denied
  const body = (await req.json().catch(() => ({}))) as { action?: string; ids?: unknown }
  const ids = Array.isArray(body.ids) ? body.ids.map(String).slice(0, 500) : []
  switch (body.action) {
    case 'ack': return NextResponse.json({ data: { acked: await ackAlerts(ids, await who()) } })
    case 'delete': await deleteAlerts(ids); return NextResponse.json({ data: { ok: true } })
    case 'check': return NextResponse.json({ data: await runNetAnomalyCheck() })
    default: return NextResponse.json({ error: 'unknown action' }, { status: 400 })
  }
}
