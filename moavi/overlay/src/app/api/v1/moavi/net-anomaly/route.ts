// MOAVI 네트워크 보안 > 이상 탐지 — 기준·알림 설정과 알림 (서버가 5분마다 판정: lib/moavi/netanomaly/monitor.ts)
//  GET              : { settings, alerts, licensed }  (연결 보기 권한)
//  PUT  settings    : 탐지 기준 · 알림(켜기 · 기간 · 단계 · 메일)  (자동화 관리 권한)
//  POST { action }  : ack(확인 = 엔진에 7일 '정상으로 표시', 엔진에 못 쓰면 502 ENGINE_ACK_FAILED) · delete(목록에서 감추고 24시간 다시 알리지 않음) · check(지금 판정)
//  sFlow 는 테넌트를 모름 — 기존 sFlow 화면처럼 공급자(프로바이더) 테넌트만
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/api/v1/moavi/net-anomaly/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { NextResponse } from 'next/server'
import { withAudit } from '@/lib/audit/withAudit'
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

async function handlePut(req: Request) {
  const gate = await requireProviderTenant()
  if (gate) return gate
  const denied = await checkPermission(PERMISSIONS.AUTOMATION_MANAGE)
  if (denied) return denied
  if (!(await hasServerFeature(Features.SFLOW_MONITORING))) return NextResponse.json({ error: 'Traffic analysis needs an Enterprise license', feature: Features.SFLOW_MONITORING }, { status: 403 })
  const body = await req.json().catch(() => ({}))
  const by = await who()
  const before = await getSettings()
  const settings = await saveSettings(body, by)
  // 감사 — 무엇이 바뀌었는지 (전·후)
  const changed: Record<string, { before: unknown; after: unknown }> = {}
  for (const k of ['thresholds', 'rules', 'alerts'] as const) {
    if (JSON.stringify(before[k]) !== JSON.stringify(settings[k])) changed[k] = { before: before[k], after: settings[k] }
  }
  await auditResource('update', 'settings', 'net_anomaly', 'settings', 'network anomaly detection', { changed: Object.keys(changed), ...changed }).catch(() => {})
  return NextResponse.json({ data: settings })
}

async function handlePost(req: Request) {
  const gate = await requireProviderTenant()
  if (gate) return gate
  const denied = await checkPermission(PERMISSIONS.AUTOMATION_MANAGE)
  if (denied) return denied
  const body = (await req.json().catch(() => ({}))) as { action?: string; ids?: unknown }
  const ids = Array.isArray(body.ids) ? body.ids.map(String).slice(0, 500) : []
  const record = (action: string, details: Record<string, unknown>) =>
    auditResource(action as any, 'firewall', 'net_anomaly', ids.join(',').slice(0, 200) || 'check', 'network anomaly alerts', details).catch(() => {})
  switch (body.action) {
    case 'ack': {
      const { acked, failed } = await ackAlerts(ids, await who())
      await record('update', { what: 'acknowledge (marked normal for 7 days)', alerts: ids, acked, failed })
      // 엔진에 쓰지 못한 알림은 확인으로 바꾸지 않았음: 화면이 알 수 있게 오류로 알림
      if (failed.length) {
        return NextResponse.json({
          error: `엔진에 '정상으로 표시'를 저장하지 못해 알림 ${failed.length}건을 확인 처리하지 않았습니다. 엔진 상태를 확인한 뒤 다시 시도하세요.`,
          code: 'ENGINE_ACK_FAILED', data: { acked, failed },
        }, { status: 502 })
      }
      return NextResponse.json({ data: { acked } })
    }
    case 'delete': await deleteAlerts(ids); await record('delete', { what: 'remove from the alert list', alerts: ids }); return NextResponse.json({ data: { ok: true } })
    case 'check': { const r = await runNetAnomalyCheck(); await record('read', { what: 'check now', result: r }); return NextResponse.json({ data: r }) }
    default: return NextResponse.json({ error: 'unknown action' }, { status: 400 })
  }
}

// MOAVI: 성공한 작업은 위에서 스스로 감사 기록을 남김 — 권한 거절·검사 실패·오류처럼 그 전에 끝난 요청은 withAudit 이 실패로 남김
export const PUT = withAudit({ category: 'firewall', resourceType: 'net_anomaly' }, handlePut)
export const POST = withAudit({ category: 'firewall', resourceType: 'net_anomaly' }, handlePost)
