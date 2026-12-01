import { withAudit } from "@/lib/audit/withAudit"
import { NextResponse } from "next/server"

import { demoResponse } from "@/lib/demo/demo-api"
import { pbsFetch } from "@/lib/proxmox/pbs-client"
import { getPbsConnectionById } from "@/lib/connections/getConnection"
import { checkPermission, PERMISSIONS } from "@/lib/rbac"
import { assertVdcPbsAccess } from "@/lib/vdc/scope"

export const runtime = "nodejs"

type RouteContext = {
  params: Promise<{ id: string; jobId: string }>
}

const STORE_RE = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/

/**
 * PUT /api/v1/pbs/[id]/jobs/gc/[jobId]   (MOAVI)
 * PBS 데이터스토어의 GC(가비지 컬렉션) 일정 변경 — jobId 는 "gc-{datastore}"
 *   본문: { schedule: "daily" | "sat 03:00" | ..., gcEnabled?: boolean } — gcEnabled=false 면 자동 GC 끔
 *   PBS: PUT /config/datastore/{store} 의 gc-schedule (PBS 토큰에 Datastore.Modify 권한 필요)
 *   GC 는 데이터스토어 전체에 걸리므로 vDC 테넌트는 바꿀 수 없음
 */
async function handlePut(req: Request, ctx: RouteContext) {
  const demo = demoResponse(req)
  if (demo) return demo

  try {
    const { id, jobId } = await ctx.params

    if (!id || !jobId || !jobId.startsWith("gc-")) {
      return NextResponse.json({ error: "Missing parameters" }, { status: 400 })
    }

    const denied = await checkPermission(PERMISSIONS.BACKUP_JOB_EDIT, "pbs", id)

    if (denied) return denied

    const access = await assertVdcPbsAccess(id)
    if (access instanceof Response) return access
    if (access.kind !== "admin") {
      return NextResponse.json({ error: "GC schedule applies to the whole datastore" }, { status: 403 })
    }

    const store = jobId.slice(3)
    if (!STORE_RE.test(store)) {
      return NextResponse.json({ error: "Invalid datastore" }, { status: 400 })
    }

    const body = await req.json().catch(() => ({}))
    const enabled = body?.gcEnabled !== false
    const schedule = String(body?.schedule ?? "").trim() || "daily"

    if (schedule.length > 128 || /[\r\n]/.test(schedule)) {
      return NextResponse.json({ error: "Invalid schedule" }, { status: 400 })
    }

    const conn = await getPbsConnectionById(id)

    await pbsFetch<any>(conn, `/config/datastore/${encodeURIComponent(store)}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(enabled ? { "gc-schedule": schedule } : { delete: ["gc-schedule"] }),
    })

    return NextResponse.json({
      data: { datastore: store, schedule: enabled ? schedule : null },
      message: "GC schedule updated",
    })
  } catch (e: any) {
    console.error("[moavi-pbs-gc] PUT Error:", String(e?.message || e).replace(/[\r\n]/g, ""))

    return NextResponse.json({ error: e?.message || String(e) }, { status: 500 })
  }
}

export const PUT = withAudit({ category: "backups", resourceType: "pbs_gc_job", resourceParam: "jobId" }, handlePut)
