// MOAVI 쿠버네티스 — 두 클러스터 비교
//  GET ?a=<클러스터>&b=<클러스터>   : 다른 것만   [k8s.view]
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/api/v1/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { diff, snapshot } from "@/lib/moavi/kube/compare"
import { fail, failWith, guard, ok } from "@/lib/moavi/kube/server"
import { getCluster, targetOf } from "@/lib/moavi/kube/store"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function GET(req: Request) {
  const g = await guard("k8s.view")
  if ("denied" in g) return g.denied
  const q = new URL(req.url).searchParams
  const [a, b] = await Promise.all([getCluster(g.tenantId, q.get("a") ?? ""), getCluster(g.tenantId, q.get("b") ?? "")])
  if (!a || !b) return fail("Cluster not found", 404)
  if (a.id === b.id) return fail("Invalid value", 400)
  try {
    const [x, y] = await Promise.all([snapshot({ id: a.id, target: targetOf(a) }), snapshot({ id: b.id, target: targetOf(b) })])

    return ok({ rows: diff(x, y), a: { name: a.name, version: x.version }, b: { name: b.name, version: y.version } })
  } catch (e) { return failWith(e) }
}
