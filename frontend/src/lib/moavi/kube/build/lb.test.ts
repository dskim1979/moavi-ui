// MOAVI 쿠버네티스 외부 주소 — 고를 수 있는 범위, 스크립트
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.
import { execFileSync } from "node:child_process"

import { describe, expect, it } from "vitest"

import { DIST } from "./distro"
import { LB_OFF_SCRIPT, LB_OFFLINE_VALUES, lbAddresses, lbImportScript, lbInput, lbProblem, pingScript } from "./lb"

const b = { gateway: "10.0.0.254", prefix: 24, vip: "10.0.0.50", offline: false, nodes: [{ ip: "10.0.0.1" }, { ip: "10.0.0.2" }] } as any

describe("external addresses", () => {
  it("accepts a free range in the node network", () => {
    expect(lbProblem({ from: "10.0.0.240", to: "10.0.0.249" }, b)).toBeNull()
    expect(lbAddresses({ from: "10.0.0.240", to: "10.0.0.242" })).toEqual(["10.0.0.240", "10.0.0.241", "10.0.0.242"])
  })
  it("refuses ranges that would collide or leave the network", () => {
    expect(lbProblem({ from: "10.0.0.9", to: "10.0.0.1" }, b)?.code).toBe("lbOrder")
    expect(lbProblem({ from: "10.0.0.1", to: "10.0.0.100" }, b)?.code).toBe("lbTooMany")
    expect(lbProblem({ from: "10.0.0.250", to: "10.0.1.2" }, b)?.code).toBe("lbSubnet")
    expect(lbProblem({ from: "10.0.0.45", to: "10.0.0.55" }, b)).toEqual({ code: "lbTaken", detail: "10.0.0.50" })
    // 인터넷 없는 클러스터도 범위는 같은 규칙 (MetalLB 가 든 묶음이 있는지는 요청을 받을 때 따로 봄)
    expect(lbProblem({ from: "10.0.0.240", to: "10.0.0.249" }, { ...b, offline: true })).toBeNull()
    expect(lbInput.safeParse({ from: "10.0.0.1; reboot", to: "10.0.0.2" }).success).toBe(false)
  })
  it("writes valid bash", () => {
    for (const s of [LB_OFF_SCRIPT, pingScript(["10.0.0.1", "10.0.0.2"]), lbImportScript(DIST.k3s), lbImportScript(DIST.rke2)]) execFileSync("bash", ["-n"], { input: s })
    expect(() => pingScript(["$(reboot)"])).toThrow()
  })
  it("loads the MetalLB images of a bundle on each node, and leaves out the BGP parts that are not in it", () => {
    expect(lbImportScript(DIST.k3s)).toContain("mv -f /var/lib/moavi/metallb.tar /var/lib/rancher/k3s/agent/images/metallb.tar")
    expect(lbImportScript(DIST.k3s)).toContain("/usr/local/bin/k3s ctr -n k8s.io images import /var/lib/rancher/k3s/agent/images/metallb.tar")
    expect(lbImportScript(DIST.rke2)).toContain("/var/lib/rancher/rke2/bin/ctr --address /run/k3s/containerd/containerd.sock -n k8s.io images import /var/lib/rancher/rke2/agent/images/metallb.tar")
    expect(LB_OFFLINE_VALUES).toBe("frrk8s:\n  enabled: false\n")
  })
})
