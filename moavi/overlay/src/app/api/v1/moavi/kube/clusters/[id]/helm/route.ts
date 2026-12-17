// MOAVI 쿠버네티스 — 앱 설치 (Helm). 모두 k8s.manage, 조회 전용 클러스터에서는 막음
//  POST { op: 'list', url, chart? }                                  : 저장소의 차트들 / 차트의 버전들
//       { op: 'chart', ref }                                         : 차트 설명과 기본 설정값
//       { op: 'current', ns, release }                               : 설치된 앱의 설정값(비밀은 가림)과 출처
//       { op: 'preview', ref, ns, release, values, upgrade }         : 클러스터에 물어 본 미리 보기 (바꾸는 것 없음)
//       { op: 'apply', …preview, sha }                               : 설치·바꾸기. sha 는 미리 본 차트의 해시
//       { op: 'rollback', ns, release, revision } · { op: 'removal' | 'uninstall', ns, release }
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/api/v1/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import yaml from "js-yaml"
import { after } from "next/server"
import { z } from "zod"

import { audit } from "@/lib/audit"
import { releaseView } from "@/lib/moavi/kube/addons"
import { assertOurs, current, inProgress, parseValues, previewOf, scrub, upgradeArgs } from "@/lib/moavi/kube/helm/ops"
import { maskValues, removalOf, secretsIn } from "@/lib/moavi/kube/helm/plan"
import { loginFor } from "@/lib/moavi/kube/helm/repos"
import { helm } from "@/lib/moavi/kube/helm/run"
import { chartFile, chartRef, chartSource, HelmError, listing } from "@/lib/moavi/kube/helm/source"
import { fail, failWith, ok, openCluster, readOnlyDenied } from "@/lib/moavi/kube/server"
import { rememberChart } from "@/lib/moavi/kube/store"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
type Ctx = { params: Promise<{ id: string }> }

const at = {
  ns: z.string().max(63).regex(/^[a-z0-9]([-a-z0-9]*[a-z0-9])?$/),
  release: z.string().max(53).regex(/^[a-z0-9]([-a-z0-9]*[a-z0-9])?$/),
}
const plan = { ...at, ref: chartRef, values: z.string().max(256 * 1024), upgrade: z.boolean() }
const body = z.discriminatedUnion("op", [
  z.object({ op: z.literal("list"), url: z.string(), chart: z.string().optional() }),
  z.object({ op: z.literal("chart"), ref: chartRef }),
  z.object({ op: z.literal("current"), ...at }),
  z.object({ op: z.literal("preview"), ...plan }),
  z.object({ op: z.literal("apply"), ...plan, sha: z.string().regex(/^[0-9a-f]{64}$/) }),
  z.object({ op: z.literal("rollback"), ...at, revision: z.number().int().min(1) }),
  z.object({ op: z.literal("removal"), ...at }),
  z.object({ op: z.literal("uninstall"), ...at }),
])

const WAIT_MS = 20_000
const helmFail = (e: unknown) => (e instanceof HelmError ? fail(e.message, e.code === "noRelease" ? 404 : e.code === "busy" || e.code === "exists" ? 409 : e.code === "notInstalled" ? 501 : 400, { code: `helm.${e.code}`, detail: e.message === e.code ? "" : e.message }) : failWith(e))

