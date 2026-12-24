// MOAVI VMware VM 콘솔 열기 — 권한(vm.console) 확인 → vSphere webmks 티켓 → MOAVI 1회용 세션(30초) → 브라우저는 /ws/vmconsole/<세션> 으로만 접속
//  티켓·ESXi 주소는 응답에 넣지 않음 (티켓만 있으면 누구나 콘솔에 들어갈 수 있음). 열기 시도는 성공·실패 모두 감사 기록
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/api/v1/moavi/hv/[id]/vms/[vmid]/console/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { NextResponse } from 'next/server'
import { withAudit } from '@/lib/audit/withAudit'

import { getSessionPrisma } from '@/lib/tenant'
import { checkPermission, PERMISSIONS } from '@/lib/rbac'
import { auditResource } from '@/lib/audit'
import { putSingleUse, takeSingleUse } from '@/lib/console/session'
import { requestIsEnglish } from '@/lib/moavi/i18n'
import { HV_CONN_SELECT, hvVmResourceId, hvVmNameOf } from '@/lib/moavi/hv'
import { VmwareActionError } from '@/lib/moavi/vmware/actions'
import { acquireConsoleTarget } from '@/lib/moavi/vmware/console'

export const runtime = 'nodejs'

const SESSION_TTL_MS = 30_000
const VMW_CONSOLE_KIND = 'vmware-webmks'

async function handlePost(req: Request, { params }: { params: Promise<{ id: string; vmid: string }> }) {
  const en = requestIsEnglish(req)
  const { id, vmid } = await params
  // MOAVI: 이 연결(또는 이 VM)에 받은 콘솔 권한만 — 다른 연결에만 받은 권한으로는 열지 못함
  const denied = await checkPermission(PERMISSIONS.VM_CONSOLE, 'vm', hvVmResourceId(id, vmid))
  if (denied) return denied
  const prisma = await getSessionPrisma()
  const conn = await prisma.connection.findFirst({ where: { id, type: 'vmware' }, select: HV_CONN_SELECT })
  if (!conn) return NextResponse.json({ error: 'Connection not found' }, { status: 404 })

  try {
    const t = await acquireConsoleTarget(conn as any, vmid, en)
    await auditResource('console.open', 'vms', 'vmware-vm', `${conn.id}:${vmid}`, t.vmName, { source: 'vmware', connection: conn.name, esxiHost: t.hostName, esxiVersion: t.version }).catch(() => {})
    const sessionId = putSingleUse({ kind: VMW_CONSOLE_KIND, wsUrl: t.wsUrl, thumbprint: t.thumbprint, insecure: t.insecure }, SESSION_TTL_MS)
    return NextResponse.json({ data: { sessionId, wsUrl: `/ws/vmconsole/${sessionId}`, expiresAt: Date.now() + SESSION_TTL_MS, vmName: t.vmName, esxiVersion: t.version, support: t.support } })
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    await auditResource('console.open', 'vms', 'vmware-vm', `${conn.id}:${vmid}`, await hvVmNameOf(conn as any, vmid), { source: 'vmware', connection: conn.name }, 'failure', msg).catch(() => {})
    const code = e instanceof VmwareActionError ? e.code : 'fault'
    return NextResponse.json({ error: msg, code }, { status: code === 'input' ? 400 : code === 'restricted' || code === 'state' ? 409 : 502 })
  }
}

/** ws-proxy 전용 (/api/internal/vmconsole/consume) — VMware 콘솔 세션만 꺼냄 (한 번 쓰면 지워짐) */
export function consumeVmwareConsoleSession(sessionId: string): { wsUrl: string; thumbprint: string; insecure: boolean } | null {
  const s = takeSingleUse(sessionId)
  if (!s || s.kind !== VMW_CONSOLE_KIND || typeof s.wsUrl !== 'string') return null
  return { wsUrl: s.wsUrl, thumbprint: String(s.thumbprint || ''), insecure: s.insecure !== false }
}

// MOAVI: 성공한 작업은 위에서 스스로 감사 기록을 남김 — 권한 거절·검사 실패·오류처럼 그 전에 끝난 요청은 withAudit 이 실패로 남김
export const POST = withAudit({ category: 'vms', resourceType: 'hv_vm_console', resourceParam: 'vmid' }, handlePost)
