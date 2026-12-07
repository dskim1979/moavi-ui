// MOAVI 다른 하이퍼바이저 통합 — 등록된 VMware · XCP-ng · Hyper-V · Nutanix 연결 전부의 현황 (트리 · 대시보드 · 알림)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/api/v1/moavi/hv/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { NextResponse } from 'next/server'

import { getSessionPrisma } from '@/lib/tenant'
import { checkPermission, PERMISSIONS } from '@/lib/rbac'
import { mapLimited } from '@/lib/moavi/bmc/status'
import { HV_CONN_SELECT, HV_KINDS, hvMonitorOf, providerOf } from '@/lib/moavi/hv'
import { getHvAlarmAcks, validHvAck } from '@/lib/moavi/hv/alarmAcks'
import { getCurrentTenantId } from '@/lib/tenant'

export const runtime = 'nodejs'

export async function GET(req: Request) {
  const denied = await checkPermission(PERMISSIONS.CONNECTION_VIEW)
  if (denied) return denied
  const prisma = await getSessionPrisma()
  const type = new URL(req.url).searchParams.get('type')
  const kinds = type && (HV_KINDS as string[]).includes(type) ? [type] : HV_KINDS
  const conns = await prisma.connection.findMany({ where: { type: { in: kinds } }, select: HV_CONN_SELECT, orderBy: { name: 'asc' } })
  // MOAVI 안에서 남긴 경보 확인·삭제 기록 (관리 서버 경보는 그대로) — 경보 화면이 씀
  const acks = await getHvAlarmAcks(await getCurrentTenantId()).catch(() => ({}))
  const data = await mapLimited(conns, 4, async c => {
    const p = providerOf(c.type)
    const base = { id: c.id, name: c.name, type: c.type, url: c.baseUrl, label: p?.label ?? c.type, capabilities: p?.capabilities ?? null }
    try {
      const m = await hvMonitorOf(c as any)
      const alarms = m.alarms.map(a => {
        const k = validHvAck(acks, `vmw-${c.id}-${a.key}`, a.time || '')
        return k ? { ...a, moaviAck: k.at ? { by: k.by || '', at: k.at } : null, moaviDeleted: k.deletedAt ? { by: k.deletedBy || '', at: k.deletedAt } : null } : a
      })
      return { ...base, ok: true, monitor: { ...m, alarms } }
    } catch (e) {
      return { ...base, ok: false, error: e instanceof Error ? e.message : String(e) }
    }
  })
  return NextResponse.json({ data })
}
