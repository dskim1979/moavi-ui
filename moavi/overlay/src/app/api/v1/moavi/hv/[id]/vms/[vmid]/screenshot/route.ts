// MOAVI VMware VM 콘솔 미리보기 — 요약 탭 썸네일 (vSphere /screen). 화면 내용이 보이므로 콘솔 권한(vm.console)이 있어야 함
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/api/v1/moavi/hv/[id]/vms/[vmid]/screenshot/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { NextResponse } from 'next/server'

import { getSessionPrisma } from '@/lib/tenant'
import { checkPermission, PERMISSIONS } from '@/lib/rbac'
import { HV_CONN_SELECT, hvVmResourceId } from '@/lib/moavi/hv'
import { vmScreenshot } from '@/lib/moavi/vmware/console'

export const runtime = 'nodejs'

export async function GET(_req: Request, { params }: { params: Promise<{ id: string; vmid: string }> }) {
  const { id, vmid } = await params
  // MOAVI: 이 연결(또는 이 VM)에 받은 콘솔 권한만 — 화면 내용이 보이므로 다른 연결의 권한으로는 보지 못함
  const denied = await checkPermission(PERMISSIONS.VM_CONSOLE, 'vm', hvVmResourceId(id, vmid))
  if (denied) return denied
  const prisma = await getSessionPrisma()
  const conn = await prisma.connection.findFirst({ where: { id, type: 'vmware' }, select: HV_CONN_SELECT })
  if (!conn) return NextResponse.json({ error: 'Connection not found' }, { status: 404 })
  try {
    const shot = await vmScreenshot(conn as any, vmid)
    return new NextResponse(new Uint8Array(shot.body), { headers: { 'Content-Type': shot.type, 'Cache-Control': 'no-store' } })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 502 })
  }
}
