// @vitest-environment node
// MOAVI 쿠버네티스 앱 설치 — 여러 앱을 차례로: 순서, 이미 있는 앱, 실패, 끊긴 뒤 이어서, 비밀값. helm·클러스터·DB 만 가짜
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.
import { beforeEach, expect, it, vi } from "vitest"

const h = vi.hoisted(() => ({ rows: {} as Record<string, any>, helm: [] as string[][], releases: [] as any[], fail: {} as Record<string, string>, audits: [] as any[], charts: [] as string[], cluster: { id: "c", name: "c", charts: {} } as any }))
vi.mock("@/lib/db/prisma", () => {
  let line: Promise<any> = Promise.resolve()
  const setting = { findUnique: async ({ where }: any) => h.rows[where.key_tenantId.key] && { value: structuredClone(h.rows[where.key_tenantId.key]) }, upsert: async ({ where, update }: any) => { h.rows[where.key_tenantId.key] = structuredClone(update.value) } }

  return { prisma: { setting, $transaction: (fn: any) => (line = line.then(() => fn({ setting, $executeRaw: async () => 0 }), () => fn({ setting, $executeRaw: async () => 0 }))) } }
})
vi.mock("@/lib/crypto/secret", () => ({ encryptSecret: (s: string) => `enc:${Buffer.from(s).toString("base64")}`, decryptSecret: (s: string) => Buffer.from(s.slice(4), "base64").toString() }))
vi.mock("@/lib/audit", () => ({ audit: async (r: any) => { h.audits.push(r) } }))
vi.mock("@/lib/tenant/background", () => ({ runWithBackgroundTenant: (_t: string, fn: any) => fn() }))
vi.mock("../store", () => ({ getCluster: async () => h.cluster, targetOf: () => ({ server: "https://10.0.0.1:6443", auth: {} }), rememberChart: async (_t: string, _c: string, key: string) => { h.charts.push(key) } }))
vi.mock("../views", () => ({ VIEWS: { helm: async () => ({ denied: false, releases: h.releases.map(({ full: _f, ...r }) => r) }) } }))
vi.mock("./source", async o => ({ ...(await o<any>()), chartFile: async (r: any) => ({ data: Buffer.from(r.chart ?? r.url), sha: "s" }) }))
vi.mock("./ops", async o => ({ ...(await o<any>()), current: async (_k: any, ns: string, name: string) => h.releases.find(r => r.namespace === ns && r.name === name)?.full ?? null, previewOf: async (_k: any, o: any) => { if (h.fail[o.release]) throw new (await import("./source")).HelmError("kubeVersion", h.fail[o.release]); return { checked: !o.loose, plan: { rows: [] } } } }))
vi.mock("./run", async () => ({ helm: async (_k: any, args: string[]) => {
  h.helm.push(args)
  const bad = args[0] === "upgrade" && h.fail[args[1]]
  if (bad) throw new (await import("./source")).HelmError("failed", bad)
  if (args[0] === "uninstall") h.releases = h.releases.filter(r => r.name !== args[1])

  return ""
} }))

import { checkSet, dropRun, getRun, newRun, publicRun, resolve, resumeSet, runSet, RUN_STALL_MS, startSet } from "./sets"

const installs = () => h.helm.filter(a => a[0] === "upgrade").map(a => a[1])
const wait: Promise<void>[] = []
const after = (fn: () => Promise<void>) => { wait.push(fn()) }
const go = async (charts: string[]) => { await startSet("t", "c", charts.map(chart => ({ chart, values: "a: 1" })), after); await Promise.all(wait); return (await getRun("t", "c"))! }
const states = (r: any) => Object.fromEntries(r.items.map((i: any) => [i.chart, i.state]))
beforeEach(() => { Object.assign(h, { rows: {}, helm: [], releases: [], fail: {}, audits: [], charts: [], cluster: { id: "c", name: "c", charts: {} } }); wait.length = 0 })

