// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.
import { execFileSync } from "node:child_process"

import yaml from "js-yaml"
import { describe, expect, it } from "vitest"

import { backupScript, leaveScript, LEAVE_SCRIPT, listScript, rejoinScript, restoreScript, snapshotScript, stepTo, stopScript, STOP_SCRIPT } from "./care-plan"
import { distOf, distOfVersion, K3S, RKE2 } from "./distro"
import { canHarden, encDone, encStatusScript, hardenScript, HARDEN_SCRIPT, workerHardenScript } from "./harden"
import { accountScript, buildInput, installScript, nodeConfig, prepareScript, readyScript, upgradeScript, vipManifest, type PlanNode } from "./plan"

const tokens = { server: "S", agent: "A" }
const s1: PlanNode = { name: "s1", role: "server", host: "a", vmid: 201, ip: "10.0.0.21" }
const s2: PlanNode = { ...s1, name: "s2", vmid: 202, ip: "10.0.0.22" }
const w1: PlanNode = { name: "w1", role: "worker", host: "b", vmid: 211, ip: "10.0.0.31" }
const size = { cores: 2, memory: 4096, disk: 40 }
const input = (more: object = {}) => ({ name: "prod", connectionId: "c", image: "ubuntu-2404", storage: "ceph", bridge: "vmbr0", gateway: "10.0.0.1", prefix: 24, dns: ["1.1.1.1"], version: "stable", serverSize: size, workerSize: size, nodes: [s1], ...more })
const why = (v: object) => { const r = buildInput.safeParse(v); return r.success ? null : r.error.issues[0].message }
const syntax = (s: string) => execFileSync("bash", ["-n"], { input: s })

describe("distribution", () => {
  it("is k3s for clusters made before RKE2 came in", () => {
    expect(distOf({})).toBe(K3S)
    expect(distOf(undefined)).toBe(K3S)
    expect(distOf({ distro: "rke2" })).toBe(RKE2)
    expect([distOfVersion("v1.37.4+rke2r1"), distOfVersion("v1.37.4+k3s1"), distOfVersion("v1.37.4")]).toEqual(["rke2", "k3s", null])
  })
  it("takes an RKE2 version only for RKE2, and only with internet access", () => {
    expect(why(input({ distro: "rke2" }))).toBeNull()
    expect(why(input({ distro: "rke2", version: "v1.37.4+rke2r1" }))).toBeNull()
    expect(why(input({ distro: "rke2", version: "v1.37.4+k3s1" }))).toBe("versionDistro")
    expect(why(input({ version: "v1.37.4+rke2r1" }))).toBe("versionDistro")
    expect(why(input({ distro: "rke2", offline: true, version: "v1.37.4+rke2r1" }))).toBeNull()
    expect(why(input({ distro: "rke2", offline: true }))).toBe("offlineVersion")
    expect(why(input({ distro: "rancher" }))).not.toBeNull()
  })
})

