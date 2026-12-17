// MOAVI 쿠버네티스 — GET: 서버·노드가 멈춰 앱이 영향을 받은 기록 (지금 것과 최근 10개)   [k8s.view + 노드 보기]
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/api/v1/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { outagesOf } from "@/lib/moavi/kube/outage"
import { failWith, ok, openCluster } from "@/lib/moavi/kube/server"
import { checkPermission, PERMISSIONS } from "@/lib/rbac"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const o = await openCluster((await ctx.params).id, "k8s.view")
  if ("denied" in o) return o.denied
  const denied = await checkPermission(PERMISSIONS.NODE_VIEW, "global", "*")
  if (denied) return denied
  try { return ok(await outagesOf(o.tenantId, o.cluster.id)) } catch (e) { return failWith(e) }
}
