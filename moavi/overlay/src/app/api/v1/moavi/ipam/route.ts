// MOAVI IP 관리 — 서브넷과 IP 예약·할당 (네트워크 구성 › IP·MAC 관리 › 서브넷·예약)
//   GET                          서브넷·예약 목록 + canManage
//   POST   ?type=subnet          서브넷 등록          (name, cidr, gateway?, vlan?, note?)
//   PUT    ?type=subnet&id=      서브넷 고치기
//   DELETE ?type=subnet&id=      서브넷 지우기 (그 안의 예약·할당도 해제)
//   POST   ?type=ip              IP 예약 (vm 을 주면 바로 할당)  (subnetId, ip, label?, mac?, vm?, note?)
//   PUT    ?type=ip&id=          용도·MAC·메모 고치기, VM 할당(vm) / 할당 풀기(vm: null)
//   DELETE ?type=ip&id=          해제
//  권한: 보기 = 연결 조회(IP·MAC 관리 표와 같음), 고치기 = 네트워크(VNet) 편집. provider 테넌트에서만
//  판: Standard 이상 (vmware_migration — 다른 하이퍼바이저 기능의 Standard 기준). Community 는 보기·고치기 모두 403
//  하이퍼바이저·VM 설정은 바꾸지 않음 (MOAVI 안의 관리 대장). 고칠 때마다 감사 기록
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/api/v1/moavi/ipam/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'

import { authOptions } from '@/lib/auth/config'
import { hasServerFeature } from '@/lib/auth/requireEnterprise'
import { Features } from '@/lib/license/features'
import { audit } from '@/lib/audit'
import { withAudit } from '@/lib/audit/withAudit'
import { checkPermission, PERMISSIONS } from '@/lib/rbac'
import { getCurrentTenantId } from '@/lib/tenant'
import { errText, pick, requestIsEnglish } from '@/lib/moavi/i18n'
import {
  addSubnet, IPAM_TENANT, readIpam, releaseIp, removeSubnet, reserveIp, updateEntry, updateSubnet,
} from '@/lib/moavi/ipam/store'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const RT = 'moavi_ipam'

async function who(): Promise<string> {
  const s: any = await getServerSession(authOptions).catch(() => null)
  return String(s?.user?.email || s?.user?.name || s?.user?.id || '')
}

async function tenantGuard(req: Request) {
  if ((await getCurrentTenantId()) !== IPAM_TENANT) {
    const t = pick(requestIsEnglish(req))
    return NextResponse.json({ error: t('IP 관리는 기본(provider) 테넌트에서만 할 수 있습니다', 'IP management is only available in the default (provider) tenant') }, { status: 403 })
  }
  return null
}

async function licenseGuard(req: Request) {
  if (await hasServerFeature(Features.VMWARE_MIGRATION).catch(() => false)) return null
  const t = pick(requestIsEnglish(req))
  return NextResponse.json({ error: t('IP 예약·할당은 Standard 이상 라이선스에서 쓸 수 있습니다', 'IP reservations need a Standard license or higher'), feature: Features.VMWARE_MIGRATION, licensed: false }, { status: 403 })
}

async function manageGuard(req: Request) {
  return (await checkPermission(PERMISSIONS.SDN_VNET_EDIT)) || (await licenseGuard(req)) || (await tenantGuard(req))
}

const bad = (e: any, req: Request) => NextResponse.json({ error: errText(e, requestIsEnglish(req)) }, { status: 400 })

export async function GET(req: NextRequest) {
  const denied = await checkPermission(PERMISSIONS.CONNECTION_VIEW)
  if (denied) return denied
  if (!(await hasServerFeature(Features.VMWARE_MIGRATION).catch(() => false))) return NextResponse.json({ subnets: [], entries: [], canManage: false, available: true, licensed: false })
  if ((await getCurrentTenantId()) !== IPAM_TENANT) return NextResponse.json({ subnets: [], entries: [], canManage: false, available: false, licensed: true })
  const canManage = !(await checkPermission(PERMISSIONS.SDN_VNET_EDIT))
  const st = await readIpam()
  return NextResponse.json({ ...st, canManage, available: true, licensed: true })
}