describe("RKE2 node settings", () => {
  it("starts the first server without cluster-init and joins the others on port 9345", () => {
    const first = yaml.load(nodeConfig(s1, "10.0.0.50", tokens, undefined, RKE2)) as any
    expect(first["cluster-init"]).toBeUndefined()
    expect(first.server).toBeUndefined()
    expect(first["tls-san"]).toEqual(["10.0.0.21", "10.0.0.50"])
    expect((yaml.load(nodeConfig(s2, "10.0.0.50", tokens, "10.0.0.21", RKE2)) as any).server).toBe("https://10.0.0.21:9345")
    expect((yaml.load(nodeConfig(w1, null, tokens, "10.0.0.21", RKE2)) as any)).toMatchObject({ server: "https://10.0.0.21:9345", token: "A" })
    // k3s 는 그대로
    expect((yaml.load(nodeConfig(s2, null, tokens, "10.0.0.21")) as any).server).toBe("https://10.0.0.21:6443")
  })
  it("gives the policy files to RKE2 itself (it mounts them into the API server pod) and leaves encryption to its default", () => {
    const c = yaml.load(nodeConfig(s1, null, tokens, undefined, RKE2)) as any
    expect(c["secrets-encryption"]).toBeUndefined()
    expect(c["audit-policy-file"]).toBe("/var/lib/rancher/rke2/server/moavi-audit.yaml")
    expect(c["pod-security-admission-config-file"]).toBe("/var/lib/rancher/rke2/server/moavi-psa.yaml")
    expect(c["kube-apiserver-arg"]).toEqual(expect.arrayContaining(["service-account-extend-token-expiration=false", "audit-log-path=/var/lib/rancher/rke2/server/logs/audit.log", "audit-log-maxage=30"]))
    expect(c["kube-apiserver-arg"].some((a: string) => /admission-control-config-file|audit-policy-file/.test(a))).toBe(false)
    expect(c["kubelet-arg"]).toContain("seccomp-default=true")
  })
  it("installs from get.rke2.io, turns the service on and reports the version", () => {
    const s = installScript("server", nodeConfig(s1, "10.0.0.50", tokens, undefined, RKE2), "stable", { manifest: vipManifest("10.0.0.50"), distro: RKE2 })
    expect(s).toContain("https://get.rke2.io")
    expect(s).toContain("INSTALL_RKE2_CHANNEL=stable INSTALL_RKE2_TYPE=server")
    expect(s).toContain("systemctl enable rke2-server")
    expect(s).toContain("cat > /etc/rancher/rke2/config.yaml")
    expect(s).toContain("/var/lib/rancher/rke2/server/manifests/moavi-kube-vip.yaml")
    expect(s).toContain("/var/lib/rancher/rke2/server/moavi-psa.yaml")
    expect(s).toContain("/usr/local/bin/rke2 --version")
    expect(s).not.toMatch(/k3s/)
    const w = installScript("worker", nodeConfig(w1, null, tokens, "10.0.0.21", RKE2), "v1.37.4+rke2r1", { distro: RKE2 })
    expect(w).toContain("INSTALL_RKE2_VERSION='v1.37.4+rke2r1' INSTALL_RKE2_TYPE=agent")
    expect(w).toContain("systemctl restart rke2-agent")
    expect(w).not.toContain("moavi-audit.yaml")
    // 관리 부품 명세 파일은 서비스가 뜰 때마다 600 으로 (작업 노드는 해당 없음)
    expect(s).toContain("ExecStartPost=-/bin/sh -c 'chmod 600 /var/lib/rancher/rke2/agent/pod-manifests/*.yaml'")
    expect(s.indexOf("moavi-cis.conf")).toBeLessThan(s.indexOf("systemctl enable rke2-server"))
    expect(w).not.toContain("pod-manifests")
    expect(upgradeScript("server", "v1.37.5+rke2r1", false, RKE2)).toContain("pod-manifests/*.yaml")
    expect(() => installScript("server", "", "v1.37.4+k3s1", { distro: RKE2 })).toThrow()
    // 묶음에서: 이미지는 RKE2 가 읽는 폴더로, 설치 파일은 공식 스크립트가 해시를 확인하고 깖 (내려받지 않음)
    const o = installScript("server", "", "v1.37.4+rke2r1", { distro: RKE2, offline: true, manifest: vipManifest("10.0.0.50") })
    expect(o).toContain("mv -f rke2-images-core.linux-amd64.tar.zst rke2-images-canal.linux-amd64.tar.zst /var/lib/rancher/rke2/agent/images/")
    expect(o).toContain("mv -f kube-vip.tar /var/lib/rancher/rke2/agent/images/kube-vip.tar")
    // 묶음에 Velero 이미지가 있으면 같은 폴더로 (옛 묶음에는 없으므로 있을 때만)
    expect(o).toContain("[ ! -f velero.tar ] || mv -f velero.tar /var/lib/rancher/rke2/agent/images/velero.tar")
    expect(o).toContain("[ ! -f metallb.tar ] || mv -f metallb.tar /var/lib/rancher/rke2/agent/images/metallb.tar")
    expect(installScript("worker", "", "v1.37.4+k3s1", { offline: true })).toContain("[ ! -f velero.tar ] || mv -f velero.tar /var/lib/rancher/k3s/agent/images/velero.tar")
    expect(o).toContain("INSTALL_RKE2_ARTIFACT_PATH=/var/lib/moavi INSTALL_RKE2_TYPE=server sh /var/lib/moavi/install.sh")
    expect(o).toContain("systemctl enable rke2-server")
    expect(o).not.toMatch(/curl|get\.rke2\.io/)
    const ow = upgradeScript("worker", "v1.37.5+rke2r1", true, RKE2)
    expect(ow).toContain("INSTALL_RKE2_TYPE=agent")
    expect(ow).not.toContain("kube-vip.tar")
    expect(() => installScript("server", "", "stable", { distro: RKE2, offline: true })).toThrow()
    syntax(o)
    expect(upgradeScript("worker", "v1.37.5+rke2r1", false, RKE2)).toContain("systemctl restart rke2-agent")
    expect(readyScript(RKE2)).toContain("/var/lib/rancher/rke2/bin/kubectl --kubeconfig /etc/rancher/rke2/rke2.yaml get nodes")
    expect(accountScript(RKE2)).toContain('k="/var/lib/rancher/rke2/bin/kubectl --kubeconfig /etc/rancher/rke2/rke2.yaml"')
    expect(prepareScript(false, RKE2)).toContain("https://get.rke2.io")
    for (const x of [s, w, readyScript(RKE2), accountScript(RKE2), prepareScript(false, RKE2)]) syntax(x)
  })
})

