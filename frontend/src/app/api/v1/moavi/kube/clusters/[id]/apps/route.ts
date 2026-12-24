// MOAVI 쿠버네티스 — 앱 여러 개를 차례로 설치
//  GET                                                    : 진행 기록 (없으면 null)          [k8s.view]
//  POST { op: 'check' | 'install', apps: [{chart, values}] } · { op: 'resume' }              [k8s.manage]
//  DELETE                                                 : 끝난 기록 치우기 (앱은 그대로)    [k8s.manage]
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/api/v1/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { after } from "next/server"
import { z } from "zod"

import { audit } from "@/lib/audit"
import { checkSet, dropRun, getRun, publicRun, resumeSet, startSet, wantedApps } from "@/lib/moavi/kube/helm/sets"
import { HelmError } from "@/lib/moavi/kube/helm/source"
import { fail, failWith, ok, openCluster, readOnlyDenied } from "@/lib/moavi/kube/server"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
type Ctx = { params: Promise<{ id: string }> }

const helmFail = (e: unknown) => (e instanceof HelmError ? fail(e.message, e.code === "setBusy" ? 409 : e.code === "noRun" ? 404 : 400, { code: `helm.${e.code}`, detail: e.message === e.code ? "" : e.message }) : failWith(e))
const body = z.discriminatedUnion("op", [z.object({ op: z.enum(["check", "install"]), apps: wantedApps }), z.object({ op: z.literal("resume") })])

export async function GET(_req: Request, ctx: Ctx) {
  const o = await openCluster((await ctx.params).id, "k8s.view")
  if ("denied" in o) return o.denied
  try {
    const r = await getRun(o.tenantId, o.cluster.id)

    return ok(r && publicRun(r))
  } catch (e) { return failWith(e) }
}

export async function POST(req: Request, ctx: Ctx) {
  const o = await openCluster((await ctx.params).id, "k8s.manage")
  if ("denied" in o) return o.denied
  const parsed = body.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return fail("Invalid value", 400)
  if (o.cluster.readOnly) return readOnlyDenied()
  const v = parsed.data
  try {
    if (v.op === "check") return ok(await checkSet(o.k, v.apps))
    const r = v.op === "install" ? await startSet(o.tenantId, o.cluster.id, v.apps, after) : await resumeSet(o.tenantId, o.cluster.id, after)
    await audit({ action: "create", category: "kubernetes", resourceType: "kube_app_set", resourceId: o.cluster.id, resourceName: o.cluster.name, details: { op: v.op, apps: r.items.map(i => `${i.chart} ${i.version}`) }, status: "success" })

    return ok(publicRun(r), 201)
  } catch (e) { return helmFail(e) }
}

export async function DELETE(_req: Request, ctx: Ctx) {
  const o = await openCluster((await ctx.params).id, "k8s.manage")
  if ("denied" in o) return o.denied
  const row = { action: "delete" as const, category: "kubernetes" as const, resourceType: "kube_app_set", resourceId: o.cluster.id, resourceName: o.cluster.name }
  try {
    await dropRun(o.tenantId, o.cluster.id)
    await audit({ ...row, status: "success" })

    return ok({ ok: true })
  } catch (e) {
    await audit({ ...row, status: "failure", errorMessage: String((e as Error)?.message || e).slice(0, 200) })

    return helmFail(e)
  }
}
