// MOAVI 쿠버네티스 앱 설치 — 여러 앱을 차례로: 순서대로 설치하고, 앞의 앱이 준비된 뒤에 다음으로
//  브라우저와 상관없이 서버에서 돎. 이미 있는 앱은 그대로 두고, 하나가 실패하면 그 앱이 필요한 것만 건너뜀
//  진행 기록은 settings 'moavi_kube_app_runs' (테넌트마다, 클러스터에 하나). 설정값에는 비밀번호가 있어 암호화하고 끝나면 지움
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { z } from "zod"

import { audit } from "@/lib/audit"
import { decryptSecret, encryptSecret } from "@/lib/crypto/secret"
import { prisma } from "@/lib/db/prisma"
import { runWithBackgroundTenant } from "@/lib/tenant/background"

import type { Release } from "../addons"
import type { Kube } from "../client"
import { getCluster, rememberChart, targetOf, type KubeCluster } from "../store"
import { VIEWS } from "../views"
import { appOf, inOrder, type CatalogApp } from "./catalog"
import { current, isPending, parseValues, previewOf, scrub, upgradeArgs } from "./ops"
import type { Plan } from "./plan"
import { helm } from "./run"
import { chartFile, HelmError, type ChartRef } from "./source"

const KEY = "moavi_kube_app_runs"
export const RUN_STALL_MS = 90_000

export const wantedApps = z.array(z.object({ chart: z.string().max(100).refine(c => !!appOf(c)), values: z.string().max(64 * 1024) })).min(1).max(30)
export type Wanted = z.infer<typeof wantedApps>[number]
/** wait: 차례를 기다림 · kept: 이미 있어 그대로 둠 · skipped: 필요한 앱이 실패함 */
export type ItemState = "wait" | "installing" | "done" | "kept" | "failed" | "skipped"
export interface RunItem { chart: string; release: string; namespace: string; version: string; state: ItemState; error?: { code: string; detail: string } }
export interface AppRun { clusterId: string; runId: string; status: "running" | "done" | "failed"; items: RunItem[]; secret?: string; startedAt: string; beat: number }
export type AppRunPublic = Omit<AppRun, "secret" | "runId" | "beat"> & { stalled: boolean }

export const runStalled = (r: AppRun, now = Date.now()) => r.status === "running" && now - r.beat > RUN_STALL_MS
export const publicRun = ({ secret: _s, runId: _r, beat: _b, ...rest }: AppRun, now = Date.now()): AppRunPublic => ({ ...rest, stalled: rest.status === "running" && now - _b > RUN_STALL_MS })

// ---------- 기록 ----------

