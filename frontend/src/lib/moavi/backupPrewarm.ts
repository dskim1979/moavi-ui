// MOAVI: 백업 화면 미리 읽기 — 처음 여는 사람이 기다리지 않게 서버가 백업 자료를 미리 캐시에 채워 둠
//  - PVE 실행 이력(/connections/:id/backup-jobs/runs 와 같은 캐시): 노드별 30일 vzdump 작업 + 작업마다 로그 첫 줄.
//    한 번 읽은 로그는 서버 메모리에 남으므로, 5분마다 돌면 새 작업의 로그만 읽음 (노드마다 작업 목록 1번 + 새 작업 수만큼)
//  - PBS 전체 스냅샷 목록(/pbs/:id/backups 와 같은 캐시): 5분 신선·30분까지 예전 값을 먼저 줌 → 15분마다 채우면
//    화면은 항상 캐시에서 바로 받음. 날짜 표기가 언어별로 캐시되므로 한국어·영어 두 가지를 채움
//  서버 시작 45초 뒤 처음, 이후 주기마다. 연결은 하나씩 차례로 (PVE·PBS 에 몰리지 않게). 실패는 다음 주기에 다시
//  끄기: 환경 변수 MOAVI_BACKUP_PREWARM=0. 데모(DEMO_MODE=true)에서는 돌지 않음
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/ 로 복사하고 instrumentation-node.ts 에서 시작합니다. 수정은 moavi/overlay 에서.

import { getAllBackups } from '@/lib/backups/pbsSnapshots'
import { DEFAULT_DAYS, loadBackupRunsRaw } from '@/lib/backups/vzdumpRunsService'
import { getConnectionById, getPbsConnectionByIdUnscoped } from '@/lib/connections/getConnection'
import { prisma as globalPrisma } from '@/lib/db/prisma'
import { getDateLocale } from '@/lib/i18n/date'

export const FIRST_DELAY_MS = 45_000
export const PVE_EVERY_MS = 5 * 60_000
export const PBS_EVERY_MS = 15 * 60_000
export const PBS_LOCALES = ['ko', 'en']

type Conn = { id: string; type: string; tenantId: string | null }

async function listConnections(type: 'pve' | 'pbs'): Promise<Conn[]> {
  const rows = await (globalPrisma as any).connection.findMany({ where: { type }, select: { id: true, type: true, tenantId: true } })

  return rows || []
}

/** PVE 연결마다 실행 이력 캐시를 채움. 돌려준 값은 [연결 id, 오류 또는 null] */
export async function prewarmPveRuns(): Promise<Array<[string, string | null]>> {
  const out: Array<[string, string | null]> = []

  for (const c of await listConnections('pve')) {
    try {
      const conn = await getConnectionById(c.id, c.tenantId ?? undefined)

      await loadBackupRunsRaw(conn, c.id, { days: DEFAULT_DAYS })
      out.push([c.id, null])
    } catch (e: any) {
      out.push([c.id, String(e?.message || e).slice(0, 200)])
    }
  }

  return out
}

/** PBS 연결마다 스냅샷 목록 캐시를 채움 (화면과 같은 키: 테넌트 'default' + 날짜 표기 언어) */
export async function prewarmPbsBackups(): Promise<Array<[string, string | null]>> {
  const out: Array<[string, string | null]> = []

  for (const c of await listConnections('pbs')) {
    try {
      const conn = await getPbsConnectionByIdUnscoped(c.id)

      for (const lang of PBS_LOCALES) await getAllBackups(c.id, conn, 'default', getDateLocale(lang))
      out.push([c.id, null])
    } catch (e: any) {
      out.push([c.id, String(e?.message || e).slice(0, 200)])
    }
  }

  return out
}

/** 같은 일이 아직 도는 중이면 건너뜀 (PVE·PBS 가 느릴 때 겹치지 않게) */
function guarded(name: string, run: () => Promise<unknown>) {
  const g = globalThis as any
  const busy: Set<string> = (g.__moaviBackupPrewarmBusy ??= new Set<string>())

  return async () => {
    if (busy.has(name)) return
    busy.add(name)
    try {
      await run()
    } catch (e) {
      console.error(`[moavi] backup prewarm (${name}) failed:`, e)
    } finally {
      busy.delete(name)
    }
  }
}

/** 서버 시작 때 한 번 */
export function startMoaviBackupPrewarm() {
  if (process.env.MOAVI_BACKUP_PREWARM === '0' || process.env.DEMO_MODE === 'true') return
  const g = globalThis as any

  if (g.__moaviBackupPrewarm) return
  const pve = guarded('pve', prewarmPveRuns)
  const pbs = guarded('pbs', prewarmPbsBackups)
  const timers = [
    setTimeout(() => { void pve(); void pbs() }, FIRST_DELAY_MS),
    setInterval(() => { void pve() }, PVE_EVERY_MS),
    setInterval(() => { void pbs() }, PBS_EVERY_MS),
  ]

  for (const t of timers) (t as any).unref?.()
  g.__moaviBackupPrewarm = timers
}
