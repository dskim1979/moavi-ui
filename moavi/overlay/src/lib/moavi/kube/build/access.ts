// MOAVI 쿠버네티스 만들기 — 두 route 가 함께 쓰는 것: 권한, 오류 응답
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { audit } from "@/lib/audit"
import { buildNodeResourceId, checkPermission, PERMISSIONS } from "@/lib/rbac"
import { getTenantConnectionIds } from "@/lib/tenant"

import { fail, failWith } from "../server"
import { answers } from "./ssh"
import type { PlanNode } from "./plan"
import { blockedAddress } from "../client"
import { BuildError } from "./store"

export function buildFail(e: unknown) {
  if (e instanceof BuildError) return fail(e.message, e.code === "missing" ? 404 : e.code === "busy" ? 409 : 400, { code: `build.${e.code}`, ...(e.node ? { node: e.node } : {}), detail: e.message })

  return failWith(e)
}

/** k8s.manage 에 더해 VM 을 만들고 켤 권한 (고른 서버마다) */
export async function mayBuild(connectionId: string, hosts: string[], wants: string[] = [PERMISSIONS.VM_CREATE, PERMISSIONS.VM_START]): Promise<Response | null> {
  if (!(await getTenantConnectionIds()).has(connectionId)) return fail("Connection not found", 404)
  for (const host of new Set(hosts)) for (const p of wants) {
    const denied = await checkPermission(p, "node", buildNodeResourceId(connectionId, host))
    if (!denied) continue
    await audit({ action: "create", category: "kubernetes", resourceType: "kube_cluster", resourceId: p, status: "failure", errorMessage: "Permission denied" })

    return denied
  }

  return null
}

/** 만들기 전에 주소가 비어 있는지 */
export async function addressProblem(nodes: Pick<PlanNode, "ip" | "name">[], vip?: string | null): Promise<BuildError | null> {
  const all = [...nodes, ...(vip ? [{ ip: vip, name: "" }] : [])]
  const bad = all.find(n => blockedAddress(n.ip))
  if (bad) return new BuildError("subnet", bad.ip, bad.name)
  const used = (await Promise.all(all.map(async n => ((await answers(n.ip)) ? n : null)))).find(Boolean)

  return used ? new BuildError("ipUsed", used.ip, used.name || undefined) : null
}
