// VMware · XCP-ng → Proxmox 복제 회차 기록 — Proxmox 사이트 복구의 작업 기록(엔진 moavi_repl_logs)과 같은 구조
//  복제 한 번 = 한 줄 (보낸 양 · 걸린 시간). 사이트 복구 현황의 '복제 대역폭' 그래프(24시간 · 7일 · 30일)가 이 기록으로 그림
//  작업 설정의 replicaState.history(최근 50번)는 그대로 둠 — 이 표는 그래프용으로 오래 남기는 기록 (KEEP_DAYS 지나면 지움)
//  처음 표를 만들 때 작업 설정에 남아 있던 history 를 옮겨 넣어 그래프가 빈 채로 시작하지 않게 함 (같은 회차는 한 번만)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/dr/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { prisma } from '@/lib/db/prisma'

const db = prisma as any

/** 30일 보기보다 넉넉히 */
export const RUN_KEEP_DAYS = 90

/** 대역폭 보기 — Proxmox 사이트 복구 throughput API 의 window 와 같은 값 */
export const RUN_WINDOWS: Record<string, number> = { '1h': 3600, '6h': 6 * 3600, '24h': 86400, '7d': 7 * 86400, '30d': 30 * 86400 }

export type RunIn = { at: string; kind: string; ok: boolean; bytes?: number; durationSec?: number }

let ready: Promise<void> | null = null

export function ensureRunTable(): Promise<void> {
  ready ??= (async () => {
    await db.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS moavi_dr_replica_runs (
      id bigserial PRIMARY KEY, tenant_id text NOT NULL DEFAULT 'default', job_id text NOT NULL, at timestamptz NOT NULL,
      kind text NOT NULL, ok boolean NOT NULL, bytes bigint NOT NULL DEFAULT 0, duration_ms bigint NOT NULL DEFAULT 0)`)
    await db.$executeRawUnsafe(`CREATE UNIQUE INDEX IF NOT EXISTS moavi_dr_replica_runs_one ON moavi_dr_replica_runs (job_id, at, kind)`)
    await db.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS moavi_dr_replica_runs_at ON moavi_dr_replica_runs (at)`)
    // 작업 설정에 남은 최근 기록을 옮김 (서버가 뜰 때마다 해도 같은 회차는 건너뜀)
    const jobs: any[] = await db.migrationJob.findMany({ select: { id: true, tenantId: true, config: true } })
    for (const j of jobs) {
      const c = (j.config ?? {}) as any
      if (c.replica !== true || !Array.isArray(c.replicaState?.history)) continue
      for (const h of c.replicaState.history) await insertRun(j.tenantId || 'default', j.id, h).catch(() => undefined)
    }
  })().catch(e => { ready = null; throw e })
  return ready
}

/** 실제 쓰는 값만 받음 — 시각이 이상하면 넣지 않음 */
export function runRow(run: RunIn): { at: string; kind: string; ok: boolean; bytes: number; durationMs: number } | null {
  const t = Date.parse(String(run?.at ?? ''))
  if (!Number.isFinite(t)) return null
  return {
    at: new Date(t).toISOString(),
    kind: String(run.kind || 'delta').slice(0, 20),
    ok: !!run.ok,
    bytes: Math.max(0, Math.round(Number(run.bytes) || 0)),
    durationMs: Math.max(0, Math.round((Number(run.durationSec) || 0) * 1000)),
  }
}

async function insertRun(tenantId: string, jobId: string, run: RunIn) {
  const r = runRow(run)
  if (!r) return
  await db.$executeRawUnsafe(
    `INSERT INTO moavi_dr_replica_runs (tenant_id, job_id, at, kind, ok, bytes, duration_ms) VALUES ($1, $2, $3::timestamptz, $4, $5, $6, $7) ON CONFLICT DO NOTHING`,
    tenantId, jobId, r.at, r.kind, r.ok, r.bytes, r.durationMs,
  )
}

/** 복제 한 번을 남김 (recordReplicaRun 이 부름) — 오래된 기록은 이때 지움 */
export async function addReplicaRun(tenantId: string, jobId: string, run: RunIn): Promise<void> {
  await ensureRunTable()
  await insertRun(tenantId, jobId, run)
  await db.$executeRawUnsafe(`DELETE FROM moavi_dr_replica_runs WHERE at < now() - ($1 || ' days')::interval`, String(RUN_KEEP_DAYS))
}

/** 보낸 양 · 걸린 시간 → 속도 (Proxmox 사이트 복구와 같은 계산) */
export function bytesPerSec(bytes: number, durationMs: number): number {
  return Math.round(bytes / Math.max(1, durationMs / 1000))
}

/** 대역폭 그래프 점 — Proxmox 사이트 복구 GET .../jobs/{id}/throughput 과 같은 모양 */
export async function runThroughput(jobId: string, window: string | null): Promise<Array<{ timestamp: string; bytes_per_sec: number }>> {
  await ensureRunTable()
  const since = new Date(Date.now() - (RUN_WINDOWS[window || '24h'] || 86400) * 1000).toISOString()
  const rows: any[] = await db.$queryRawUnsafe(
    `SELECT at, bytes, duration_ms FROM moavi_dr_replica_runs WHERE job_id = $1 AND at >= $2::timestamptz AND ok AND bytes > 0 ORDER BY at`, jobId, since,
  )
  return rows.map(r => ({ timestamp: new Date(r.at).toISOString(), bytes_per_sec: bytesPerSec(Number(r.bytes), Number(r.duration_ms)) }))
}
