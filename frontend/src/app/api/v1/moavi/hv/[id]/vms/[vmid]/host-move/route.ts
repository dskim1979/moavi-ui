// MOAVI VMware 호스트 이동 (vMotion) — vCenter 연결의 VM 을 다른 ESXi 호스트·데이터스토어로
//  GET            대상 고르기 (호스트·데이터스토어)          GET ?task=&host=  진행 상태 (조회가 끊겨도 실패로 치지 않음)
//  POST check     사전 검사 (CheckRelocate)                POST move         사전 검사를 다시 하고 통과하면 이동 시작
//  권한: vm.migrate · 판: VMware 이관과 같은 규칙(vmware_migration) · 감사 기록: 요청자·VM·출발지·도착지·결과
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/api/v1/moavi/hv/[id]/vms/[vmid]/host-move/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { NextResponse, after } from 'next/server'
import { getServerSession } from 'next-auth'

import { withAudit } from '@/lib/audit/withAudit'
import { audit } from '@/lib/audit'
import { authOptions } from '@/lib/auth/config'
import { requireFeature } from '@/lib/auth/requireEnterprise'
import { Features } from '@/lib/license/features'
import { checkPermission, PERMISSIONS } from '@/lib/rbac'
import { getCurrentTenantId, getSessionPrisma } from '@/lib/tenant'
import { requestIsEnglish } from '@/lib/moavi/i18n'
import { forgetHvMonitor, HV_CONN_SELECT } from '@/lib/moavi/hv'
import { VmwareActionError } from '@/lib/moavi/vmware/actions'
import { withVmwareSession } from '@/lib/moavi/vmware/service'
import { checkMove, datastoresFor, moveStatus, MOR_RE, readMoveOptions, startMove, type MoveTarget } from '@/lib/moavi/vmware/hostMove'
import { claimMove, followMove, releaseMove, runningMove } from '@/lib/moavi/vmware/hostMoveJobs'

export const runtime = 'nodejs'

type Ctx = { params: Promise<{ id: string; vmid: string }> }

async function gate() {
  return (await checkPermission(PERMISSIONS.VM_MIGRATE)) ?? (await requireFeature(Features.VMWARE_MIGRATION))
}

async function connOf(id: string) {
  const prisma = await getSessionPrisma()
  return prisma.connection.findFirst({ where: { id, type: 'vmware' }, select: HV_CONN_SELECT })
}

function fail(e: unknown) {
  const msg = e instanceof Error ? e.message : String(e)
  const code = e instanceof VmwareActionError ? e.code : 'fault'
  return NextResponse.json({ error: msg, code }, { status: code === 'input' ? 400 : code === 'restricted' || code === 'state' ? 409 : 502 })
}

export async function GET(req: Request, { params }: Ctx) {
  const denied = await gate()
  if (denied) return denied
  const en = requestIsEnglish(req)
  const { id, vmid } = await params
  if (!MOR_RE.test(vmid)) return NextResponse.json({ error: 'bad vm id' }, { status: 400 })
  const conn = await connOf(id)
  if (!conn) return NextResponse.json({ error: 'Connection not found' }, { status: 404 })
  const url = new URL(req.url)
  const task = url.searchParams.get('task'), host = url.searchParams.get('host')
  if (task && host) {
    try {
      return NextResponse.json({ data: await withVmwareSession(conn as any, s => moveStatus(s, vmid, task, host, en)) })
    } catch (e) {
      // MOAVI 쪽 조회가 끊긴 것 — 이동 자체는 vCenter 에서 계속되므로 실패로 치지 않음
      if (e instanceof VmwareActionError && e.code === 'input') return fail(e)
      return NextResponse.json({ data: { status: 'running', progress: null, stale: true, error: e instanceof Error ? e.message : String(e) } })
    }
  }
  try {
    const opts = await withVmwareSession(conn as any, s => readMoveOptions(s, vmid, en))
    const job = runningMove(conn.id, vmid)
    return NextResponse.json({ data: { ...opts, running: job ? { task: job.task, host: job.host } : null } })
  } catch (e) {
    return fail(e)
  }
}

