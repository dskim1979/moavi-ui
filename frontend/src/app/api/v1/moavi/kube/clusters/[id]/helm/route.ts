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
import { decodeRelease, latestSecrets, releaseView } from "@/lib/moavi/kube/addons"
import { kubeList, type Kube } from "@/lib/moavi/kube/client"
import { broughtBy, maskValues, planOf, removalOf, secretsIn, unmaskValues } from "@/lib/moavi/kube/helm/plan"
import { helm } from "@/lib/moavi/kube/helm/run"
import { chartFile, chartRef, chartSource, HelmError, listing } from "@/lib/moavi/kube/helm/source"
import { hasMask } from "@/lib/moavi/kube/mask"
import { fail, failWith, ok, openCluster, readOnlyDenied } from "@/lib/moavi/kube/server"
import { rememberChart, type KubeCluster } from "@/lib/moavi/kube/store"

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

/** 지금 설치된 것 (가장 최근 개정). 없으면 null */
async function current(k: Kube, ns: string, release: string): Promise<any | null> {
  const list = await kubeList(k, `/api/v1/namespaces/${ns}/secrets?labelSelector=${encodeURIComponent(`owner=helm,name=${release}`)}`)
  const [last] = latestSecrets(list.items)
  if (!last) return null
  const r = decodeRelease(last)
  if (!r) throw new HelmError("unreadable")

  return r
}

/** 하는 중이면 막음. 시간이 한참 지난 것은 중간에 끊긴 것이므로(MOAVI 가 다시 시작됨 등) 되돌리거나 지울 수 있어야 함 */
const inProgress = (r: any) => /^(pending|uninstalling)/.test(r.info?.status ?? "") && Date.now() - Date.parse(r.info?.last_deployed ?? "") < 16 * 60_000

/** Git 도구가 맞추는 앱은 여기서 바꿔도 되돌아가고, MOAVI 가 설치하지 않은 시스템 앱은 배포판이 관리함 */
function assertOurs(r: any, c: KubeCluster, ns: string, release: string) {
  if (/helm\.toolkit\.fluxcd\.io\/name|argocd\.argoproj\.io\/(instance|tracking-id)/.test(String(r.manifest ?? ""))) throw new HelmError("gitops")
  if (ns === "kube-system" && !c.charts?.[`${ns}/${release}`]) throw new HelmError("system")
}

function parseValues(text: string, old: any): { text: string; secrets: string[] } {
  let v: any
  try { v = yaml.load(text) ?? {} } catch (e) { throw new HelmError("values", (e as Error).message.split("\n")[0]) }
  if (typeof v !== "object" || Array.isArray(v)) throw new HelmError("values")
  const full = unmaskValues(v, old)
  if (hasMask(full)) throw new HelmError("masked")
  // 가린 것이 없으면 사람이 쓴 글 그대로 (주석은 helm 이 무시함)

  return { text: hasMask(v) ? yaml.dump(full) : text, secrets: secretsIn(full) }
}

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
  const clean = (e: unknown) => { if (e instanceof HelmError) for (const s of secrets) e.message = e.message.split(s).join("***"); return e }
  /** 오래 걸리면 먼저 답하고 뒤에서 마침: 진행은 릴리스 상태(pending-…)로 보임 */
  const finish = async (run: Promise<unknown>, details: object, done?: () => Promise<unknown>) => {
    const job = run.then(async () => { await done?.(); await row("success", details); return null }, async e => { clean(e); await row("failure", details, (e as Error).message); return e })
    const first = await Promise.race([job, new Promise<"late">(r => setTimeout(() => r("late"), WAIT_MS))])
    if (first === "late") { after(() => job); return ok({ running: true }) }

    return first ? helmFail(first) : ok({ running: false })
  }

  try {
    if (v.op === "list") {
      const src = chartSource.safeParse({ url: v.url.trim(), chart: v.chart })

      return src.success ? ok(await listing(src.data)) : fail("Invalid value", 400, { code: "helm.address" })
    }
    if (v.op === "chart") {
      const { data } = await chartFile(v.ref)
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
    const { data, sha } = await chartFile(v.ref)
    const files = { chart: data, values: values.text }
    const args = ["upgrade", v.release, "{chart}", "-n", v.ns, "-f", "{values}", "--reset-values", ...(v.upgrade ? [] : ["--install", "--create-namespace"])]
    if (v.op === "preview") {
      const crds = await helm(null, ["show", "crds", "{chart}"], { chart: data })
      let checked = true
      const out = await helm(k, [...args, "--dry-run=server", "-o", "json"], files).catch(e => {
        // 차트가 함께 가져오는 종류는 아직 클러스터에 없어 서버 확인이 실패함: 이때만 클러스터 확인 없이 펼쳐 봄
        if (!(e instanceof HelmError) || e.code !== "noKind" || !broughtBy(crds, e.message)) throw e
        checked = false

        return helm(k, [...args, "--dry-run=client", "-o", "json"], files)
      })
      const r = JSON.parse(out)
      const [old, next] = [now && releaseView(now).chart, releaseView(r).chart]
      if (v.upgrade && old !== next) throw new HelmError("otherChart", `${old} ≠ ${next}`)

      return ok({ sha, checked, chart: releaseView(r), plan: planOf({ namespace: v.ns, manifest: r.manifest ?? "", hooks: (r.hooks ?? []).filter((h: any) => !(h.events ?? []).every((x: string) => x === "test")).map((h: any) => h.manifest ?? ""), crds, ...(v.upgrade ? { previous: String(now.manifest ?? "") } : {}) }) })
    }
    if (sha !== v.sha) throw new HelmError("changed")
    const source = v.ref.from === "file" ? { url: "" } : v.ref.from === "oci" ? { url: v.ref.url } : { url: v.ref.url, chart: v.ref.chart }

    // 실패해도 릴리스는 남으므로(고쳐서 다시) 출처는 시작할 때 적음
    await rememberChart(tenantId, cluster.id, key, source)

    return await finish(helm(k, [...args, "--timeout", "10m", "--history-max", "10", "-o", "json", "--hide-notes"], files, 15 * 60_000), { ...source, version: v.ref.from === "file" ? "file" : v.ref.version, sha, upgrade: v.upgrade })
  } catch (e) {
    if (changes) await row("failure", {}, (clean(e) as Error).message)

    return helmFail(clean(e))
  }
}
