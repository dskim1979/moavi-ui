import { NextResponse } from "next/server"

import { withAudit } from "@/lib/audit/withAudit"
import { getPbsConnectionById, isConnectionNotFoundError } from "@/lib/connections/getConnection"
import { demoResponse } from "@/lib/demo/demo-api"
import { isValidComment, isValidDatastoreName, isValidDatastorePath } from "@/lib/moavi/pbsAdmin"
import { pbsFetch } from "@/lib/proxmox/pbs-client"
import { checkPermission, PERMISSIONS } from "@/lib/rbac"
import { assertVdcPbsAccess } from "@/lib/vdc/scope"

export const runtime = "nodejs"

type RouteContext = { params: Promise<{ id: string }> }

/**
 * POST /api/v1/pbs/[id]/datastore-config   (MOAVI)
 * PBS 데이터스토어 추가. 본문 { name, path, comment? }
 *   PBS: POST /config/datastore (토큰에 Datastore.Allocate 필요). 작업으로 진행되며 UPID 를 돌려줌.
 *   기존 자료가 있는 경로는 PBS 가 거부함 (reuse-datastore·overwrite-in-use 를 보내지 않음)
 *   GC 일정은 매일로 시작 (없으면 지운 백업의 공간이 돌아오지 않음)
 */
async function postHandler(req: Request, ctx: RouteContext) {
  const demo = demoResponse(req)

  if (demo) return demo

  try {
    const { id } = await ctx.params
    const body = await req.json().catch(() => ({}))

    if (!id) return NextResponse.json({ error: "Missing PBS connection ID" }, { status: 400 })
    if (!isValidDatastoreName(body?.name)) return NextResponse.json({ error: "Invalid datastore name" }, { status: 400 })
    if (!isValidDatastorePath(body?.path)) return NextResponse.json({ error: "Invalid datastore path" }, { status: 400 })
    if (body?.comment !== undefined && !isValidComment(body.comment)) return NextResponse.json({ error: "Invalid comment" }, { status: 400 })

    const denied = await checkPermission(PERMISSIONS.CONNECTION_MANAGE)

    if (denied) return denied

    const access = await assertVdcPbsAccess(id)

    if (access instanceof Response) return access
    if (access.kind !== "admin") return NextResponse.json({ error: "Not available to vDC tenants" }, { status: 403 })

    const conn = await getPbsConnectionById(id)
    const upid = await pbsFetch<string | null>(conn, "/config/datastore", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: body.name, path: body.path, "gc-schedule": "daily", ...(body.comment ? { comment: body.comment } : {}) }),
    })

    return NextResponse.json({ data: { name: body.name, upid: upid ?? null } })
  } catch (e: any) {
    if (isConnectionNotFoundError(e)) return NextResponse.json({ error: "PBS connection not found" }, { status: 404 })
    console.error("[moavi-pbs-datastore] POST Error:", String(e?.message || e).replace(/[\r\n]/g, ""))

    return NextResponse.json({ error: e?.message || String(e) }, { status: 502 })
  }
}

export const POST = withAudit({ category: "backups", resourceType: "pbs", resourceParam: "id", action: "create", resourceNameBodyField: "name" }, postHandler)