export async function POST(req: Request, ctx: Ctx) {
  const o = await openCluster((await ctx.params).id, "k8s.manage")
  if ("denied" in o) return o.denied
  const parsed = body.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return fail("Invalid value", 400, { fields: [...new Set(parsed.error.issues.map(i => i.path.join(".")))] })
  const v = parsed.data
  const { k, cluster, tenantId } = o
  const row = (status: "success" | "failure", details: object, error?: string) => audit({
    action: v.op === "uninstall" ? "delete" : v.op === "apply" && !v.upgrade ? "create" : "update", category: "kubernetes", resourceType: "kube_helm", resourceId: cluster.id, resourceName: `${cluster.name}: ${"ns" in v ? `${v.ns}/${v.release}` : ""}`,
    details: { op: v.op, ...details }, status, ...(error ? { errorMessage: error.slice(0, 500) } : {}),
  })
  const changes = v.op === "apply" || v.op === "rollback" || v.op === "uninstall"
  if (cluster.readOnly) {
    if (changes) await row("failure", {}, "View only")

    return readOnlyDenied()
  }

  let secrets: string[] = []
  const clean = (e: unknown) => { if (e instanceof HelmError) e.message = scrub(e.message, secrets); return e }
  /** 오래 걸리면 먼저 답하고 뒤에서 마침: 진행은 릴리스 상태(pending-…)로 보임 */
  const finish = async (run: Promise<unknown>, details: object, done?: () => Promise<unknown>) => {
    const job = run.then(async () => { await done?.(); await row("success", details); return null }, async e => { clean(e); await row("failure", details, (e as Error).message); return e })
    const first = await Promise.race([job, new Promise<"late">(r => setTimeout(() => r("late"), WAIT_MS))])
    if (first === "late") { after(() => job); return ok({ running: true }) }

    return first ? helmFail(first) : ok({ running: false })
  }

  const loginOf = (ref: z.infer<typeof chartRef>) => (ref.from === "file" ? undefined : loginFor(tenantId, ref.url))

  try {
    if (v.op === "list") {
      const src = chartSource.safeParse({ url: v.url.trim(), chart: v.chart })

      return src.success ? ok(await listing(src.data, await loginFor(tenantId, src.data.url))) : fail("Invalid value", 400, { code: "helm.address" })
    }
    if (v.op === "chart") {
      const { data } = await chartFile(v.ref, await loginOf(v.ref))
      const [meta, values] = await Promise.all([helm(null, ["show", "chart", "{chart}"], { chart: data }), helm(null, ["show", "values", "{chart}"], { chart: data })])
      const m = yaml.load(meta) as any

      return ok({ name: String(m.name), version: String(m.version), appVersion: String(m.appVersion ?? ""), description: String(m.description ?? ""), home: /^https?:\/\//.test(m.home ?? "") ? m.home : "", library: m.type === "library", values: values.slice(0, 1024 * 1024) })
    }
    const key = `${v.ns}/${v.release}`
    const now = await current(k, v.ns, v.release)
    secrets = secretsIn(now?.config)
    if (v.op === "apply" || v.op === "preview") {
      if (!v.upgrade && now && now.info?.status !== "uninstalled") throw new HelmError("exists")
      if (v.upgrade && !now) throw new HelmError("noRelease")
    } else if (!now) throw new HelmError("noRelease")
    if (now && v.op !== "current") assertOurs(now, cluster, v.ns, v.release)

    if (v.op === "current") {
      let blocked = ""
      try { assertOurs(now, cluster, v.ns, v.release) } catch (e) { blocked = (e as HelmError).code }
      const config = now.config && Object.keys(now.config).length ? yaml.dump(maskValues(now.config), { lineWidth: 160, noRefs: true }) : ""

      return ok({ ...releaseView(now), values: config, source: cluster.charts?.[key] ?? null, blocked })
    }
    if (changes && now && inProgress(now)) throw new HelmError("busy")
    if (v.op === "removal") return ok(removalOf(String(now.manifest ?? ""), v.ns))
    if (v.op === "uninstall") return await finish(helm(k, ["uninstall", v.release, "-n", v.ns, "--timeout", "10m"], {}, 15 * 60_000), { chart: releaseView(now).chart }, () => rememberChart(tenantId, cluster.id, key, null))
    if (v.op === "rollback") return await finish(helm(k, ["rollback", v.release, String(v.revision), "-n", v.ns, "--timeout", "10m"], {}, 15 * 60_000), { revision: v.revision })

    const values = parseValues(v.values, now?.config)
    secrets = [...new Set([...values.secrets, ...secrets])]
    const { data, sha } = await chartFile(v.ref, await loginOf(v.ref))
    const files = { chart: data, values: values.text }
    if (v.op === "preview") return ok({ sha, ...(await previewOf(k, { ns: v.ns, release: v.release, upgrade: v.upgrade, now, chart: data, values: values.text })) })
    if (sha !== v.sha) throw new HelmError("changed")
    const source = v.ref.from === "file" ? { url: "" } : v.ref.from === "oci" ? { url: v.ref.url } : { url: v.ref.url, chart: v.ref.chart }

    // 실패해도 릴리스는 남으므로(고쳐서 다시) 출처는 시작할 때 적음
    await rememberChart(tenantId, cluster.id, key, source)

    return await finish(helm(k, [...upgradeArgs(v), "--timeout", "10m", "--history-max", "10", "-o", "json", "--hide-notes"], files, 15 * 60_000), { ...source, version: v.ref.from === "file" ? "file" : v.ref.version, sha, upgrade: v.upgrade })
  } catch (e) {
    if (changes) await row("failure", {}, (clean(e) as Error).message)

    return helmFail(clean(e))
  }
}
