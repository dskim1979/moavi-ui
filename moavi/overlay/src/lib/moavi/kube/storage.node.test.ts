// @vitest-environment node
// MOAVI 쿠버네티스 저장소 연결 — 권한 범위, 토큰이 새지 않는지, 다시 하기, 노드 맞추기, 끊기. Proxmox 와 클러스터, helm 만 가짜
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.
import yaml from "js-yaml"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const h = vi.hoisted(() => ({ rows: {} as any, pve: {} as any, objs: new Map<string, any>(), helm: [] as any[], audit: vi.fn(), tokens: 0, podRuns: true, denied: false, sha: "69d603228c40afd373d3e553778d1c622946eb7c19b5ace1975b93a72d32184e", helmFail: null as any }))
vi.mock("@/lib/db/prisma", () => {
  const setting = { findUnique: async ({ where }: any) => h.rows[where.key_tenantId.key] && { value: structuredClone(h.rows[where.key_tenantId.key]) }, upsert: async ({ where, update }: any) => { h.rows[where.key_tenantId.key] = structuredClone(update.value) } }
  let line: Promise<any> = Promise.resolve()

  return { prisma: { setting, $transaction: (fn: any) => { const run = () => fn({ setting, $executeRaw: async () => 0 }); return (line = line.then(run, run)) } } }
})
vi.mock("@/lib/crypto/secret", () => ({ encryptSecret: (s: string) => s, decryptSecret: (s: string) => s }))
vi.mock("@/lib/audit", () => ({ audit: h.audit }))
vi.mock("@/lib/connections/getConnection", () => ({ getConnectionById: async () => ({ id: "c", baseUrl: "https://pve1:8006", apiToken: "root@pam!x=ROOT" }) }))
vi.mock("@/lib/proxmox/client", () => ({ pveFetch: async (conn: any, path: string, init: any = {}) => {
  const method = init.method ?? "GET"
  const b = Object.fromEntries(init.body ?? [])
  const p = h.pve
  if (path === "/version") { if (conn.apiToken !== `${p.users[0]?.userid}!csi=${p.token}`) throw new Error("401"); return {} }
  if (h.denied && method !== "GET") throw new Error("PVE 403 Permission check failed (/access, User.Modify)")
  if (path === "/cluster/resources") return p.resources
  if (path === "/cluster/status") return p.status
  if (path === "/access/roles") { if (method === "POST") p.roles.push(b); return p.roles }
  if (path === "/access/users") { if (method === "POST") p.users.push(b); return p.users }
  if (path === "/access/acl") {
    if (method !== "PUT") return p.acl
    if (b.delete) p.acl = p.acl.filter((a: any) => !(a.path === b.path && a.ugid === b.users && a.roleid === b.roles))
    else p.acl.push({ type: "user", path: b.path, ugid: b.users, roleid: b.roles })
    return null
  }
  if (/\/token$/.test(path)) return p.token ? [{ tokenid: "csi" }] : []
  if (/\/token\/csi$/.test(path)) { if (method === "DELETE") { p.token = ""; return null } p.token = `TOKEN${++h.tokens}`; return { value: p.token } }
  if (/^\/access\/users\//.test(path) && method === "DELETE") { p.users = p.users.filter((u: any) => u.userid !== decodeURIComponent(path.split("/")[3])); return null }
  const cfg = /\/qemu\/(\d+)\/config$/.exec(path)
  if (cfg) return { scsihw: p.scsi }
  throw new Error(`unexpected ${method} ${path}`)
} }))
vi.mock("node:tls", () => ({ default: { connect: (_o: any, ok: () => void) => { setImmediate(ok); return { on: () => undefined, destroy: () => undefined } } } }))
vi.mock("./server", () => ({ findVms: async () => ({ vms: h.pve.vms, unreadable: [] }) }))
vi.mock("./helm/source", () => ({ chartFile: async () => ({ data: Buffer.from("x"), sha: h.sha }), HelmError: class HelmError extends Error { constructor(public code: string, m?: string) { super(m ?? code) } } }))
vi.mock("./helm/ops", () => ({ current: async () => h.objs.get("release") ?? null, isPending: (r: any) => !!r?.pending, upgradeArgs: () => ["upgrade"] }))
vi.mock("./helm/run", () => ({ helm: async (_k: any, args: string[], files: any) => {
  h.helm.push({ args, values: files?.values })
  if (h.helmFail) throw h.helmFail
  if (args[0] === "uninstall") h.objs.delete("release")
  else { h.objs.set("release", { version: 1 }); for (const [p, o] of h.objs) if (p.startsWith("/api/v1/nodes/") && o.metadata.labels["moavi.io/proxmox-storage"]) h.objs.set(`/apis/storage.k8s.io/v1/csinodes/${o.metadata.name}`, { metadata: { name: o.metadata.name }, spec: { drivers: [{ name: "csi.proxmox.sinextra.dev" }] } }) }
  return "{}"
} }))
vi.mock("./client", () => {
  class KubeError extends Error { constructor(m: string, public status: number) { super(m) } }
  const merge = (a: any, b: any): any => { const o = { ...a }; for (const [k, v] of Object.entries<any>(b)) if (v === null) delete o[k]; else o[k] = v && typeof v === "object" && !Array.isArray(v) ? merge(o[k] ?? {}, v) : v; return o }
  const kube = async (_k: any, url: string, o: any = {}) => {
    const p = url.split("?")[0]
    if (o.method === "DELETE") { if (!h.objs.delete(p)) throw new KubeError("not found", 404); for (const [x, v] of h.objs) if (x.includes("/persistentvolumes/") && v.spec.pvc === p) h.objs.delete(x); return {} }
    if (o.method === "PATCH") {
      const next = o.contentType.includes("apply") ? structuredClone(o.body) : merge(h.objs.get(p), o.body)
      h.objs.set(p, next)
      if (p.includes("/pods/") && h.podRuns) { next.status = { phase: "Running" }; h.objs.set("/api/v1/persistentvolumes/pv1", { metadata: { name: "pv1" }, spec: { storageClassName: next.metadata.name, csi: { driver: "csi.proxmox.sinextra.dev" }, pvc: p.replace("/pods/", "/persistentvolumeclaims/") } }) }
      return next
    }
    const v = h.objs.get(p)
    if (!v) throw new KubeError("not found", 404)
    return v
  }

  return { KubeError, kube, kubeList: async (_k: any, url: string) => { const p = `${url.split("?")[0]}/`; return { items: [...h.objs].filter(([x]) => x.startsWith(p) && !x.slice(p.length).includes("/")).map(([, v]) => v), truncated: false } } }
})
const real = setTimeout

import { driverValues, labelsFor, ownerOf, pveUser, regionOf, runStorage, setupInput, setupProblem, startStorage, storageOptions, storageView, type SetupInput } from "./storage"
import { getCluster } from "./store"

const ID = "4a646f34-41f6-473f-9e92-1177b21b721f"
const USER = pveUser(ID)
const CLASSES = "/apis/storage.k8s.io/v1/storageclasses"
const node = (name: string, labels: any = {}) => h.objs.set(`/api/v1/nodes/${name}`, { metadata: { name, labels, annotations: {} }, status: { conditions: [{ type: "Ready", status: "True" }], nodeInfo: {} } })
const cls = (name: string, storage: string) => ({ name, storage, fs: "ext4" as const, keep: false })
const setup = (more: Partial<SetupInput> = {}): SetupInput => ({ connectionId: "c", url: "https://pve1:8006", classes: [cls("proxmox-ceph", "ceph")], makeDefault: "proxmox-ceph", ...more })
const cluster = async () => (await getCluster("t", ID))!
const k: any = { id: ID, target: {} }
async function run(doing: any, v?: SetupInput) {
  const c = await cluster()
  const jobs: (() => Promise<void>)[] = []
  await startStorage("t", c, doing, fn => { jobs.push(fn) }, v ? { ...v, ...(await setupProblem(c, k, v)) } : undefined)
  await jobs[0]()

  return (await cluster()).storage
}
beforeEach(() => {
  Object.assign(h, { helm: [], tokens: 0, podRuns: true, denied: false, helmFail: null, objs: new Map(), sha: "69d603228c40afd373d3e553778d1c622946eb7c19b5ace1975b93a72d32184e",
    rows: { moavi_kube_clusters: { clusters: [{ id: ID, name: "prod", server: "", connectionIds: ["c"], podAccess: false, secret: "{}", createdAt: "" }] } },
    pve: { roles: [], users: [], acl: [], token: "", scsi: "virtio-scsi-single", status: [{ type: "cluster", name: "edge" }, { type: "node", name: "pve1", online: 1, ip: "10.0.0.1" }, { type: "node", name: "pve2", online: 0, ip: "10.0.0.2" }],
      vms: [{ connectionId: "c", cluster: "edge", host: "pve1", vmid: 101, name: "m1", status: "running" }, { connectionId: "c", cluster: "edge", host: "pve2", vmid: 102, name: "w1", status: "running" }],
      resources: [...["pve1", "pve2"].map(n => ({ type: "storage", storage: "ceph", node: n, status: "available", plugintype: "rbd", shared: 1, content: "images,rootdir", maxdisk: 100, disk: 40 })), { type: "storage", storage: "local-lvm", node: "pve1", status: "available", plugintype: "lvmthin", shared: 0, content: "images", maxdisk: 50, disk: 0 }, { type: "storage", storage: "smb", node: "pve1", status: "available", plugintype: "cifs", shared: 1, content: "images" }, { type: "storage", storage: "iso", node: "pve1", status: "available", plugintype: "dir", content: "iso" }] } })
  node("m1"); node("w1"); node("metal")
  h.objs.set(`${CLASSES}/local-path`, { metadata: { name: "local-path", annotations: { "storageclass.kubernetes.io/is-default-class": "true" } }, provisioner: "rancher.io/local-path" })
  h.audit.mockClear()
  vi.stubGlobal("setTimeout", (fn: any, ms: number, ...a: any[]) => real(fn, Math.min(ms, 1), ...a))
})
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers() })

