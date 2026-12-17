// @vitest-environment node
// MOAVI 쿠버네티스 — 대시보드 자료: 끊긴 클러스터, 여러 사람이 볼 때 한 번만 묻기, 추이. 클러스터만 가짜
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.
import { beforeEach, expect, it, vi } from "vitest"

const h = vi.hoisted(() => ({ asked: [] as string[], down: false, prom: null as any, events: [] as any[] }))
vi.mock("./store", () => ({ targetOf: (c: any) => ({ server: c.server, auth: {} }) }))
vi.mock("./client", () => {
  class KubeError extends Error { constructor(m: string, public status = 502) { super(m) } }
  const pod = (name: string, owner: string, node: string, ready: boolean) => ({ metadata: { name, namespace: "app", creationTimestamp: "2026-01-01T00:00:00Z", ownerReferences: [{ kind: "StatefulSet", name: owner, controller: true }] }, spec: { nodeName: node, containers: [{ name: "c", resources: { requests: { cpu: "1", memory: "1Gi" } } }] }, status: { phase: "Running", containerStatuses: [{ name: "c", ready, state: ready ? { running: {} } : { waiting: { reason: "CrashLoopBackOff" } } }] } })
  const lists: Record<string, any[]> = {
    "/api/v1/nodes": [{ metadata: { name: "n1", labels: { "node-role.kubernetes.io/control-plane": "" } }, status: { conditions: [{ type: "Ready", status: "True" }], allocatable: { cpu: "4", memory: "8Gi", pods: "110" } } }],
    "/api/v1/pods": [pod("db-0", "db", "n1", true), pod("db-1", "db", "n1", false)],
    "/apis/metrics.k8s.io/v1beta1/nodes": [{ metadata: { name: "n1" }, usage: { cpu: "1", memory: "4Gi" } }],
    "/api/v1/services": [{ metadata: { name: "prometheus-operated", namespace: "mon" }, spec: { ports: [{ port: 9090 }] } }],
  }

  return {
    KubeError,
    kube: async (_k: any, p: string) => {
      h.asked.push(p)
      if (h.down) throw new KubeError("no route")
      if (p === "/version") return { gitVersion: "v1.37.3" }
      if (p.startsWith("/api/v1/events")) return { items: h.events }
      if (p.includes("query_range") && h.prom) return { data: { result: [{ values: h.prom }] } }
      throw new KubeError("no", 404)
    },
    kubeList: async (_k: any, p: string) => { h.asked.push(p); if (h.down) throw new KubeError("no route"); const items = lists[p]; if (!items) throw new KubeError("no", 404); return { items, truncated: false } },
  }
})

import { dashboard, trendOf } from "./dashboard"

let n = 0
const cluster = (): any => ({ id: `c${++n}`, name: "x", server: "https://10.0.0.1:6443" })
beforeEach(() => Object.assign(h, { asked: [], down: false, prom: null, events: [] }))

it("boils a cluster down to what the screen draws", async () => {
  h.events = [{ type: "Warning", reason: "Old", metadata: {}, lastTimestamp: "2026-01-01T00:00:00Z" }, { type: "Warning", reason: "New", message: "m".repeat(900), metadata: {}, lastTimestamp: "2026-01-02T00:00:00Z" }]
  const [{ state: s }] = await dashboard([cluster()])
  expect(s).toMatchObject({ metrics: true, cpu: { used: 1, of: 4 }, pods: { used: 1, of: 2 }, problemCount: { bad: 1, warn: 0 }, nodes: [{ name: "n1", control: true, cpu: 25, memory: 50, pods: 2, bad: 1 }], apps: [{ name: "db", ok: 1, bad: 1 }] })
  expect(s!.events.map(e => e.reason)).toEqual(["New", "Old"])
  expect(s!.events[0].message).toHaveLength(300)
})
it("a cluster that does not answer does not stop the others", async () => {
  h.down = true
  const c = cluster()
  expect(await dashboard([c])).toEqual([{ id: c.id, name: "x", readOnly: false, state: null }])
})
it("asks a cluster once for everyone who looks", async () => {
  const c = cluster()
  await Promise.all([dashboard([c]), dashboard([c])])
  await dashboard([c])
  expect(h.asked.filter(p => p === "/version")).toHaveLength(1)
})
it("the trend comes from Prometheus once it reaches farther back than what was seen here", async () => {
  const c = cluster()
  await dashboard([c])
  const own = { cpu: [[expect.any(Number), 25]], memory: [[expect.any(Number), 50]] }
  expect(await trendOf(c, "6h")).toEqual({ from: "seen", ...own })
  h.prom = [[100, "10"]]
  expect(await trendOf(c, "6h")).toEqual({ from: "starting", ...own })
  h.prom = [[100, "10"], [200, "NaN"], [300, "12.5"]]
  expect(await trendOf(c, "6h")).toEqual({ from: "prometheus", cpu: [[100000, 10], [300000, 12.5]], memory: [[100000, 10], [300000, 12.5]] })
})
