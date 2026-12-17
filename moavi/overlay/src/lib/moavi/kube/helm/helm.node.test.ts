// @vitest-environment node
// MOAVI 쿠버네티스 앱 설치 — 미리 보기, 비밀 가리기, 차트 받기, helm 실행의 안전 장치
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"

import { afterEach, describe, expect, it, vi } from "vitest"

import { MASK } from "../mask"
import { CATALOG } from "./catalog"
import { broughtBy, docs, maskValues, planOf, removalOf, secretsIn, unmaskValues } from "./plan"
import { helm, helmSays, kubeconfigOf } from "./run"
import { chartFile, chartRef, chartSource } from "./source"
import { byVersion } from "./version"

const deploy = (image: string, extra = "") => `---\n# Source: x\napiVersion: apps/v1\nkind: Deployment\nmetadata:\n  name: web\nspec:\n  template:\n    spec:\n      containers:\n        - name: web\n          image: ${image}\n${extra}`
const secret = (v: string) => `---\napiVersion: v1\nkind: Secret\nmetadata:\n  name: s\ndata:\n  password: ${v}\n`

describe("preview", () => {
  it("says what is added, changed, removed and left alone", () => {
    const p = planOf({ namespace: "app", previous: deploy("web:1") + secret("YQ==") + "---\nkind: ConfigMap\napiVersion: v1\nmetadata: {name: old}\n", manifest: deploy("web:2") + secret("YQ==") + "---\nkind: Service\napiVersion: v1\nmetadata: {name: web}\nspec: {type: NodePort, ports: [{port: 80, nodePort: 30080}]}\n" })
    expect(p.rows.map(r => [r.kind, r.change])).toEqual([["Deployment", "change"], ["Secret", "same"], ["Service", "add"], ["ConfigMap", "remove"]])
    expect(p.rows[0].diff!.filter(l => l.op === "+").map(l => l.text.trim())).toEqual(["image: web:2"])
    expect(p.open).toEqual([{ kind: "NodePort", name: "web", detail: "30080" }])
    expect(p.images).toEqual(["web:2"])
  })
  it("never shows the value of a Secret, even when it changes", () => {
    const p = planOf({ namespace: "app", previous: secret("b2xk"), manifest: secret("bmV3") })
    expect(p.rows[0].change).toBe("change")
    expect(JSON.stringify(p)).not.toMatch(/b2xk|bmV3/)
  })
  it("warns about strong rights, host access and blocking webhooks", () => {
    const p = planOf({ namespace: "app", manifest: deploy("a:1", "          securityContext: {privileged: true}\n      hostNetwork: true\n      volumes: [{name: h, hostPath: {path: /}}]\n") + "---\nkind: ClusterRoleBinding\napiVersion: v1\nmetadata: {name: all}\nroleRef: {name: cluster-admin}\nsubjects: [{name: sa}]\n---\nkind: ValidatingWebhookConfiguration\napiVersion: v1\nmetadata: {name: w}\nwebhooks: [{name: x}]\n" })
    expect(p.warnings.map(w => w.code).sort()).toEqual(["cluster-admin", "host-namespace", "host-path", "privileged", "webhook"])
  })
  it("removal names the storage and the kinds that go, and what is kept", () => {
    const r = removalOf("kind: PersistentVolumeClaim\nmetadata: {name: data}\n---\nkind: CustomResourceDefinition\nmetadata: {name: a.b}\n---\nkind: CustomResourceDefinition\nmetadata: {name: c.d, annotations: {helm.sh/resource-policy: keep}}\n", "app")
    expect([r.disks, r.crds, r.kept.map(x => x.name)]).toEqual([["data"], ["a.b"], ["c.d"]])
  })
  it("only kinds that the chart brings may be unknown to the cluster", () => {
    const crds = "kind: CustomResourceDefinition\nmetadata: {name: a.b}\nspec: {names: {kind: Alertmanager}}\n"
    expect(broughtBy(crds, 'no matches for kind "Alertmanager" in version "x"')).toBe(true)
    expect(broughtBy(crds, 'no matches for kind "Alertmanager"… no matches for kind "Issuer"')).toBe(false)
    expect(broughtBy(crds, "other")).toBe(false)
  })
  it("a version change does not claim to add the kinds of the crds folder", () => {
    const crds = "kind: CustomResourceDefinition\nmetadata: {name: a.b}\n"
    expect([planOf({ namespace: "a", manifest: "", crds }), planOf({ namespace: "a", manifest: "", crds, previous: "" })].map(p => [p.crds, p.crdsLeft])).toEqual([[1, 0], [0, 1]])
  })
  it("a broken piece does not hide the rest", () => expect(docs("a: [\n---\nkind: A\nmetadata: {name: x}\n")).toHaveLength(1))
})

