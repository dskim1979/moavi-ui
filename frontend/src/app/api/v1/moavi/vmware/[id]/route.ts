// MOAVI VMware 모니터링 — 연결 하나의 현황 (호스트·VM·데이터스토어 사용량, vCenter 경보). 읽기만. ?refresh=1 이면 새로 읽음
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/api/v1/moavi/vmware/[id]/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { NextResponse } from 'next/server'

import { getSessionPrisma } from '@/lib/tenant'
import { checkPermission, PERMISSIONS } from '@/lib/rbac'
import { VMW_CONN_SELECT, vmwareMonitorOf } from '@/lib/moavi/vmware/service'

export const runtime = 'nodejs'

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const denied = await checkPermission(PERMISSIONS.CONNECTION_VIEW)
  if (denied) return denied
  const { id } = await params
  const prisma = await getSessionPrisma()
  const conn = await prisma.connection.findFirst({ where: { id, type: 'vmware' }, select: VMW_CONN_SELECT })
  if (!conn) return NextResponse.json({ error: 'VMware connection not found' }, { status: 404 })
  try {
    const monitor = await vmwareMonitorOf(conn, new URL(req.url).searchParams.get('refresh') === '1')
    return NextResponse.json({ data: { id: conn.id, name: conn.name, ...monitor } })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 502 })
  }
}
