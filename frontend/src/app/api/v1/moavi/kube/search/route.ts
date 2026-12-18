// MOAVI 쿠버네티스 — 모든 클러스터에서 찾기
//  GET ?q=이름 | key=value | image:이름   [k8s.view]
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/api/v1/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { parseQuery, searchAll } from "@/lib/moavi/kube/search"
import { fail, failWith, guard, ok } from "@/lib/moavi/kube/server"
import { listClusters } from "@/lib/moavi/kube/store"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function GET(req: Request) {
  const g = await guard("k8s.view")
  if ("denied" in g) return g.denied
  const q = parseQuery(new URL(req.url).searchParams.get("q") ?? "")
  if (!q) return fail("Invalid value", 400, { code: "search.query" })
  try { return ok(await searchAll(await listClusters(g.tenantId), q)) } catch (e) { return failWith(e) }
}
