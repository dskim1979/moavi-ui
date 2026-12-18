// MOAVI 쿠버네티스 — CIS 노드 점검 (kube-bench)
//  GET    : 노드마다 점검 결과 (고칠 것만)     [k8s.view]
//  POST   : 모든 노드에서 점검을 새로 시작      [k8s.manage]
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/api/v1/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { audit } from "@/lib/audit"
import { cisView, runCis } from "@/lib/moavi/kube/cis"
import { failWith, ok, openCluster, readOnlyDenied } from "@/lib/moavi/kube/server"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
type Ctx = { params: Promise<{ id: string }> }

export async function GET(_req: Request, ctx: Ctx) {
  const o = await openCluster((await ctx.params).id, "k8s.view")
  if ("denied" in o) return o.denied
  try { return ok(await cisView(o.k)) } catch (e) { return failWith(e) }
}

export async function POST(_req: Request, ctx: Ctx) {
  const o = await openCluster((await ctx.params).id, "k8s.manage")
  if ("denied" in o) return o.denied
  const row = (details: object, error?: string) => audit({ action: "create", category: "kubernetes", resourceType: "kube_cis", resourceId: o.cluster.id, resourceName: o.cluster.name, details, status: error ? "failure" : "success", ...(error ? { errorMessage: error.slice(0, 500) } : {}) })
  if (o.cluster.readOnly) { await row({}, "View only"); return readOnlyDenied() }
  try {
    const nodes = await runCis(o.k)
    await row({ nodes })

    return ok({ nodes })
  } catch (e) {
    await row({}, (e as Error).message)

    return failWith(e)
  }
}
