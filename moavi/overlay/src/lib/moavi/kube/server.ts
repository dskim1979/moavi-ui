// MOAVI 쿠버네티스 — API route 들이 함께 쓰는 것: 라이선스·권한 확인, 클러스터 열기, 오류 응답, 노드가 도는 VM 찾기
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { NextResponse } from "next/server"

import { audit } from "@/lib/audit"
import { requireFeature } from "@/lib/auth/requireEnterprise"
import { getConnectionById } from "@/lib/connections/getConnection"
import { checkPermission } from "@/lib/rbac"
import { pveFetch } from "@/lib/proxmox/client"
import { MOAVI_KUBERNETES_FEATURE } from "@/lib/moavi/edition"
import { getCurrentTenantId, getTenantConnectionIds } from "@/lib/tenant"
import { denyIaasTenant } from "@/lib/tenant/iaasGuard"
import { prisma } from "@/lib/db/prisma"

import { KubeError, type Kube } from "./client"
import { KubeconfigError } from "./kubeconfig"
import { nodeView } from "./model"
import { swapUuid, type Vm } from "./placement"
import { getCluster, KubeStoreError, targetOf, type KubeCluster } from "./store"

export type KubePermission = "k8s.view" | "k8s.manage" | "k8s.exec"
export const ok = (data: unknown, status = 200) => NextResponse.json({ data }, { status })
export const fail = (error: string, status: number, extra: object = {}) => NextResponse.json({ error, ...extra }, { status })

/** 조회 전용 클러스터에서 막힌 요청 */
export const readOnlyDenied = () => fail("This cluster is set to view only in MOAVI", 403, { code: "readOnly" })

export function failWith(e: unknown) {
  if (e instanceof KubeconfigError) return fail(e.message, 400, { code: `kubeconfig.${e.code}` })
  if (e instanceof KubeStoreError) return fail(e.message, e.code === "missing" ? 404 : 409, { code: `store.${e.code}` })
  if (e instanceof KubeError) return fail(e.message, e.status, { code: e.reason })
  console.error("[moavi-kube]", String((e as Error)?.message || e).slice(0, 300))

  return fail("Internal error", 500)
}

export async function guard(permission: KubePermission): Promise<{ denied: Response } | { tenantId: string }> {
  const unlicensed = await requireFeature(MOAVI_KUBERNETES_FEATURE)
  if (unlicensed) return { denied: unlicensed }
  const denied = (await denyIaasTenant()) ?? (await checkPermission(permission, "global", "*"))
  if (!denied) return { tenantId: await getCurrentTenantId() }
  // 요청 내용은 남기지 않음: kubeconfig·시크릿 값이 들어 있을 수 있음 (withAudit 를 쓰지 않는 이유)
  if (denied.status === 403 && permission !== "k8s.view") await audit({ action: "update", category: "kubernetes", resourceType: "kube_access", resourceId: permission, status: "failure", errorMessage: "Permission denied" })

  return { denied }
}

export async function openCluster(id: string, permission: KubePermission): Promise<{ denied: Response } | { tenantId: string; cluster: KubeCluster; k: Kube }> {
  const g = await guard(permission)
  if ("denied" in g) return g
  const cluster = await getCluster(g.tenantId, id)
  if (!cluster) return { denied: fail("Cluster not found", 404) }

  return { tenantId: g.tenantId, cluster, k: { id: cluster.id, target: targetOf(cluster) } }
}

const uuidOf = (cfg: any) => /uuid=([0-9a-f-]{36})/i.exec(String(cfg?.smbios1 ?? ""))?.[1]?.toLowerCase()

/** 쿠버네티스 노드로 보이는 VM: 이름이 맞는 것을 먼저 보고, 못 찾은 노드가 있을 때만 나머지 VM 의 uuid 를 훑음 */
export async function findVms(cluster: KubeCluster, nodes: any[]): Promise<{ vms: Vm[]; unreadable: string[] }> {
  const allowed = await getTenantConnectionIds()
  const ids = (cluster.connectionIds.length ? cluster.connectionIds : [...allowed]).filter(id => allowed.has(id))
  const rows = await prisma.connection.findMany({ where: { id: { in: ids }, type: "pve" }, select: { id: true, name: true } })
  const want = new Map(nodes.map(n => { const v = nodeView(n); return [v.name.split(".")[0].toLowerCase(), v.uuid] }))
  const open = new Set([...want.values()].filter(Boolean))
  const vms: Vm[] = []
  const unreadable: string[] = []
  await Promise.all(rows.map(async c => {
    try {
      const conn = await getConnectionById(c.id)
      const list = ((await pveFetch<any[]>(conn, "/cluster/resources?type=vm")) ?? []).filter(v => v.type === "qemu" && v.template !== 1)
        .map(v => ({ connectionId: c.id, cluster: c.name, host: String(v.node), vmid: Number(v.vmid), name: String(v.name ?? ""), status: String(v.status ?? "") } as Vm))
      const named = (v: Vm) => want.has(v.name.split(".")[0].toLowerCase())
      for (const group of [list.filter(named), list.filter(v => !named(v))]) {
        for (let i = 0; i < group.length && open.size; i += 10) {
          await Promise.all(group.slice(i, i + 10).map(async v => {
            v.uuid = uuidOf(await pveFetch(conn, `/nodes/${encodeURIComponent(v.host)}/qemu/${v.vmid}/config`).catch(() => null))
            if (v.uuid) { open.delete(v.uuid); open.delete(swapUuid(v.uuid)) }
          }))
        }
      }
      vms.push(...list)
    } catch {
      unreadable.push(c.name)
    }
  }))

  return { vms, unreadable }
}
