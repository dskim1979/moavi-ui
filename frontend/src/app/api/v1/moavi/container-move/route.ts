// MOAVI 컨테이너(LXC) 다른 클러스터로 옮기기
//  GET  ?connectionId&node&vmid                          : 원본 구성·막는 항목
//       …&targetConnectionId                             : + 대상 서버·빈 번호
//       …&targetConnectionId&targetNode                  : + 대상 저장소·브리지
//  POST { connectionId, node, vmid, targetConnectionId, targetNode, targetVmid, storageMap, bridgeMap, deleteSource, bwlimitKib }
//  권한: 원본 컨테이너와 대상 클러스터 양쪽의 vm.migrate, 관리(provider) 또는 그 클러스터를 가진 MSP 테넌트만
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/api/v1/moavi/container-move/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { NextResponse } from "next/server"
import { z } from "zod"

import { audit } from "@/lib/audit"
import { withAudit } from "@/lib/audit/withAudit"
import { refreshCachedGuests } from "@/lib/cache/guestSetRefresh"
import { getConnectionById } from "@/lib/connections/getConnection"
import { captureReplicationJobs } from "@/lib/migration/ccm-prereqs"
import { buildRemoteMigrateEndpoint } from "@/lib/migration/remoteMigrateEndpoint"
import { checkMigrationTunnel, tunnelTooOldMessage } from "@/lib/migration/tunnelVersion"
import { mapping, moveBlockers, moveParams, readContainer, type MoveFacts } from "@/lib/moavi/containerMove"
import { pveFetch } from "@/lib/proxmox/client"
import { buildVmResourceId, checkPermission, PERMISSIONS } from "@/lib/rbac"
import { getCurrentTenantId } from "@/lib/tenant"
import { canMigrateConnections, getTenantInfrastructureScope } from "@/lib/tenant/infraScope"
import { findVdcByPool } from "@/lib/vdc/move/context"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const NODE = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9-]{0,62}$/)
const VMID = z.coerce.number().int().min(100).max(999999999)
const sourceSchema = z.object({ connectionId: z.string().min(1).max(100), node: NODE, vmid: VMID })
const viewSchema = sourceSchema.extend({ targetConnectionId: z.string().min(1).max(100).optional(), targetNode: NODE.optional() })
const moveSchema = sourceSchema.extend({
  targetConnectionId: z.string().min(1).max(100), targetNode: NODE, targetVmid: VMID,
  storageMap: z.record(z.string(), z.string()), bridgeMap: z.record(z.string(), z.string()),
  deleteSource: z.boolean().default(false), bwlimitKib: z.number().int().min(1).max(100_000_000).optional(),
})

const fail = (error: string, status: number, extra: object = {}) => NextResponse.json({ error, ...extra }, { status })
const message = (e: unknown) => String((e as Error)?.message || e).replace(/[\r\n]/g, " ")
const enc = encodeURIComponent

async function refuse(v: { connectionId: string; node: string; vmid: number; targetConnectionId?: string }) {
  const denied = await checkPermission(PERMISSIONS.VM_MIGRATE, "vm", buildVmResourceId(v.connectionId, v.node, "lxc", String(v.vmid)))
  if (denied) return denied
  const infra = await getTenantInfrastructureScope(await getCurrentTenantId())
  const touched = v.targetConnectionId ? [v.connectionId, v.targetConnectionId] : [v.connectionId]
  if (!canMigrateConnections(infra, ...touched)) return fail("Only the provider or the tenant that owns both clusters can move a container", 403, { code: "owner" })
  if (v.targetConnectionId === v.connectionId) return fail("The target must be another cluster", 400, { code: "sameCluster" })

  return v.targetConnectionId ? checkPermission(PERMISSIONS.VM_MIGRATE, "connection", v.targetConnectionId) : null
}

/** 원본 상태. 하나라도 못 읽으면 던짐: 확인하지 못한 채 시작하지 않음 */
async function readFacts(conn: any, connectionId: string, node: string, vmid: number): Promise<MoveFacts & { name: string }> {
  const base = `/nodes/${enc(node)}/lxc/${vmid}`
  const [config, status, snapshots, jobs, guests] = await Promise.all([
    pveFetch<Record<string, unknown>>(conn, `${base}/config`),
    pveFetch<any>(conn, `${base}/status/current`),
    pveFetch<any[]>(conn, `${base}/snapshot`),
    captureReplicationJobs(conn, vmid),
    pveFetch<any[]>(conn, "/cluster/resources?type=vm"),
  ])
  const pool = guests?.find(g => Number(g?.vmid) === vmid)?.pool

  return {
    shape: readContainer(config || {}), name: String(config?.hostname || vmid), running: status?.status === "running", haManaged: !!status?.ha?.managed,
    replicated: jobs.length > 0, snapshots: (snapshots || []).map(s => String(s?.name)).filter(n => n !== "current"),
    inVdc: !!pool && !!(await findVdcByPool(connectionId, String(pool))),
  }
}

