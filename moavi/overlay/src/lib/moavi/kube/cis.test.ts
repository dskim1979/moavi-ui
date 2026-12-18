// MOAVI 쿠버네티스 CIS 노드 점검 — kube-bench 결과 읽기, 노드마다 돌릴 Job
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.
import { describe, expect, it, vi } from "vitest"

vi.mock("./client", () => ({ kube: vi.fn(), kubeList: vi.fn(), KubeError: class extends Error {} }))

import { execFileSync } from "node:child_process"

import { kubeList } from "./client"
import { CIS_IMAGE, cisJob, cisView, JOURNAL_SHIM, parseBench } from "./cis"

const out = `some log line
{"Controls":[{"id":"1","tests":[{"section":"1.1","results":[{"test_number":"1.1.1","test_desc":"API server pod file permissions","status":"PASS"},{"test_number":"1.1.2","test_desc":"Ownership","status":"FAIL","remediation":"chown root:root x","scored":true,"actual_value":"permissions=644"},{"test_number":"1.2.1","test_desc":"Anonymous auth","status":"WARN","remediation":"check"}]}]}],"Totals":{"total_pass":40,"total_fail":1,"total_warn":1}}`

describe("cis", () => {
  it("keeps what needs fixing and the totals", () => {
    expect(parseBench(out)).toEqual({ pass: 40, fail: 1, warn: 1, items: [{ id: "1.1.2", text: "Ownership", status: "FAIL", fix: "chown root:root x", scored: true, actual: "permissions=644" }, { id: "1.2.1", text: "Anonymous auth", status: "WARN", fix: "check", scored: false }] })
    expect(parseBench("no json here")).toBeNull()
  })
  it("runs read-only on one node, with the k3s benchmark, and cleans up after itself", () => {
    const j = cisJob("w1", false, "k3s-cis-1.11")
    const spec = j.spec.template.spec
    expect(spec.nodeName).toBe("w1")
    expect(spec.containers[0].image).toBe(CIS_IMAGE)
    expect(spec.containers[0].args).toEqual(["run", "--json", "--benchmark", "k3s-cis-1.11", "--targets", "node"])
    expect(spec.containers[0].volumeMounts.every(m => m.readOnly)).toBe(true)
    expect(j.spec.ttlSecondsAfterFinished).toBe(7 * 86400)
    expect(cisJob("s1", true, null).spec.template.spec.containers[0].args).toEqual(["run", "--json"])
  })
  it("lets the k3s checks read the node journal and the CNI files, still read-only", () => {
    const spec = cisJob("s1", true, "k3s-cis-1.11").spec.template.spec
    const at = (p: string) => spec.containers[0].volumeMounts.find(m => m.mountPath === p)
    expect(at("/host")?.readOnly).toBe(true)
    expect(at("/var/lib/cni")?.readOnly).toBe(true)
    expect(at("/usr/local/sbin")).toBeTruthy()
    expect(spec.volumes.find(v => v.name === "tools")).toEqual({ name: "tools", configMap: { name: "moavi-cis-tools", defaultMode: 0o755 } })
    expect(JOURNAL_SHIM).toContain('chroot /host "$b" "$@"')
    execFileSync("sh", ["-n", "-c", JOURNAL_SHIM])
    // 줄 끝의 " 만 뗌: --read-only-port=0" → --read-only-port=0
    const sed = JOURNAL_SHIM.match(/sed -e '([^']+)'/)![1]
    expect(execFileSync("sed", ["-e", sed], { input: 'level=info msg="Running kubelet --a=1 --read-only-port=0"\nplain line\n' }).toString()).toBe('level=info msg="Running kubelet --a=1 --read-only-port=0\nplain line\n')
  })
  it("does not stay 'checking' forever when the node was replaced and its pod went with it", async () => {
    const job = (name: string, node: string, status: object, created = new Date().toISOString()) => ({ metadata: { name, annotations: { "moavi.io/node": node }, creationTimestamp: created }, status })
    vi.mocked(kubeList).mockImplementation(async (_k: any, path: string) => ({ items: path.includes("/nodes") ? [{ metadata: { name: "w1", labels: {} }, status: { nodeInfo: { kubeletVersion: "v1.37.4+k3s1" } } }, { metadata: { name: "w2", labels: {} }, status: {} }]
      : path.includes("/jobs") ? [job("a", "w1", { succeeded: 1, completionTime: "2026-12-18T06:00:00Z" }), job("b", "w2", {})] : [] }) as any)
    const v = await cisView({ id: "k", target: {} } as any)
    expect(v.nodes.map(n => [n.node, n.state, n.why])).toEqual([["w1", "failed", "gone"], ["w2", "running", undefined]])
    expect(v.running).toBe(true)
  })
})