it("installs what an app needs first, waits for each, and forgets the values at the end", async () => {
  const r = await go(["fluent-bit", "opencost", "kube-prometheus-stack"])
  expect(installs()).toEqual(["monitoring", "loki", "fluent-bit", "opencost"])
  expect(h.helm.every(a => a.includes("--wait") && a.includes("--create-namespace"))).toBe(true)
  expect(r.status).toBe("done")
  expect(r.secret).toBeUndefined()
  expect(h.charts).toContain("logging/loki")
  expect(h.audits.filter(a => a.resourceType === "kube_helm" && a.status === "success")).toHaveLength(4)
})
it("leaves an app alone that is there already, wherever it is", async () => {
  h.releases = [{ name: "logs", namespace: "other", chart: "loki", chartVersion: "1.0.0", status: "deployed" }]
  expect(states(await go(["fluent-bit"]))).toEqual({ loki: "kept", "fluent-bit": "done" })
  expect(installs()).toEqual(["fluent-bit"])
})
it("a failure stops only what needs that app, and continuing does the rest", async () => {
  h.fail = { loki: "no space" }
  const r = await go(["fluent-bit", "cert-manager"])
  expect(states(r)).toEqual({ "cert-manager": "done", loki: "failed", "fluent-bit": "skipped" })
  expect(r.status).toBe("failed")
  expect(r.items.find(i => i.chart === "fluent-bit")!.error).toEqual({ code: "needed", detail: "Loki" })
  h.fail = {}
  h.helm = []
  await resumeSet("t", "c", after)
  await Promise.all(wait)
  expect(installs()).toEqual(["loki", "fluent-bit"])
  expect((await getRun("t", "c"))!.status).toBe("done")
})
it("clears away its own half-finished release after a restart, but nobody else's", async () => {
  const pending = { name: "cert-manager", namespace: "cert-manager", chart: "cert-manager", status: "pending-install", full: { version: 1, info: { status: "pending-install" }, chart: { metadata: { name: "cert-manager" } } } }
  h.releases = [pending]
  expect(states(await go(["cert-manager"]))).toEqual({ "cert-manager": "failed" })
  expect(h.helm).toEqual([])

  const r = h.rows.moavi_kube_app_runs.runs[0]
  Object.assign(r, { status: "running", beat: Date.now() - RUN_STALL_MS - 1 })
  r.items[0].state = "installing"
  expect(publicRun(r).stalled).toBe(true)
  await resumeSet("t", "c", after)
  await Promise.all(wait)
  expect(h.helm.map(a => a[0])).toEqual(["uninstall", "upgrade"])
})
it("one installation per cluster at a time", async () => {
  await newRun("t", "c", [{ chart: "nats", values: "" }])
  await expect(newRun("t", "c", [{ chart: "nats", values: "" }])).rejects.toMatchObject({ code: "setBusy" })
  await expect(dropRun("t", "c")).rejects.toMatchObject({ code: "setBusy" })
})
it("keeps secrets out of the record, the answer and the audit log", async () => {
  h.fail = { harbor: "bad value Geheim123 here" }
  await startSet("t", "c", [{ chart: "harbor", values: "harborAdminPassword: Geheim123" }], after)
  await Promise.all(wait)
  expect(JSON.stringify([h.rows, h.audits, publicRun((await getRun("t", "c"))!)])).not.toContain("Geheim123")
  expect(publicRun((await getRun("t", "c"))!)).not.toHaveProperty("secret")
})
it("does not install with a value nobody filled in", async () => {
  expect(() => resolve([{ chart: "velero", values: "bucket: {{bucket}}" }])).toThrow("Velero")
  // 필요한 앱(비밀번호를 물음)을 함께 보내지 않음: 이미 있으면 그만, 없으면 설치하지 않음
  expect((await checkSet({} as any, [{ chart: "opencost", values: "" }]))[0].error!.code).toBe("unanswered")
  expect(states(await go(["opencost"]))).toEqual({ "kube-prometheus-stack": "failed", opencost: "skipped" })
  h.releases = [{ name: "m", namespace: "m", chart: "kube-prometheus-stack", chartVersion: "1.0.0", status: "deployed" }]
  expect(states(await go(["opencost"]))).toEqual({ "kube-prometheus-stack": "kept", opencost: "done" })
  expect(installs()).toEqual(["opencost"])
})
it("a view-only cluster is not changed, even when the switch came later", async () => {
  h.cluster.readOnly = true
  const r = await go(["nats"])
  expect(h.helm).toEqual([])
  expect(r.items[0].error!.code).toBe("readOnly")
})
it("checks every app and names each problem", async () => {
  h.fail = { falco: "needs >= 1.99" }
  h.releases = [{ name: "x", namespace: "y", chart: "kyverno", chartVersion: "3.0.0", status: "deployed" }, { name: "nats", namespace: "nats", chart: "other", chartVersion: "1", status: "deployed" }]
  const r = await checkSet({} as any, ["kyverno", "falco", "nats", "cert-manager"].map(chart => ({ chart, values: "" })))
  expect(r.map(x => [x.chart, x.installed ?? x.error?.code ?? "ok"])).toEqual([["cert-manager", "ok"], ["kyverno", "3.0.0"], ["falco", "kubeVersion"], ["nats", "exists"]])
})
it("runs nothing when the record was taken over", async () => {
  await newRun("t", "c", [{ chart: "nats", values: "" }])
  await runSet("t", "c", "someone-else")
  expect(h.helm).toEqual([])
})