describe("choices", () => {
  it("offers only storages the driver can use, and addresses that are up", async () => {
    const o = await storageOptions({} as any).catch(() => null) ?? await storageOptions({ baseUrl: "https://pve1:8006" } as any)
    expect(o.storages.map(s => [s.name, s.hosts.length, s.free])).toEqual([["ceph", 2, 60], ["local-lvm", 1, 50]])
    expect(o.region).toBe("edge")
    expect((await storageOptions({ baseUrl: "https://127.0.0.1:9006" } as any)).urls).toEqual(["https://10.0.0.1:8006"])
  })
  it("does not touch labels of other tools", () => {
    const n = (labels: any, annotations: any = {}) => ({ metadata: { name: "n", labels, annotations } })
    expect(() => labelsFor(n({ "topology.kubernetes.io/zone": "rack1" }), "edge", "pve1")).toThrow(/rack1/)
    expect(labelsFor(n({ "topology.kubernetes.io/zone": "pve1", "topology.kubernetes.io/region": "edge" }, { "moavi.io/storage-zone": "pve1" }), "edge", "pve2")).toMatchObject({ moved: true, labels: { "topology.kubernetes.io/zone": "pve2" } })
    expect(regionOf([n({ "topology.kubernetes.io/region": "kr" }), n({})], "edge")).toBe("kr")
    expect(() => regionOf([n({ "topology.kubernetes.io/region": "a" }), n({ "topology.kubernetes.io/region": "b" })], "edge")).toThrow()
  })
  it("refuses wrong choices before anything is made", async () => {
    const c = await cluster()
    await expect(setupProblem(c, k, setup({ url: "https://evil:8006" }))).rejects.toMatchObject({ code: "address" })
    await expect(setupProblem(c, k, setup({ classes: [cls("x", "smb")] }))).rejects.toMatchObject({ code: "noStorage" })
    h.pve.scsi = "lsi"
    await expect(setupProblem(c, k, setup())).rejects.toMatchObject({ code: "scsi" })
    expect(setupInput.safeParse(setup({ classes: [cls("a", "ceph"), cls("a", "ceph")] })).success).toBe(false)
    expect(h.pve.users).toEqual([])
  })
})

