// MOAVI 쿠버네티스 — 관리 노드 보안 기본값 (감사 로그·Secret 암호화·1.2.30)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.
import { execFileSync } from "node:child_process"
import { mkdtempSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"

import yaml from "js-yaml"
import { describe, expect, it } from "vitest"

import { AUDIT_FILES, canHarden, ENC_ENABLE_SCRIPT, ENC_ROTATE_SCRIPT, ENC_STATUS_SCRIPT, encDone, encState, HARDEN_SCRIPT, KUBELET_ARGS, RESTART_SCRIPT, WORKER_HARDEN_SCRIPT } from "./harden"
import { outputs } from "./plan"

const heredocs = (s: string) => [...s.matchAll(/<<'MOAVI_EOF'\n([\s\S]*?)MOAVI_EOF/g)].map(m => m[1])

describe("security defaults MOAVI puts on the management nodes", () => {
  it("adds to the settings without replacing others, writes the audit policy first, and is valid bash", () => {
    for (const s of [HARDEN_SCRIPT, WORKER_HARDEN_SCRIPT, RESTART_SCRIPT, ENC_STATUS_SCRIPT, ENC_ENABLE_SCRIPT, ENC_ROTATE_SCRIPT]) execFileSync("bash", ["-n"], { input: s })
    const [policy, psa, dropIn, kubelet] = heredocs(HARDEN_SCRIPT)
    expect(yaml.load(psa)).toMatchObject({ kind: "AdmissionConfiguration", plugins: [{ name: "PodSecurity", configuration: { kind: "PodSecurityConfiguration", defaults: { enforce: "privileged", warn: "baseline", audit: "baseline" }, exemptions: { namespaces: ["kube-system", "moavi-cis"] } } }] })
    expect(yaml.load(kubelet)).toEqual({ "kubelet-arg+": KUBELET_ARGS })
    expect(heredocs(WORKER_HARDEN_SCRIPT).map(x => yaml.load(x))).toEqual([{ "kubelet-arg+": KUBELET_ARGS }])
    expect(KUBELET_ARGS).toEqual(expect.arrayContaining(["pod-max-pids=4096", "seccomp-default=true"]))
    expect(KUBELET_ARGS[0]).not.toMatch(/CBC|RC4|3DES/)
    expect(yaml.load(policy)).toEqual({ apiVersion: "audit.k8s.io/v1", kind: "Policy", omitStages: ["RequestReceived"], rules: [{ level: "Metadata" }] })
    expect(yaml.load(dropIn)).toEqual({
      "kube-apiserver-arg+": ["service-account-extend-token-expiration=false", "audit-log-path=/var/lib/rancher/k3s/server/logs/audit.log", "audit-policy-file=/var/lib/rancher/k3s/server/moavi-audit.yaml", "audit-log-maxage=30", "audit-log-maxbackup=10", "audit-log-maxsize=100"],
      "secrets-encryption": true,
      "pod-security-admission-config-file": "/var/lib/rancher/k3s/server/moavi-psa.yaml",
    })
    expect(HARDEN_SCRIPT.indexOf("moavi-audit.yaml")).toBeLessThan(HARDEN_SCRIPT.indexOf("systemctl restart k3s"))
    expect(AUDIT_FILES).toContain("mkdir -p -m 700 /var/lib/rancher/k3s/server/logs")
    expect(AUDIT_FILES).toContain("moavi-psa.yaml")
  })
  it("takes its settings out again when the node does not come back", () => {
    const tail = HARDEN_SCRIPT.slice(HARDEN_SCRIPT.indexOf("systemctl restart k3s"))
    expect(tail).toMatch(/readyz[\s\S]*rm -f \/etc\/rancher\/k3s\/config\.yaml\.d\/moavi-cis\.yaml \/etc\/rancher\/k3s\/config\.yaml\.d\/moavi-kubelet\.yaml\nsystemctl restart k3s \|\| true\nexit 1\n$/)
    expect(WORKER_HARDEN_SCRIPT).toMatch(/is-active --quiet k3s-agent[\s\S]*rm -f \/etc\/rancher\/k3s\/config\.yaml\.d\/moavi-kubelet\.yaml\nsystemctl restart k3s-agent \|\| true\nexit 1\n$/)
  })
  it("reads the encryption state the k3s tool prints", () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "moavi-enc-"))
    const run = (text: string) => {
      const fake = path.join(dir, "k3s")
      writeFileSync(fake, `#!/bin/sh\ncat <<'X'\n${text}\nX\n`, { mode: 0o755 })
      const out = execFileSync("bash", [], { input: ENC_STATUS_SCRIPT.split("/usr/local/bin/k3s").join(fake) }).toString()
      return encState(k => outputs(out, k)[0])
    }
    const done = run("Encryption Status: Enabled\nCurrent Rotation Stage: reencrypt_finished\nServer Encryption Hashes: All hashes match\n\nActive  Key Type  Name\n------  --------  ----\n *      AES-CBC   aescbckey-2026")
    expect(done).toEqual({ enabled: true, stage: "reencrypt_finished", match: true })
    expect(encDone(done)).toBe(true)
    const off = run("Encryption Status: Disabled, no configuration file found")
    expect(off).toEqual({ enabled: false, stage: "", match: false })
    expect(encDone({ ...done, match: false })).toBe(false)
  })
  it("offers the items it knows how to fix", () => {
    for (const id of ["1.2.16", "1.2.17", "1.2.18", "1.2.19", "1.2.27", "1.2.28", "1.2.30", "4.2.12", "4.2.13", "4.2.14", "5.2.1"]) expect(canHarden(id)).toBe(true)
    expect(canHarden("1.2.3")).toBe(false)
  })
})
