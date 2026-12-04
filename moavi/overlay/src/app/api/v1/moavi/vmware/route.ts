// MOAVI VMware 모니터링 — 등록된 VMware 연결 전부의 현황 (인벤토리 트리 · 홈 대시보드 합계 · 알림의 vCenter 경보가 씀). 읽기만.
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/api/v1/moavi/vmware/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { NextResponse } from 'next/server'

import { getSessionPrisma } from '@/lib/tenant'
import { checkPermission, PERMISSIONS } from '@/lib/rbac'
import { mapLimited } from '@/lib/moavi/bmc/status'
import { VMW_CONN_SELECT, vmwareMonitorOf } from '@/lib/moavi/vmware/service'

export const runtime = 'nodejs'

export async function GET() {
  const denied = await checkPermission(PERMISSIONS.CONNECTION_VIEW)
  if (denied) return denied
  const prisma = await getSessionPrisma()
  const conns = await prisma.connection.findMany({ where: { type: 'vmware' }, select: VMW_CONN_SELECT, orderBy: { name: 'asc' } })
  const data = await mapLimited(conns, 4, async c => {
    try {
      return { id: c.id, name: c.name, url: c.baseUrl, ok: true, monitor: await vmwareMonitorOf(c) }
    } catch (e) {
      return { id: c.id, name: c.name, url: c.baseUrl, ok: false, error: e instanceof Error ? e.message : String(e) }
    }
  })
  return NextResponse.json({ data })
}
