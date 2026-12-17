// @vitest-environment node
// MOAVI 쿠버네티스 만들기 — 실행 순서·이어서 하기·비밀값. Proxmox·SSH·클러스터만 가짜
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.
import { beforeEach, describe, expect, it, vi } from "vitest"

const h = vi.hoisted(() => ({ rows: {} as Record<string, any>, calls: [] as string[], scripts: [] as { ip: string; script: string; hostKey?: string }[], fail: null as null | ((ip: string, script: string) => any), clusters: [] as any[], audit: vi.fn(), sets: [] as any[], existing: new Set<string>() }))
vi.mock("@/lib/db/prisma", () => {
  // 실제로는 DB 잠금이 한 줄로 세움
  let line: Promise<any> = Promise.resolve()
  const setting = { findUnique: async ({ where }: any) => h.rows[where.key_tenantId.key] && { value: structuredClone(h.rows[where.key_tenantId.key]) }, upsert: async ({ where, update }: any) => { h.rows[where.key_tenantId.key] = structuredClone(update.value) } }

  return { prisma: { setting, $transaction: (fn: any) => (line = line.then(() => fn({ setting, $executeRaw: async () => 0 }), () => fn({ setting, $executeRaw: async () => 0 }))) } }
})
vi.mock("@/lib/crypto/secret", () => ({ encryptSecret: (s: string) => `enc:${Buffer.from(s).toString("base64")}`, decryptSecret: (s: string) => Buffer.from(s.slice(4), "base64").toString() }))
vi.mock("@/lib/audit", () => ({ audit: h.audit }))
vi.mock("@/lib/connections/getConnection", () => ({ getConnectionById: async () => ({ id: "c" }) }))
vi.mock("../client", () => ({ kube: async (_k: any, p: string) => { h.calls.push(`api ${p}`) }, forgetAgent: () => undefined }))
vi.mock("../store", () => ({ KubeStoreError: class extends Error { code = "name" }, getCluster: async (_t: string, id: string) => h.clusters.find(c => c.id === id) ?? null, addCluster: async (_t: string, i: any, target: any) => { const c = { id: `k${h.clusters.length + 1}`, ...i, target }; h.clusters.push(c); return c } }))
vi.mock("../helm/sets", () => ({ newRun: async (_t: string, clusterId: string, wanted: any) => { h.sets.push({ clusterId, wanted }); return { clusterId, runId: "a1" } }, runSet: async (_t: string, clusterId: string) => { const b = h.rows.moavi_kube_builds.builds[0]; h.calls.push(`apps ${clusterId} after ${b.status}`) } }))
vi.mock("./pve", () => ({ ensureImage: async (_c: any, host: string) => { h.calls.push(`image ${host}`); return `${host}:img` }, ensureVm: async (_c: any, _b: string, _v: any, n: any) => { h.calls.push(`vm ${n.name}`); const made = !h.existing.has(n.name); h.existing.add(n.name); return made }, removeVm: async () => true }))
vi.mock("./ssh", () => ({
  NODE_USER: "moavi", SshError: class extends Error { constructor(public code: string, m: string) { super(m) } },
  runScript: async (o: any, script: string) => {
    h.scripts.push({ ip: o.host, script, hostKey: o.hostKey })
    const bad = h.fail?.(o.host, script)
    if (bad) { if (bad instanceof Error) throw bad; return { out: "", err: "", hostKey: `fp-${o.host}`, ...bad } }
    const all = h.rows.moavi_kube_builds.builds[0].input.nodes
    const out = script.includes("k3s --version") ? "MOAVI_VERSION=v1.37.3+k3s1" : script.includes("MOAVI_READY") ? all.map((n: any) => `MOAVI_READY=${n.name}`).join("\n") : script.includes("MOAVI_TOKEN") ? `MOAVI_TOKEN=${btoa("account-token")}\nMOAVI_CA=${btoa("-----BEGIN CERTIFICATE-----\nx")}` : ""

    return { code: 0, out, err: "", hostKey: `fp-${o.host}` }
  },
}))

