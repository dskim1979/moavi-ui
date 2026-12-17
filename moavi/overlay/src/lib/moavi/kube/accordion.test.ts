// MOAVI 쿠버네티스 — 아코디언 알아보기, 조회 전용 막기, Thanos 에서 추이 가져오기
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.
import { beforeEach, describe, expect, it, vi } from "vitest"

const h = vi.hoisted(() => ({ cluster: {} as any, answer: (_p: string): any => null, calls: [] as string[], audit: vi.fn() }))
vi.mock("./client", () => {
  class KubeError extends Error { constructor(m: string, public status = 404) { super(m) } }
  const kube = async (_k: unknown, path: string) => { h.calls.push(path); const r = h.answer(path); if (r === null) throw new KubeError("not found"); return r }

  return { KubeError, kube, forgetAgent: vi.fn(), authHeader: () => ({}), kubeList: async (k: unknown, p: string) => ({ items: (await kube(k, p)).items, truncated: false }) }
})
vi.mock("./server", () => ({
  openCluster: async () => ({ tenantId: "default", cluster: h.cluster, k: { id: "k1", target: {} } }),
  ok: (data: unknown) => Response.json({ data }), fail: (error: string, status: number, extra: object = {}) => Response.json({ error, ...extra }, { status }),
  failWith: (e: any) => Response.json({ error: e.message }, { status: e.status ?? 500 }), readOnlyDenied: () => Response.json({ code: "readOnly" }, { status: 403 }),
}))
vi.mock("./store", () => ({ DEFAULT_RATES: {}, publicCluster: (c: any) => c, removeCluster: vi.fn(), updateCluster: async (_t: string, _i: string, p: object) => ({ ...h.cluster, ...p }) }))
vi.mock("@/lib/tenant", () => ({ getTenantConnectionIds: async () => new Set() }))
vi.mock("@/lib/audit", () => ({ audit: h.audit }))
vi.mock("@/lib/auth/config", () => ({ authOptions: {} }))
vi.mock("@/lib/console/session", () => ({ putSingleUse: vi.fn() }))
vi.mock("next-auth", () => ({ getServerSession: async () => null }))

import * as one from "@/app/api/v1/moavi/kube/clusters/[id]/route"
import * as pod from "@/app/api/v1/moavi/kube/clusters/[id]/pod/route"

import { isAccordion } from "./accordion"
import { appUse, findProblems } from "./model"
import { splitExample, whatIf, type NodePlace } from "./placement"
import { VIEWS } from "./views"

const k = { id: "k1", target: {} } as any
const ctx = { params: Promise.resolve({ id: "k1" }) }
const send = (method: string, body: object) => new Request("http://x/api", { method, body: JSON.stringify(body) })
beforeEach(() => { h.cluster = { id: "k1", name: "acc", podAccess: true, readOnly: true }; h.answer = () => null; h.calls = []; h.audit.mockClear() })

describe("isAccordion", () => {
  it.each([
    ["its API group", (p: string) => (p === "/apis" ? { groups: [{ name: "log.accordions.co.kr" }] } : null), true],
    ["its system namespace", (p: string) => (p.endsWith("/acc-system") ? { metadata: { name: "acc-system" } } : null), true],
    ["a look-alike group", (p: string) => (p === "/apis" ? { groups: [{ name: "notaccordions.co.kr" }, { name: "apps" }] } : null), false],
    ["nothing readable", () => null, false],
  ])("%s", async (_n, answer, want) => { h.answer = answer; expect(await isAccordion(k)).toBe(want) })
})

