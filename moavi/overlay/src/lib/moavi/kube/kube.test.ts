// MOAVI 쿠버네티스 — 판단하는 부분의 시험
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.
import { describe, expect, it } from "vitest"

import { drainPlan, parseManifests } from "./actions"
import { blockedAddress } from "./client"
import { checkFilePath } from "./exec"
import { checkName } from "./kinds"
import { parseKubeconfig } from "./kubeconfig"
import { cleanObject, hasMask, MASK } from "./mask"
import { podView, quantity } from "./model"
import { findRisks, matchNodes, swapUuid, type Vm } from "./placement"
import { auditCluster, auditPods } from "./posture"
import { lineDiff } from "./relations"

const config = (cluster: object, user: object, more: object = {}) => JSON.stringify({ "current-context": "a", contexts: [{ name: "a", context: { cluster: "c", user: "u" } }], clusters: [{ name: "c", cluster }], users: [{ name: "u", user }], ...more })
const code = (fn: () => unknown) => { try { fn() } catch (e: any) { return e.code } return "ok" }

describe("parseKubeconfig", () => {
  const server = "https://10.0.0.1:6443"
  it("reads a token", () => expect(parseKubeconfig(config({ server }, { token: "t" }))).toMatchObject({ server, auth: { token: "t" } }))
  it.each([
    ["http", { server: "http://10.0.0.1" }, { token: "t" }, "https"],
    ["no certificate check", { server, "insecure-skip-tls-verify": true }, { token: "t" }, "insecure"],
    ["a login program", { server }, { exec: { command: "aws" } }, "exec"],
    ["a certificate path", { server, "certificate-authority": "/etc/ca.crt" }, { token: "t" }, "file"],
    ["no credentials", { server }, {}, "auth"],
    ["a broken CA", { server, "certificate-authority-data": "aGVsbG8=" }, { token: "t" }, "pem"],
  ])("refuses %s", (_n, cluster, user, want) => expect(code(() => parseKubeconfig(config(cluster, user)))).toBe(want))
  it("asks for a context when several exist and none is current", () => {
    const two = config({ server }, { token: "t" }, { "current-context": "", contexts: [{ name: "a", context: { cluster: "c", user: "u" } }, { name: "b", context: { cluster: "c", user: "u" } }] })
    expect(code(() => parseKubeconfig(two))).toBe("context")
    expect(code(() => parseKubeconfig(two, "b"))).toBe("ok")
  })
})

describe("addresses and names", () => {
  it.each(["127.0.0.1", "169.254.169.254", "::1", "fe80::1", "::ffff:127.0.0.1"])("blocks %s", ip => expect(blockedAddress(ip)).toBe(true))
  it.each(["10.0.0.1", "192.168.0.10", "fd00::1"])("allows %s", ip => expect(blockedAddress(ip)).toBe(false))
  it.each(["../x", "a/b", "a?b", "", ".."])("refuses the name %j", n => expect(() => checkName(n)).toThrow())
  it("wants absolute file paths", () => { expect(() => checkFilePath("etc")).toThrow(); expect(() => checkFilePath("/a\nb")).toThrow(); expect(checkFilePath("/etc")).toBe("/etc") })
})

describe("secrets", () => {
  const secret = { kind: "Secret", metadata: { name: "s", annotations: { "kubectl.kubernetes.io/last-applied-configuration": '{"data":{"pw":"c2VjcmV0"}}' }, managedFields: [] }, data: { pw: "c2VjcmV0" } }
  it("never shows a value, not even in the annotation", () => { const s = JSON.stringify(cleanObject(secret)); expect(s).not.toContain("c2VjcmV0"); expect(s).toContain("pw") })
  it("notices masked values coming back", () => { expect(hasMask(cleanObject(secret))).toBe(true); expect(hasMask({ a: ["b"] })).toBe(false); expect(MASK).not.toBe("") })
})

describe("model", () => {
  it.each([["250m", 0.25], ["2", 2], ["1Gi", 1024 ** 3], ["1k", 1000], [undefined, 0]])("quantity %s", (q, n) => expect(quantity(q)).toBeCloseTo(n))
  it("calls a crashing pod bad although its phase is Running", () => {
    const v = podView({ metadata: {}, spec: { containers: [{ name: "a" }] }, status: { phase: "Running", containerStatuses: [{ name: "a", ready: false, restartCount: 9, state: { waiting: { reason: "CrashLoopBackOff" } } }] } })
    expect(v).toMatchObject({ phase: "CrashLoopBackOff", level: "bad", restarts: 9, ready: "0/1" })
  })
})

const UUID = "11223344-5566-7788-99aa-bbccddeeff00"
const node = (name: string, o: { cp?: boolean; uuid?: string } = {}) => ({ metadata: { name, labels: o.cp ? { "node-role.kubernetes.io/control-plane": "" } : {} }, spec: {}, status: { conditions: [{ type: "Ready", status: "True" }], nodeInfo: { systemUUID: o.uuid ?? "" } } })
const vm = (name: string, host: string, vmid = 100, uuid?: string): Vm => ({ connectionId: "c", cluster: "pve", host, vmid, name, status: "running", uuid })
const pod = (name: string, nodeName: string, owner?: { kind: string; name: string }, more: any = {}) => ({ metadata: { name, namespace: "app", ...(owner ? { ownerReferences: [{ ...owner, controller: true }] } : {}) }, spec: { nodeName, containers: [{ name: "c" }], ...more }, status: { phase: "Running" } })

