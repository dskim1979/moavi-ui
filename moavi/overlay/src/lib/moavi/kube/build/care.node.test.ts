// @vitest-environment node
// MOAVI 쿠버네티스 관리 — 버전 규칙, 백업 설정, 노드 빼기·버전 올리기·되돌리기의 순서와 이어서 하기, 설치 묶음. Proxmox·SSH·클러스터만 가짜
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"

import yaml from "js-yaml"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const h = vi.hoisted(() => ({ rows: {} as Record<string, any>, log: [] as string[], fail: null as null | ((ip: string, script: string) => any), live: {} as Record<string, { ready: boolean; version: string }>, drain: null as any, renew: 0, audit: vi.fn(), sent: [] as string[], pingUsed: "", enc: { enabled: false, stage: "" } }))
vi.mock("@/lib/db/prisma", () => {
  const setting = { findUnique: async ({ where }: any) => h.rows[where.key_tenantId.key] && { value: structuredClone(h.rows[where.key_tenantId.key]) }, upsert: async ({ where, update }: any) => { h.rows[where.key_tenantId.key] = structuredClone(update.value) } }
  let line: Promise<any> = Promise.resolve()

  return { prisma: { setting, $transaction: (fn: any) => { const run = () => fn({ setting, $executeRaw: async () => 0 }); return (line = line.then(run, run)) } } }
})
vi.mock("@/lib/crypto/secret", () => ({ encryptSecret: (s: string) => Buffer.from(s).toString("base64"), decryptSecret: (s: string) => Buffer.from(s, "base64").toString() }))
vi.mock("@/lib/audit", () => ({ audit: h.audit }))
vi.mock("@/lib/connections/getConnection", () => ({ getConnectionById: async () => ({ id: "c" }) }))
vi.mock("../store", () => ({ getCluster: async () => ({ id: "k1", server: "https://10.0.0.1:6443" }), targetOf: () => ({}), rememberChart: async () => undefined }))
vi.mock("../helm/ops", () => ({ current: async () => null, upgradeArgs: (o: any) => ["upgrade", o.release] }))
vi.mock("../helm/run", () => ({ helm: async (_k: any, args: string[]) => { h.log.push(`helm ${args.join(" ")}`); return "{}" } }))
vi.mock("../helm/source", () => ({ chartFile: async () => ({ data: Buffer.from("x"), sha: "s" }) }))
vi.mock("../actions", () => ({ drain: async (_k: any, v: any) => { h.log.push(`drain ${v.name}${v.force ? " force" : ""}`); return h.drain ?? { done: true, needsForce: false, blocked: [], remaining: 0, waiting: [] } } }))
vi.mock("../client", () => ({ KubeError: class extends Error { constructor(m: string, public status: number) { super(m) } }, kube: async (_k: any, p: string, o: any) => {
  if (o?.method === "DELETE") { h.log.push(`delete ${p.split("/").pop()}`); return {} }
  if (o?.method === "PATCH") { h.log.push(`apply ${p.split("?")[0].split("/").pop()}`); return {} }
  if (p.includes("/leases/")) return { spec: { renewTime: String(++h.renew) } }

  return { items: Object.entries(h.live).map(([name, n]) => ({ metadata: { name }, status: { conditions: [{ type: "Ready", status: n.ready ? "True" : "False" }], nodeInfo: { kubeletVersion: n.version } } })) }
} }))
vi.mock("./run", () => ({ runBuild: async (_t: string, _id: string, runId: string) => { h.log.push(`rebuild ${runId}`) } }))
vi.mock("./pve", () => ({ removeVm: async (_c: any, _b: string, _v: any, n: any) => { h.log.push(`vm ${n.name}`); return true } }))
vi.mock("./ssh", () => ({
  SshError: class extends Error { constructor(public code: string, m: string) { super(m) } },
  sendFile: async (o: any, from: string, to: string, sha: string) => { h.sent.push(`${o.host} ${to} ${sha === createHash("sha256").update(readFileSync(from)).digest("hex")}`) },
  runScript: async (o: any, s: string) => {
    const what = /etcd-snapshot save --name (\S+)/.exec(s)?.[0].slice(14) ?? (/INSTALL_K3S/.test(s) ? "install" : /cluster-reset/.test(s) ? "reset" : /rm -rf/.test(s) ? "rejoin" : /uninstall/.test(s) ? "leave" : /moavi-backup/.test(s) ? "config" : /secrets-encrypt enable/.test(s) ? "enc-enable" : /rotate-keys/.test(s) ? "rotate" : /MOAVI_ENC/.test(s) ? "enc-status" : /moavi-cis/.test(s) ? "harden" : /moavi-kubelet/.test(s) ? "kubelet" : /^set -euo pipefail\nsystemctl restart k3s\n$/.test(s) ? "restart" : /servicelb/.test(s) ? "lb-off" : /ping -c 1/.test(s) ? "ping" : /etcd-snapshot ls/.test(s) ? "ls" : s.trim().split("\n").pop())
    h.log.push(`${o.host.split(".").pop()} ${what}`)
    const bad = h.fail?.(o.host, s)
    if (bad) return { out: "", err: "", hostKey: "", ...bad }
    const name = Object.keys(h.live)[Number(o.host.split(".").pop()) - 1]
    const to = /INSTALL_K3S_VERSION='?([^' ]+)/.exec(s)?.[1] ?? (what === "install" ? "v1.37.4+k3s1" : undefined)
    if (to) h.live[name].version = to

    if (what === "enc-enable") h.enc = { enabled: false, stage: "start" }
    if (what === "rotate") h.enc = { enabled: true, stage: "reencrypt_finished" }
    if (what === "enc-status") return { code: 0, out: `MOAVI_ENC=${h.enc.enabled ? "Enabled" : "Disabled"}\nMOAVI_STAGE=${h.enc.stage}\nMOAVI_HASH=match\n`, err: "", hostKey: "" }
    return { code: 0, out: what === "ls" ? "MOAVI_UPLOADED=yes" : what === "ping" && h.pingUsed ? `MOAVI_USED=${h.pingUsed}` : "", err: "", hostKey: "" }
  },
}))
const real = setTimeout

