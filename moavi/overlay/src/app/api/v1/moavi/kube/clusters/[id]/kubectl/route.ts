// MOAVI 쿠버네티스 — 브라우저 kubectl
//  POST { do: "open" }  : 내 kubectl 파드를 띄우고 터미널 한 번 쓰는 번호   [k8s.exec, 파드 접속 켬, 조회 전용 아님]
//  POST { do: "close" } : 내 kubectl 파드를 지움
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/api/v1/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { getServerSession } from "next-auth"

import { audit } from "@/lib/audit"
import { authOptions } from "@/lib/auth/config"
import { putSingleUse } from "@/lib/console/session"
import { checkPermission } from "@/lib/rbac"
import { authHeader } from "@/lib/moavi/kube/client"
import { execPath, PROTOCOLS } from "@/lib/moavi/kube/exec"
import { closeKubectl, openKubectl } from "@/lib/moavi/kube/kubectl"
import { fail, failWith, ok, openCluster, readOnlyDenied } from "@/lib/moavi/kube/server"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
type Ctx = { params: Promise<{ id: string }> }

const SHELL = ["/bin/sh", "-c", "TERM=xterm-256color; export TERM; if command -v bash >/dev/null 2>&1; then exec bash; else exec sh; fi"]

export async function POST(req: Request, ctx: Ctx) {
  const o = await openCluster((await ctx.params).id, "k8s.exec")
  if ("denied" in o) return o.denied
  if (o.cluster.readOnly) return readOnlyDenied()
  if (!o.cluster.podAccess) return fail("Pod access is turned off for this cluster", 403, { code: "podAccessOff" })
  const user = (await getServerSession(authOptions))?.user?.email ?? ""
  if (!user) return fail("Unauthorized", 401)
  const what = (await req.json().catch(() => null))?.do
  const level = (await checkPermission("k8s.manage", "global", "*")) ? "view" : "admin"
  const row = (error?: string) => audit({ action: what === "close" ? "delete" : "create", category: "kubernetes", resourceType: "kube_kubectl", resourceId: o.cluster.id, resourceName: o.cluster.name, details: { level }, status: error ? "failure" : "success", ...(error ? { errorMessage: error.slice(0, 500) } : {}) })
  try {
    if (what === "close") { await closeKubectl(o.k, user); await row(); return ok({ ok: true }) }
    if (what !== "open") return fail("Unknown request", 404)
    const t = await openKubectl(o.k, user, level)
    const { server, ca, tlsServerName, auth } = o.k.target
    const sessionId = putSingleUse({ url: `${server.replace(/^http/, "ws")}${execPath(t, SHELL, { stdin: true, tty: true })}`, ca, cert: auth.cert, key: auth.key, servername: tlsServerName, headers: authHeader(auth), protocols: PROTOCOLS })
    await row()

    return ok({ sessionId, level })
  } catch (e) {
    await row((e as Error).message)

    return failWith(e)
  }
}