describe("placement", () => {
  it("links by uuid, also with the first bytes swapped, before the name", () => {
    const vms = [vm("other-name", "h1", 100, swapUuid(UUID)), vm("n1", "h2", 101, "00000000-0000-0000-0000-000000000001")]
    expect(matchNodes([node("n1", { uuid: UUID })], [], vms)[0].vm).toMatchObject({ vmid: 100, sure: true })
  })
  it("does not guess between two VMs of the same name", () => {
    expect(matchNodes([node("n1")], [], [vm("n1", "h1", 100), vm("n1", "h2", 101)])[0].vm).toBeNull()
    expect(matchNodes([node("n1")], [], [vm("n1", "h1", 100)])[0].vm).toMatchObject({ sure: false })
  })
  const risk = (hosts: string[], pods: any[] = []) => { const nodes = hosts.map((_h, i) => node(`n${i}`, { cp: true })); return findRisks(matchNodes(nodes, pods, hosts.map((h, i) => vm(`n${i}`, h, i))), pods) }
  it("warns when one server holds the majority of the control plane", () => {
    expect(risk(["h1", "h1", "h2"])).toMatchObject([{ code: "quorum", host: "pve / h1" }])
    expect(risk(["h1", "h1", "h1"])).toMatchObject([{ code: "single-host" }])
    expect(risk(["h1", "h2", "h3"])).toEqual([])
  })
  it("warns about replicas that share one server, not about single pods", () => {
    const web = { kind: "StatefulSet", name: "web" }
    expect(risk(["h1", "h1", "h2", "h2", "h3"], [pod("web-0", "n0", web), pod("web-1", "n1", web), pod("db-0", "n0", { kind: "StatefulSet", name: "db" })])).toMatchObject([{ code: "workload", host: "pve / h1", names: ["app/web"] }])
  })
})

it("drain leaves DaemonSet pods and holds back what would be lost", () => {
  const rs = { kind: "ReplicaSet", name: "r" }
  const plan = drainPlan([pod("ds", "n", { kind: "DaemonSet", name: "d" }), pod("ok", "n", rs), pod("bare", "n"), pod("tmp", "n", rs, { volumes: [{ emptyDir: {} }] })])
  expect(plan.skipped).toBe(1)
  expect(plan.blocked).toEqual([{ pod: "app/bare", why: "unmanaged" }, { pod: "app/tmp", why: "local-data" }])
  expect(plan.evict).toHaveLength(3)
})

describe("manifests", () => {
  it("splits documents and lists", () => expect(parseManifests("apiVersion: v1\nkind: ConfigMap\nmetadata: {name: a}\n---\n---\napiVersion: v1\nkind: List\nitems: [{apiVersion: v1, kind: Pod, metadata: {name: b}}]").map(d => d.metadata.name)).toEqual(["a", "b"]))
  it("names the line of a mistake", () => expect(() => parseManifests("a: 1\n b: 2")).toThrow(/line/))
  it("refuses objects without a name", () => expect(() => parseManifests("apiVersion: v1\nkind: Pod")).toThrow(expect.objectContaining({ reason: "apply.incomplete" })))
  it("gives a reason the screen can translate", () => {
    expect(() => parseManifests("")).toThrow(expect.objectContaining({ reason: "apply.empty" }))
    expect(() => parseManifests("a: 1\n b: 2")).toThrow(expect.objectContaining({ reason: "apply.yaml" }))
    expect(() => parseManifests(Array.from({ length: 201 }, (_, i) => `apiVersion: v1\nkind: Pod\nmetadata: {name: p${i}}`).join("\n---\n"))).toThrow(expect.objectContaining({ reason: "apply.tooMany" }))
  })
  it("diff marks only what changed", () => expect(lineDiff("a\nb\nc", "a\nx\nc").filter(l => l.op !== " ")).toEqual([{ op: "-", text: "b" }, { op: "+", text: "x" }]))
})

it("posture finds a privileged pod", () => expect(auditPods([pod("p", "n", undefined, { containers: [{ name: "c", image: "nginx", securityContext: { privileged: true } }] })]).map(f => f.check)).toEqual(expect.arrayContaining(["privileged", "latest-tag", "no-limits"])))
it("posture leaves out the CIS check pods MOAVI runs on purpose", () => {
  const p = { metadata: { name: "moavi-cis-x", namespace: "moavi-cis", labels: { "moavi.io/cis": "true" } }, spec: { hostPID: true, volumes: [{ name: "h", hostPath: { path: "/" } }], containers: [{ name: "kube-bench", image: "aquasec/kube-bench:v0.17.0" }] } }
  expect(auditPods([p])).toEqual([])
  expect(auditPods([{ ...p, metadata: { ...p.metadata, labels: {} } }]).some(f => f.check === "host-namespace")).toBe(true)
  // 점검 파드만 있는 공간은 네트워크 정책·파드 보안 경고에서도 뺌, 다른 파드가 있으면 그대로 알림
  const ns = { metadata: { name: "moavi-cis", labels: { "pod-security.kubernetes.io/enforce": "privileged" } } }
  const cluster = (pods: any[]) => auditCluster({ namespaces: [ns], pods, policies: [], bindings: [], roles: [] }).map(f => f.check)
  expect(cluster([p])).toEqual([])
  expect(cluster([{ ...p, metadata: { ...p.metadata, labels: {} } }])).toEqual(["no-network-policy", "pod-security-off"])
})
