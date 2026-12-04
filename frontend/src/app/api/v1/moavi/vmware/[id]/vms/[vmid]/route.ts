// MOAVI VMware VM 관리 — GET: 스냅샷 목록 / POST: 작업(전원·스냅샷·VMware 안 복제). 작업마다 MOAVI 권한 확인 + 감사 기록
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/api/v1/moavi/vmware/[id]/vms/[vmid]/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { NextResponse } from 'next/server'

import { getSessionPrisma } from '@/lib/tenant'
import { checkPermission, PERMISSIONS } from '@/lib/rbac'
import { auditResource, type AuditAction } from '@/lib/audit'
import { requestIsEnglish } from '@/lib/moavi/i18n'
import { forgetVmwareMonitor, VMW_CONN_SELECT, withVmwareSession } from '@/lib/moavi/vmware/service'
import { listSnapshots, runVmAction, VM_ACTIONS, VmwareActionError, type VmAction } from '@/lib/moavi/vmware/actions'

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
  return prisma.connection.findFirst({ where: { id, type: 'vmware' }, select: VMW_CONN_SELECT })
}

export async function GET(_req: Request, { params }: { params: Promise<{ id: string; vmid: string }> }) {
  const denied = await checkPermission(PERMISSIONS.CONNECTION_VIEW)
  if (denied) return denied
  const { id, vmid } = await params
  const conn = await connOf(id)
  if (!conn) return NextResponse.json({ error: 'VMware connection not found' }, { status: 404 })
  try {
    const snapshots = await withVmwareSession(conn, s => listSnapshots(s, vmid))
    return NextResponse.json({ data: { snapshots } })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 502 })
  }
}

export async function POST(req: Request, { params }: { params: Promise<{ id: string; vmid: string }> }) {
  const en = requestIsEnglish(req)
  const body = (await req.json().catch(() => null)) as { action?: string; name?: string; snapshot?: string; description?: string; vmName?: string } | null
  const action = body?.action as VmAction | undefined
  if (!action || !VM_ACTIONS.includes(action)) return NextResponse.json({ error: 'unknown action' }, { status: 400 })
  const denied = await checkPermission(PERM[action])
  if (denied) return denied
  const { id, vmid } = await params
  const conn = await connOf(id)
  if (!conn) return NextResponse.json({ error: 'VMware connection not found' }, { status: 404 })
  const vmName = String(body?.vmName || vmid).slice(0, 120)
  const details = { source: 'vmware', connection: conn.name, action, ...(body?.name ? { name: body.name } : {}), ...(body?.snapshot ? { snapshot: body.snapshot } : {}) }
  try {
    const state = await withVmwareSession(conn, s => runVmAction(s, vmid, { action, name: body?.name, snapshot: body?.snapshot, description: body?.description }, en))
    forgetVmwareMonitor(conn.id)
    await auditResource(AUDIT[action], 'vms', 'vmware-vm', `${conn.id}:${vmid}`, vmName, details).catch(() => {})
    return NextResponse.json({ data: { state } })
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    await auditResource(AUDIT[action], 'vms', 'vmware-vm', `${conn.id}:${vmid}`, vmName, details, 'failure', msg).catch(() => {})
    const code = e instanceof VmwareActionError ? e.code : 'fault'
    return NextResponse.json({ error: msg, code }, { status: code === 'input' ? 400 : code === 'restricted' || code === 'state' ? 409 : 502 })
  }
}
