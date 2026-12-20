// MOAVI 다른 하이퍼바이저 통합 — 등록된 VMware · XCP-ng · Hyper-V · Nutanix 연결 전부의 현황 (트리 · 대시보드 · 알림)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/api/v1/moavi/hv/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { NextResponse } from 'next/server'

import { getSessionPrisma } from '@/lib/tenant'
import { checkPermission, PERMISSIONS } from '@/lib/rbac'
import { mapLimited } from '@/lib/moavi/bmc/status'
import { HV_CONN_SELECT, HV_KINDS, hvMonitorOf, hvQuickOf, providerOf } from '@/lib/moavi/hv'
import { getHvAlarmAcks, validHvAck } from '@/lib/moavi/hv/alarmAcks'
import { getCurrentTenantId } from '@/lib/tenant'

export const runtime = 'nodejs'

// ?partial=1 (화면용): 직전 값을 바로 주고, 처음 읽는 연결은 이만큼만 기다림. 아직 못 읽은 연결은 data 에 넣지 않고 reading 에 (끊긴 것으로 보이지 않게)
const FIRST_WAIT_MS = 1500

export async function GET(req: Request) {
  const denied = await checkPermission(PERMISSIONS.CONNECTION_VIEW)
  if (denied) return denied
  const prisma = await getSessionPrisma()
  const type = new URL(req.url).searchParams.get('type')
  const kinds = type && (HV_KINDS as string[]).includes(type) ? [type] : HV_KINDS
  const conns = await prisma.connection.findMany({ where: { type: { in: kinds } }, select: HV_CONN_SELECT, orderBy: { name: 'asc' } })
  // MOAVI 안에서 남긴 경보 확인·삭제 기록 (관리 서버 경보는 그대로) — 경보 화면이 씀
  const acks = await getHvAlarmAcks(await getCurrentTenantId()).catch(() => ({}))
  const partial = new URL(req.url).searchParams.get('partial') === '1'
  const reading: Array<{ id: string; name: string; type: string }> = []
  let refreshing = false
  const data = await mapLimited(conns, partial ? Math.max(1, conns.length) : 4, async c => {
    const p = providerOf(c.type)
    const base = { id: c.id, name: c.name, type: c.type, url: c.baseUrl, label: p?.label ?? c.type, capabilities: p?.capabilities ?? null }
    try {
      let m
      if (partial) {
        const q = await hvQuickOf(c as any, FIRST_WAIT_MS)
        if (q.refreshing) refreshing = true
        if (q.error !== undefined) throw new Error(q.error)
        if (!q.value) { reading.push({ id: c.id, name: c.name, type: c.type }); return null }
        m = q.value
      } else m = await hvMonitorOf(c as any)
      const alarms = m.alarms.map(a => {
        const k = validHvAck(acks, `vmw-${c.id}-${a.key}`, a.time || '')
        return k ? { ...a, moaviAck: k.at ? { by: k.by || '', at: k.at } : null, moaviDeleted: k.deletedAt ? { by: k.deletedBy || '', at: k.deletedAt } : null } : a
      })
      return { ...base, ok: true, monitor: { ...m, alarms } }
    } catch (e) {
      return { ...base, ok: false, error: e instanceof Error ? e.message : String(e) }
    }
  })
  return NextResponse.json({ data: data.filter(Boolean), ...(partial ? { reading, refreshing } : {}) })
}
