import { NextResponse } from "next/server"

import { pveFetch } from "@/lib/proxmox/client"
import { getConnectionById } from "@/lib/connections/getConnection"
import { checkPermission, buildNodeResourceId, PERMISSIONS } from "@/lib/rbac"
import { withPublicApiGuard } from "@/lib/api-tokens/routeGuard"
import { withAudit } from "@/lib/audit/withAudit"
import { denyIaasTenant } from "@/lib/tenant/iaasGuard"

export const runtime = "nodejs"

// GET /api/v1/connections/{id}/nodes/{node}/network
// Récupère les interfaces réseau disponibles sur un node
async function getHandler(
  req: Request,
  ctx: { params: Promise<{ id: string; node: string }> }
) {
  const iaasDenied = await denyIaasTenant()
  if (iaasDenied) return iaasDenied

  try {
    const { id, node } = await ctx.params

    // RBAC: Check node.network permission
    const resourceId = buildNodeResourceId(id, node)
    const denied = await checkPermission(PERMISSIONS.NODE_NETWORK, "node", resourceId)

    if (denied) return denied

    const conn = await getConnectionById(id)

    const networks = await pveFetch<any[]>(conn, `/nodes/${encodeURIComponent(node)}/network`)

    return NextResponse.json({ data: networks || [] })
  } catch (e: any) {
    console.error('Error fetching network interfaces:', e)
    return NextResponse.json({ error: e?.message || String(e) }, { status: 500 })
  }
}

// POST /api/v1/connections/{id}/nodes/{node}/network
// Crée une nouvelle interface réseau sur le node
async function postHandler(
  req: Request,
  ctx: { params: Promise<{ id: string; node: string }> }
) {
  const iaasDenied = await denyIaasTenant()
  if (iaasDenied) return iaasDenied

  try {
    const { id, node } = await ctx.params
    const resourceId = buildNodeResourceId(id, node)
    const denied = await checkPermission(PERMISSIONS.NODE_NETWORK, "node", resourceId)
    if (denied) return denied

    const conn = await getConnectionById(id)
    const body = await req.json()

    const params = new URLSearchParams()
    params.append('iface', body.iface)
    params.append('type', body.type)

    // MOAVI: 만들기도 수정(PUT)과 같은 규칙으로 보냄 (TTA GS 2026-12-15 결함 1)
    //  - CIDR 표기(10.0.0.1/24)는 PVE 의 cidr/cidr6 로
    //  - PVE 이름: bond-primary(하이픈), bond_xmit_hash_policy(밑줄). 예전 이름으로 와도 받아 줌
    //  - bridge_stp·bridge_fd 는 PVE API 에 없어 보내지 않음
    //  - 참·거짓 값은 PVE 가 0/1 만 받음 ('true' 를 보내면 400 type check failed)
    if (typeof body.address === 'string' && body.address.includes('/')) {
      body.cidr = body.address
      delete body.address
      delete body.netmask
    }
    if (typeof body.address6 === 'string' && body.address6.includes('/')) {
      body.cidr6 = body.address6
      delete body.address6
      delete body.netmask6
    }
    if (body['bond-primary'] === undefined && body.bond_primary !== undefined) body['bond-primary'] = body.bond_primary
    if (body.bond_xmit_hash_policy === undefined && body['bond-xmit-hash-policy'] !== undefined) body.bond_xmit_hash_policy = body['bond-xmit-hash-policy']

    const fields = [
      'address', 'netmask', 'gateway', 'address6', 'netmask6', 'gateway6',
      'cidr', 'cidr6', 'autostart', 'mtu', 'comments',
      'bridge_ports', 'bridge_vlan_aware',
      'bond_mode', 'bond-primary', 'bond_xmit_hash_policy', 'slaves',
      'vlan-id', 'vlan-raw-device',
      'ovs_bridge', 'ovs_options', 'ovs_tag', 'ovs_bonds', 'ovs_ports',
    ]
    const booleanFields = ['autostart', 'bridge_vlan_aware']

    for (const f of fields) {
      if (body[f] === undefined || body[f] === null || body[f] === '') continue
      if (booleanFields.includes(f)) {
        const v = body[f]
        const on = v === true || v === 1 || v === '1' || v === 'true' || v === 'on'

        params.append(f, on ? '1' : '0')
      } else {
        params.append(f, String(body[f]))
      }
    }

    await pveFetch(conn, `/nodes/${encodeURIComponent(node)}/network`, {
      method: 'POST',
      body: params,
    })

    return NextResponse.json({ success: true })
  } catch (e: any) {
    console.error('Error creating network interface:', e)
    return NextResponse.json({ error: e?.message || String(e) }, { status: 500 })
  }
}

// PUT /api/v1/connections/{id}/nodes/{node}/network
// Applique la configuration réseau (ifreload)
async function putHandler(
  req: Request,
  ctx: { params: Promise<{ id: string; node: string }> }
) {
  const iaasDenied = await denyIaasTenant()
  if (iaasDenied) return iaasDenied

  try {
    const { id, node } = await ctx.params
    const resourceId = buildNodeResourceId(id, node)
    const denied = await checkPermission(PERMISSIONS.NODE_NETWORK, "node", resourceId)
    if (denied) return denied

    const conn = await getConnectionById(id)

    await pveFetch(conn, `/nodes/${encodeURIComponent(node)}/network`, {
      method: 'PUT',
    })

    return NextResponse.json({ success: true })
  } catch (e: any) {
    console.error('Error applying network config:', e)
    return NextResponse.json({ error: e?.message || String(e) }, { status: 500 })
  }
}

// DELETE /api/v1/connections/{id}/nodes/{node}/network
// Revert les changements réseau en attente
async function deleteHandler(
  req: Request,
  ctx: { params: Promise<{ id: string; node: string }> }
) {
  const iaasDenied = await denyIaasTenant()
  if (iaasDenied) return iaasDenied

  try {
    const { id, node } = await ctx.params
    const resourceId = buildNodeResourceId(id, node)
    const denied = await checkPermission(PERMISSIONS.NODE_NETWORK, "node", resourceId)
    if (denied) return denied

    const conn = await getConnectionById(id)

    await pveFetch(conn, `/nodes/${encodeURIComponent(node)}/network`, {
      method: 'DELETE',
    })

    return NextResponse.json({ success: true })
  } catch (e: any) {
    console.error('Error reverting network config:', e)
    return NextResponse.json({ error: e?.message || String(e) }, { status: 500 })
  }
}

export const GET = withPublicApiGuard("node-network-list", getHandler)
export const POST = withAudit({ category: "nodes", resourceType: "node", resourceParam: "node" }, withPublicApiGuard("node-network-create", postHandler))
export const PUT = withAudit({ category: "nodes", resourceType: "node", resourceParam: "node" }, withPublicApiGuard("node-network-apply", putHandler))
export const DELETE = withAudit({ category: "nodes", resourceType: "node", resourceParam: "node" }, withPublicApiGuard("node-network-revert", deleteHandler))
