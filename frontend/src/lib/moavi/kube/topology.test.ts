// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.
import { describe, expect, it } from "vitest"

import { chain, layout, MAX_APPS, narrow, topologyOf, withHosts, type Topology, type TopologyInput } from "./topology"

const node = (name: string, ready = "True") => ({ metadata: { name }, status: { conditions: [{ type: "Ready", status: ready }], addresses: [{ type: "InternalIP", address: "10.0.0.1" }] } })
const pod = (app: string, n: string, ok = true, more: any = {}, ns = "shop") => ({ metadata: { name: `${app}-${n}-${Math.random()}`, namespace: ns, labels: { app, "pod-template-hash": "x1" }, ownerReferences: [{ kind: "ReplicaSet", name: `${app}-x1`, controller: true }] }, spec: { nodeName: n, containers: [{}], ...more }, status: ok ? { phase: "Running", containerStatuses: [{ ready: true }] } : { phase: "Running", containerStatuses: [{ ready: false, state: { waiting: { reason: "CrashLoopBackOff" } } }] } })
const deploy = (name: string, want: number, ready: number, ns = "shop") => ({ kind: "Deployment", item: { metadata: { name, namespace: ns }, spec: { replicas: want, template: { metadata: { labels: { app: name } } } }, status: { readyReplicas: ready } } })
const service = (name: string, app: string | null, more: any = {}, status: any = {}, ns = "shop") => ({ metadata: { name, namespace: ns }, spec: { type: "ClusterIP", ports: [{ port: 80 }], ...(app ? { selector: { app } } : {}), ...more }, status })
const ingress = (name: string, host: string, svc: string) => ({ metadata: { name, namespace: "shop" }, spec: { rules: [{ host, http: { paths: [{ backend: { service: { name: svc } } }] } }] } })
const input = (more: Partial<TopologyInput> = {}): TopologyInput => ({
  nodes: [node("n1"), node("n2"), node("n3")], workloads: [deploy("web", 2, 2), deploy("db", 2, 2), deploy("old", 1, 0), deploy("dns", 1, 1, "kube-system")],
  pods: [pod("web", "n1"), pod("web", "n3"), pod("db", "n1", true, { volumes: [{ persistentVolumeClaim: { claimName: "data" } }] }), pod("db", "n2"), pod("old", "n3", false), pod("dns", "n1", true, {}, "kube-system")],
  services: [service("web", "web"), service("db", "db"), service("old", "old"), service("lost", "nobody"), service("kubernetes", null), service("lb", "web", { type: "LoadBalancer" }, { loadBalancer: { ingress: [{ ip: "10.0.0.9" }] } })],
  ingresses: [ingress("shop", "shop.example.com", "web"), ingress("typo", "typo.example.com", "nope"), ingress("old", "old.example.com", "old")], routes: [], ...more,
})
const place = (n: string, host: string): any => ({ node: n, controlPlane: false, ready: true, pods: 1, vm: { cluster: "dc", host, vmid: Number(n.slice(1)) + 100 } })
const places = [place("n1", "h1"), place("n2", "h1"), place("n3", "h2")]
const get = (t: Topology, id: string) => t.items.find(i => i.id === id)!

