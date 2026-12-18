// MOAVI 쿠버네티스 — 앱의 데이터를 Proxmox 저장소에
//  GET                                                             : 연결, 저장소 종류, 만든 디스크   [k8s.view]
//  GET ?options=<연결>                                             : 고를 수 있는 저장소와 주소       [k8s.manage + 연결 관리]
//  POST { op: 'setup', connectionId, url, classes, makeDefault }   : 연결하거나 저장소를 더함
//       { op: 'sync' }                                             : 노드·VM 이 바뀐 것을 맞춤
//       { op: 'retry' }                                            : 실패한 일을 같은 내용으로 다시
//       { op: 'default' | 'drop', name }                           : 기본으로 · 종류 지우기
//       { op: 'remove' }                                           : 연결 끊기 (디스크가 있으면 안 됨)  [k8s.manage + 연결 관리]
//       { op: 'move', ns, claim, to }                              : 앱의 디스크를 이 저장소로 옮김 (move.ts)
//       { op: 'moveRetry' }                                        : 실패한 옮기기를 이어서
//       { op: 'dropOld', name }                                    : 옮기고 남긴 예전 디스크 지우기
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/api/v1/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { after } from "next/server"
import { z } from "zod"

import { audit } from "@/lib/audit"
import { getConnectionById } from "@/lib/connections/getConnection"
import { fail, failWith, ok, openCluster, readOnlyDenied } from "@/lib/moavi/kube/server"
import { dropOld, MoveError, moveInput, moveProblem, moveView, startMove } from "@/lib/moavi/kube/move"
import { assertUnused, DRIVER, dropClass, linkStalled, makeDefault, setupInput, setupProblem, startStorage, StorageError, storageOptions, storageView } from "@/lib/moavi/kube/storage"
import { checkPermission, PERMISSIONS } from "@/lib/rbac"
import { getTenantConnectionIds } from "@/lib/tenant"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
type Ctx = { params: Promise<{ id: string }> }

const name = z.string().max(253).regex(/^[a-z0-9]([-a-z0-9.]*[a-z0-9])?$/)
const body = z.union([setupInput.and(z.object({ op: z.literal("setup") })), z.object({ op: z.enum(["default", "drop"]), name }), z.object({ op: z.enum(["sync", "remove", "retry", "moveRetry"]) }), moveInput.and(z.object({ op: z.literal("move") })), z.object({ op: z.literal("dropOld"), name })])
const storageFail = (e: unknown) => (e instanceof StorageError || e instanceof MoveError ? fail(e.message, e.code === "busy" ? 409 : 400, { code: `${e instanceof MoveError ? "move" : "storage"}.${e.code}`, detail: e.message === e.code ? "" : e.message }) : failWith(e))

/** Proxmox 에 계정을 만들고 권한을 주는 일이라 그 연결을 관리할 수 있어야 함 */
async function mayUse(connectionId: string): Promise<Response | null> {
  if (!(await getTenantConnectionIds()).has(connectionId)) return fail("Connection not found", 404)

  return checkPermission(PERMISSIONS.CONNECTION_MANAGE, "connection", connectionId)
}

export async function GET(req: Request, ctx: Ctx) {
  const from = new URL(req.url).searchParams.get("options")
  const o = await openCluster((await ctx.params).id, from ? "k8s.manage" : "k8s.view")
  if ("denied" in o) return o.denied
  try {
    if (!from) { const [a, b] = await Promise.all([storageView(o.cluster, o.k), moveView(o.cluster, o.k, DRIVER)]); return ok({ ...a, ...b }) }

    return (await mayUse(from)) ?? ok(await storageOptions(await getConnectionById(from)))
  } catch (e) { return storageFail(e) }
}

export async function POST(req: Request, ctx: Ctx) {
  const o = await openCluster((await ctx.params).id, "k8s.manage")
  if ("denied" in o) return o.denied
  const parsed = body.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return fail("Invalid value", 400)
  const row = (details: object, error?: string) => audit({ action: "update", category: "kubernetes", resourceType: "kube_storage", resourceId: o.cluster.id, resourceName: o.cluster.name, details, status: error ? "failure" : "success", ...(error ? { errorMessage: error.slice(0, 500) } : {}) })
  const v = parsed.data
  if (o.cluster.readOnly) { await row({ op: v.op }, "View only"); return readOnlyDenied() }
  const l = o.cluster.storage
  try {
    if (v.op !== "setup" && !l) throw new StorageError("noLink")
    const denied = await mayUse(v.op === "setup" ? v.connectionId : l!.connectionId)
    if (denied) { await row({ op: v.op }, "Permission denied"); return denied }
    if (v.op === "move") await startMove(o.tenantId, o.cluster, { ns: v.ns, claim: v.claim, to: v.to }, after, await moveProblem(o.cluster, o.k, v))
    else if (v.op === "moveRetry") await startMove(o.tenantId, o.cluster, null, after)
    else if (v.op === "dropOld") await dropOld(o.cluster, o.k, v.name)
    else if (l?.status === "running" && !linkStalled(l)) throw new StorageError("busy")
    else if (v.op === "default") await makeDefault(o.k, v.name)
    else if (v.op === "drop") await dropClass(o.cluster, o.k, v.name)
    else {
      // 끝내지 못한 일이 있으면 맞추기도 그 일부터
      const doing = v.op === "retry" || (v.op === "sync" && l!.status !== "done") ? l!.doing : v.op
      if (doing === "remove") await assertUnused(o.k)
      await startStorage(o.tenantId, o.cluster, doing, after, v.op === "setup" ? { ...v, ...(await setupProblem(o.cluster, o.k, v)) } : undefined)
    }
    await row(v.op === "setup" ? { op: v.op, classes: v.classes.map(c => `${c.name}=${c.storage}`) } : v)

    return ok({ ok: true })
  } catch (e) {
    await row({ op: v.op }, (e as Error).message)

    return storageFail(e)
  }
}
