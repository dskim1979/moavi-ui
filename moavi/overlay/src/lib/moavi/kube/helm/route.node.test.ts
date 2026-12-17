// @vitest-environment node
// MOAVI 쿠버네티스 앱 설치 — 주소(route)의 안전 장치: 남이 관리하는 앱, 하는 중인 앱, 미리 본 것과 다른 차트, 감사 기록
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { gzipSync } from "node:zlib"

import { afterAll, beforeEach, expect, it, vi } from "vitest"

const s = vi.hoisted(() => ({ audits: [] as any[], charts: {} as any, release: null as any, readOnly: false }))
vi.mock("next/server", async o => ({ ...(await o<any>()), after: (f: any) => { void f() } }))
vi.mock("@/lib/audit", () => ({ audit: async (r: any) => { s.audits.push(r) } }))
vi.mock("@/lib/moavi/kube/store", () => ({ rememberChart: async (_t: any, _i: any, r: string, v: any) => { if (v) s.charts[r] = v; else delete s.charts[r] } }))
vi.mock("@/lib/moavi/kube/client", async o => ({ ...(await o<any>()), kubeList: async () => ({ items: s.release ? [{ metadata: { namespace: "app", labels: { name: "web", version: "1" } }, data: { release: s.release } }] : [], truncated: false }) }))
vi.mock("@/lib/moavi/kube/server", async () => {
  const { NextResponse } = await import("next/server")
  const fail = (error: string, status: number, extra = {}) => NextResponse.json({ error, ...extra }, { status })

  return { ok: (data: any) => NextResponse.json({ data }), fail, failWith: (e: any) => fail(e.message, 500), readOnlyDenied: () => fail("ro", 403, { code: "readOnly" }), openCluster: async () => ({ tenantId: "t", cluster: { id: "c", name: "c", readOnly: s.readOnly, charts: s.charts }, k: { id: "c", target: { server: "https://10.0.0.1:6443", auth: { token: "T" } } } }) }
})

import { POST } from "@/app/api/v1/moavi/kube/clusters/[id]/helm/route"

const dir = mkdtempSync(path.join(os.tmpdir(), "fake-helm-"))
const ran = () => { try { return readFileSync(path.join(dir, "log"), "utf8") } catch { return "" } }
const set = (more: any = {}) => { const r = { name: "web", namespace: "app", version: 1, info: { status: "deployed", last_deployed: new Date().toISOString(), ...more.info }, chart: { metadata: { name: more.chart ?? "web", version: "1.0.0" } }, config: { adminPassword: "hunter22" }, manifest: more.manifest ?? "" }; s.release = Buffer.from(gzipSync(JSON.stringify(r)).toString("base64")).toString("base64") }
const call = async (op: string, b: object = {}) => { const r = await POST(new Request("http://x", { method: "POST", body: JSON.stringify({ op, ns: "app", release: "web", ...b }) }), { params: Promise.resolve({ id: "c" }) }); return { status: r.status, ...(await r.json() as any) } }
const ref = { from: "file", data: gzipSync("chart").toString("base64") }
beforeEach(() => {
  Object.assign(s, { audits: [], charts: {}, release: null, readOnly: false })
  rmSync(path.join(dir, "log"), { force: true })
  writeFileSync(path.join(dir, "helm"), `#!/bin/sh\nlast=""\nfor a in "$@"; do [ "$last" = "-f" ] && cat "$a" >> ${dir}/values; last="$a"; done\necho "$@" | sed "s#$HOME/##g" >> ${dir}/log\ncase "$*" in *dry-run*) echo '{"name":"web","namespace":"app","version":2,"info":{},"chart":{"metadata":{"name":"web"}},"manifest":""}';; *BOOM*) echo "Error: bad hunter22 value" >&2; exit 1;; esac\n`)
  chmodSync(path.join(dir, "helm"), 0o755)
  vi.stubEnv("MOAVI_HELM_BIN", path.join(dir, "helm"))
})
afterAll(() => { vi.unstubAllEnvs(); rmSync(dir, { recursive: true, force: true }) })

it("installs only the chart that was previewed, and records it without the values", async () => {
  const p = await call("preview", { ref, values: "adminPassword: hunter22", upgrade: false })
  expect(s.audits).toEqual([])
  expect(await call("apply", { ref, values: "", upgrade: false, sha: "0".repeat(64) })).toMatchObject({ code: "helm.changed" })
  expect(ran()).not.toMatch(/--history-max/)
  expect((await call("apply", { ref, values: "adminPassword: hunter22", upgrade: false, sha: p.data.sha })).data).toEqual({ running: false })
  expect(ran()).toMatch(/upgrade web chart\.tgz -n app -f values\.yaml --reset-values --install --create-namespace --timeout/)
  expect(s.audits.map(a => [a.action, a.status])).toEqual([["create", "failure"], ["create", "success"]])
  expect(JSON.stringify(s.audits) + ran()).not.toContain("hunter22")
  expect(s.charts).toEqual({ "app/web": { url: "" } })
})
it("hides the secrets in use, and keeps them when they come back hidden", async () => {
  set()
  const cur = await call("current")
  expect(JSON.stringify(cur)).not.toContain("hunter22")
  rmSync(path.join(dir, "values"), { force: true })
  await call("preview", { ref, values: cur.data.values, upgrade: true })
  expect(readFileSync(path.join(dir, "values"), "utf8")).toContain("hunter22")
})
it("leaves alone what Git, the distribution or another run takes care of", async () => {
  const all = async (code: string) => { for (const [op, b] of [["uninstall", {}], ["rollback", { revision: 1 }], ["apply", { ref, values: "", upgrade: true, sha: "0".repeat(64) }]] as const) expect(await call(op, b)).toMatchObject({ code }); expect(ran()).toBe("") }
  set({ manifest: "metadata:\n  labels:\n    argocd.argoproj.io/instance: x\n" })
  await all("helm.gitops")
  set({ info: { status: "pending-upgrade" } })
  await all("helm.busy")
  set()
  expect(await call("uninstall", { ns: "kube-system" })).toMatchObject({ code: "helm.system" })
  expect(ran()).toBe("")
})
it("a run that was cut off can be removed", async () => {
  set({ info: { status: "pending-install", last_deployed: "2026-01-01T00:00:00Z" } })
  expect((await call("uninstall")).data).toEqual({ running: false })
  expect(s.audits).toMatchObject([{ action: "delete", status: "success" }])
})
it("refuses a second app with the same name, another chart, and any change of a view-only cluster", async () => {
  set()
  expect(await call("preview", { ref, values: "", upgrade: false })).toMatchObject({ status: 409, code: "helm.exists" })
  set({ chart: "other" })
  expect(await call("preview", { ref, values: "", upgrade: true })).toMatchObject({ code: "helm.otherChart" })
  s.readOnly = true
  expect(await call("uninstall")).toMatchObject({ status: 403, code: "readOnly" })
  expect(await call("preview", { ref, values: "", upgrade: true })).toMatchObject({ status: 403 })
})
it("an error does not repeat a secret value", async () => {
  set()
  writeFileSync(path.join(dir, "helm"), '#!/bin/sh\necho "Error: bad hunter22 value" >&2; exit 1\n')
  const r = await call("uninstall")
  const q = await call("preview", { ref, values: "adminPassword: hunter22", upgrade: true })
  expect(JSON.stringify(q)).not.toContain("hunter22")
  expect(r.status).toBe(400)
  expect(JSON.stringify([r, s.audits])).not.toContain("hunter22")
})
