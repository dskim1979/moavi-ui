// MOAVI 쿠버네티스 — 파드 안 보기 (모두 k8s.exec)
//  GET  ?do=logs&ns&pod&container&tail&previous&since      : 로그
//  GET  ?do=files&ns&pod&container&path · ?do=download&…   : 폴더 목록 · 파일 받기      [클러스터에서 '파드 접속'을 켜고 조회 전용이 아닌 경우만]
//  POST { do: 'shell', ns, pod, container }                 : 터미널 한 번 쓰는 번호     [〃]
//  POST { do: 'upload', ns, pod, container, path, data }    : 파일 올리기 (base64)       [〃]
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/api/v1/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { audit } from "@/lib/audit"
import { putSingleUse } from "@/lib/console/session"
import { authHeader, kube } from "@/lib/moavi/kube/client"
import { checkFilePath, execOnce, execPath, parseLs, PROTOCOLS, type ExecTarget } from "@/lib/moavi/kube/exec"
import { checkName } from "@/lib/moavi/kube/kinds"
import { fail, failWith, ok, openCluster, readOnlyDenied } from "@/lib/moavi/kube/server"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
type Ctx = { params: Promise<{ id: string }> }

const MAX_FILE = 32 * 1024 * 1024
/** bash 가 있으면 bash, 없으면 sh */
const SHELL = ["/bin/sh", "-c", "TERM=xterm-256color; export TERM; if command -v bash >/dev/null 2>&1; then exec bash; else exec sh; fi"]
const targetFrom = (g: (key: string) => unknown): ExecTarget => ({ ns: checkName(g("ns"), "namespace"), pod: checkName(g("pod"), "pod"), container: checkName(g("container"), "container") })
const off = () => fail("Pod access is turned off for this cluster", 403, { code: "podAccessOff" })

async function record(o: { cluster: { id: string; name: string } }, what: string, t: ExecTarget, details: object, error?: string) {
  await audit({ action: "update", category: "kubernetes", resourceType: `kube_pod_${what}`, resourceId: o.cluster.id, resourceName: `${o.cluster.name}: ${t.ns}/${t.pod}/${t.container}`, details, status: error ? "failure" : "success", ...(error ? { errorMessage: error } : {}) })
}

export async function GET(req: Request, ctx: Ctx) {
  const o = await openCluster((await ctx.params).id, "k8s.exec")
  if ("denied" in o) return o.denied
  const q = new URL(req.url).searchParams
  try {
    const t = targetFrom(key => q.get(key))
    const what = q.get("do")
    if (what === "logs") {
      const p = new URLSearchParams({ container: t.container, timestamps: "true", tailLines: String(Math.min(10_000, Math.max(1, Number(q.get("tail")) || 500))), ...(q.get("previous") === "1" ? { previous: "true" } : {}) })
      const since = Number(q.get("since"))
      if (since > 0) p.set("sinceSeconds", String(Math.round(since)))

      return ok({ text: await kube<string>(o.k, `/api/v1/namespaces/${t.ns}/pods/${t.pod}/log?${p}`, { raw: true, maxBytes: 4 * 1024 * 1024, timeoutMs: 30_000 }) })
    }
    if (o.cluster.readOnly) return readOnlyDenied()
    if (!o.cluster.podAccess) return off()
    const path = checkFilePath(q.get("path") ?? "/")
    if (what === "files") return ok({ path, rows: parseLs((await execOnce(o.k, t, ["ls", "-la", "--", path.endsWith("/") ? path : `${path}/`])).out.toString("utf8")) })
    if (what === "download") {
      const { out } = await execOnce(o.k, t, ["cat", "--", path], { maxBytes: MAX_FILE, timeoutMs: 120_000 })
      await record(o, "download", t, { path, bytes: out.length })
      const name = path.split("/").pop() || "file"

      return new Response(new Uint8Array(out), { headers: { "content-type": "application/octet-stream", "x-content-type-options": "nosniff", "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(name)}` } })
    }

    return fail("Unknown request", 404)
  } catch (e) {
    return failWith(e)
  }
}

export async function POST(req: Request, ctx: Ctx) {
  const o = await openCluster((await ctx.params).id, "k8s.exec")
  if ("denied" in o) return o.denied
  if (o.cluster.readOnly) return readOnlyDenied()
  if (!o.cluster.podAccess) return off()
  const body = await req.json().catch(() => null)
  try {
    const t = targetFrom(key => body?.[key])
    if (body?.do === "shell") {
      // 파드가 있는지 먼저 확인: 클러스터 주소 검사(client.ts)도 여기서 거침
      await kube(o.k, `/api/v1/namespaces/${t.ns}/pods/${t.pod}`)
      const { server, ca, tlsServerName, auth } = o.k.target
      const sessionId = putSingleUse({ url: `${server.replace(/^http/, "ws")}${execPath(t, SHELL, { stdin: true, tty: true })}`, ca, cert: auth.cert, key: auth.key, servername: tlsServerName, headers: authHeader(auth), protocols: PROTOCOLS })
      await record(o, "shell", t, {})

      return ok({ sessionId })
    }
    if (body?.do === "upload") {
      const path = checkFilePath(body.path)
      const data = Buffer.from(String(body.data ?? ""), "base64")
      if (data.length > MAX_FILE) return fail("The file is too large", 413)
      // 크기를 정해 읽음: 입력 끝을 알리는 규약(v5)이 없는 예전 클러스터에서도 끝남. 다 받은 뒤에 이름을 바꿈
      await execOnce(o.k, t, ["/bin/sh", "-c", 'head -c "$2" > "$1.moavi-part" && mv -- "$1.moavi-part" "$1"', "sh", path, String(data.length)], { stdin: data, timeoutMs: 120_000 })
      await record(o, "upload", t, { path, bytes: data.length })

      return ok({ ok: true })
    }

    return fail("Unknown request", 404)
  } catch (e) {
    return failWith(e)
  }
}
