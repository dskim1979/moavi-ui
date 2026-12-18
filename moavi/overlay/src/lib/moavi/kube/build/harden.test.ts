// MOAVI 쿠버네티스 — CIS 항목을 MOAVI 가 고치는 설정
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.
import { execFileSync } from "node:child_process"

import yaml from "js-yaml"
import { describe, expect, it } from "vitest"

import { canHarden, HARDEN_SCRIPT } from "./harden"

describe("CIS fixes MOAVI makes", () => {
  it("adds to the API server settings without replacing others, then restarts k3s", () => {
    execFileSync("bash", ["-n"], { input: HARDEN_SCRIPT })
    const file = /<<'MOAVI_EOF'\n([\s\S]*?)MOAVI_EOF/.exec(HARDEN_SCRIPT)![1]
    expect(yaml.load(file)).toEqual({ "kube-apiserver-arg+": ["service-account-extend-token-expiration=false"] })
    expect(HARDEN_SCRIPT).toContain("/etc/rancher/k3s/config.yaml.d/moavi-cis.yaml")
    expect(HARDEN_SCRIPT.trim().split("\n").pop()).toBe("systemctl restart k3s")
  })
  it("offers only the items it knows how to fix", () => {
    expect(canHarden("1.2.30")).toBe(true)
    expect(canHarden("1.2.16")).toBe(false)
  })
})