async function handlePost(req: Request, { params }: Ctx) {
  const denied = await gate()
  if (denied) return denied
  const en = requestIsEnglish(req)
  const { id, vmid } = await params
  if (!MOR_RE.test(vmid)) return NextResponse.json({ error: 'bad vm id' }, { status: 400 })
  const body = (await req.json().catch(() => null)) as { action?: string; host?: string; datastore?: string } | null
  const action = body?.action
  const t: MoveTarget = { host: String(body?.host ?? ''), datastore: String(body?.datastore ?? '') }
  if ((action !== 'check' && action !== 'move') || !MOR_RE.test(t.host) || !MOR_RE.test(t.datastore)) return NextResponse.json({ error: 'bad request' }, { status: 400 })
  const conn = await connOf(id)
  if (!conn) return NextResponse.json({ error: 'Connection not found' }, { status: 404 })

  if (action === 'check') {
    try {
      const result = await withVmwareSession(conn as any, async s => checkMove(s, vmid, await readMoveOptions(s, vmid, en), t, en))
      return NextResponse.json({ data: result })
    } catch (e) {
      return fail(e)
    }
  }

  // 이동 — 같은 VM 은 한 번에 하나
  const job = claimMove(conn.id, vmid, t.host)
  if (!job) return NextResponse.json({ error: en ? 'This VM is already being moved.' : '이 VM 은 이미 옮기는 중입니다.', code: 'state' }, { status: 409 })
  const session = await getServerSession(authOptions).catch(() => null)
  const who = { userId: (session?.user as any)?.id as string | undefined, userEmail: session?.user?.email ?? undefined, tenantId: await getCurrentTenantId().catch(() => undefined) }
  let names = { vm: vmid, from: '', to: t.host, datastore: t.datastore }
  const record = (status: 'success' | 'failure', details: Record<string, unknown>, errorMessage?: string) =>
    audit({ action: 'migrate', category: 'vms', resourceType: 'vmware-vm', resourceId: `${conn.id}:${vmid}`, resourceName: names.vm, status, errorMessage, ...who,
      details: { kind: 'host-move', connection: conn.name, from: names.from, to: names.to, datastore: names.datastore, ...details } }).catch(() => {})
  try {
    const task = await withVmwareSession(conn as any, async s => {
      const opts = await readMoveOptions(s, vmid, en)
      names = { vm: opts.vm.name, from: opts.vm.hostName, to: opts.hosts.find(h => h.mor === t.host)?.name ?? t.host, datastore: datastoresFor(opts, t.host).find(d => d.mor === t.datastore)?.name ?? t.datastore }
      const check = await checkMove(s, vmid, opts, t, en)
      if (!check.ok) throw new VmwareActionError((en ? 'The pre-check failed: ' : '사전 검사를 통과하지 못했습니다: ') + check.errors.join(' / '), 'state')
      return startMove(s, vmid, opts, t, en)
    })
    job.task = task
    await record('success', { phase: 'started', task })
    forgetHvMonitor(conn.id)
    // 창을 닫아도 서버가 끝까지 따라가 결과를 남김
    after(async () => {
      try {
        const out = await followMove(() => withVmwareSession(conn as any, s => moveStatus(s, vmid, task, t.host, en)))
        await record(out.status === 'done' ? 'success' : 'failure', { phase: out.status === 'unknown' ? 'unconfirmed' : 'finished', task, result: out.status }, out.error)
        forgetHvMonitor(conn.id)
      } finally {
        releaseMove(job)
      }
    })
    return NextResponse.json({ data: { task, vm: names.vm, from: names.from, to: names.to } })
  } catch (e) {
    releaseMove(job)
    await record('failure', { phase: 'start' }, e instanceof Error ? e.message : String(e))
    return fail(e)
  }
}

// MOAVI: 이동은 위에서 스스로 감사 기록을 남김 — 권한 거절·검사 실패처럼 그 전에 끝난 요청은 withAudit 이 실패로 남김
export const POST = withAudit({ category: 'vms', resourceType: 'hv_vm', resourceParam: 'vmid' }, handlePost)
