// MOAVI 쿠버네티스 — 대시보드
//  GET                        : 모든 클러스터의 지금 상태. 닿지 않는 클러스터는 state 가 null
//  GET ?trend=<클러스터>&range= : 그 클러스터의 CPU·메모리 추이
//  권한: k8s.view
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/api/v1/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { dashboard, trendOf } from "@/lib/moavi/kube/dashboard"
import { failWith, guard, ok, openCluster } from "@/lib/moavi/kube/server"
import { listClusters } from "@/lib/moavi/kube/store"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function GET(req: Request) {
  const q = new URL(req.url).searchParams
  const id = q.get("trend")
  try {
    if (id) {
      const o = await openCluster(id, "k8s.view")
      if ("denied" in o) return o.denied

      return ok(await trendOf(o.cluster, q.get("range") ?? "6h"))
    }
    const g = await guard("k8s.view")
    if ("denied" in g) return g.denied

    return ok(await dashboard(await listClusters(g.tenantId)))
  } catch (e) { return failWith(e) }
}
