// MOAVI 쿠버네티스 — 만들기 기록 하나
//  POST { action: 'resume' }                          : 실패·중단한 곳부터 이어서
//  POST { action: 'add', nodes: [작업 노드] }          : 다 만든 클러스터에 작업 노드 더하기
//  DELETE                                             : 기록 지우기 (VM·클러스터는 그대로. 이 뒤로는 노드를 더할 수 없음)
//  모두 k8s.manage, POST 는 VM 만들기·켜기 권한도
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/api/v1/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { after } from "next/server"
import { z } from "zod"

import { audit } from "@/lib/audit"
import { getConnectionById } from "@/lib/connections/getConnection"
import { addressProblem, buildFail, mayBuild } from "@/lib/moavi/kube/build/access"
import { MAX_NODES, nodeInput, planProblem } from "@/lib/moavi/kube/build/plan"
import { choiceProblem, options } from "@/lib/moavi/kube/build/pve"
import { startBuild } from "@/lib/moavi/kube/build/run"
import { BuildError, dropBuild, getBuild, publicBuild } from "@/lib/moavi/kube/build/store"
import { fail, guard, ok } from "@/lib/moavi/kube/server"
import { checkVmidAgainstTenantRange } from "@/lib/tenant/vmidRange"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
type Ctx = { params: Promise<{ id: string }> }

const body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("resume") }),
  z.object({ action: z.literal("add"), nodes: z.array(nodeInput.extend({ role: z.literal("worker") })).min(1).max(10) }),
])

export async function POST(req: Request, ctx: Ctx) {
  const g = await guard("k8s.manage")
  if ("denied" in g) return g.denied
  const parsed = body.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return fail("Invalid value", 400)
  const v = parsed.data
  try {
    const b = await getBuild(g.tenantId, (await ctx.params).id)
    if (!b) throw new BuildError("missing")
    if (v.action === "resume" && b.status === "done") return ok(publicBuild(b))
    const added = v.action === "add" ? v.nodes : []
    const denied = await mayBuild(b.input.connectionId, (added.length ? added : b.input.nodes).map(n => n.host))
    if (denied) return denied
    if (added.length) {
      if (b.status !== "done") throw new BuildError("notDone")
      const nodes = [...b.input.nodes, ...added]
      if (nodes.length > MAX_NODES) throw new BuildError("tooMany")
      const twice = planProblem({ ...b.input, nodes })
      if (twice) throw new BuildError(twice)
      for (const n of added) {
        const r = await checkVmidAgainstTenantRange(g.tenantId, n.vmid)
        if (!r.ok) return fail(r.error!, r.status ?? 400)
      }
      const problem = choiceProblem({ ...b.input, nodes: added }, await options(await getConnectionById(b.input.connectionId))) ?? (await addressProblem(added))
      if (problem) throw problem
    }
    const next = await startBuild(g.tenantId, b.id, after, x => {
      if (!added.length) return x
      // 그사이 다른 사람이 더했을 수 있어 잠근 채로 한 번 더 봄
      const nodes = [...x.input.nodes, ...added]
      if (x.status !== "done" || planProblem({ ...x.input, nodes })) throw new BuildError("busy")

      return { ...x, input: { ...x.input, nodes }, nodes: { ...x.nodes, ...Object.fromEntries(added.map(n => [n.name, { state: "wait" as const }])) } }
    })
    await audit({ action: "update", category: "kubernetes", resourceType: "kube_build", resourceId: b.id, resourceName: b.input.name, details: { action: v.action, ...(added.length ? { nodes: added.map(n => `${n.name} ${n.host} ${n.vmid} ${n.ip}`) } : {}) }, status: "success" })

    return ok(publicBuild(next))
  } catch (e) {
    return buildFail(e)
  }
}

export async function DELETE(_req: Request, ctx: Ctx) {
  const g = await guard("k8s.manage")
  if ("denied" in g) return g.denied
  try {
    const b = await dropBuild(g.tenantId, (await ctx.params).id)
    if (!b) throw new BuildError("missing")
    await audit({ action: "delete", category: "kubernetes", resourceType: "kube_build", resourceId: b.id, resourceName: b.input.name, status: "success" })

    return ok({ ok: true })
  } catch (e) {
    return buildFail(e)
  }
}
