// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.
import { execFileSync } from "node:child_process"

import yaml from "js-yaml"
import { describe, expect, it } from "vitest"

import { ACCOUNT_SCRIPT, buildInput, inSubnet, installScript, ipRun, losses, nodeConfig, outputs, prepareScript, READY_SCRIPT, spread, vipManifest, type Host, type PlanNode } from "./plan"

const GB = 1024 ** 3
const host = (name: string, free: number, more: Partial<Host> = {}): Host => ({ name, online: true, free: free * GB, cores: 16, image: true, ...more })
const node = (name: string, role: "server" | "worker", h: string, i: number): PlanNode => ({ name, role, host: h, vmid: 200 + i, ip: `10.0.0.${20 + i}` })
const size = { cores: 2, memory: 4096, disk: 40 }
const input = (nodes: PlanNode[], more: object = {}) => ({ name: "prod", connectionId: "c", image: "ubuntu-2404", storage: "ceph", bridge: "vmbr0", gateway: "10.0.0.1", prefix: 24, dns: ["1.1.1.1"], version: "stable", serverSize: size, workerSize: size, nodes, ...more })
const three = [node("s1", "server", "a", 1), node("s2", "server", "b", 2), node("s3", "server", "c", 3)]
const why = (v: object) => { const r = buildInput.safeParse(v); return r.success ? null : r.error.issues[0].message }

describe("addresses", () => {
  it("counts on from the first one, past the ones in use", () => {
    expect(ipRun("10.0.0.254", 3, ["10.0.0.255"])).toEqual(["10.0.0.254", "10.0.1.0", "10.0.1.1"])
    expect(ipRun("nonsense", 2)).toEqual(["", ""])
  })
  it("keeps to the network of the gateway", () => {
    expect(inSubnet("10.0.0.20", "10.0.0.1", 24)).toBe(true)
    expect(["10.0.1.20", "10.0.0.0", "10.0.0.255", "10.0.0.020"].map(x => inSubnet(x, "10.0.0.1", 24))).toEqual([false, false, false, false])
  })
})

describe("input", () => {
  it("takes one management node, or three with a shared address", () => {
    expect(why(input([node("s1", "server", "a", 1)]))).toBeNull()
    expect(why(input(three.slice(0, 2)))).toBe("servers")
    expect(why(input(three))).toBe("vip")
    expect(why(input(three, { vip: "10.0.0.50" }))).toBeNull()
  })
  it("refuses what clashes", () => {
    expect(why(input(three, { vip: "10.0.0.21" }))).toBe("ipTwice")
    expect(why(input([{ ...three[0], ip: "10.0.0.1" }]))).toBe("ipTwice")
    expect(why(input([{ ...three[0], ip: "10.9.0.1" }]))).toBe("subnet")
    expect(why(input([three[0], { ...node("w", "worker", "a", 9), vmid: three[0].vmid }]))).toBe("vmidTwice")
  })
  it("lets nothing through that a shell could read as more than a value", () => {
    for (const bad of [{ name: "a;b" }, { name: "$(id)" }, { version: "v1.2.3+k3s1'; id" }, { bridge: "vmbr0,tag=9" }, { storage: "x:0,import-from=y" }, { dns: ["1.1.1.1;id"] }, { sshKey: "ssh-ed25519 AAAA\nid" }]) expect(buildInput.safeParse(input([three[0]], bad)).success).toBe(false)
    expect(() => installScript("server", "", "v1'; id")).toThrow()
  })
})

