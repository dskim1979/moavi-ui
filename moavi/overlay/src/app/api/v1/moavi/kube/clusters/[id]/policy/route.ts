// MOAVI 쿠버네티스 — 클러스터 정책 (들어오는 앱이 지켜야 할 규칙)
//  GET                       : 규칙, 빼 둔 네임스페이스, 지금 어긴 앱   [k8s.view]
//  POST { rules, skip }      : 규칙을 켜고 끄거나 알리기·막기를 바꿈     [k8s.manage]
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/api/v1/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { audit } from "@/lib/audit"
import { fail, failWith, ok, openCluster, readOnlyDenied } from "@/lib/moavi/kube/server"
import { applyPolicies, PolicyError, policyInput, policyView } from "@/lib/moavi/kube/policy"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
type Ctx = { params: Promise<{ id: string }> }

const policyFail = (e: unknown) => (e instanceof PolicyError ? fail(e.message, 400, { code: `policy.${e.code}` }) : failWith(e))

export async function GET(_req: Request, ctx: Ctx) {
  const o = await openCluster((await ctx.params).id, "k8s.view")
  if ("denied" in o) return o.denied
  try { return ok(await policyView(o.k)) } catch (e) { return policyFail(e) }
}

export async function POST(req: Request, ctx: Ctx) {
  const o = await openCluster((await ctx.params).id, "k8s.manage")
  if ("denied" in o) return o.denied
  const parsed = policyInput.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return fail("Invalid value", 400, { code: `policy.${parsed.error.issues[0]?.message === "registries" || parsed.error.issues[0]?.message === "label" ? parsed.error.issues[0].message : "invalid"}` })
  const details = { rules: parsed.data.rules.map(r => `${r.id}=${r.mode}`), skip: parsed.data.skip }
  const row = (error?: string) => audit({ action: "update", category: "kubernetes", resourceType: "kube_policy", resourceId: o.cluster.id, resourceName: o.cluster.name, details, status: error ? "failure" : "success", ...(error ? { errorMessage: error.slice(0, 500) } : {}) })
  if (o.cluster.readOnly) { await row("View only"); return readOnlyDenied() }
  try {
    await applyPolicies(o.k, parsed.data)
    await row()

    return ok({ ok: true })
  } catch (e) {
    await row((e as Error).message)

    return policyFail(e)
  }
}
