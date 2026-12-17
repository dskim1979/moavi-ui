// MOAVI 쿠버네티스 — 클러스터 하나
//  GET    ?view=<보기>&…            : lib/moavi/kube/views.ts 의 보기, costs(비용), access(개인 접속 목록)   [k8s.view / access 는 k8s.manage]
//  POST   { action, input }          : lib/moavi/kube/actions.ts 의 작업                                       [k8s.manage]
//  PATCH  { name?, connectionIds?, podAccess?, readOnly?, rates?, notify?, kubeconfig?, context? } · DELETE                        [k8s.manage]
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/api/v1/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { z } from "zod"

import { audit } from "@/lib/audit"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth/config"
import { ACTIONS, listAccess, type ActionName } from "@/lib/moavi/kube/actions"
import { forgetAgent, kube } from "@/lib/moavi/kube/client"
import { parseKubeconfig } from "@/lib/moavi/kube/kubeconfig"
import { fail, failWith, ok, openCluster, readOnlyDenied } from "@/lib/moavi/kube/server"
import { DEFAULT_RATES, publicCluster, removeCluster, updateCluster } from "@/lib/moavi/kube/store"
import { costs, VIEWS } from "@/lib/moavi/kube/views"
import { getTenantConnectionIds } from "@/lib/tenant"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
type Ctx = { params: Promise<{ id: string }> }

export async function GET(req: Request, ctx: Ctx) {
  const q = new URL(req.url).searchParams
  const view = q.get("view") ?? "overview"
  const o = await openCluster((await ctx.params).id, view === "access" ? "k8s.manage" : "k8s.view")
  if ("denied" in o) return o.denied
  try {
    if (view === "costs") return ok(await costs(o.k, o.cluster.rates ?? DEFAULT_RATES))
    if (view === "access") return ok({ rows: await listAccess(o.k) })
    if (!Object.hasOwn(VIEWS, view)) return fail("Unknown view", 404)

    return ok(await VIEWS[view](o.k, q))
  } catch (e) {
    return failWith(e)
  }
}

export async function POST(req: Request, ctx: Ctx) {
  const o = await openCluster((await ctx.params).id, "k8s.manage")
  if ("denied" in o) return o.denied
  const body = await req.json().catch(() => null)
  if (typeof body?.action !== "string" || !Object.hasOwn(ACTIONS, body.action)) return fail("Unknown action", 404)
  const action = body.action as ActionName
  // 조회 전용: 미리 보기(dryRun)도 클러스터에 쓰기 요청을 보내므로 함께 막음. 나간 접속을 회수하는 것만 남겨 둠
  if (o.cluster.readOnly && action !== "accessRevoke") {
    await audit({ action: "update", category: "kubernetes", resourceType: `kube_${action}`, resourceId: o.cluster.id, resourceName: o.cluster.name, status: "failure", errorMessage: "View only" })

    return readOnlyDenied()
  }
  const def = ACTIONS[action] as any
  const parsed = def.input.safeParse(body.input)
  if (!parsed.success) return fail("Invalid value", 400, { fields: [...new Set(parsed.error.issues.map((i: any) => i.path.join(".")))] })
  const session = await getServerSession(authOptions)
  let error: unknown = null
  let data: any = null
  try {
    data = await def.run(o.k, parsed.data, { user: session?.user?.email ?? "" })
  } catch (e) {
    error = e
  }
  // 미리 보기는 바꾸는 것이 없음. YAML 은 내용(비밀일 수 있음) 대신 무엇을 바꿨는지만
  if (!(action === "apply" && parsed.data.dryRun)) {
    const results = action === "apply" ? (data?.results ?? []).map((r: any) => `${r.target}: ${r.result}`) : undefined
    const failed = error ? (error as Error).message : (data?.results ?? []).find((r: any) => r.result === "failed")?.error
    await audit({
      action: action === "remove" || action === "backupDelete" || action === "accessRevoke" ? "delete" : "update", category: "kubernetes", resourceType: `kube_${action}`, resourceId: o.cluster.id, resourceName: `${o.cluster.name}: ${def.target(parsed.data)}`,
      details: { action, ...(results ? { results } : {}) }, status: failed ? "failure" : "success", ...(failed ? { errorMessage: String(failed).slice(0, 500) } : {}),
    })
  }
  if (error) return failWith(error)

  // 바꾼 자원을 통째로 돌려주지 않음 (시크릿이면 값이 들어 있음)
  return ok(["apply", "drain", "accessIssue"].includes(action) ? data : { ok: true })
}

const rate = z.number().min(0).max(1_000_000_000)
const patchBody = z.object({
  name: z.string().trim().min(1).max(60).optional(), connectionIds: z.array(z.string().max(64)).max(100).optional(), podAccess: z.boolean().optional(), readOnly: z.boolean().optional(),
  notify: z.object({ mail: z.boolean(), event: z.boolean() }).optional(),
  rates: z.object({ cpuHour: rate, memGbHour: rate, storageGbMonth: rate, currency: z.string().max(5) }).optional(), kubeconfig: z.string().max(512 * 1024).optional(), context: z.string().max(253).optional(),
})

export async function PATCH(req: Request, ctx: Ctx) {
  const o = await openCluster((await ctx.params).id, "k8s.manage")
  if ("denied" in o) return o.denied
  const parsed = patchBody.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return fail("Invalid value", 400)
  const { kubeconfig, context, ...patch } = parsed.data
  try {
    const allowed = await getTenantConnectionIds()
    if (patch.connectionIds?.some(id => !allowed.has(id))) return fail("Connection not found", 404)
    const target = kubeconfig ? parseKubeconfig(kubeconfig, context) : undefined
    if (target) {
      const probe = { id: `check-${crypto.randomUUID()}`, target }
      try { await kube(probe, "/api/v1/namespaces?limit=1", { timeoutMs: 8000 }) } finally { forgetAgent(probe.id) }
    }
    const c = await updateCluster(o.tenantId, o.cluster.id, patch, target)
    if (target) forgetAgent(c.id)
    await audit({ action: "update", category: "kubernetes", resourceType: "kube_cluster", resourceId: c.id, resourceName: c.name, details: { ...patch, ...(target ? { credentialsReplaced: true } : {}) }, status: "success" })

    return ok(publicCluster(c))
  } catch (e) {
    return failWith(e)
  }
}

/** MOAVI 에서 빼기만 함: 클러스터 안은 건드리지 않음 */
export async function DELETE(_req: Request, ctx: Ctx) {
  const o = await openCluster((await ctx.params).id, "k8s.manage")
  if ("denied" in o) return o.denied
  try {
    await removeCluster(o.tenantId, o.cluster.id)
    forgetAgent(o.cluster.id)
    await audit({ action: "delete", category: "kubernetes", resourceType: "kube_cluster", resourceId: o.cluster.id, resourceName: o.cluster.name, status: "success" })

    return ok({ ok: true })
  } catch (e) {
    return failWith(e)
  }
}