describe("values", () => {
  const v = { adminPassword: "hunter22", auth: { existingSecret: "ref", rootPassword: "toor!" }, list: [{ token: "abcd" }], image: { tag: "1" } }
  it("hides secrets and puts them back when they were left alone", () => {
    const m = maskValues(v)
    expect(m).toEqual({ adminPassword: MASK, auth: { existingSecret: "ref", rootPassword: MASK }, list: [{ token: MASK }], image: { tag: "1" } })
    expect(unmaskValues({ ...m, image: { tag: "2" } }, v)).toEqual({ ...v, image: { tag: "2" } })
    expect(unmaskValues({ other: { password: MASK } }, v)).toEqual({ other: { password: MASK } })
    expect(secretsIn(v)).toEqual(["hunter22", "toor!", "abcd"])
  })
})

describe("chart source", () => {
  it("newest first, finished releases before candidates", () => expect(["1.2.0-rc.1", "v1.10.0", "1.2.0", "1.9.9", "1.2.0-rc.10"].sort(byVersion)).toEqual(["v1.10.0", "1.9.9", "1.2.0", "1.2.0-rc.10", "1.2.0-rc.1"]))
  it("takes only https and oci addresses without a login in them", () => {
    for (const url of ["http://a/b", "https://u:p@a/b", "file:///etc/passwd", "oci://a", "--repo", "https://a/?x=1"]) expect(chartSource.safeParse({ url }).success).toBe(false)
    for (const url of ["https://a.b/c", "oci://ghcr.io/org/chart"]) expect(chartSource.safeParse({ url }).success).toBe(true)
    expect(chartRef.safeParse({ from: "repo", url: "https://a", chart: "--x", version: "1.0.0" }).success).toBe(false)
  })
  it("does not reach this server or a metadata address", async () => {
    for (const host of ["127.0.0.1", "169.254.169.254", "localhost"]) await expect(chartFile({ from: "repo", url: `https://${host}`, chart: "a", version: "1.0.0" })).rejects.toThrow()
  })
  it("refuses a file that is not a chart archive", async () => { await expect(chartFile({ from: "file", data: Buffer.from("hello").toString("base64") })).rejects.toMatchObject({ code: "notChart" }) })
  it("every suggested app has valid defaults", () => { for (const a of CATALOG) expect(chartSource.safeParse({ url: a.repo, chart: a.chart }).success && /^[a-z0-9-]+$/.test(a.release + a.namespace)).toBe(true) })
})

describe("running helm", () => {
  const k = { id: "c", target: { server: "https://10.0.0.1:6443", ca: "CA", auth: { token: "TOPSECRET" } } }
  const dir = mkdtempSync(path.join(os.tmpdir(), "fake-helm-"))
  const fake = (script: string) => { const f = path.join(dir, "helm"); writeFileSync(f, `#!/bin/sh\n${script}\n`); chmodSync(f, 0o755); vi.stubEnv("MOAVI_HELM_BIN", f) }
  afterEach(() => { vi.unstubAllEnvs() })
  it("gives the login and the values as private files, not on the command line or in the environment, and cleans up", async () => {
    vi.stubEnv("DATABASE_URL", "postgres://secret")
    fake('echo "$@"; env; stat -c %a "$KUBECONFIG" "$HOME"; echo "DIR=$HOME"')
    const out = await helm(k, ["upgrade", "-f", "{values}"], { values: "password: PLAIN" })
    expect(out).not.toMatch(/TOPSECRET|PLAIN|postgres/)
    expect(out).toContain("600\n700")
    expect(existsSync(/DIR=(.+)/.exec(out)![1])).toBe(false)
  })
  it("turns known failures into a reason, without the paths of this server", async () => {
    fake('echo "Error: another operation (install/upgrade/rollback) is in progress" >&2; exit 1')
    await expect(helm(k, ["x"])).rejects.toMatchObject({ code: "busy" })
    expect(helmSays("level=WARN msg=x\nError: failed to parse /tmp/d/values.yaml: bad", "/tmp/d")).toBe("failed to parse values.yaml: bad")
  })
  it("stops what does not end, and says when helm is missing", async () => {
    fake("exec sleep 30")
    await expect(helm(k, ["x"], {}, 200)).rejects.toMatchObject({ code: "timeout" })
    vi.stubEnv("MOAVI_HELM_BIN", path.join(dir, "nothing"))
    await expect(helm(k, ["x"])).rejects.toMatchObject({ code: "notInstalled" })
    rmSync(dir, { recursive: true })
  })
  it("keeps the certificate check on", () => { const c = JSON.parse(kubeconfigOf(k.target)); expect(c.clusters[0].cluster).toEqual({ server: "https://10.0.0.1:6443", "certificate-authority-data": "Q0E=" }) })
  it("does not talk to a blocked cluster address", async () => { await expect(helm({ ...k, target: { ...k.target, server: "https://169.254.169.254" } }, ["x"])).rejects.toThrow() })
})

it("the image carries a checked helm", () => { const f = readFileSync(path.join(process.cwd(), "Dockerfile"), "utf8"); expect(f).toMatch(/sha256sum -c[\s\S]+COPY --from=helm/) })
