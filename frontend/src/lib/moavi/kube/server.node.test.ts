// @vitest-environment node
// MOAVI 쿠버네티스 — 시험용 HTTPS 서버(가짜 API 서버)와 실제로 주고받음: 인증서 확인, 작업이 보내는 요청, exec 규약, 터미널 중계
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.
import { execFileSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import http from "node:http"
import https from "node:https"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import path from "node:path"

import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest"
import WebSocket, { WebSocketServer } from "ws"

import { ACTIONS } from "./actions"
import { forgetAgent, kube, type Kube } from "./client"
import { execOnce, PROTOCOLS } from "./exec"

const dir = mkdtempSync(path.join(tmpdir(), "moavi-kube-"))
let api: https.Server, ca: string, k: Kube
let seen: { method: string; url: string; type?: string; auth?: string; body: any }[] = []
let reply: (method: string, url: string) => { status?: number; body: any; warning?: string }
let shellInput: Buffer[] = []

beforeAll(async () => {
  process.env.MOAVI_KUBE_TEST_LOOPBACK = "1"
  execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2", "-subj", "/CN=kube", "-addext", "subjectAltName=IP:127.0.0.1", "-keyout", `${dir}/k.pem`, "-out", `${dir}/c.pem`], { stdio: "ignore" })
  ca = readFileSync(`${dir}/c.pem`, "utf8")
  api = https.createServer({ key: readFileSync(`${dir}/k.pem`), cert: ca }, (req, res) => {
    const chunks: Buffer[] = []
    req.on("data", c => chunks.push(c)).on("end", () => {
      const raw = Buffer.concat(chunks).toString()
      seen.push({ method: req.method!, url: req.url!, type: req.headers["content-type"], auth: req.headers.authorization, body: raw ? JSON.parse(raw) : null })
      const r = reply(req.method!, req.url!)
      res.writeHead(r.status ?? 200, { "content-type": "application/json", ...(r.warning ? { warning: r.warning } : {}) }).end(JSON.stringify(r.body))
    })
  })
  const wss = new WebSocketServer({ server: api, handleProtocols: p => [...p][0] })
  wss.on("connection", (ws, req) => {
    const q = new URL(req.url!, "https://x").searchParams
    const send = (channel: number, s: string) => ws.send(Buffer.concat([Buffer.from([channel]), Buffer.from(s)]))
    if (q.get("tty") === "true") { ws.on("message", (d: Buffer) => { shellInput.push(d); if (d[0] === 0) send(1, `echo:${d.subarray(1)}`) }); return }
    if (q.get("command") === "cat") { send(1, "hello "); send(1, "world"); send(3, '{"status":"Success"}') } else { send(2, "no such file"); send(3, '{"status":"Failure","message":"exit 1"}') }
  })
  await new Promise<void>(r => api.listen(0, "127.0.0.1", r))
  k = { id: "t", target: { server: `https://127.0.0.1:${(api.address() as any).port}`, ca, auth: { token: "tok" } } }
})
afterAll(() => { forgetAgent("t"); delete process.env.MOAVI_KUBE_TEST_LOOPBACK; api?.closeAllConnections(); api?.close(); rmSync(dir, { recursive: true, force: true }) })
beforeEach(() => { seen = []; shellInput = []; reply = () => ({ body: {} }) })
const run = (name: keyof typeof ACTIONS, input: object) => { const a = ACTIONS[name] as any; return a.run(k, a.input.parse(input), { user: "me" }) }

describe("client", () => {
  it("sends the token and passes the answer of the cluster on", async () => {
    reply = () => ({ status: 403, body: { message: "pods is forbidden", reason: "Forbidden" } })
    await expect(kube(k, "/api/v1/pods")).rejects.toMatchObject({ status: 403, message: "pods is forbidden" })
    expect(seen[0].auth).toBe("Bearer tok")
  })
  it("does not turn a refused login into a MOAVI 401 (that would sign the user out)", async () => {
    reply = () => ({ status: 401, body: { message: "Unauthorized" } })
    await expect(kube(k, "/api/v1/pods")).rejects.toMatchObject({ status: 424 })
  })
  it("sends nothing when the certificate is not trusted", async () => {
    await expect(kube({ id: "t2", target: { ...k.target, ca: undefined } }, "/version")).rejects.toThrow()
    expect(seen).toHaveLength(0)
  })
  it("refuses loopback outside tests", async () => {
    delete process.env.MOAVI_KUBE_TEST_LOOPBACK
    try { await expect(kube({ ...k, id: "t3" }, "/version")).rejects.toMatchObject({ reason: "BlockedAddress" }) } finally { process.env.MOAVI_KUBE_TEST_LOOPBACK = "1" }
  })
})

describe("actions", () => {
  it("scale uses the scale subresource", async () => {
    await run("scale", { kind: "Deployment", ns: "app", name: "web", replicas: 3 })
    expect(seen[0]).toMatchObject({ method: "PATCH", url: "/apis/apps/v1/namespaces/app/deployments/web/scale", type: "application/merge-patch+json", body: { spec: { replicas: 3 } } })
  })
  it("does not delete the namespaces of the cluster itself", async () => {
    await expect(run("remove", { kind: "Namespace", name: "kube-system" })).rejects.toMatchObject({ status: 409 })
    expect(seen).toHaveLength(0)
  })
  it("drain asks first, then evicts and reports what the disruption budget holds", async () => {
    const pods = [{ metadata: { name: "bare", namespace: "app" }, spec: {}, status: { phase: "Running" } }]
    reply = (m, u) => (m === "GET" ? { body: { items: pods } } : u.endsWith("/eviction") ? { status: 429, body: { message: "budget" } } : { body: {} })
    expect(await run("drain", { name: "n1" })).toMatchObject({ done: false, needsForce: true })
    expect(seen.some(s => s.url.endsWith("/eviction"))).toBe(false)
    expect(await run("drain", { name: "n1", force: true })).toMatchObject({ done: false, waiting: [{ pod: "app/bare", why: "PodDisruptionBudget" }] })
  })
  it("a preview asks the cluster with dryRun and shows the difference, a masked Secret is refused", async () => {
    const warn = '299 - "would violate PodSecurity \\"baseline:latest\\": privileged (container \\"c\\" must not set securityContext.privileged=true)"'
    reply = (m, u) => (u === "/api/v1" ? { body: { resources: [] } } : { body: { metadata: { name: "a", namespace: "app" }, data: { x: m === "GET" ? "1" : "2" } }, warning: m === "PATCH" ? warn : undefined })
    const r = await run("apply", { yaml: "apiVersion: v1\nkind: ConfigMap\nmetadata: {name: a}\ndata: {x: '2'}", ns: "app", dryRun: true })
    // 쿠버네티스 경고(파드 보안 기준 위반 등)를 미리 보기에 같이 보여 줌
    expect(r.results[0]).toMatchObject({ target: "ConfigMap/app/a", result: "changed", warnings: ['would violate PodSecurity "baseline:latest": privileged (container "c" must not set securityContext.privileged=true)'] })
    expect(seen.find(s => s.method === "PATCH")?.url).toContain("dryRun=All")
    seen = []
    const s = await run("apply", { yaml: "apiVersion: v1\nkind: Secret\nmetadata: {name: a}\ndata: {x: ••••••}", ns: "app", dryRun: false })
    expect(s.results[0]).toMatchObject({ result: "failed", code: "apply.masked" })
    expect(seen.filter(x => x.method !== "GET")).toHaveLength(0)
  })
  it("adds a member to the role binding of that role, keeps the others, and removes the binding with the last one", async () => {
    const rb = "/apis/rbac.authorization.k8s.io/v1/namespaces/app/rolebindings"
    reply = (m, u) => (m === "GET" && u === `${rb}/moavi-member-edit` ? { body: { metadata: { name: "moavi-member-edit", resourceVersion: "7" }, subjects: [{ kind: "Group", name: "devs", apiGroup: "rbac.authorization.k8s.io" }] } } : { body: {} })
    await run("member", { ns: "app", kind: "Access", who: "kim", role: "edit", on: true })
    expect(seen[1]).toMatchObject({ method: "PUT", url: `${rb}/moavi-member-edit`, body: { metadata: { resourceVersion: "7" }, roleRef: { name: "edit" }, subjects: [{ kind: "Group", name: "devs" }, { kind: "ServiceAccount", name: "u-kim", namespace: "moavi-access" }] } })
    seen = []
    await run("member", { ns: "app", kind: "Group", who: "devs", role: "edit", on: false })
    expect(seen[1]).toMatchObject({ method: "DELETE", url: `${rb}/moavi-member-edit` })
    seen = []
    reply = () => ({ status: 404, body: {} })
    await run("member", { ns: "app", kind: "User", who: "lee@corp", role: "view", on: true }).catch(() => undefined)
    expect(seen[1]).toMatchObject({ method: "POST", url: rb, body: { metadata: { name: "moavi-member-view" }, subjects: [{ kind: "User", name: "lee@corp" }] } })
    expect(() => (ACTIONS.member as any).input.parse({ ns: "app", kind: "User", who: "a b", role: "view", on: true })).toThrow()
  })
  it("issues an access with its own account and removes it again when that fails", async () => {
    reply = (_m, u) => (u.endsWith("/token") ? { body: { status: { token: "person", expirationTimestamp: "2030-01-01T00:00:00Z" } } } : { body: {} })
    const a = await run("accessIssue", { name: "kim", role: "view", ns: "app", hours: 8 })
    expect(a.kubeconfig).toContain("person")
    expect(a.kubeconfig).not.toContain("tok\n")
    reply = (m, u) => (u.endsWith("/token") ? { status: 403, body: { message: "no" } } : { body: { items: [] } })
    seen = []
    await expect(run("accessIssue", { name: "kim", role: "view", hours: 8 })).rejects.toMatchObject({ status: 403 })
    expect(seen.filter(s => s.method === "DELETE").map(s => s.url)).toEqual(expect.arrayContaining([expect.stringContaining("/serviceaccounts/u-kim"), expect.stringContaining("/clusterrolebindings/moavi-access-kim")]))
  })
})

describe("Velero storage location", () => {
  const where = { home: "velero", url: "http://minio.test:9000", bucket: "kube-backup" }
  it("makes the key secret and a default location that points at it", async () => {
    reply = (m, u) => (m === "GET" && u.includes("/backupstoragelocations/") ? { status: 404, body: { message: "not found" } } : { status: 201, body: {} })
    await run("backupLocation", { ...where, access: "AK", secret: "s/k+=" })
    const sec = seen.find(x => x.method === "POST" && x.url === "/api/v1/namespaces/velero/secrets")!
    expect(sec.body.metadata.name).toBe("moavi-velero-default")
    expect(sec.body.stringData.cloud).toBe("[default]\naws_access_key_id=AK\naws_secret_access_key=s/k+=\n")
    const bsl = seen.find(x => x.method === "POST" && x.url.endsWith("/backupstoragelocations"))!
    expect(bsl.body.spec).toMatchObject({ provider: "aws", default: true, credential: { name: "moavi-velero-default", key: "cloud" }, objectStorage: { bucket: "kube-backup" }, config: { s3Url: "http://minio.test:9000", s3ForcePathStyle: "true", region: "us-east-1" } })
    expect(bsl.body.spec.config.insecureSkipTLSVerify).toBeUndefined()
  })
  it("changes an existing one in place and keeps the keys when none are given", async () => {
    const had = { apiVersion: "velero.io/v1", kind: "BackupStorageLocation", metadata: { name: "default", namespace: "velero", resourceVersion: "7" }, spec: { provider: "aws", objectStorage: { bucket: "old", prefix: "p" }, config: { s3Url: "http://old:9000", insecureSkipTLSVerify: "true" } } }
    reply = m => (m === "GET" ? { body: had } : { body: {} })
    await run("backupLocation", { ...where, insecure: false })
    expect(seen.some(x => x.url.includes("/secrets"))).toBe(false)
    const put = seen.find(x => x.method === "PUT")!
    expect(put.body.metadata.resourceVersion).toBe("7")
    expect(put.body.spec.objectStorage).toEqual({ bucket: "kube-backup" })
    expect(put.body.spec.config.insecureSkipTLSVerify).toBeUndefined()
  })
  it("needs both keys for a new location, and keys cannot break the key file", async () => {
    reply = m => (m === "GET" ? { status: 404, body: { message: "not found" } } : { body: {} })
    await expect(run("backupLocation", where)).rejects.toMatchObject({ status: 400 })
    for (const bad of ["a\nb", "a b", "a]"]) expect(() => (ACTIONS.backupLocation as any).input.parse({ ...where, access: bad, secret: "x" })).toThrow()
    expect(() => (ACTIONS.backupLocation as any).input.parse({ ...where, url: "ftp://x" })).toThrow()
  })
})

describe("exec", () => {
  const t = { ns: "app", pod: "p", container: "c" }
  it("collects the output", async () => expect((await execOnce(k, t, ["cat", "--", "/x"])).out.toString()).toBe("hello world"))
  it("reports the error text", async () => expect(execOnce(k, t, ["ls"])).rejects.toMatchObject({ status: 422, message: "no such file" }))
  it("stops at the size limit", async () => expect(execOnce(k, t, ["cat"], { maxBytes: 7 })).rejects.toMatchObject({ status: 413 }))
})

it("the terminal relay carries input, size and output, and keeps the credentials on the server", async () => {
  const app = http.createServer((_req, res) => res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ url: `${k.target.server.replace("https", "wss")}/exec?tty=true`, ca, headers: { authorization: "Bearer tok" }, protocols: PROTOCOLS })))
  await new Promise<void>(r => app.listen(0, "127.0.0.1", r))
  const port = process.env.PORT
  process.env.PORT = String((app.address() as any).port)
  const { handleWsConnection } = createRequire(import.meta.url)(path.resolve(process.cwd(), "ws-proxy.js"))
  const front = http.createServer()
  new WebSocketServer({ server: front }).on("connection", (ws, req) => handleWsConnection(ws, req))
  await new Promise<void>(r => front.listen(0, "127.0.0.1", r))
  const browser = new WebSocket(`ws://127.0.0.1:${(front.address() as any).port}/api/internal/ws/kube/abc`)
  try {
    const got = new Promise<string>((res, rej) => { browser.on("message", d => res(d.toString())); browser.on("close", c => rej(new Error(`closed ${c}`))) })
    await new Promise(r => browser.on("open", r))
    browser.send(JSON.stringify({ resize: { cols: 100, rows: 30 } }))
    browser.send(Buffer.from('{"resize":1}'))
    expect(await got).toBe('echo:{"resize":1}')
    expect(shellInput[0][0]).toBe(4)
    expect(JSON.parse(shellInput[0].subarray(1).toString())).toEqual({ Width: 100, Height: 30 })
  } finally {
    browser.removeAllListeners("close"); browser.terminate(); front.close(); app.close()
    if (port === undefined) delete process.env.PORT; else process.env.PORT = port
  }
})