describe("view only", () => {
  it.each([["remove", { kind: "Pod", ns: "app", name: "a" }], ["apply", { yaml: "a: 1", dryRun: true }], ["drain", { name: "n1" }], ["accessIssue", { name: "kim", role: "view", hours: 1 }]])("refuses %s without asking the cluster, and records it", async (action, input) => {
    const r = await one.POST(send("POST", { action, input }), ctx)
    expect(r.status).toBe(403)
    expect(await r.json()).toMatchObject({ code: "readOnly" })
    expect(h.calls).toEqual([])
    expect(h.audit).toHaveBeenCalledWith(expect.objectContaining({ status: "failure" }))
  })
  it("refuses terminals and files even with pod access on, logs still work", async () => {
    const at = { ns: "app", pod: "a", container: "c" }
    const q = (what: string) => new Request(`http://x/api?${new URLSearchParams({ do: what, path: "/", ...at })}`)
    expect((await pod.POST(send("POST", { do: "shell", ...at }), ctx)).status).toBe(403)
    expect((await pod.GET(q("files"), ctx)).status).toBe(403)
    expect((await pod.GET(q("download"), ctx)).status).toBe(403)
    expect(h.calls).toEqual([])
    h.answer = () => "line"
    expect((await pod.GET(q("logs"), ctx)).status).toBe(200)
  })
  it("still lets an issued access be revoked and the setting be turned off", async () => {
    h.answer = () => ({ items: [] })
    expect((await one.POST(send("POST", { action: "accessRevoke", input: { name: "kim" } }), ctx)).status).not.toBe(403)
    expect(await (await one.PATCH(send("PATCH", { readOnly: false }), ctx)).json()).toMatchObject({ data: { readOnly: false } })
  })
})

describe("trends", () => {
  const svc = (name: string, ns = "acc-system") => ({ metadata: { name, namespace: ns }, spec: { ports: [{ port: 9090 }] } })
  const values = { data: { result: [{ metric: { namespace: "app" }, values: [[1, "2"]] }] } }
  const serve = (services: any[], prom: (p: string) => any) => { h.answer = p => (p.includes("/proxy/") ? prom(p) : p.startsWith("/api/v1/services") ? { items: services } : { items: [] }) }
  const metrics = () => VIEWS.metrics(k, new URLSearchParams()) as Promise<any>

  it("uses the Thanos of Accordion when there is no Prometheus", async () => {
    serve([svc("thanos-querier")], () => values)
    expect(await metrics()).toMatchObject({ source: { name: "acc-system/thanos-querier", thanos: true }, series: { cpu: [{ name: "app", points: [[1000, 2]] }] } })
  })
  it("prefers Prometheus, but goes on to Thanos when it has no container figures", async () => {
    serve([svc("thanos-querier"), svc("prometheus")], () => values)
    expect((await metrics()).source).toEqual({ name: "acc-system/prometheus", thanos: false })
    serve([svc("thanos-querier"), svc("prometheus")], p => (p.includes("thanos") ? values : { data: { result: [] } }))
    expect((await metrics()).source.name).toBe("acc-system/thanos-querier")
  })
  it("says there are none when nothing answers", async () => {
    serve([svc("thanos-querier")], () => null)
    expect(await metrics()).toMatchObject({ series: null, source: null })
  })
})

describe("overview", () => {
  it("leaves finished job pods out of the pod count", async () => {
    const pod = (name: string, phase: string, ready: boolean) => ({ metadata: { name, namespace: "a" }, spec: { containers: [{ name: "c" }] }, status: { phase, containerStatuses: [{ name: "c", ready, state: phase === "Succeeded" ? { terminated: { exitCode: 0, reason: "Completed" } } : { running: {} } }] } })
    h.answer = p => (p === "/version" ? { gitVersion: "v1" } : p.startsWith("/api/v1/pods") ? { items: [pod("web", "Running", true), pod("slow", "Running", false), pod("job", "Succeeded", false)] } : { items: [] })
    expect(await VIEWS.overview({ id: "k1", target: { auth: {} } } as any, new URLSearchParams())).toMatchObject({ counts: { pods: 2, running: 1 } })
  })
})

