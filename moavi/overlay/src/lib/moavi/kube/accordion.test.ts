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
