// MOAVI 복제 대역폭 — 복제 작업 하나의 회차별 전송 속도 (GET ?window=24h|7d|30d)
//  Proxmox 사이트 복구의 GET /api/v1/orchestrator/replication/jobs/{id}/throughput 과 같은 모양: [{ timestamp, bytes_per_sec }]
//  기록은 lib/moavi/dr/runs.ts (복제 한 번 = 한 줄)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/api/v1/moavi/replicas/[id]/throughput/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { NextResponse } from 'next/server'

import { getSessionPrisma } from '@/lib/tenant'
import { checkPermission, PERMISSIONS } from '@/lib/rbac'
import { migrateScope, scopedJobWhere } from '@/lib/migration/authorize'
import { runThroughput } from '@/lib/moavi/dr/runs'

export const runtime = 'nodejs'

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const denied = await checkPermission(PERMISSIONS.VM_MIGRATE)
  if (denied) return denied
  const { id } = await params
  const prisma = await getSessionPrisma()
  const job = await prisma.migrationJob.findFirst({ where: scopedJobWhere({ id }, await migrateScope()) as any, select: { id: true, config: true } })
  if (!job || (job.config as any)?.replica !== true) return NextResponse.json({ error: 'Replica not found' }, { status: 404 })
  const win = new URL(req.url).searchParams.get('window')
  return NextResponse.json(await runThroughput(job.id, win))
}
