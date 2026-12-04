// MOAVI 다른 하이퍼바이저 통합 — 연결 하나의 현황 (?refresh=1 이면 새로 읽음)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/api/v1/moavi/hv/[id]/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { NextResponse } from 'next/server'

import { getSessionPrisma } from '@/lib/tenant'
import { checkPermission, PERMISSIONS } from '@/lib/rbac'
import { HV_CONN_SELECT, HV_KINDS, hvMonitorOf, providerOf } from '@/lib/moavi/hv'

export const runtime = 'nodejs'

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const denied = await checkPermission(PERMISSIONS.CONNECTION_VIEW)
  if (denied) return denied
  const { id } = await params
  const prisma = await getSessionPrisma()
  const conn = await prisma.connection.findFirst({ where: { id, type: { in: HV_KINDS } }, select: HV_CONN_SELECT })
  if (!conn) return NextResponse.json({ error: 'Connection not found' }, { status: 404 })
  try {
    const monitor = await hvMonitorOf(conn as any, new URL(req.url).searchParams.get('refresh') === '1')
    return NextResponse.json({ data: { id: conn.id, name: conn.name, type: conn.type, label: providerOf(conn.type)?.label, ...monitor } })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 502 })
  }
}
