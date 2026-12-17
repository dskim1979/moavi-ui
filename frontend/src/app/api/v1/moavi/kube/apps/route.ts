// MOAVI 쿠버네티스 — 모든 클러스터에 설치된 앱을 한 번에 (앱 현황 표)
//  GET [k8s.view]. 닿지 않는 클러스터는 기다리지 않고 그렇다고 알림
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/api/v1/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import type { Release } from "@/lib/moavi/kube/addons"
import { failWith, guard, ok } from "@/lib/moavi/kube/server"
import { listClusters, targetOf } from "@/lib/moavi/kube/store"
import { VIEWS } from "@/lib/moavi/kube/views"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
const WAIT_MS = 20_000

export async function GET() {
  const g = await guard("k8s.view")
  if ("denied" in g) return g.denied
  try {
    const rows = await listClusters(g.tenantId)

    return ok(await Promise.all(rows.map(async c => {
      const base = { id: c.id, name: c.name, readOnly: !!c.readOnly }
      let timer: ReturnType<typeof setTimeout> | undefined
      try {
        const v = await Promise.race([VIEWS.helm({ id: c.id, target: targetOf(c) }, new URLSearchParams()) as Promise<{ denied: boolean; releases: Release[] }>, new Promise<never>((_, no) => { timer = setTimeout(() => no(new Error("timeout")), WAIT_MS) })])

        return { ...base, state: v.denied ? "denied" : "ok", apps: v.releases.map(r => ({ name: r.name, namespace: r.namespace, chart: r.chart, version: r.chartVersion, status: r.status })) }
      } catch { return { ...base, state: "down", apps: [] } } finally { clearTimeout(timer) }
    })))
  } catch (e) { return failWith(e) }
}