import { runBuild, startBuild } from "./run"
import { addBuild, clean, dropBuild, getBuild, isStalled, publicBuild, sealSecret, STALL_MS, type Build } from "./store"

const size = { cores: 2, memory: 4096, disk: 40 }
const n = (name: string, role: "server" | "worker", host: string, i: number) => ({ name, role, host, vmid: 200 + i, ip: `10.0.0.${i}` })
const TOKENS = { server: "SERVERTOKEN", agent: "AGENTTOKEN" }
const build = (): Build => ({
  id: "b1", status: "running", step: "image", log: [], createdAt: "", beat: Date.now(), runId: "r1", secret: sealSecret({ key: "KEY", publicKey: "PUB", tokens: TOKENS }),
  input: { name: "prod", connectionId: "c", image: "ubuntu-2404", storage: "s", bridge: "vmbr0", gateway: "10.0.0.254", prefix: 24, dns: ["1.1.1.1"], vip: "10.0.0.50", version: "stable", serverSize: size, workerSize: size, nodes: [n("s1", "server", "a", 1), n("s2", "server", "b", 2), n("s3", "server", "c", 3), n("w1", "worker", "a", 4)] },
  nodes: { s1: { state: "wait" }, s2: { state: "wait" }, s3: { state: "wait" }, w1: { state: "wait" } },
})
const installs = () => h.scripts.filter(s => s.script.includes("k3s --version"))
const now = async () => (await getBuild("t", "b1"))!
beforeEach(async () => {
  Object.assign(h, { rows: {}, calls: [], scripts: [], fail: null, clusters: [], sets: [], existing: new Set() })
  h.audit.mockClear()
  await addBuild("t", build())
})

describe("building a cluster", () => {
  it("goes through in order, and registers it at the shared address", async () => {
    await runBuild("t", "b1", "r1")
    const b = await now()
    expect(b).toMatchObject({ status: "done", version: "v1.37.3+k3s1", clusterId: "k1" })
    expect(Object.values(b.nodes).map(x => x.state)).toEqual(["ready", "ready", "ready", "ready"])
    expect(installs().map(s => s.ip)).toEqual(["10.0.0.1", "10.0.0.2", "10.0.0.3", "10.0.0.4"])
    // 첫 노드에 깔린 버전을 나머지에도
    expect(installs().map(s => /INSTALL_K3S_\w+='?([^ ']+)/.exec(s.script)![1])).toEqual(["stable", "v1.37.3+k3s1", "v1.37.3+k3s1", "v1.37.3+k3s1"])
    expect(installs().map(s => s.script.includes("kube-vip"))).toEqual([true, false, false, false])
    expect(h.clusters).toMatchObject([{ name: "prod", connectionIds: ["c"], target: { server: "https://10.0.0.50:6443", auth: { token: "account-token" } } }])
    // 두 번째 접속부터는 기억한 호스트 키로
    expect(h.scripts.filter(s => s.ip === "10.0.0.4").map(s => s.hostKey)).toEqual([undefined, "fp-10.0.0.4", "fp-10.0.0.4"])
  })
  it("stops where it failed, and goes on from there without doing the rest again", async () => {
    h.fail = (ip, s) => ip === "10.0.0.2" && s.includes("k3s --version") && { code: 1, err: `join failed with ${TOKENS.server}` }
    await runBuild("t", "b1", "r1")
    expect(await now()).toMatchObject({ status: "failed", step: "servers", error: { code: "install", node: "s2", text: "join failed with ***" }, nodes: { s1: { state: "joined" }, s2: { state: "boot" } } })
    h.fail = null
    h.scripts = []
    let job: any
    await startBuild("t", "b1", fn => { job = fn })
    await job()
    expect((await now()).status).toBe("done")
    expect((await now()).error).toBeUndefined()
    expect(installs().map(s => s.ip)).toEqual(["10.0.0.2", "10.0.0.3", "10.0.0.4"])
    expect(h.audit.mock.calls.filter(([a]) => a.resourceType === "vm")).toHaveLength(4)
  })
  it("says so when a node has no way out to the internet, and when a host key changed", async () => {
    h.fail = (ip, s) => ip === "10.0.0.4" && s.includes("cloud-init") && { code: 40 }
    await runBuild("t", "b1", "r1")
    expect((await now()).error).toMatchObject({ code: "internet", node: "w1" })
  })
  it("adds a worker with the same settings, and leaves the others alone", async () => {
    await runBuild("t", "b1", "r1")
    h.scripts = []
    h.calls = []
    let job: any
    const extra = n("w2", "worker", "b", 5)
    await startBuild("t", "b1", fn => { job = fn }, b => ({ ...b, input: { ...b.input, nodes: [...b.input.nodes, extra] }, nodes: { ...b.nodes, w2: { state: "wait" } } }))
    await job()
    expect(await now()).toMatchObject({ status: "done", clusterId: "k1", nodes: { w2: { state: "ready" } } })
    expect(installs().map(s => s.ip)).toEqual(["10.0.0.5"])
    expect(h.calls).toEqual(["image b", "vm w2"])
    expect(h.clusters).toHaveLength(1)
    // 이미 있는 클러스터에 더한 것은 "만듦"으로 남기지 않음
    expect(h.audit.mock.calls.filter(([a]) => a.resourceType === "kube_cluster").map(([a]) => a.action)).toEqual(["create", "update"])
  })
  it("is run by one at a time; a stalled one can be taken over, and the old one stops", async () => {
    await expect(startBuild("t", "b1", () => undefined)).rejects.toMatchObject({ code: "busy" })
    await expect(dropBuild("t", "b1")).rejects.toMatchObject({ code: "busy" })
    h.rows.moavi_kube_builds.builds[0].beat = Date.now() - STALL_MS - 1
    expect(isStalled(await now())).toBe(true)
    await startBuild("t", "b1", () => undefined)
    await runBuild("t", "b1", "r1")
    expect(h.calls).toEqual([])
    expect((await now()).status).toBe("running")
  })
  it("never hands out the keys", async () => {
    await runBuild("t", "b1", "r1")
    const seen = JSON.stringify([publicBuild(await now()), h.audit.mock.calls])
    for (const s of ["KEY", "SERVERTOKEN", "AGENTTOKEN", "account-token", "enc:", "fp-"]) expect(seen).not.toContain(s)
    expect(JSON.stringify(h.rows)).not.toContain("SERVERTOKEN")
    expect(clean("x -----BEGIN OPENSSH PRIVATE KEY-----\nabc", [])).toBe("x ***")
  })
})