describe("RKE2 care", () => {
  it("hardens with the RKE2 service, folders and kubectl", () => {
    const h = hardenScript(RKE2)
    expect(h).toContain("cat > /etc/rancher/rke2/config.yaml.d/moavi-cis.yaml")
    expect(h).toContain("pod-security-admission-config-file:")
    expect(h).not.toContain("secrets-encryption")
    expect(h).toContain("systemctl restart rke2-server")
    expect(h).toContain("/var/lib/rancher/rke2/bin/kubectl --kubeconfig /etc/rancher/rke2/rke2.yaml get --raw /readyz")
    expect(workerHardenScript(RKE2)).toContain("systemctl is-active --quiet rke2-agent")
    expect(encStatusScript(RKE2)).toContain("/usr/local/bin/rke2 secrets-encrypt status")
    expect(h).toContain("/etc/systemd/system/rke2-server.service.d/moavi-cis.conf")
    expect(HARDEN_SCRIPT).not.toContain("systemd/system")
    expect(canHarden("1.1.1")).toBe(true)
    expect(HARDEN_SCRIPT).toBe(hardenScript(K3S))
    for (const x of [h, workerHardenScript(RKE2), encStatusScript(RKE2)]) syntax(x)
  })
  it("counts RKE2's own encryption, on from the start, as done", () => {
    const fresh = { enabled: true, stage: "start", match: true }
    expect(encDone(fresh, RKE2)).toBe(true)
    expect(encDone(fresh, K3S)).toBe(false)
    expect(encDone({ ...fresh, match: false }, RKE2)).toBe(false)
  })
  it("backs up and restores with rke2, stopping its static pods first", () => {
    expect(snapshotScript("moavi-x", RKE2)).toContain("/usr/local/bin/rke2 etcd-snapshot save --name moavi-x")
    expect(listScript(RKE2)).toContain("/var/lib/rancher/rke2/server/db/snapshots")
    expect(backupScript({ every: "6h", keep: 5 }, 3, RKE2)).toContain("cat > /etc/rancher/rke2/config.yaml.d/moavi-backup.yaml")
    const r = restoreScript("moavi-x", RKE2)
    expect(r).toContain("rke2-killall.sh")
    expect(r).toContain('/usr/local/bin/rke2 server --cluster-reset --cluster-reset-restore-path="$f"')
    expect(rejoinScript(RKE2)).toContain("find /var/lib/rancher/rke2/server/db")
    expect(stopScript(RKE2)).toContain("rke2-killall.sh")
    expect(STOP_SCRIPT).toBe("systemctl stop k3s\n")
    expect(leaveScript(RKE2)).toContain("/usr/local/bin/rke2-uninstall.sh")
    expect(LEAVE_SCRIPT).toContain("k3s-agent-uninstall.sh")
    for (const x of [r, rejoinScript(RKE2), stopScript(RKE2), leaveScript(RKE2), backupScript({ every: "6h", keep: 5 }, 3, RKE2)]) syntax(x)
  })
  it("upgrades RKE2 one minor version at a time and never across distributions", () => {
    expect(stepTo("v1.36.8+rke2r1", "v1.37.4+rke2r1")).toBe("up")
    expect(stepTo("v1.35.8+rke2r1", "v1.37.4+rke2r1")).toBe("skips")
    expect(stepTo("v1.37.4+rke2r1", "v1.37.4+rke2r2")).toBe("up")
    expect(stepTo("v1.36.8+k3s1", "v1.37.4+rke2r1")).toBe("unknown")
    expect(stepTo("v1.37.4+rke2r1", "v1.37.4+k3s1")).toBe("unknown")
  })
})
