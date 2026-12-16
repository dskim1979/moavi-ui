// MOAVI 쿠버네티스 — 클러스터 등록
//  GET  : 등록한 클러스터와 살아 있는지
//  POST { kubeconfig, context?, name?, connectionIds?, readOnly?, check? } : check 면 시험만 (버전·노드 수·할 수 있는 일), 아니면 등록
//  권한: 보기 k8s.view, 등록 k8s.manage
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/api/v1/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { z } from "zod"

import { audit } from "@/lib/audit"
import { isAccordion } from "@/lib/moavi/kube/accordion"
import { forgetAgent, kube, kubeList, type Kube } from "@/lib/moavi/kube/client"
import { listContexts, parseKubeconfig } from "@/lib/moavi/kube/kubeconfig"
import { nodeView } from "@/lib/moavi/kube/model"
import { fail, failWith, guard, ok } from "@/lib/moavi/kube/server"
import { addCluster, listClusters, publicCluster, targetOf } from "@/lib/moavi/kube/store"
import { getTenantConnectionIds } from "@/lib/tenant"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

async function health(k: Kube) {
  try {
    const [version, nodes, accordion] = await Promise.all([kube<any>(k, "/version", { timeoutMs: 6000 }), kubeList(k, "/api/v1/nodes", 1000, { timeoutMs: 6000 }), isAccordion(k)])
    const views = nodes.items.map(nodeView)

    return { up: true, accordion, version: version?.gitVersion ?? "", nodes: views.length, ready: views.filter(n => n.status === "Ready").length, cpu: views.reduce((n, v) => n + v.cpu, 0), memory: views.reduce((n, v) => n + v.memory, 0) }
  } catch (e) {
    return { up: false, error: (e as Error).message }
  }
}

export async function GET() {
  const g = await guard("k8s.view")
  if ("denied" in g) return g.denied
  try {
    const rows = await listClusters(g.tenantId)

    return ok(await Promise.all(rows.map(async c => ({ ...publicCluster(c), health: await health({ id: c.id, target: targetOf(c) }) }))))
  } catch (e) {
    return failWith(e)
  }
}

const body = z.object({ kubeconfig: z.string().min(1).max(512 * 1024), context: z.string().max(253).optional(), name: z.string().trim().min(1).max(60).optional(), connectionIds: z.array(z.string().max(64)).max(100).optional(), readOnly: z.boolean().optional(), check: z.boolean().optional() })

const can = async (k: Kube, verb: string, resource: string, group = "") =>
  kube<any>(k, "/apis/authorization.k8s.io/v1/selfsubjectaccessreviews", { method: "POST", body: { apiVersion: "authorization.k8s.io/v1", kind: "SelfSubjectAccessReview", spec: { resourceAttributes: { verb, resource, group } } } }).then(r => r?.status?.allowed === true, () => false)

export async function POST(req: Request) {
  const g = await guard("k8s.manage")
  if ("denied" in g) return g.denied
  const parsed = body.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return fail("Invalid value", 400)
  const v = parsed.data
  const probeId = `check-${crypto.randomUUID()}`
  try {
    const { contexts, current } = listContexts(v.kubeconfig)
    if (v.check && !v.context && contexts.length > 1) return ok({ contexts, current })
    const target = parseKubeconfig(v.kubeconfig, v.context)
    const k: Kube = { id: probeId, target }
    const state = await health(k)
    if (!state.up) return fail(state.error ?? "Cannot reach the cluster", 502, { code: "unreachable" })
    if (v.check) {
      const [read, write, exec, nodes] = await Promise.all([can(k, "list", "pods"), can(k, "patch", "deployments", "apps"), can(k, "create", "pods/exec"), can(k, "patch", "nodes")])

      return ok({ contexts, current, server: target.server, ...state, rights: { read, write, exec, nodes } })
    }
    const allowed = await getTenantConnectionIds()
    if (!v.name) return fail("A name is required", 400)
    if (v.connectionIds?.some(id => !allowed.has(id))) return fail("Connection not found", 404)
    const c = await addCluster(g.tenantId, { name: v.name, connectionIds: v.connectionIds, readOnly: v.readOnly }, target)
    await audit({ action: "create", category: "kubernetes", resourceType: "kube_cluster", resourceId: c.id, resourceName: c.name, details: { server: c.server, readOnly: c.readOnly }, status: "success" })

    return ok(publicCluster(c), 201)
  } catch (e) {
    return failWith(e)
  } finally {
    forgetAgent(probeId)
  }
}