describe("servers for Accordion", () => {
  it("stops once the VMs run: nothing is installed, and the network device is noted", async () => {
    h.rows = {}
    await addBuild("t", { ...build(), input: { ...build().input, image: "rocky-9", purpose: "accordion" } })
    h.fail = (_ip, s) => s.includes("MOAVI_NIC") && { code: 0, out: "MOAVI_NIC=eth0" }
    await runBuild("t", "b1", "r1")
    const b = await now()
    expect([b.status, b.clusterId, b.nodes.w1.nic]).toEqual(["done", undefined, "eth0"])
    expect(installs()).toEqual([])
    expect(h.clusters).toEqual([])
    // 다른 클러스터를 만들어도 이 목록은 남음
    await addBuild("t", { ...build(), id: "b2", input: { ...build().input, name: "other" } })
    expect(await getBuild("t", "b1")).not.toBeNull()
  })
})

describe("apps picked in the wizard", () => {
  it("are installed once, after the cluster is done, and their passwords are not kept", async () => {
    const wanted = [{ chart: "harbor", values: "harborAdminPassword: Geheim123" }]
    h.rows = {}
    await addBuild("t", { ...build(), secret: sealSecret({ key: "KEY", publicKey: "PUB", tokens: TOKENS, apps: wanted }) })
    await runBuild("t", "b1", "r1")
    expect(h.sets).toEqual([{ clusterId: "k1", wanted }])
    expect(h.calls.at(-1)).toBe("apps k1 after done")
    expect(Buffer.from((await now()).secret.slice(4), "base64").toString()).not.toContain("Geheim123")
    expect(Buffer.from((await now()).secret.slice(4), "base64").toString()).toContain("SERVERTOKEN")
  })
})
