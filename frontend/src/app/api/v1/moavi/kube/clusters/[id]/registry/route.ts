// MOAVI 쿠버네티스 — 이미지 저장소 로그인
//  GET                                   : 저장소와 쓰는 네임스페이스 (비밀번호는 돌려주지 않음)   [k8s.view]
//  POST { op: "set", ... } | { op: "remove", name, namespaces? }                              [k8s.manage]
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/api/v1/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { audit } from "@/lib/audit"
import { fail, failWith, ok, openCluster, readOnlyDenied } from "@/lib/moavi/kube/server"
import { applyRegistry, registryInput, registryRemove, registryView, removeRegistry } from "@/lib/moavi/kube/registry"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
type Ctx = { params: Promise<{ id: string }> }

export async function GET(_req: Request, ctx: Ctx) {
  const o = await openCluster((await ctx.params).id, "k8s.view")
  if ("denied" in o) return o.denied
  try { return ok(await registryView(o.k)) } catch (e) { return failWith(e) }
}

export async function POST(req: Request, ctx: Ctx) {
  const o = await openCluster((await ctx.params).id, "k8s.manage")
  if ("denied" in o) return o.denied
  const body = await req.json().catch(() => null)
  const set = body?.op === "set"
  const parsed = set ? registryInput.safeParse(body) : body?.op === "remove" ? registryRemove.safeParse(body) : null
  if (!parsed?.success) return fail("Invalid value", 400, { code: `registry.${["server", "user"].includes(String(parsed?.error?.issues[0]?.message)) ? parsed!.error!.issues[0].message : "invalid"}` })
  const v = parsed.data as any
  // 비밀번호는 감사 기록에도 남기지 않음
  const details = set ? { name: v.name, server: v.server, user: v.user, namespaces: v.namespaces, attach: v.attach } : { name: v.name, namespaces: v.namespaces ?? "all" }
  const row = (error?: string) => audit({ action: set ? "update" : "delete", category: "kubernetes", resourceType: "kube_registry", resourceId: o.cluster.id, resourceName: `${o.cluster.name}/${v.name}`, details, status: error ? "failure" : "success", ...(error ? { errorMessage: error.slice(0, 500) } : {}) })
  if (o.cluster.readOnly) { await row("View only"); return readOnlyDenied() }
  try {
    await (set ? applyRegistry(o.k, v) : removeRegistry(o.k, v))
    await row()

    return ok({ ok: true })
  } catch (e) {
    await row((e as Error).message)

    return failWith(e)
  }
}
