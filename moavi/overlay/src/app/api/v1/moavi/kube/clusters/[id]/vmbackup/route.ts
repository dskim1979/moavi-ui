// MOAVI 쿠버네티스 — GET: 노드 VM 백업 상태 (k8s.view + 연결 보기)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/api/v1/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { getConnectionById } from "@/lib/connections/getConnection"
import { pveFetch } from "@/lib/proxmox/client"
import { checkPermission, PERMISSIONS } from "@/lib/rbac"
import { kubeList } from "@/lib/moavi/kube/client"
import { matchNodes } from "@/lib/moavi/kube/placement"
import { failWith, findVms, ok, openCluster } from "@/lib/moavi/kube/server"
import { vmBackups } from "@/lib/moavi/kube/vmbackup"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const o = await openCluster((await ctx.params).id, "k8s.view")
  if ("denied" in o) return o.denied
  const denied = await checkPermission(PERMISSIONS.NODE_VIEW, "global", "*")
  if (denied) return denied
  try {
    const nodes = await kubeList(o.k, "/api/v1/nodes")
    const { vms, unreadable } = await findVms(o.cluster, nodes.items)
    const places = matchNodes(nodes.items, [], vms)
    const conns = new Map<string, Promise<any>>()
    const get = async <T,>(id: string, path: string) => { if (!conns.has(id)) conns.set(id, getConnectionById(id)); return pveFetch<T>(await conns.get(id), path) as Promise<T> }

    return ok({ rows: await vmBackups(places, get), unreadable })
  } catch (e) {
    return failWith(e)
  }
}
