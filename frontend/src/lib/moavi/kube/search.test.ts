// MOAVI 쿠버네티스 — 모든 클러스터에서 찾기: 찾는 말 읽기, 맞는지, 상태
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.
import { describe, expect, it, vi } from "vitest"

const lists = vi.hoisted(() => ({ byCluster: {} as Record<string, Record<string, any[]>>, calls: [] as string[] }))
vi.mock("./client", () => ({ kubeList: async (k: any, path: string) => { lists.calls.push(path); if (k.id === "down") throw new Error("refused"); const kind = path.split("?")[0].split("/").pop()!; return { items: lists.byCluster[k.id]?.[kind] ?? [] } } }))
vi.mock("./store", () => ({ targetOf: () => ({}) }))

import { matches, parseQuery, searchAll, stateOf } from "./search"

const dep = (name: string, image: string, ready = 1) => ({ metadata: { name, namespace: "app" }, spec: { replicas: 1, template: { spec: { containers: [{ image }] } } }, status: { readyReplicas: ready } })

describe("fleet search", () => {
  it("reads names, labels and images, and refuses odd input", () => {
    expect(parseQuery("Web")).toEqual({ by: "name", text: "web" })
    expect(parseQuery("app=web")).toEqual({ by: "label", selector: "app=web" })
    expect(parseQuery("image:NGINX")).toEqual({ by: "image", text: "nginx" })
    expect(parseQuery("a")).toBeNull()
    expect(parseQuery("app=web,x in (y)")).toBeNull()
  })
  it("matches and tells the state", () => {
    expect(matches({ by: "image", text: "nginx" }, "Deployment", dep("web", "docker.io/nginx:1.27"))).toBe(true)
    expect(matches({ by: "image", text: "nginx" }, "Service", { metadata: { name: "nginx" } })).toBe(false)
    expect(stateOf("Deployment", dep("web", "x", 0))).toEqual({ state: "0/1", level: "bad" })
    expect(stateOf("Node", { status: { conditions: [{ type: "Ready", status: "True" }] } })).toEqual({ state: "Ready", level: "ok" })
  })
  it("searches every cluster, puts exact names first, and names the ones it could not reach", async () => {
    lists.byCluster = { a: { deployments: [dep("web-api", "x"), dep("web", "x")], pods: [{ metadata: { name: "web-1", namespace: "app", ownerReferences: [{}] }, status: { phase: "Running" } }] }, b: { services: [{ metadata: { name: "web", namespace: "app" }, spec: { type: "ClusterIP" } }] } }
    const r = await searchAll([{ id: "a", name: "prod" }, { id: "b", name: "dev" }, { id: "down", name: "lab" }] as any, { by: "name", text: "web" })
    expect(r.hits.map(h => `${h.cluster}/${h.kind}/${h.name}`)).toEqual(["prod/Deployment/web", "dev/Service/web", "prod/Deployment/web-api", "prod/Pod/web-1"])
    expect(r.unreachable).toEqual(["lab"])
    lists.calls = []
    await searchAll([{ id: "a", name: "prod" }] as any, { by: "label", selector: "app=web" })
    expect(lists.calls.every(c => c.includes("labelSelector=app%3Dweb"))).toBe(true)
  })
})
