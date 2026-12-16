// MOAVI SDN 편집
//  GET    ?connectionId                       : 존·VNet·서브넷 (대기 중인 변경 포함), 컨트롤러, vDC 가 쓰는 항목 표시
//  POST   { connectionId, create, item }      : 만들기(create=true)·고치기
//  DELETE { connectionId, item }              : 지우기
//  PATCH  { connectionId }                    : 대기 중인 변경 모두 버리기 (Proxmox VE 9.1+)
//  적용은 원래 있던 POST /connections/{id}/sdn/apply
//  권한: connection.manage, 고객 vDC 테넌트는 불가
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/api/v1/moavi/sdn/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { NextResponse } from "next/server"

import { audit } from "@/lib/audit"
import { withAudit } from "@/lib/audit/withAudit"
import { getConnectionById } from "@/lib/connections/getConnection"
import { prisma } from "@/lib/db/prisma"
import { createParams, effective, sdnItemSchema, sdnRemoveSchema, updateParams, type SdnItem } from "@/lib/moavi/sdnEdit"
import { pveFetch } from "@/lib/proxmox/client"
import { checkPermission, PERMISSIONS } from "@/lib/rbac"
import { countVnetAttachments } from "@/lib/vdc/sdn"
import { sdnOwnVnets } from "@/lib/vdc/sdnReadScope"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const fail = (error: string, status: number, extra: object = {}) => NextResponse.json({ error, ...extra }, { status })
const message = (e: unknown) => String((e as Error)?.message || e)
const enc = encodeURIComponent

async function open(connectionId: unknown, permission: string): Promise<{ res: Response } | { conn: any; id: string }> {
  if (typeof connectionId !== "string" || !connectionId) return { res: fail("connectionId is required", 400) }
  const denied = await checkPermission(permission as any, "connection", connectionId)
  if (denied) return { res: denied }
  if (await sdnOwnVnets(connectionId)) return { res: fail("Reserved to the administrator of the cluster", 403) }

  return { conn: await getConnectionById(connectionId), id: connectionId }
}

/** 고객 vDC 가 쓰는 존과 VNet: DB 가 주인이라 여기서 바꾸면 어긋남 */
async function managedByVdc(connectionId: string) {
  const [vdcs, vlan, evpn] = await Promise.all([
    prisma.vdc.findMany({ where: { connectionId }, select: { sdnZoneName: true, vnets: { select: { pveName: true, zoneName: true } } } }),
    prisma.sdnVlanZone.findMany({ where: { connectionId }, select: { zoneName: true } }),
    prisma.sdnEvpnZoneMember.findMany({ where: { connectionId }, select: { zone: { select: { zoneName: true } } } }),
  ])
  const vnets = vdcs.flatMap(v => v.vnets)

  return {
    zones: new Set([...vdcs.map(v => v.sdnZoneName), ...vnets.map(v => v.zoneName), ...vlan.map(v => v.zoneName), ...evpn.map(m => m.zone.zoneName)].filter((n): n is string => !!n)),
    vnets: new Set(vnets.map(v => v.pveName)),
  }
}

const list = async (conn: any, path: string) => ((await pveFetch<any[]>(conn, path)) || [])

export async function GET(req: Request) {
  const o = await open(new URL(req.url).searchParams.get("connectionId"), PERMISSIONS.CONNECTION_VIEW)
  if ("res" in o) return o.res
  try {
    const [zones, vnets, controllers, managed] = await Promise.all([
      list(o.conn, "/cluster/sdn/zones?pending=1"), list(o.conn, "/cluster/sdn/vnets?pending=1"), list(o.conn, "/cluster/sdn/controllers").catch(() => []), managedByVdc(o.id),
    ])
    const subnets = await Promise.all(vnets.map(v => list(o.conn, `/cluster/sdn/vnets/${enc(v.vnet)}/subnets?pending=1`).catch(() => [])))

    return NextResponse.json({
      data: {
        zones: zones.map(effective).map(z => ({ ...z, managed: managed.zones.has(z.zone) })),
        vnets: vnets.map((v, i) => ({ ...effective(v), managed: managed.vnets.has(v.vnet), subnets: subnets[i].map(effective) })),
        controllers: controllers.map(c => ({ controller: c.controller, type: c.type })),
      },
    })
  } catch (e) {
    return fail(message(e), 502)
  }
}