describe("setup", () => {
  it("gives rights on the node VMs and chosen storages only, and keeps the token out of records", async () => {
    expect(await run("setup", setup())).toMatchObject({ status: "done", user: USER, region: "edge" })
    expect(h.pve.acl.map((a: any) => a.path).sort()).toEqual(["/storage/ceph", "/vms/101", "/vms/102"])
    const cfg: any = yaml.load(Buffer.from(h.objs.get("/api/v1/namespaces/csi-proxmox/secrets/moavi-proxmox-storage").data["config.yaml"], "base64").toString())
    expect(cfg.clusters[0]).toMatchObject({ url: "https://pve1:8006/api2/json", insecure: false, token_secret: "TOKEN1", region: "edge" })
    expect(cfg.features.controllerVmID).toBe(ownerOf(ID))
    expect(ownerOf(ID)).toBeGreaterThan(989_999_999)
    expect(ownerOf(ID)).toBeLessThan(1_000_000_000)
    expect(JSON.stringify([h.rows, h.helm, h.audit.mock.calls])).not.toContain("TOKEN1")
    expect(h.objs.get("/api/v1/nodes/w1").metadata.labels).toMatchObject({ "topology.kubernetes.io/zone": "pve2", "topology.kubernetes.io/region": "edge" })
    expect(h.objs.get("/api/v1/nodes/metal").metadata.labels).toEqual({})
    const v = await storageView(await cluster(), k)
    expect(v.classes.filter(c => c.isDefault).map(c => c.name)).toEqual(["proxmox-ceph"])
    expect(v.link).not.toHaveProperty("runId")
    expect([...h.objs.keys()].filter(x => x.includes("moavi-check"))).toEqual([])
    expect(h.objs.get(`${CLASSES}/proxmox-ceph`)).toMatchObject({ parameters: { discard: "on" }, mountOptions: ["discard"] })
  })
  it("adds a storage with the same token and account", async () => {
    await run("setup", setup())
    await run("setup", setup({ classes: [cls("proxmox-local-lvm", "local-lvm")], makeDefault: null }))
    expect(h.tokens).toBe(1)
    expect(h.pve.users.length).toBe(1)
    expect(h.pve.acl.map((a: any) => a.path)).toContain("/storage/local-lvm")
    expect(h.pve.acl.map((a: any) => a.path)).toContain("/storage/ceph")
  })
  it("offers no class when the test disk fails, says why, and finishes on retry", async () => {
    h.podRuns = false
    h.objs.set("/api/v1/namespaces/csi-proxmox/events/e", { message: "no free lun" })
    let now = Date.now()
    vi.spyOn(Date, "now").mockImplementation(() => (now += 20_000))
    const l = await run("setup", setup())
    expect(l).toMatchObject({ status: "failed", step: "check", error: { code: "check", text: "ceph: no free lun" } })
    expect(h.objs.has(`${CLASSES}/proxmox-ceph`)).toBe(false)
    vi.mocked(Date.now).mockRestore()
    h.podRuns = true
    expect((await run("setup", undefined))?.status).toBe("done")
    expect(h.objs.has(`${CLASSES}/proxmox-ceph`)).toBe(true)
  })
  it("explains missing Proxmox rights and refuses a driver that is not the checked one", async () => {
    h.denied = true
    expect((await run("setup", setup()))?.error?.code).toBe("pveRights")
    h.denied = false
    h.sha = "other"
    expect((await run("setup"))?.error?.code).toBe("chart")
    expect(h.helm).toEqual([])
  })
  it("hides the token in an error of helm", async () => {
    h.helmFail = Object.assign(new Error("bad TOKEN1 here"), {})
    expect((await run("setup", setup()))?.error?.text).toBe("bad *** here")
  })
  it("runs only one job at a time", async () => {
    const c = await cluster()
    await startStorage("t", c, "setup", () => undefined, { ...setup(), user: USER, region: "edge" })
    await expect(startStorage("t", await cluster(), "sync", () => undefined)).rejects.toMatchObject({ code: "busy" })
    await runStorage("t", ID, "someone-else")
    expect((await cluster()).storage?.status).toBe("running")
  })
  it("restarts the controller only when its configuration changes", () => {
    expect((yaml.load(driverValues(true, "s")) as any).extraVolumes[0].secret.items).toEqual([{ key: "ca.pem", path: "ca.pem" }])
    expect((yaml.load(driverValues(false, "s")) as any).podAnnotations).toEqual({ "moavi.io/config": "s" })
  })
})

