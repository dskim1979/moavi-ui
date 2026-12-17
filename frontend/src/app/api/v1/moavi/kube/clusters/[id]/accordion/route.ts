// MOAVI 쿠버네티스 — GET: 아코디언이 관리하는 클러스터에서 읽은 것 (콘솔 주소, 노드, 자체 백업 작업, 알림)   [k8s.view]
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/api/v1/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { accordionView } from "@/lib/moavi/kube/accordion"
import { failWith, ok, openCluster } from "@/lib/moavi/kube/server"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const o = await openCluster((await ctx.params).id, "k8s.view")
  if ("denied" in o) return o.denied
  try { return ok(await accordionView(o.k)) } catch (e) { return failWith(e) }
}