import { addChunk, finishBundle, listBundles, sendBundle } from "./bundle"
import { runCare, upgradeProblem } from "./care"
import { AGENT_SCRIPT, backupConfig, backupPlan, backupScript, choices, LEAVE_SCRIPT, LIST_SCRIPT, REJOIN_SCRIPT, restoreScript, s3Script, snapshotScript, snapshotsOf, stepTo, type BackupPlan } from "./care-plan"
import { installScript, mirrorInput, NIC_SCRIPT, prepareScript, registriesConfig, upgradeScript } from "./plan"
import { addBuild, dismissJob, getBuild, publicBuild, sealSecret, secretOf, type Build, type Job } from "./store"

const size = { cores: 2, memory: 4096, disk: 40 }
const FROM = "v1.37.3+k3s1"
const TO = "v1.37.4+k3s1"
const n = (name: string, role: "server" | "worker", i: number) => ({ name, role, host: "a", vmid: 200 + i, ip: `10.0.0.${i}` })
const s3: BackupPlan = { every: "6h", keep: 7, s3: { endpoint: "minio:9000", bucket: "etcd", folder: "", region: "", accessKey: "AKEY", secretKey: "S3SECRET" } }
async function start(job: Job, more: Partial<Build> = {}, plan?: BackupPlan) {
  const nodes = [n("s1", "server", 1), n("s2", "server", 2), n("s3", "server", 3), n("w1", "worker", 4)]
  await addBuild("t", { id: "b1", status: "running", step: "register", log: [], createdAt: "", beat: Date.now(), runId: "r1", clusterId: "k1", job, secret: sealSecret({ key: "KEY", publicKey: "P", tokens: { server: "STOKEN", agent: "ATOKEN" }, ...(plan ? { plan } : {}) }),
    input: { name: "prod", connectionId: "c", image: "ubuntu-2404", storage: "s", bridge: "b", gateway: "10.0.0.254", prefix: 24, dns: ["1.1.1.1"], vip: "10.0.0.50", version: "stable", serverSize: size, workerSize: size, nodes }, nodes: Object.fromEntries(nodes.map(x => [x.name, { state: "ready" as const, hostKey: "fp" }])), ...more })
  await runCare("t", "b1", "r1")

  return (await getBuild("t", "b1"))!
}
beforeEach(() => {
  Object.assign(h, { rows: {}, log: [], fail: null, drain: null, sent: [], pingUsed: "", enc: { enabled: false, stage: "" }, live: Object.fromEntries(["s1", "s2", "s3", "w1"].map(x => [x, { ready: true, version: FROM }])) })
  h.audit.mockClear()
  // 기다리는 시간만 줄임
  vi.stubGlobal("setTimeout", (fn: any, ms: number, ...a: any[]) => real(fn, Math.min(ms, 1), ...a))
})
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })

