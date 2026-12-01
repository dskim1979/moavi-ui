import { NextResponse } from "next/server"

import { demoResponse } from "@/lib/demo/demo-api"
import { pbsFetch } from "@/lib/proxmox/pbs-client"
import { getPbsConnectionById } from "@/lib/connections/getConnection"
import { checkPermission, PERMISSIONS } from "@/lib/rbac"
import { withPublicApiGuard } from "@/lib/api-tokens/routeGuard"
import { withAudit } from "@/lib/audit/withAudit"

export const runtime = "nodejs"

type RouteContext = {
  params: Promise<{ id: string; jobId: string }>
}

/**
 * POST /api/v1/pbs/[id]/jobs/tape/[jobId]/run
 * Exécute un Tape Backup Job immédiatement
 */
async function handler(req: Request, ctx: RouteContext) {
  const demo = demoResponse(req)
  if (demo) return demo

  try {
    const { id, jobId } = await ctx.params

    if (!id || !jobId) {
      return NextResponse.json({ error: "Missing parameters" }, { status: 400 })
    }

    const denied = await checkPermission(PERMISSIONS.BACKUP_JOB_RUN, "pbs", id)

    if (denied) return denied

    const conn = await getPbsConnectionById(id)

    // Pour exécuter un tape backup job, on utilise /tape/backup avec l'id du job
    const result = await pbsFetch<any>(conn, `/tape/backup/${encodeURIComponent(jobId)}`, {  // MOAVI: 저장된 테이프 작업 실행 (PBS API)
      method: 'POST'
    })

    return NextResponse.json({ 
      data: result,
      message: 'Tape backup job started'
    })
  } catch (e: any) {
    console.error("[pbs-tape-jobs] RUN Error:", e)
    
return NextResponse.json({ error: e?.message || String(e) }, { status: 500 })
  }
}

export const POST = withAudit({ category: "backups", resourceType: "tape_job", resourceParam: "jobId", action: "run" }, withPublicApiGuard("pbs-job-tape-run", handler))