async function readTarget(conn: any, node?: string) {
  const nodes = ((await pveFetch<any[]>(conn, "/nodes")) || []).map(n => ({ node: String(n.node), online: n.status === "online" }))
  if (!node) return { nodes, storages: [], bridges: [] }
  if (!nodes.some(n => n.node === node && n.online)) throw new Error(`${node} is not an online node of the target cluster`)
  const [storages, networks] = await Promise.all([
    pveFetch<any[]>(conn, `/nodes/${enc(node)}/storage?content=rootdir&enabled=1`),
    pveFetch<any[]>(conn, `/nodes/${enc(node)}/network?type=any_bridge`),
  ])

  return {
    nodes,
    storages: (storages || []).filter(s => s.active !== 0).map(s => ({ storage: String(s.storage), type: String(s.type || ""), avail: Number(s.avail) || 0 })),
    bridges: (networks || []).map(n => String(n.iface)).sort(),
  }
}

async function vmidInUse(conn: any, vmid: number): Promise<boolean> {
  const guests = (await pveFetch<any[]>(conn, "/cluster/resources?type=vm")) || []

  return guests.some(g => Number(g?.vmid) === vmid)
}

export async function GET(req: Request) {
  const parsed = viewSchema.safeParse(Object.fromEntries(new URL(req.url).searchParams))
  if (!parsed.success) return fail("Invalid request", 400)
  const v = parsed.data
  const refused = await refuse(v)
  if (refused) return refused
  try {
    const facts = await readFacts(await getConnectionById(v.connectionId), v.connectionId, v.node, v.vmid)
    const data: Record<string, unknown> = {
      source: { name: facts.name, running: facts.running, storages: facts.shape.storages, bridges: facts.shape.bridges }, blockers: moveBlockers(facts),
    }
    if (v.targetConnectionId) {
      const conn = await getConnectionById(v.targetConnectionId)
      const [target, sameTaken, nextId] = await Promise.all([readTarget(conn, v.targetNode), vmidInUse(conn, v.vmid), pveFetch<any>(conn, "/cluster/nextid")])
      data.target = { ...target, vmid: sameTaken ? Number(nextId) : v.vmid }
    }

    return NextResponse.json({ data })
  } catch (e) {
    return fail(message(e), 502)
  }
}

/** 작업이 끝날 때까지 지켜보다가 두 클러스터의 목록을 새로 읽음 (화면을 닫아도) */
async function refreshWhenDone(conn: any, v: z.infer<typeof moveSchema>, upid: string, target: any) {
  const deadline = Date.now() + 12 * 3600_000
  while (Date.now() < deadline) {
    await new Promise(r => setTimeout(r, 5000))
    const s = await pveFetch<any>(conn, `/nodes/${enc(v.node)}/tasks/${enc(upid)}/status`).catch(() => null)
    if (s?.status !== "stopped") continue
    if (s.exitstatus === "OK") await refreshCachedGuests(v.targetConnectionId, target, { type: "lxc", vmid: v.targetVmid })
    await refreshCachedGuests(v.connectionId, conn)

    return
  }
}

async function handlePost(req: Request) {
  const parsed = moveSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return fail("Invalid request", 400)
  const v = parsed.data
  const refused = await refuse(v)
  if (refused) return refused

  try {
    const [conn, targetConn] = await Promise.all([getConnectionById(v.connectionId), getConnectionById(v.targetConnectionId)])
    const [facts, target, taken] = await Promise.all([
      readFacts(conn, v.connectionId, v.node, v.vmid), readTarget(targetConn, v.targetNode), vmidInUse(targetConn, v.targetVmid),
    ])
    const blockers = moveBlockers(facts)
    if (blockers.length) return fail("The container cannot be moved yet", 409, { code: "blocked", blockers })
    if (taken) return fail(`Number ${v.targetVmid} is already used on the target cluster`, 409, { code: "vmidUsed", vmid: v.targetVmid })
    const storage = mapping(facts.shape.storages, v.storageMap, target.storages.map(s => s.storage))
    const bridge = mapping(facts.shape.bridges, v.bridgeMap, target.bridges)
    if (storage === null || bridge === null) return fail("Choose a target for every storage and network", 400, { code: "mapping" })

    const tunnel = await checkMigrationTunnel("lxc", { conn, node: v.node }, { conn: targetConn, node: v.targetNode })
    if (tunnel) return fail(tunnelTooOldMessage(tunnel), 409)
    const endpoint = await buildRemoteMigrateEndpoint(targetConn, v.targetNode)
    if (!endpoint.ok) return fail(endpoint.error, 400)

    // 네트워크가 없는 컨테이너도 target-bridge 는 필수 값 (쓰이지 않음)
    const params = moveParams(endpoint.endpoint, storage, bridge || target.bridges[0] || "vmbr0", { ...v, running: facts.running })
    const upid = await pveFetch<string>(conn, `/nodes/${enc(v.node)}/lxc/${v.vmid}/remote_migrate`, {
      method: "POST", body: params.toString(), headers: { "Content-Type": "application/x-www-form-urlencoded" },
    })
    await audit({
      action: "migrate", category: "containers", resourceType: "lxc", resourceId: String(v.vmid), resourceName: facts.name,
      details: { connectionId: v.connectionId, sourceNode: v.node, targetCluster: targetConn.name, targetNode: v.targetNode, targetVmid: v.targetVmid, restart: facts.running, deleteSource: v.deleteSource },
    })
    void refreshWhenDone(conn, v, upid, targetConn).catch(() => undefined)

    return NextResponse.json({ data: { upid } })
  } catch (e) {
    return fail(message(e), 502)
  }
}

export const POST = withAudit({ category: "migration", resourceType: "moavi_container_move" }, handlePost)
