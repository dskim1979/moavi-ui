// MOAVI IP·MAC 관리 — 다른 하이퍼바이저(VMware · Hyper-V · Nutanix · Citrix XenServer) 호스트·VM 의 MAC·IP
//  Proxmox 는 화면이 /api/v1/inventory(노드 IP) · /api/v1/vms(VM MAC·IP) 로 따로 읽음
//  현황(이름·전원·CPU·메모리, lib/moavi/hv 30초 기억)과 주소(lib/moavi/ipmac 60초 기억)를 id 로 합침 — 읽기만
//  처음 읽는 연결은 잠깐만 기다리고 reading 으로 알려 줌 → 화면이 조금 뒤 다시 부름 (?refresh=1 은 주소를 새로 읽기 시작)
//  권한: 하이퍼바이저 현황(/api/v1/moavi/hv)과 같은 연결 조회 권한
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/api/v1/moavi/ipmac/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { NextResponse } from 'next/server'

import { getSessionPrisma } from '@/lib/tenant'
import { checkPermission, PERMISSIONS } from '@/lib/rbac'
import { HV_CONN_SELECT, HV_KINDS, hvQuickOf, providerOf } from '@/lib/moavi/hv'
import { hvAddressesQuick } from '@/lib/moavi/ipmac/hv'
import { mergeHv, type IpMacHvConn } from '@/lib/moavi/ipmac/merge'

export const runtime = 'nodejs'

const FIRST_WAIT_MS = 4000

export async function GET(req: Request) {
  const denied = await checkPermission(PERMISSIONS.CONNECTION_VIEW)
  if (denied) return denied
  const force = new URL(req.url).searchParams.get('refresh') === '1'
  const prisma = await getSessionPrisma()
  const conns = await prisma.connection.findMany({ where: { type: { in: HV_KINDS } }, select: HV_CONN_SELECT, orderBy: { name: 'asc' } })

  const data: IpMacHvConn[] = await Promise.all(conns.map(async c => {
    const base = { id: c.id, name: c.name, type: c.type, label: providerOf(c.type)?.label ?? c.type }
    const [mq, aq] = await Promise.all([
      hvQuickOf(c as any, FIRST_WAIT_MS).catch(e => ({ error: e instanceof Error ? e.message : String(e), value: undefined, refreshing: false })),
      hvAddressesQuick(c as any, FIRST_WAIT_MS, force).catch(e => ({ error: e instanceof Error ? e.message : String(e), value: undefined, refreshing: false })),
    ])
    const reading = (!mq.value && mq.error === undefined) || (!aq.value && aq.error === undefined)
    if (!mq.value && !aq.value) {
      return { ...base, ok: false, reading, error: mq.error ?? aq.error, hosts: [], vms: [] }
    }
    return {
      ...mergeHv(base, mq.value, aq.value),
      ok: true,
      reading,
      ...(mq.error ? { error: mq.error } : {}),
      ...(aq.error ? { addrError: aq.error } : {}),
    }
  }))

  return NextResponse.json({ data })
}