describe("what if a server stops", () => {
  const place = (node: string, host: string, controlPlane = false): NodePlace => ({ node, controlPlane, ready: true, pods: 1, vm: { connectionId: "c", cluster: "pve", host, vmid: 1, name: node, status: "running", sure: true } })
  const app = (name: string, at: Record<string, number>, kind = "Deployment") => ({ kind, namespace: "a", name, want: 0, at: Object.entries(at).map(([node, ok]) => ({ node, ok, bad: 0 })) })
  const apps = [app("web", { c1: 1, w1: 2 }), app("one", { c1: 1 }), app("db", { c1: 1 }, "StatefulSet"), app("bare", { c1: 1 }, "Pod"), app("far", { w1: 1 }), app("agent", { c1: 1, w1: 1 }, "DaemonSet")]
  const names = (l: { name: string; after: string }[]) => l.map(x => `${x.name}:${x.after}`)

  it("all on one server: everything stops and nothing can move", () => {
    const r = whatIf([place("c1", "h1", true), place("w1", "h1")], apps, "pve / h1")
    expect(r).toMatchObject({ manage: "lost", left: 0, same: 0, reduced: [] })
    expect(names(r.stopped)).toEqual(["bare:gone", "db:none", "far:none", "one:none", "web:none"])
  })
  it("with the majority left, single pods come back elsewhere and replicated apps go on", () => {
    const r = whatIf([place("c1", "h1", true), place("w1", "h2", true), place("c3", "h3", true)], apps, "pve / h1")
    expect(r).toMatchObject({ manage: "ok", left: 2, total: 3, same: 1 })
    expect(names(r.stopped)).toEqual(["bare:gone", "db:stays", "one:moves"])
    expect(r.reduced).toMatchObject([{ name: "web", left: 2, total: 3 }])
  })
  it("the example spreads the nodes over three servers and leaves unmatched nodes alone", () => {
    const r = splitExample([place("w1", "h"), place("c1", "h", true), { ...place("x", "h"), vm: null }], i => `s${i}`)
    expect(r.map(p => [p.node, p.vm?.host])).toEqual([["c1", "s0"], ["w1", "s1"], ["x", undefined]])
  })
})

describe("apps and problems", () => {
  const pod = (name: string, owner: { kind: string; name: string }, good: boolean, labels = {}) => ({ metadata: { name, namespace: "a", labels, creationTimestamp: "2026-01-01T00:00:00Z", ownerReferences: [{ ...owner, controller: true }] }, spec: { nodeName: "n1", containers: [{ name: "c" }] }, status: { phase: "Running", containerStatuses: [{ name: "c", ready: good, restartCount: 3, state: good ? { running: {} } : { waiting: { reason: "CrashLoopBackOff" } } }] } })
  const deploy = (name: string, ready: number) => ({ kind: "Deployment", item: { metadata: { name, namespace: "a", creationTimestamp: "2026-01-01T00:00:00Z" }, spec: { replicas: 2 }, status: { readyReplicas: ready } } })
  const bad = pod("web-5d-1", { kind: "ReplicaSet", name: "web-5d" }, false, { "pod-template-hash": "5d" })

  it("counts pods by their owner, keeps an app without pods, and folds static pods", () => {
    const r = appUse([bad, pod("kube-apiserver-n1", { kind: "Node", name: "n1" }, true)], [deploy("web", 0), deploy("empty", 0)])
    expect(r).toEqual([{ kind: "Deployment", namespace: "a", name: "web", want: 2, at: [{ node: "n1", ok: 0, bad: 1 }] }, { kind: "Deployment", namespace: "a", name: "empty", want: 2, at: [] }, { kind: "Static", namespace: "a", name: "kube-apiserver", want: 0, at: [{ node: "n1", ok: 1, bad: 0 }] }])
  })
  it("tells a failing app once: the pod's reason, not also the 0/2 of its Deployment", () => {
    const r = findProblems({ nodes: [], pods: [bad], workloads: [deploy("web", 0), deploy("empty", 0)], pvcs: [] })
    expect(r.map(p => `${p.kind} ${p.name}`)).toEqual(["Deployment empty", "Pod web-5d-1"])
    expect(r[1]).toMatchObject({ owner: { kind: "Deployment", name: "web" }, container: "c", restarts: 3, node: "n1" })
  })
})
