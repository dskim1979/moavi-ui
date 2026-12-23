// MOAVI 관리 서버 이중화 3단계 — 대기 서버 VM 을 만들 곳 고르기 (Proxmox 연결 · 노드 · 디스크 저장소 · 이미지 저장소 · 브리지)
//  GET ?connectionId=&node= — 읽기만. 이중화 옵션(Enterprise) + 제공자 관리자
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/api/v1/moavi/ha/provision-options/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { NextResponse } from 'next/server'

import { getConnectionById } from '@/lib/connections/getConnection'
import { prisma } from '@/lib/db/prisma'
import { haWriteGuard } from '@/lib/orchestrator/haRoute'
import { pveFetch } from '@/lib/proxmox/client'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const ID_RE = /^[A-Za-z0-9._-]{1,64}$/

export async function GET(req: Request) {
  const guard = await haWriteGuard()
  if (guard) return guard
  const u = new URL(req.url)
  const connectionId = u.searchParams.get('connectionId') || ''
  const node = u.searchParams.get('node') || ''
  try {
    const conns = await (prisma as any).connection.findMany({ where: { type: 'pve' }, select: { id: true, name: true }, orderBy: { name: 'asc' } })
    const out: any = { connections: conns, nodes: [], storages: [], importStorages: [], bridges: [] }
    if (!ID_RE.test(connectionId)) return NextResponse.json({ data: out })
    const conn = await getConnectionById(connectionId)
    const nodes: any[] = await pveFetch<any[]>(conn, '/nodes')
    out.nodes = (nodes || []).filter(n => n.status === 'online').map(n => ({ node: n.node, maxmem: n.maxmem, maxcpu: n.maxcpu })).sort((a, b) => a.node.localeCompare(b.node))
    if (!ID_RE.test(node)) return NextResponse.json({ data: out })
    const n = encodeURIComponent(node)
    const [disk, imp, net] = await Promise.all([
      pveFetch<any[]>(conn, `/nodes/${n}/storage?enabled=1&content=images`).catch(() => []),
      pveFetch<any[]>(conn, `/nodes/${n}/storage?enabled=1&content=import`).catch(() => []),
      pveFetch<any[]>(conn, `/nodes/${n}/network?type=any_bridge`).catch(() => []),
    ])
    out.storages = (disk || []).filter(s => s.active !== 0).map(s => ({ storage: s.storage, type: s.type, avail: s.avail, total: s.total }))
    out.importStorages = (imp || []).filter(s => s.active !== 0).map(s => ({ storage: s.storage, type: s.type, avail: s.avail }))
    out.bridges = (net || []).map(b => ({ iface: b.iface, cidr: b.cidr || b.address || null, vlanAware: b.bridge_vlan_aware === 1, comments: b.comments || null })).sort((a, b) => a.iface.localeCompare(b.iface))
    return NextResponse.json({ data: out })
  } catch (e: any) {
    return NextResponse.json({ error: String(e?.message || e) }, { status: 500 })
  }
}
