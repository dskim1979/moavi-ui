import { NextResponse } from "next/server"

import { withAudit } from "@/lib/audit/withAudit"
import { getPbsConnectionById, isConnectionNotFoundError } from "@/lib/connections/getConnection"
import { demoResponse } from "@/lib/demo/demo-api"
import { isValidComment, isValidDatastoreName } from "@/lib/moavi/pbsAdmin"
import { pbsFetch } from "@/lib/proxmox/pbs-client"
import { checkPermission, PERMISSIONS } from "@/lib/rbac"
import { assertVdcPbsAccess } from "@/lib/vdc/scope"

export const runtime = "nodejs"

type RouteContext = { params: Promise<{ id: string; store: string }> }

/**
 * /api/v1/pbs/[id]/datastore-config/[store]   (MOAVI)
 *   GET 설정 읽기 (경로·설명). PUT { comment } 설명 수정
 *   경로와 이름은 PBS 에서도 만든 뒤 바꿀 수 없음. GC 일정은 /jobs/gc/gc-{store} 에서
 */
async function guard(permission: string, id: string, store: string): Promise<Response | null> {
  if (!id || !isValidDatastoreName(store)) return NextResponse.json({ error: "Invalid datastore" }, { status: 400 })
  const denied = await checkPermission(permission)

  if (denied) return denied
  const access = await assertVdcPbsAccess(id)

  if (access instanceof Response) return access
  if (access.kind !== "admin") return NextResponse.json({ error: "Not available to vDC tenants" }, { status: 403 })

  return null
}

function failure(verb: string, e: any): Response {
  if (isConnectionNotFoundError(e)) return NextResponse.json({ error: "PBS connection not found" }, { status: 404 })
  console.error(`[moavi-pbs-datastore] ${verb} Error:`, String(e?.message || e).replace(/[\r\n]/g, ""))

  return NextResponse.json({ error: e?.message || String(e) }, { status: 502 })
}

export async function GET(req: Request, ctx: RouteContext) {
  const demo = demoResponse(req)

  if (demo) return demo

  try {
    const { id, store } = await ctx.params
    const blocked = await guard(PERMISSIONS.CONNECTION_MANAGE, id, store)

    if (blocked) return blocked
    const config = await pbsFetch<any>(await getPbsConnectionById(id), `/config/datastore/${encodeURIComponent(store)}`)

    return NextResponse.json({ data: { name: store, path: config?.path ?? "", comment: config?.comment ?? "" } })
  } catch (e: any) {
    return failure("GET", e)
  }
}

async function putHandler(req: Request, ctx: RouteContext) {
  const demo = demoResponse(req)

  if (demo) return demo

  try {
    const { id, store } = await ctx.params
    const body = await req.json().catch(() => ({}))

    if (!isValidComment(body?.comment)) return NextResponse.json({ error: "Invalid comment" }, { status: 400 })

    const blocked = await guard(PERMISSIONS.CONNECTION_MANAGE, id, store)

    if (blocked) return blocked

    await pbsFetch<any>(await getPbsConnectionById(id), `/config/datastore/${encodeURIComponent(store)}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body.comment ? { comment: body.comment } : { delete: ["comment"] }),
    })

    return NextResponse.json({ data: { name: store, comment: body.comment } })
  } catch (e: any) {
    return failure("PUT", e)
  }
}

export const PUT = withAudit({ category: "backups", resourceType: "pbs", resourceParam: "id", action: "update" }, putHandler)