describe("rules", () => {
  it("goes one minor version at a time and never back", () => {
    expect([["v1.36.2+k3s1", TO], [FROM, TO], [TO, FROM], [TO, TO], ["v1.35.1+k3s1", TO], ["v1.37.4+k3s1", "v1.37.4+k3s2"], ["v1.34.2", TO]].map(([a, b]) => stepTo(a, b))).toEqual(["up", "up", "older", "same", "skips", "up", "unknown"])
    expect(choices(FROM, ["v1.38.0+k3s1", TO, FROM, "v1.39.0+k3s1", "v1.37.10+k3s1", TO])).toEqual([TO, "v1.37.10+k3s1", "v1.38.0+k3s1"])
    expect(upgradeProblem([{ name: "a", ready: false, version: FROM }], TO)?.code).toBe("notAllReady")
    // 중간에 멈춘 뒤: 벌써 올라간 노드가 섞여 있어도 됨
    expect(upgradeProblem([{ name: "a", ready: true, version: TO }, { name: "b", ready: true, version: FROM }], TO)).toBeNull()
  })
  it("every script is valid bash, and the settings are valid YAML", () => {
    const m = { url: "https://harbor.x:8443/proxy", username: "u", password: "p'w", ca: null }
    for (const s of [backupScript(s3, 3), snapshotScript("a"), s3Script("a"), LIST_SCRIPT, restoreScript("a"), REJOIN_SCRIPT, AGENT_SCRIPT, LEAVE_SCRIPT, NIC_SCRIPT, prepareScript(true), upgradeScript("server", TO, true), upgradeScript("worker", TO, false), installScript("worker", "a: 1\n", TO, { offline: true, mirror: m })]) execFileSync("bash", ["-n"], { input: s })
    expect(yaml.load(backupConfig(s3, 3))).toMatchObject({ "etcd-snapshot-schedule-cron": "0 */6 * * *", "etcd-snapshot-retention": 7, "etcd-s3-retention": 21, "etcd-s3-secret-key": "S3SECRET" })
    expect(yaml.load(registriesConfig(m))).toMatchObject({ mirrors: { "docker.io": { endpoint: ["https://harbor.x:8443"], rewrite: { "^(.*)$": "proxy/$1" } } }, configs: { "harbor.x:8443": { auth: { username: "u", password: "p'w" } } } })
  })
  it("takes nothing that could break out of a script", () => {
    for (const url of ["http://a", "https://a/$(x)", "https://u:p@a", "https://a\nb"]) expect(mirrorInput.safeParse({ url, username: "", password: "" }).success).toBe(false)
    for (const bad of [{ endpoint: "a b" }, { bucket: "x;y" }, { secretKey: "a\nMOAVI_EOF" }, { folder: "../x y" }]) expect(backupPlan.safeParse({ ...s3, s3: { ...s3.s3, ...bad } }).success).toBe(false)
    expect(() => restoreScript("../x")).toThrow()
    expect(() => snapshotScript("a;b")).toThrow()
    expect(snapshotsOf(["1700000000.5|10|on-demand-a", "x|1|b", "1700000001|2|../evil"]).map(s => s.name)).toEqual(["on-demand-a"])
  })
})