describe("placement", () => {
  const roles = ["server", "server", "server", "worker", "worker"] as const
  it("puts management nodes and workers on different servers", () => {
    const at = spread([...roles], [host("a", 64), host("b", 32), host("c", 16)], { server: 4096, worker: 8192 })
    expect(new Set(at.slice(0, 3)).size).toBe(3)
    expect(new Set(at.slice(3)).size).toBe(2)
  })
  it("leaves out servers that are off or cannot hold the image, and counts what is there already", () => {
    expect(spread(["server"], [host("a", 99, { online: false }), host("b", 99, { image: false }), host("c", 1)], { server: 4096, worker: 4096 })).toEqual(["c"])
    expect(spread(["worker"], [host("a", 99), host("b", 9)], { server: 4096, worker: 4096 }, [{ host: "a", role: "worker" }])).toEqual(["b"])
    expect(spread(["worker"], [], { server: 1, worker: 1 })).toEqual([""])
  })
  it("says what is left when one server stops", () => {
    const n = [...three, node("w1", "worker", "a", 4), node("w2", "worker", "b", 5)]
    expect(losses(n).map(l => [l.host, l.manage, l.workers])).toEqual([["a", true, 1], ["b", true, 1], ["c", true, 2]])
    expect(losses(n.map(x => ({ ...x, host: "a" })))).toMatchObject([{ manage: false, workers: 0 }])
    expect(losses([three[0]])).toMatchObject([{ manage: false, workers: 0, totalWorkers: 1 }])
  })
})

describe("what the nodes get", () => {
  const tokens = { server: "s".repeat(64), agent: "a".repeat(64) }
  it("workers never see the token that joins a management node", () => {
    const w = nodeConfig(node("w", "worker", "a", 4), "10.0.0.50", tokens, "10.0.0.21")
    expect(yaml.load(w)).toEqual({ server: "https://10.0.0.21:6443", token: tokens.agent, "node-name": "w", "node-ip": "10.0.0.24", "kubelet-arg": expect.arrayContaining(["seccomp-default=true", "pod-max-pids=4096"]) })
    expect(yaml.load(nodeConfig(three[0], "10.0.0.50", tokens))).toMatchObject({ "cluster-init": true, token: tokens.server, "agent-token": tokens.agent, "tls-san": ["10.0.0.21", "10.0.0.50"], "kube-apiserver-arg": expect.arrayContaining(["service-account-extend-token-expiration=false", "audit-policy-file=/var/lib/rancher/k3s/server/moavi-audit.yaml"]), "secrets-encryption": true, "pod-security-admission-config-file": "/var/lib/rancher/k3s/server/moavi-psa.yaml" })
    expect(installScript("server", "x: 1\n", "stable")).toContain("moavi-audit.yaml")
    expect(installScript("worker", "x: 1\n", "stable")).not.toContain("moavi-audit.yaml")
  })
  it("the shared address is valid YAML", () => {
    const docs = yaml.loadAll(vipManifest("10.0.0.50")) as any[]
    expect(docs.map(d => d.kind)).toEqual(["ServiceAccount", "ClusterRole", "ClusterRoleBinding", "DaemonSet"])
    expect(docs[3].spec.template.spec.containers[0].env).toContainEqual({ name: "address", value: "10.0.0.50" })
  })
  it("every script is valid bash", () => {
    const config = nodeConfig(three[0], "10.0.0.50", tokens)
    for (const s of [prepareScript(), installScript("server", config, "stable", { manifest: vipManifest("10.0.0.50") }), installScript("worker", config, "v1.37.3+k3s1"), READY_SCRIPT, ACCOUNT_SCRIPT]) execFileSync("bash", ["-n"], { input: s })
    const account = /<<'MOAVI_EOF'\n([\s\S]*?)MOAVI_EOF/.exec(ACCOUNT_SCRIPT)![1]
    expect((yaml.loadAll(account) as any[]).map(d => d.kind)).toEqual(["ServiceAccount", "ClusterRoleBinding", "Secret"])
    expect(ACCOUNT_SCRIPT).toContain("{.data.ca\\.crt}")
  })
  it("reads back only its own lines", () => {
    expect(outputs("noise\nMOAVI_READY=a\nMOAVI_READY=b\nMOAVI_TOKEN=x==\n", "READY")).toEqual(["a", "b"])
  })
})
