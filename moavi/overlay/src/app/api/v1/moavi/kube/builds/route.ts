// MOAVI 쿠버네티스 — 클러스터 만들기
//  GET                               : 진행 기록                                    [k8s.view]
//  GET  ?connection=<id>             : 고를 수 있는 서버·저장소·네트워크             [k8s.manage]
//  POST <BuildInput> + { apps?, mirror? }   : 만들기 시작 (뒤에서 진행)                     [k8s.manage + VM 만들기·켜기]
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/api/v1/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import crypto from "node:crypto"

import { after } from "next/server"
import { utils } from "ssh2"

import { audit } from "@/lib/audit"
import { getConnectionById } from "@/lib/connections/getConnection"
import { addressProblem, buildFail, mayBuild } from "@/lib/moavi/kube/build/access"
import { hasBundle } from "@/lib/moavi/kube/build/bundle"
import { buildInput, mirrorInput } from "@/lib/moavi/kube/build/plan"
import { choiceProblem, options } from "@/lib/moavi/kube/build/pve"
import { runBuild } from "@/lib/moavi/kube/build/run"
import { addBuild, BuildError, listBuilds, publicBuild, sealSecret } from "@/lib/moavi/kube/build/store"
import { resolve, wantedApps } from "@/lib/moavi/kube/helm/sets"
import { fail, guard, ok } from "@/lib/moavi/kube/server"
import { listClusters } from "@/lib/moavi/kube/store"
import { getTenantConnectionIds } from "@/lib/tenant"
import { runWithBackgroundTenant } from "@/lib/tenant/background"
import { checkVmidAgainstTenantRange } from "@/lib/tenant/vmidRange"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function GET(req: Request) {
  const connection = new URL(req.url).searchParams.get("connection")
  const g = await guard(connection ? "k8s.manage" : "k8s.view")
  if ("denied" in g) return g.denied
  try {
    if (!connection) return ok((await listBuilds(g.tenantId)).map(publicBuild))
    if (!(await getTenantConnectionIds()).has(connection)) return fail("Connection not found", 404)

    return ok(await options(await getConnectionById(connection)))
  } catch (e) {
    return buildFail(e)
  }
}

export async function POST(req: Request) {
  const g = await guard("k8s.manage")
  if ("denied" in g) return g.denied
  const sent = await req.json().catch(() => null)
  const parsed = buildInput.safeParse(sent)
  const apps = wantedApps.optional().safeParse(sent?.apps)
  if (!parsed.success) {
    const own = parsed.error.issues.find(i => i.code === "custom" && !i.path.length)

    return fail("Invalid value", 400, { code: own ? `build.${own.message}` : undefined, fields: [...new Set(parsed.error.issues.map(i => i.path.join(".")))] })
  }
  if (!apps.success) return fail("Invalid value", 400, { fields: ["apps"] })
  const mirror = mirrorInput.nullish().safeParse(sent?.mirror)
  if (!mirror.success) return fail("Invalid value", 400, { code: "build.mirror" })
  const v = parsed.data
  const denied = await mayBuild(v.connectionId, v.nodes.map(n => n.host))
  if (denied) return denied
  try {
    // 채우지 않은 값이 있으면 다 만든 뒤가 아니라 지금 알려 줌
    if (apps.data) try { resolve(apps.data) } catch (e) { return fail((e as Error).message, 400, { code: "helm.unanswered", detail: (e as Error).message }) }
    if (v.offline && !(await hasBundle(g.tenantId, v.version))) throw new BuildError("bundleMissing", v.version)
    const clusters = await listClusters(g.tenantId)
    if (clusters.some(c => c.name === v.name)) return fail("A cluster with this name exists", 409, { code: "store.name" })
    for (const n of v.nodes) {
      const r = await checkVmidAgainstTenantRange(g.tenantId, n.vmid)
      if (!r.ok) return fail(r.error!, r.status ?? 400)
    }
    const problem = choiceProblem(v, await options(await getConnectionById(v.connectionId))) ?? (await addressProblem(v.nodes, v.vip))
    if (problem) return buildFail(problem)

    const key = utils.generateKeyPairSync("ed25519", { comment: "moavi" })
    const token = () => crypto.randomBytes(32).toString("hex")
    const runId = crypto.randomUUID()
    const b = await addBuild(g.tenantId, {
      id: crypto.randomUUID(), input: v, status: "running", step: "image", nodes: Object.fromEntries(v.nodes.map(n => [n.name, { state: "wait" as const }])), log: [],
      secret: sealSecret({ key: key.private, publicKey: key.public, tokens: { server: token(), agent: token() }, ...(apps.data ? { apps: apps.data } : {}), ...(mirror.data ? { mirror: mirror.data } : {}) }), createdAt: new Date().toISOString(), beat: Date.now(), runId,
    }, clusters.map(c => c.id))
    await audit({ action: "create", category: "kubernetes", resourceType: "kube_build", resourceId: b.id, resourceName: v.name, details: { connectionId: v.connectionId, nodes: v.nodes.map(n => `${n.name} ${n.role} ${n.host} ${n.vmid} ${n.ip}`), ...(apps.data ? { apps: apps.data.map(a => a.chart) } : {}) }, status: "success" })
    after(() => runWithBackgroundTenant(g.tenantId, () => runBuild(g.tenantId, b.id, runId)))

    return ok(publicBuild(b), 201)
  } catch (e) {
    return buildFail(e)
  }
}