describe("jobs", () => {
  it("upgrades after a backup, one node at a time, management first", async () => {
    const b = await start({ kind: "upgrade", to: TO, done: [] })
    expect(b).toMatchObject({ status: "done", version: TO })
    expect(b.job).toBeUndefined()
    expect(h.log).toEqual([`1 save --name moavi-before-v1.37.4-k3s1`, "1 install", "2 install", "3 install", "4 install"])
  })
  it("stops at the node that failed and goes on from there", async () => {
    h.fail = (ip, s) => ip === "10.0.0.2" && s.includes("INSTALL_K3S") && { code: 1, err: "boom STOKEN" }
    const b = await start({ kind: "upgrade", to: TO, done: [] })
    expect(b).toMatchObject({ status: "failed", error: { code: "upgrade", node: "s2", text: "boom ***" }, job: { done: ["snapshot", "node:s1"] } })
    expect(h.log).not.toContain("3 install")
    Object.assign(h, { fail: null, log: [], rows: {} })
    expect((await start(b.job!)).status).toBe("done")
    expect(h.log).toEqual(["2 install", "3 install", "4 install"])
  })
  it("does not start an upgrade with a node down", async () => {
    h.live.w1.ready = false
    expect((await start({ kind: "upgrade", to: TO, done: [] })).error?.code).toBe("notAllReady")
    expect(h.log).toEqual([])
  })
  it("removes a worker: moves the pods, leaves, then the VM and the record", async () => {
    const b = await start({ kind: "remove", node: "w1", force: false, deleteVm: true, done: [] })
    expect(h.log).toEqual(["drain w1", "4 leave", "vm w1", "delete w1"])
    expect(b.status).toBe("done")
    expect([b.input.nodes.map(x => x.name), Object.keys(b.nodes)]).toEqual([["s1", "s2", "s3"], ["s1", "s2", "s3"]])
  })
  it("replaces a broken worker: forced drain, VM deleted, then made again under the same name", async () => {
    h.live.w1.ready = false
    const b = await start({ kind: "replace", node: "w1", done: [] })
    expect(h.log).toEqual(["drain w1 force", "4 leave", "vm w1", "delete w1", "rebuild r1"])
    expect(b.job).toBeUndefined()
    expect(b.status).toBe("running")
    expect(b.input.nodes.map(x => x.name)).toEqual(["s1", "s2", "s3", "w1"])
    expect(b.nodes.w1).toEqual({ state: "wait" })
    h.rows = {}
    expect((await start({ kind: "replace", node: "s1", done: [] })).error?.code).toBe("notWorker")
  })
  it("sets up external addresses: checks they are free, turns servicelb off once, installs MetalLB and the pool", async () => {
    const b = await start({ kind: "lb", from: "10.0.0.240", to: "10.0.0.245", done: [] })
    expect(h.log).toEqual(["1 ping", "1 lb-off", "2 lb-off", "3 lb-off", "apply metallb-system", "helm upgrade metallb --wait --timeout 8m --history-max 5 -o json --hide-notes", "apply moavi-pool", "apply moavi-l2"])
    expect([b.status, b.lb]).toEqual(["done", { from: "10.0.0.240", to: "10.0.0.245" }])
    h.rows = {}; h.log = []
    await start({ kind: "lb", from: "10.0.0.240", to: "10.0.0.250", done: [] }, { lb: { from: "10.0.0.240", to: "10.0.0.245" } })
    expect(h.log.some(x => x.includes("lb-off"))).toBe(false)
    h.rows = {}; h.log = []; h.pingUsed = "10.0.0.241"
    expect((await start({ kind: "lb", from: "10.0.0.240", to: "10.0.0.245", done: [] })).error).toMatchObject({ code: "lbUsed", text: "10.0.0.241" })
    expect(h.log).toEqual(["1 ping"])
  })
  it("puts in the security defaults one node at a time: management nodes and their secrets first, then the kubelet of each worker", async () => {
    const b = await start({ kind: "harden", done: [] })
    expect(h.log.filter(x => !x.endsWith("enc-status"))).toEqual(["1 enc-enable", "1 harden", "2 harden", "3 harden", "1 rotate", "1 restart", "2 restart", "3 restart", "4 kubelet"])
    expect(b.status).toBe("done")
    // 이미 다 켜진 클러스터: 설정만 다시 쓰고 암호화·두 번째 다시 시작은 하지 않음
    h.rows = {}; h.log = []
    expect((await start({ kind: "harden", done: [] })).status).toBe("done")
    expect(h.log.filter(x => !x.endsWith("enc-status"))).toEqual(["1 harden", "2 harden", "3 harden", "4 kubelet"])
  })
  it("stops when the secrets did not end up encrypted", async () => {
    // 다시 암호화는 끝났다고 하는데 켜지지 않은 채
    h.fail = (_ip, s) => { if (!/rotate-keys/.test(s)) return null; h.enc = { enabled: false, stage: "reencrypt_finished" }; return { code: 0 } }
    const b = await start({ kind: "harden", done: [] })
    expect(b.error).toMatchObject({ code: "encrypt", node: "s1" })
  })
  it("never removes a management node, nor one with pods that would be lost unless told to", async () => {
    expect((await start({ kind: "remove", node: "s2", force: true, deleteVm: true, done: [] })).error?.code).toBe("notWorker")
    h.rows = {}
    h.drain = { done: false, needsForce: true, blocked: [{ pod: "a/b" }], waiting: [] }
    expect((await start({ kind: "remove", node: "w1", force: false, deleteVm: true, done: [] })).error).toMatchObject({ code: "drainForce", text: "a/b" })
    expect(h.log).toEqual(["drain w1"])
  })
  it("keeps a VM whose node still answers when Kubernetes could not be removed", async () => {
    h.fail = (_ip, s) => s.includes("uninstall") && { code: 1, err: "x" }
    expect((await start({ kind: "remove", node: "w1", force: false, deleteVm: false, done: [] })).error?.code).toBe("leave")
    expect(h.log).not.toContain("delete w1")
  })
  it("sets the backup on the management nodes, checks S3, and keeps no key in sight", async () => {
    const b = await start({ kind: "backup", done: [] }, {}, s3)
    expect(h.log).toEqual(["1 config", "2 config", "3 config", "1 save --name moavi-s3-check", "1 ls"])
    expect(b.backup).toEqual({ every: "6h", keep: 7, s3: { endpoint: "minio:9000", bucket: "etcd", folder: "", region: "" } })
    expect(secretOf(b).plan).toBeUndefined()
    expect(JSON.stringify([publicBuild(b), h.audit.mock.calls])).not.toMatch(/S3SECRET|AKEY|STOKEN/)
  })
  it("restores on the first node alone, then brings the others back in", async () => {
    expect((await start({ kind: "restore", snapshot: "on-demand-a", done: [] })).status).toBe("done")
    expect(h.log).toEqual(["1 save --name moavi-before-restore", "2 systemctl stop k3s", "3 systemctl stop k3s", "1 reset", "2 rejoin", "3 rejoin", "4 systemctl restart k3s-agent"])
  })
  it("can be given up, which leaves the cluster as it is", async () => {
    h.live.w1.ready = false
    await start({ kind: "upgrade", to: TO, done: [] })
    const b = await dismissJob("t", "b1")
    expect([b.status, b.job, b.error, b.clusterId]).toEqual(["done", undefined, undefined, "k1"])
  })
})