async function handlePost(req: NextRequest) {
  const denied = await manageGuard(req)
  if (denied) return denied
  const body = await req.json().catch(() => ({}))
  const by = await who()
  try {
    if (req.nextUrl.searchParams.get('type') === 'subnet') {
      const sub = await addSubnet(body, by)
      await audit({ action: 'create', category: 'sdn', resourceType: 'moavi_ipam_subnet', resourceId: sub.id, resourceName: `${sub.name} ${sub.cidr}`, details: { cidr: sub.cidr, gateway: sub.gateway, vlan: sub.vlan } })
      return NextResponse.json({ subnet: sub }, { status: 201 })
    }
    const { entry, subnet } = await reserveIp(body, by)
    await audit({
      action: 'create', category: 'sdn', resourceType: 'moavi_ipam_ip', resourceId: entry.id, resourceName: entry.ip,
      details: { op: entry.vm ? 'assign' : 'reserve', subnet: subnet.cidr, label: entry.label, mac: entry.mac, vm: entry.vm?.name ?? null },
    })
    return NextResponse.json({ entry }, { status: 201 })
  } catch (e: any) {
    return bad(e, req)
  }
}

async function handlePut(req: NextRequest) {
  const denied = await manageGuard(req)
  if (denied) return denied
  const id = req.nextUrl.searchParams.get('id') || ''
  const body = await req.json().catch(() => ({}))
  try {
    if (req.nextUrl.searchParams.get('type') === 'subnet') {
      const sub = await updateSubnet(id, body)
      await audit({ action: 'update', category: 'sdn', resourceType: 'moavi_ipam_subnet', resourceId: sub.id, resourceName: `${sub.name} ${sub.cidr}`, details: { cidr: sub.cidr, gateway: sub.gateway, vlan: sub.vlan } })
      return NextResponse.json({ subnet: sub })
    }
    const { entry, before } = await updateEntry(id, body, await who())
    const op = !before.vm && entry.vm ? 'assign' : before.vm && !entry.vm ? 'unassign' : before.vm?.key !== entry.vm?.key ? 'reassign' : 'edit'
    await audit({
      action: 'update', category: 'sdn', resourceType: 'moavi_ipam_ip', resourceId: entry.id, resourceName: entry.ip,
      details: { op, label: entry.label, mac: entry.mac, vm: entry.vm?.name ?? null, previousVm: before.vm?.name ?? null },
    })
    return NextResponse.json({ entry })
  } catch (e: any) {
    return bad(e, req)
  }
}

async function handleDelete(req: NextRequest) {
  const denied = await manageGuard(req)
  if (denied) return denied
  const id = req.nextUrl.searchParams.get('id') || ''
  try {
    if (req.nextUrl.searchParams.get('type') === 'subnet') {
      const { subnet, released } = await removeSubnet(id)
      await audit({ action: 'delete', category: 'sdn', resourceType: 'moavi_ipam_subnet', resourceId: subnet.id, resourceName: `${subnet.name} ${subnet.cidr}`, details: { released } })
      return NextResponse.json({ ok: true, released })
    }
    const e = await releaseIp(id)
    await audit({ action: 'delete', category: 'sdn', resourceType: 'moavi_ipam_ip', resourceId: e.id, resourceName: e.ip, details: { op: 'release', label: e.label, vm: e.vm?.name ?? null } })
    return NextResponse.json({ ok: true })
  } catch (e: any) {
    return bad(e, req)
  }
}

export const POST = withAudit({ category: 'sdn', resourceType: RT }, handlePost)
export const PUT = withAudit({ category: 'sdn', resourceType: RT }, handlePut)
export const DELETE = withAudit({ category: 'sdn', resourceType: RT }, handleDelete)