describe("topology", () => {
  const t = withHosts(topologyOf(input()), places)
  it("joins the way in to the physical server", () => {
    expect([...chain(t, "Ingress/shop/shop")].sort()).toEqual(["Deployment/shop/web", "Host//dc / h1", "Host//dc / h2", "Ingress/shop/shop", "Node//n1", "Node//n3", "Service/shop/web"].sort())
    expect(get(t, "Node//n1").note).toBe("VM 101 · 10.0.0.1")
    expect(get(t, "LoadBalancer/shop/lb")).toMatchObject({ col: "entry", note: "10.0.0.9", level: "ok" })
    expect(get(t, "Deployment/shop/db").disks).toEqual(["data"])
  })
  it("what hangs on a server does not include its neighbours", () => {
    const on = chain(t, "Host//dc / h2")
    expect(on.has("Ingress/shop/shop")).toBe(true)
    expect([on.has("Deployment/shop/db"), on.has("Node//n1")]).toEqual([false, false])
  })
  it("says where a way is broken", () => {
    expect(get(t, "Ingress/shop/typo")).toMatchObject({ level: "bad", why: "noService" })
    expect(get(t, "Service/shop/old")).toMatchObject({ level: "bad", why: "notReady" })
    expect(get(t, "Ingress/shop/old")).toMatchObject({ level: "bad", why: "down" })
    expect(get(t, "Service/shop/lost")).toMatchObject({ level: "bad", why: "noPods" })
    expect(get(t, "Service/shop/kubernetes")).toBeUndefined()
  })
  it("a service still points at its app when that has no pods", () => {
    const x = topologyOf(input({ pods: [] }))
    expect(x.links).toContainEqual(["Service/shop/web", "Deployment/shop/web"])
    expect(get(x, "Service/shop/web").why).toBe("noPods")
  })
  it("points out copies that share one server, unless there is only one", () => {
    expect(get(t, "Deployment/shop/db")).toMatchObject({ level: "warn", why: "oneHost" })
    expect(get(t, "Deployment/shop/web").why).toBeUndefined()
    const one = withHosts(topologyOf(input()), places.map(p => ({ ...p, vm: { ...p.vm, host: "h1" } })))
    expect(one.items.filter(i => i.why === "oneHost")).toEqual([])
  })
  it("works without knowing the servers", () => {
    const x = withHosts(topologyOf(input()), [])
    expect(x.items.some(i => i.col === "host")).toBe(false)
    expect(x.items.some(i => i.why === "oneHost")).toBe(false)
  })
  it("reads HTTPRoute, also into another namespace", () => {
    const x = topologyOf(input({ ingresses: [], routes: [{ metadata: { name: "r", namespace: "edge" }, spec: { hostnames: ["a.example.com"], rules: [{ backendRefs: [{ name: "web", namespace: "shop" }] }] } }] }))
    expect(get(x, "HTTPRoute/edge/r")).toMatchObject({ note: "a.example.com", level: "ok" })
    expect(x.links).toContainEqual(["HTTPRoute/edge/r", "Service/shop/web"])
  })
  it("hides system apps and healthy paths on request, never the servers", () => {
    const all = { ns: "", system: false, badOnly: false }
    expect(narrow(t, all).items.some(i => i.name === "dns")).toBe(false)
    expect(narrow(t, { ...all, system: true }).items.some(i => i.name === "dns")).toBe(true)
    const bad = narrow(t, { ...all, badOnly: true }).items.map(i => i.id)
    expect(bad).toContain("Deployment/shop/old")
    expect(bad).not.toContain("Ingress/shop/shop")
    expect(bad).toContain("Host//dc / h2")
    expect(narrow(t, { ...all, ns: "empty" }).items.every(i => i.col === "node" || i.col === "host")).toBe(true)
  })
  it("keeps the apps with problems when there are too many", () => {
    const many = Array.from({ length: MAX_APPS + 5 }, (_, i) => deploy(`a${i}`, 1, i === 99 ? 0 : 1))
    const x = narrow(topologyOf(input({ workloads: many, pods: [], services: [], ingresses: [] })), { ns: "", system: false, badOnly: false })
    expect(x.hidden).toBe(5)
    expect(x.items.some(i => i.name === "a99")).toBe(true)
  })
  it("never draws two cards over each other", () => {
    const { y, height } = layout(t, 68)
    for (const col of ["entry", "service", "app", "node", "host"]) {
      const ys = t.items.filter(i => i.col === col).map(i => y.get(i.id)!).sort((a, b) => a - b)
      ys.forEach((v, i) => { expect(v).toBeGreaterThanOrEqual(0); if (i) expect(v - ys[i - 1]).toBeGreaterThanOrEqual(67.99); expect(v + 68).toBeLessThanOrEqual(height + 0.01) })
    }
  })
})