describe("afterwards", () => {
  it("follows a VM that moved, a new node and a removed one", async () => {
    await run("setup", setup())
    h.pve.vms[1].host = "pve1"
    h.pve.vms.push({ connectionId: "c", cluster: "edge", host: "pve2", vmid: 103, name: "w2", status: "running" })
    h.pve.vms.shift()
    node("w2")
    h.objs.delete("/api/v1/nodes/m1")
    h.objs.set("/apis/storage.k8s.io/v1/csinodes/w2", { metadata: { name: "w2" }, spec: { drivers: [{ name: "csi.proxmox.sinextra.dev" }] } })
    h.objs.set("/api/v1/namespaces/csi-proxmox/pods/plugin-w1", { metadata: { name: "plugin-w1", ownerReferences: [{ kind: "DaemonSet" }] }, spec: { nodeName: "w1" } })
    expect((await run("sync"))?.status).toBe("done")
    expect(h.objs.get("/api/v1/nodes/w1").metadata.labels["topology.kubernetes.io/zone"]).toBe("pve1")
    expect(h.objs.has("/api/v1/namespaces/csi-proxmox/pods/plugin-w1")).toBe(false)
    expect(h.pve.acl.map((a: any) => a.path).sort()).toEqual(["/storage/ceph", "/vms/102", "/vms/103"])
    expect(h.helm.length).toBe(1)
  })
  it("does not disconnect while a disk exists, and cleans up everything else", async () => {
    await run("setup", setup())
    h.objs.set("/api/v1/persistentvolumes/a", { metadata: { name: "a" }, spec: { csi: { driver: "csi.proxmox.sinextra.dev" }, claimRef: { namespace: "app", name: "data" } } })
    expect((await run("remove"))?.error).toMatchObject({ code: "inUse", text: "app/data" })
    expect(h.pve.users.length).toBe(1)
    h.objs.delete("/api/v1/persistentvolumes/a")
    expect(await run("remove")).toBeUndefined()
    expect(h.pve.users).toEqual([])
    expect(h.objs.get("/api/v1/nodes/w1").metadata.labels).toEqual({})
    expect(h.objs.has(`${CLASSES}/proxmox-ceph`)).toBe(false)
    expect(h.objs.has(`${CLASSES}/local-path`)).toBe(true)
  })
})