async function run(id: string, action: "create" | "update" | "delete", resourceId: string, kind: string, work: () => Promise<unknown>) {
  let error: string | null = null
  try {
    await work()
  } catch (e) {
    error = message(e)
  }
  await audit({ action, category: "sdn", resourceType: `sdn_${kind}`, resourceId, details: { connectionId: id }, status: error ? "failure" : "success", ...(error ? { errorMessage: error } : {}) })

  return error ? fail(error, 502) : NextResponse.json({ data: { ok: true } })
}

const busyWithVdc = () => fail("This network belongs to a customer vDC. Change it on the vDC page.", 409, { code: "vdc" })

async function handlePost(req: Request) {
  const body = await req.json().catch(() => null)
  const o = await open(body?.connectionId, PERMISSIONS.CONNECTION_MANAGE)
  if ("res" in o) return o.res
  const parsed = sdnItemSchema.safeParse(body.item)
  if (!parsed.success) return fail("Invalid value", 400, { fields: [...new Set(parsed.error.issues.flatMap(i => i.code === "invalid_union" ? i.errors.flat() : [i]).map(i => String(i.path[0] ?? "")))] })
  const item: SdnItem = parsed.data
  try {
    const managed = await managedByVdc(o.id)
    if (item.kind === "zone" ? managed.zones.has(item.id) : item.kind === "vnet" ? managed.zones.has(item.zone) || managed.vnets.has(item.id) : managed.vnets.has(item.vnet)) return busyWithVdc()
    const base = item.kind === "subnet" ? `/cluster/sdn/vnets/${enc(item.vnet)}/subnets` : `/cluster/sdn/${item.kind}s`
    const label = item.kind === "subnet" ? `${item.vnet}/${item.cidr}` : item.id
    if (body.create) return run(o.id, "create", label, item.kind, () => pveFetch(o.conn, base, { method: "POST", body: createParams(item) }))

    const rows = (await list(o.conn, `${base}?pending=1`)).map(effective)
    const current = rows.find(r => item.kind === "subnet" ? (r.cidr ?? "") === item.cidr || r.subnet === item.cidr : r[item.kind] === item.id)
    if (!current) return fail(`${label} does not exist`, 404)
    if (item.kind === "zone" && current.type !== item.type) return fail("The type of a zone cannot be changed", 400)
    if (item.kind === "vnet" && managed.zones.has(current.zone)) return busyWithVdc()
    const key = item.kind === "subnet" ? current.subnet : item.id

    return run(o.id, "update", label, item.kind, () => pveFetch(o.conn, `${base}/${enc(key)}`, { method: "PUT", body: updateParams(item, current) }))
  } catch (e) {
    return fail(message(e), 502)
  }
}

async function handleDelete(req: Request) {
  const body = await req.json().catch(() => null)
  const o = await open(body?.connectionId, PERMISSIONS.CONNECTION_MANAGE)
  if ("res" in o) return o.res
  const parsed = sdnRemoveSchema.safeParse(body.item)
  if (!parsed.success) return fail("Invalid value", 400)
  const item = parsed.data
  try {
    const managed = await managedByVdc(o.id)
    if (item.kind === "subnet") {
      if (managed.vnets.has(item.vnet)) return busyWithVdc()

      return run(o.id, "delete", `${item.vnet}/${item.subnetId}`, "subnet", () => pveFetch(o.conn, `/cluster/sdn/vnets/${enc(item.vnet)}/subnets/${enc(item.subnetId)}`, { method: "DELETE" }))
    }
    if ((item.kind === "zone" ? managed.zones : managed.vnets).has(item.id)) return busyWithVdc()
    if (item.kind === "vnet") {
      const guests = await countVnetAttachments(o.conn, item.id)
      if (guests > 0) return fail(`${guests} network card(s) still use ${item.id}`, 409, { code: "inUse", guests })
    }

    return run(o.id, "delete", item.id, item.kind, () => pveFetch(o.conn, `/cluster/sdn/${item.kind}s/${enc(item.id)}`, { method: "DELETE" }))
  } catch (e) {
    return fail(message(e), 502)
  }
}

async function handlePatch(req: Request) {
  const body = await req.json().catch(() => null)
  const o = await open(body?.connectionId, PERMISSIONS.CONNECTION_MANAGE)
  if ("res" in o) return o.res

  return run(o.id, "update", "pending-discarded", "config", () => pveFetch(o.conn, "/cluster/sdn/rollback", { method: "POST" }))
}

export const POST = withAudit({ category: "sdn", resourceType: "moavi_sdn" }, handlePost)
export const DELETE = withAudit({ category: "sdn", resourceType: "moavi_sdn" }, handleDelete)
export const PATCH = withAudit({ category: "sdn", resourceType: "moavi_sdn" }, handlePatch)