describe("offline bundle", () => {
  const FILES = ["install.sh", "k3s", "images.tar.zst", "kube-vip.tar"]
  const pack = (edit: (dir: string) => void = () => undefined, info: object = {}, files = FILES, version = TO) => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "bundle-"))
    for (const f of files) writeFileSync(path.join(dir, f), `data of ${f}`)
    writeFileSync(path.join(dir, "bundle.json"), JSON.stringify({ version, arch: "amd64", kubeVip: "v1", sha256: Object.fromEntries(files.map(f => [f, createHash("sha256").update(readFileSync(path.join(dir, f))).digest("hex")])), ...info }))
    edit(dir)

    return execFileSync("tar", ["-cf", "-", "-C", dir, ...files, "bundle.json"])
  }
  const up = async (data: Buffer, id = crypto.randomUUID()) => { for (let at = 0; at < data.length;) at = await addChunk("t", id, at, data.subarray(at, at + 4000)); return finishBundle("t", id) }
  beforeEach(() => { vi.stubEnv("MOAVI_KUBE_BUNDLES", mkdtempSync(path.join(os.tmpdir(), "bundles-"))) })
  it("is put together from parts, checked, and sent to a node with its checksums", async () => {
    expect((await up(pack())).version).toBe(TO)
    expect((await listBundles("t")).map(b => b.version)).toEqual([TO])
    expect(await listBundles("other")).toEqual([])
    await sendBundle("t", TO, { host: "10.0.0.4", key: "K" }, "worker")
    expect(h.sent).toEqual(FILES.slice(0, 3).map(f => `10.0.0.4 /var/lib/moavi/${f} true`))
    await expect(sendBundle("t", FROM, { host: "x", key: "K" }, "worker")).rejects.toMatchObject({ code: "bundleMissing" })
  })
  it("is refused when damaged, linked to a file of this server, or something else", async () => {
    await expect(up(pack(d => writeFileSync(path.join(d, "k3s"), "other")))).rejects.toMatchObject({ code: "bundleSum" })
    await expect(up(pack(d => { mkdirSync(path.join(d, "x")); execFileSync("rm", [path.join(d, "k3s")]); symlinkSync("/etc/passwd", path.join(d, "k3s")) }))).rejects.toMatchObject({ code: "bundle" })
    await expect(up(pack(undefined, { version: "../../x" }))).rejects.toMatchObject({ code: "bundle" })
    await expect(up(Buffer.from("not a tar"))).rejects.toMatchObject({ code: "bundle" })
    expect(await listBundles("t")).toEqual([])
  })
  it("takes an RKE2 bundle next to a k3s one, and sends its own files", async () => {
    const RKE2 = ["install.sh", "rke2.linux-amd64.tar.gz", "sha256sum-amd64.txt", "rke2-images-core.linux-amd64.tar.zst", "rke2-images-canal.linux-amd64.tar.zst", "kube-vip.tar"]
    const V = "v1.37.4+rke2r1"
    await up(pack())
    expect(await up(pack(undefined, { distro: "rke2" }, RKE2, V))).toMatchObject({ version: V, distro: "rke2" })
    expect((await listBundles("t")).map(b => [b.distro, b.version])).toEqual([["rke2", V], ["k3s", TO]])
    await sendBundle("t", V, { host: "10.0.0.4", key: "K" }, "server")
    expect(h.sent).toEqual(RKE2.map(f => `10.0.0.4 /var/lib/moavi/${f} true`))
    // 설명과 버전의 배포판이 다르거나, 배포판의 파일이 빠졌으면 받지 않음
    await expect(up(pack(undefined, { distro: "k3s" }, RKE2, V))).rejects.toMatchObject({ code: "bundle" })
    await expect(up(pack(undefined, { distro: "rke2" }, RKE2.slice(1), V))).rejects.toMatchObject({ code: "bundle" })
  })
  it("takes parts only in order", async () => { await expect(addChunk("t", crypto.randomUUID(), 10, Buffer.from("x"))).rejects.toMatchObject({ code: "bundleLost" }) })
})
