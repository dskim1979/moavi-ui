// MOAVI 쿠버네티스 — GET: 서버 → VM → 쿠버네티스 노드 → 파드 연결과 서버 한 대 쏠림 경고 (k8s.view + 연결 보기)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/api/v1/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { checkPermission, PERMISSIONS } from "@/lib/rbac"
import { kubeList } from "@/lib/moavi/kube/client"
import { appUse } from "@/lib/moavi/kube/model"
import { findRisks, matchNodes } from "@/lib/moavi/kube/placement"
import { failWith, findVms, ok, openCluster } from "@/lib/moavi/kube/server"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const o = await openCluster((await ctx.params).id, "k8s.view")
  if ("denied" in o) return o.denied
  const denied = await checkPermission(PERMISSIONS.NODE_VIEW, "global", "*")
  if (denied) return denied
  try {
    const [nodes, pods] = await Promise.all([kubeList(o.k, "/api/v1/nodes"), kubeList(o.k, "/api/v1/pods", 20_000)])
    const { vms, unreadable } = await findVms(o.cluster, nodes.items)
    const places = matchNodes(nodes.items, pods.items, vms)

    return ok({ places, risks: findRisks(places, pods.items), unreadable, apps: appUse(pods.items) })
  } catch (e) {
    return failWith(e)
  }
}