async function read(tenantId: string, db: Pick<typeof prisma, "setting"> = prisma): Promise<AppRun[]> {
  const row = await db.setting.findUnique({ where: { key_tenantId: { key: KEY, tenantId } } })
  const v = row?.value as { runs?: AppRun[] } | null | undefined

  return Array.isArray(v?.runs) ? v.runs : []
}
async function change<R>(tenantId: string, fn: (list: AppRun[]) => { list: AppRun[]; result: R }): Promise<R> {
  return prisma.$transaction(async tx => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${KEY + tenantId}))`
    const { list, result } = fn(await read(tenantId, tx as any))
    const value = JSON.parse(JSON.stringify({ runs: list }))
    await tx.setting.upsert({ where: { key_tenantId: { key: KEY, tenantId } }, create: { key: KEY, tenantId, value }, update: { value } })

    return result
  })
}
export const getRun = async (tenantId: string, clusterId: string) => (await read(tenantId)).find(r => r.clusterId === clusterId) ?? null

/** 새로 시작하거나(next) 멈춘 것을 이어받음 */
async function claim(tenantId: string, clusterId: string, next: (cur: AppRun | undefined) => Omit<AppRun, "runId" | "beat">): Promise<AppRun> {
  return change(tenantId, list => {
    const cur = list.find(r => r.clusterId === clusterId)
    if (cur?.status === "running" && !runStalled(cur)) throw new HelmError("setBusy")
    const r: AppRun = { ...next(cur), runId: crypto.randomUUID(), beat: Date.now() }

    return { list: [...list.filter(x => x.clusterId !== clusterId), r], result: r }
  })
}
async function save(tenantId: string, r: Pick<AppRun, "clusterId" | "runId">, edit: (r: AppRun) => AppRun = x => x): Promise<AppRun> {
  return change(tenantId, list => {
    const cur = list.find(x => x.clusterId === r.clusterId && x.runId === r.runId)
    if (!cur) throw new HelmError("takenOver")
    const next = { ...edit(cur), beat: Date.now() }

    return { list: list.map(x => (x === cur ? next : x)), result: next }
  })
}
export async function dropRun(tenantId: string, clusterId: string): Promise<void> {
  await change(tenantId, list => {
    const cur = list.find(r => r.clusterId === clusterId)
    if (cur?.status === "running" && !runStalled(cur)) throw new HelmError("setBusy")

    return { list: list.filter(r => r.clusterId !== clusterId), result: null }
  })
}

// ---------- 무엇을 설치할지 ----------

const refOf = (a: CatalogApp): ChartRef => (a.repo.startsWith("oci://") ? { from: "oci", url: a.repo, version: a.version } : { from: "repo", url: a.repo, chart: a.chart, version: a.version })
const sourceOf = (a: CatalogApp) => (a.repo.startsWith("oci://") ? { url: a.repo } : { url: a.repo, chart: a.chart })

/** 채우지 않은 자리가 있으면 엉뚱한 값으로 설치됨 */
const assertFilled = (app: CatalogApp, values: string) => { if (/\{\{\w+\}\}/.test(values)) throw new HelmError("unanswered", app.product) }

/** 고른 앱과 그 앱이 필요로 하는 앱을 차례대로. 함께 보내지 않은 것은 이미 설치되어 있을 수 있으므로 설치할 때 확인 */
export function resolve(wanted: Wanted[]): { app: CatalogApp; values: string }[] {
  return inOrder(wanted.map(w => w.chart)).map(app => {
    const sent = wanted.find(w => w.chart === app.chart)
    if (sent) assertFilled(app, sent.values)

    return { app, values: sent?.values ?? app.values }
  })
}

const releasesOf = async (k: Kube): Promise<Release[]> => {
  const v = await VIEWS.helm(k, new URLSearchParams()) as { denied: boolean; releases: Release[] }
  if (v.denied) throw new HelmError("forbidden")

  return v.releases
}
/** 어디에든 이미 잘 설치된 같은 차트 */
const installedAs = (rows: Release[], a: CatalogApp) => rows.find(r => r.chart === a.chart && r.status === "deployed")

export interface Checked { chart: string; release: string; namespace: string; version: string; installed?: string; checked?: boolean; plan?: Plan; error?: { code: string; detail: string } }
const errorOf = (e: unknown, secrets: string[] = []) => { const x = e instanceof HelmError ? e : new HelmError("failed", String((e as Error)?.message ?? e)); return { code: x.code, detail: x.message === x.code ? "" : scrub(x.message, secrets).slice(0, 1500) } }

/** 설치하지 않고 모두 펼쳐 봄. 하나가 안 되더라도 나머지도 알려 줌 */
export async function checkSet(k: Kube, wanted: Wanted[]): Promise<Checked[]> {
  const list = resolve(wanted)
  const rows = await releasesOf(k)
  const one = async ({ app: a, values }: (typeof list)[number]): Promise<Checked> => {
    const row: Checked = { chart: a.chart, release: a.release, namespace: a.namespace, version: a.version }
    const has = installedAs(rows, a)
    if (has) return { ...row, installed: has.chartVersion }
    let secrets: string[] = []
    try {
      // 같은 자리에 다른 앱이 있으면 덮어쓰게 되므로
      const same = rows.find(r => r.namespace === a.namespace && r.name === a.release)
      if (same && same.chart !== a.chart) throw new HelmError("exists")
      assertFilled(a, values)
      const v = parseValues(values)
      secrets = v.secrets
      const { data } = await chartFile(refOf(a))
      const { checked, plan } = await previewOf(k, { ns: a.namespace, release: a.release, upgrade: false, now: null, chart: data, values: v.text, loose: !!a.with?.length })

      return { ...row, checked, plan }
    } catch (e) { return { ...row, error: errorOf(e, secrets) } }
  }
  // 둘씩: helm 을 한꺼번에 여럿 띄우지 않게
  const out: Checked[] = []
  for (let i = 0; i < list.length; i += 2) out.push(...await Promise.all(list.slice(i, i + 2).map(one)))

  return out
}

// ---------- 실행 ----------

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

async function installOne(tenantId: string, cluster: KubeCluster, k: Kube, a: CatalogApp, values: string, again: boolean): Promise<"done" | "kept"> {
  if (installedAs(await releasesOf(k), a)) return "kept"
  assertFilled(a, values)
  const v = parseValues(values)
  const now = await current(k, a.namespace, a.release)
  if (now && now.chart?.metadata?.name !== a.chart) throw new HelmError("exists")
  // MOAVI 가 다시 시작되어 끊긴 우리 설치: helm 은 '하는 중'으로 남은 것 위에 설치하지 못하므로 치우고 다시
  if (isPending(now)) {
    if (!again || now.version !== 1) throw new HelmError("busy")
    await helm(k, ["uninstall", a.release, "-n", a.namespace, "--timeout", "5m"], {}, 6 * 60_000)
  }
  const { data, sha } = await chartFile(refOf(a))
  await rememberChart(tenantId, cluster.id, `${a.namespace}/${a.release}`, sourceOf(a))
  const details = { op: "set", ...sourceOf(a), version: a.version, sha }
  const row = (status: "success" | "failure", error?: string) => audit({ action: "create", category: "kubernetes", resourceType: "kube_helm", resourceId: cluster.id, resourceName: `${cluster.name}: ${a.namespace}/${a.release}`, details, status, ...(error ? { errorMessage: error.slice(0, 500) } : {}) })
  try {
    for (let i = 0; ; i++) {
      try {
        await helm(k, [...upgradeArgs({ ns: a.namespace, release: a.release, upgrade: false }), "--wait", "--timeout", "10m", "--history-max", "10", "-o", "json", "--hide-notes"], { chart: data, values: v.text }, 15 * 60_000)
        break
      } catch (e) {
        // 다른 클러스터의 설치가 자리를 다 쓰고 있으면 기다림
        if (!(e instanceof HelmError && e.code === "crowded") || i > 60) throw e
        await sleep(10_000)
      }
    }
  } catch (e) {
    const x = errorOf(e, v.secrets)
    await row("failure", x.detail || x.code)
    throw new HelmError(x.code, x.detail || x.code)
  }
  await row("success")

  return "done"
}

export async function runSet(tenantId: string, clusterId: string, runId: string): Promise<void> {
  const id = { clusterId, runId }
  let r: AppRun
  try { r = await save(tenantId, id) } catch { return }
  let takenOver = false
  const beat = setInterval(() => { save(tenantId, id).catch(e => { if (e instanceof HelmError) takenOver = true }) }, 20_000)
  const mark = async (chart: string, state: ItemState, error?: RunItem["error"]) => { r = await save(tenantId, id, x => ({ ...x, items: x.items.map(i => { if (i.chart !== chart) return i; const { error: _e, ...rest } = i; return { ...rest, state, ...(error ? { error } : {}) } }) })) }
  try {
    const cluster = await getCluster(tenantId, clusterId)
    if (!cluster || !r.secret) throw new HelmError("takenOver")
    if (cluster.readOnly) throw new HelmError("readOnly")
    const k: Kube = { id: cluster.id, target: targetOf(cluster) }
    const values = JSON.parse(decryptSecret(r.secret)) as Record<string, string>
    for (const item of r.items) {
      if (takenOver) return
      if (item.state === "done" || item.state === "kept") continue
      const a = appOf(item.chart)
      if (!a) { await mark(item.chart, "failed", { code: "noChart", detail: item.chart }); continue }
      const broken = r.items.find(i => a.with?.includes(i.chart) && (i.state === "failed" || i.state === "skipped"))
      if (broken) { await mark(item.chart, "skipped", { code: "needed", detail: appOf(broken.chart)?.product ?? broken.chart }); continue }
      await mark(item.chart, "installing")
      try { await mark(item.chart, await installOne(tenantId, cluster, k, a, values[a.chart] ?? a.values, item.state === "installing")) } catch (e) {
        if (takenOver) return
        await mark(item.chart, "failed", errorOf(e))
      }
    }
    const bad = r.items.some(i => i.state === "failed" || i.state === "skipped")
    await save(tenantId, id, ({ secret, ...x }) => ({ ...x, status: bad ? "failed" : "done", ...(bad ? { secret } : {}) }))
  } catch (e) {
    await save(tenantId, id, x => ({ ...x, status: "failed", items: x.items.map(i => (i.state === "wait" || i.state === "installing" ? { ...i, state: "failed" as const, error: errorOf(e) } : i)) })).catch(() => undefined)
  } finally { clearInterval(beat) }
}

/** 요청이 끝난 뒤에도 요청한 고객 안에서 */
const start = (tenantId: string, r: AppRun, after: (fn: () => Promise<void>) => void) => { after(() => runWithBackgroundTenant(tenantId, () => runSet(tenantId, r.clusterId, r.runId))); return r }

export async function newRun(tenantId: string, clusterId: string, wanted: Wanted[]): Promise<AppRun> {
  const list = resolve(wanted)

  return claim(tenantId, clusterId, () => ({
    clusterId, status: "running", startedAt: new Date().toISOString(), items: list.map(({ app: a }) => ({ chart: a.chart, release: a.release, namespace: a.namespace, version: a.version, state: "wait" as const })),
    secret: encryptSecret(JSON.stringify(Object.fromEntries(list.map(x => [x.app.chart, x.values])))),
  }))
}
export const startSet = async (tenantId: string, clusterId: string, wanted: Wanted[], after: (fn: () => Promise<void>) => void) => start(tenantId, await newRun(tenantId, clusterId, wanted), after)
/** 끝나지 않은 것부터. 실패한 것도 다시 해 봄 */
export const resumeSet = async (tenantId: string, clusterId: string, after: (fn: () => Promise<void>) => void) => start(tenantId, await claim(tenantId, clusterId, cur => {
  if (!cur || cur.status === "done") throw new HelmError("noRun")

  return { ...cur, status: "running", items: cur.items.map(i => { const { error: _e, ...rest } = i; return i.state === "failed" || i.state === "skipped" ? { ...rest, state: "wait" as const } : i }) }
}), after)
