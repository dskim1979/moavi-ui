// MOAVI 다른 하이퍼바이저 통합 — VM 관리: GET 스냅샷 목록 / POST 작업(전원·스냅샷·하이퍼바이저 안 복제). MOAVI 권한 확인 + 감사 기록
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/api/v1/moavi/hv/[id]/vms/[vmid]/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { NextResponse } from 'next/server'
import { withAudit } from '@/lib/audit/withAudit'

import { getSessionPrisma } from '@/lib/tenant'
import { checkPermission, PERMISSIONS } from '@/lib/rbac'
import { auditResource, type AuditAction } from '@/lib/audit'
import { requestIsEnglish } from '@/lib/moavi/i18n'
import { forgetHvMonitor, HV_CONN_SELECT, HV_KINDS, hvVmResourceId, hvVmNameOf, providerOf } from '@/lib/moavi/hv'
import { VM_ACTIONS, VmwareActionError, type VmAction } from '@/lib/moavi/vmware/actions'

export const runtime = 'nodejs'

const PERM: Record<VmAction, string> = {
  powerOn: PERMISSIONS.VM_START, shutdownGuest: PERMISSIONS.VM_STOP, powerOff: PERMISSIONS.VM_STOP, rebootGuest: PERMISSIONS.VM_RESTART, reset: PERMISSIONS.VM_RESTART,
  suspend: PERMISSIONS.VM_SUSPEND, snapshot: PERMISSIONS.VM_SNAPSHOT, revertSnapshot: PERMISSIONS.VM_SNAPSHOT, removeSnapshot: PERMISSIONS.VM_SNAPSHOT, clone: PERMISSIONS.VM_CLONE,
}
const AUDIT: Record<VmAction, AuditAction> = {
  powerOn: 'start', shutdownGuest: 'stop', powerOff: 'stop', rebootGuest: 'restart', reset: 'restart', suspend: 'suspend',
  snapshot: 'snapshot', revertSnapshot: 'restore', removeSnapshot: 'delete', clone: 'clone',
}

async function connOf(id: string) {
  const prisma = await getSessionPrisma()
  return prisma.connection.findFirst({ where: { id, type: { in: HV_KINDS } }, select: HV_CONN_SELECT })
}

export async function GET(_req: Request, { params }: { params: Promise<{ id: string; vmid: string }> }) {
  const { id, vmid } = await params
  // MOAVI: 이 연결(또는 이 VM)에 받은 권한만 — 다른 연결에만 받은 권한으로는 열지 못함
  const denied = await checkPermission(PERMISSIONS.CONNECTION_VIEW, 'vm', hvVmResourceId(id, vmid))
  if (denied) return denied
  const conn = await connOf(id)
  const p = conn && providerOf(conn.type)
  if (!conn || !p) return NextResponse.json({ error: 'Connection not found' }, { status: 404 })
  try {
    return NextResponse.json({ data: { snapshots: await p.snapshots(conn as any, vmid) } })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 502 })
  }
}

async function handlePost(req: Request, { params }: { params: Promise<{ id: string; vmid: string }> }) {
  const en = requestIsEnglish(req)
  const body = (await req.json().catch(() => null)) as { action?: string; name?: string; snapshot?: string; description?: string; vmName?: string } | null
  const action = body?.action as VmAction | undefined
  if (!action || !VM_ACTIONS.includes(action)) return NextResponse.json({ error: 'unknown action' }, { status: 400 })
  const { id, vmid } = await params
  // MOAVI: 이 연결(또는 이 VM)에 받은 권한만 — 다른 연결·다른 VM 에만 받은 권한으로는 하지 못함
  const denied = await checkPermission(PERM[action], 'vm', hvVmResourceId(id, vmid))
  if (denied) return denied
  const conn = await connOf(id)
  const p = conn && providerOf(conn.type)
  if (!conn || !p) return NextResponse.json({ error: 'Connection not found' }, { status: 404 })
  // MOAVI: 감사 기록의 VM 이름은 서버가 읽은 현황에서 (요청 본문의 이름은 믿지 않음)
  const vmName = (await hvVmNameOf(conn as any, vmid)).slice(0, 120)
  const details = { source: conn.type, connection: conn.name, action, ...(body?.name ? { name: body.name } : {}), ...(body?.snapshot ? { snapshot: body.snapshot } : {}) }
  try {
    const state = await p.action(conn as any, vmid, { action, name: body?.name, snapshot: body?.snapshot, description: body?.description }, en)
    forgetHvMonitor(conn.id)
    await auditResource(AUDIT[action], 'vms', `${conn.type}-vm`, `${conn.id}:${vmid}`, vmName, details).catch(() => {})
    return NextResponse.json({ data: { state } })
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    await auditResource(AUDIT[action], 'vms', `${conn.type}-vm`, `${conn.id}:${vmid}`, vmName, details, 'failure', msg).catch(() => {})
    const code = e instanceof VmwareActionError ? e.code : 'fault'
    return NextResponse.json({ error: msg, code }, { status: code === 'input' ? 400 : code === 'restricted' || code === 'state' ? 409 : 502 })
  }
}

// MOAVI: 성공한 작업은 위에서 스스로 감사 기록을 남김 — 권한 거절·검사 실패·오류처럼 그 전에 끝난 요청은 withAudit 이 실패로 남김
export const POST = withAudit({ category: 'vms', resourceType: 'hv_vm', resourceParam: 'vmid' }, handlePost)
