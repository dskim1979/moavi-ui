// MOAVI VMware 호스트 이동 — 같은 VM 의 중복 요청 막기와 끝까지 따라가 결과를 감사 기록에 남기기 (화면 서버 메모리)
//  창을 닫아도 서버가 vSphere 작업을 따라감. vCenter 조회가 잠깐 끊겨도 실패로 치지 않고 다음에 다시 물음
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/vmware/ 로 복사합니다. 수정은 moavi/overlay 에서.

export type MoveJob = { key: string; task: string | null; host: string; startedAt: number }

const jobs = new Map<string, MoveJob>()
export const moveKey = (connId: string, vm: string) => `${connId}:${vm}`

/** 자리 잡기 — 같은 VM 이 이미 이동 중이면 null */
export function claimMove(connId: string, vm: string, host: string, now = Date.now()): MoveJob | null {
  const key = moveKey(connId, vm)
  if (jobs.has(key)) return null
  const job: MoveJob = { key, task: null, host, startedAt: now }
  jobs.set(key, job)
  return job
}

export function releaseMove(job: MoveJob) {
  if (jobs.get(job.key) === job) jobs.delete(job.key)
}

export function runningMove(connId: string, vm: string): MoveJob | null {
  return jobs.get(moveKey(connId, vm)) ?? null
}

export const FOLLOW_POLL_MS = 10_000
export const FOLLOW_LIMIT_MS = 24 * 3600_000
/** 끊긴 채 이만큼 지나면 '확인하지 못함' 으로 끝냄 (실패로 치지 않음) */
export const FOLLOW_GIVE_UP_MS = 2 * 3600_000

export type FollowOutcome = { status: 'done' | 'error' | 'unknown'; error?: string }

/** 작업이 끝날 때까지 물음. read 가 던지면(조회 끊김) 다음 차례에 다시 — 끊긴 시간이 길면 'unknown' */
export async function followMove(
  read: () => Promise<{ status: 'running' | 'done' | 'error'; error?: string }>,
  o: { pollMs?: number; limitMs?: number; giveUpMs?: number; sleep?: (ms: number) => Promise<void>; now?: () => number } = {},
): Promise<FollowOutcome> {
  const pollMs = o.pollMs ?? FOLLOW_POLL_MS
  const sleep = o.sleep ?? (ms => new Promise<void>(r => setTimeout(r, ms)))
  const now = o.now ?? Date.now
  const start = now()
  let lastOk = start
  while (now() - start < (o.limitMs ?? FOLLOW_LIMIT_MS)) {
    await sleep(pollMs)
    try {
      const s = await read()
      lastOk = now()
      if (s.status === 'done') return { status: 'done' }
      if (s.status === 'error') return { status: 'error', error: s.error }
    } catch (e) {
      if (now() - lastOk >= (o.giveUpMs ?? FOLLOW_GIVE_UP_MS)) return { status: 'unknown', error: e instanceof Error ? e.message : String(e) }
    }
  }
  return { status: 'unknown', error: 'still running' }
}
