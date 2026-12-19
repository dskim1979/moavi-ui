// MOAVI: Proxmox 로 복제 — 예약(스케줄). 이관의 '동기화 간격'이 아니라 백업처럼 '매일 02:00', '매주 월·목 01:30', 'N시간마다'
//  시각은 예약한 사람의 시간대(IANA, 예: Asia/Seoul) 기준 — 서버(컨테이너)가 UTC 여도 맞게
//  화면과 엔진이 같이 씀 (Node 전용 모듈 없음)
// 이 파일은 MOAVI 가 더한 것 (frontend 에 직접, overlay 아님).

export type ReplicaSchedule =
  | { kind: 'daily'; times: string[]; tz: string }
  | { kind: 'weekly'; days: number[]; time: string; tz: string } // days: 0=일 … 6=토
  | { kind: 'every'; hours: number; tz?: string } // 그 시간대 자정부터 N시간 칸 (4시간 → 00·04·08·12·16·20시)

export const DEFAULT_REPLICA_SCHEDULE = (tz: string): ReplicaSchedule => ({ kind: 'daily', times: ['02:00'], tz })

const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/

/** 들어온 값 검사 — 틀리면 null */
export function parseReplicaSchedule(v: unknown): ReplicaSchedule | null {
  if (!v || typeof v !== 'object') return null
  const s = v as Record<string, any>
  const tzOk = (tz: unknown) => {
    if (typeof tz !== 'string' || !tz || tz.length > 64) return false
    try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return true } catch { return false }
  }
  if (s.kind === 'daily' && Array.isArray(s.times) && s.times.length >= 1 && s.times.length <= 24 && s.times.every((t: unknown) => typeof t === 'string' && HHMM.test(t)) && tzOk(s.tz)) {
    return { kind: 'daily', times: [...new Set<string>(s.times)].sort(), tz: s.tz }
  }
  if (s.kind === 'weekly' && Array.isArray(s.days) && s.days.length >= 1 && s.days.every((d: unknown) => Number.isInteger(d) && (d as number) >= 0 && (d as number) <= 6) && typeof s.time === 'string' && HHMM.test(s.time) && tzOk(s.tz)) {
    return { kind: 'weekly', days: [...new Set<number>(s.days)].sort(), time: s.time, tz: s.tz }
  }
  if (s.kind === 'every' && Number.isInteger(s.hours) && s.hours >= 1 && s.hours <= 24) return { kind: 'every', hours: s.hours, ...(tzOk(s.tz) && { tz: s.tz }) }
  return null
}

/** 그 시간대에서 instant 의 (연, 월, 일, 요일) */
export function localParts(instant: number, tz: string) {
  const p = new Intl.DateTimeFormat('en-US', { timeZone: tz, year: 'numeric', month: 'numeric', day: 'numeric', weekday: 'short', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(new Date(instant))
  const get = (t: string) => p.find(x => x.type === t)?.value ?? ''
  const wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(get('weekday'))
  return { y: Number(get('year')), m: Number(get('month')), d: Number(get('day')), wd, h: Number(get('hour')), min: Number(get('minute')) }
}

/** 그 시간대의 벽시계 y-m-d H:M 이 가리키는 순간 (UTC ms) */
export function zonedInstant(y: number, m: number, d: number, h: number, min: number, tz: string): number {
  const guess = Date.UTC(y, m - 1, d, h, min)
  // 두 번 맞추면 서머타임 경계에서도 맞음
  let t = guess
  for (let i = 0; i < 2; i++) {
    const lp = localParts(t, tz)
    const shown = Date.UTC(lp.y, lp.m - 1, lp.d, lp.h, lp.min)
    t += guess - shown
  }
  return t
}

/** 'N시간마다' 에 시간대가 없던 예전 작업 — 서버(컨테이너)는 UTC 라 한국 시각 기준으로 */
export const EVERY_DEFAULT_TZ = 'Asia/Seoul'

/** 하루 안의 'N시간마다' 칸 ('00:00', '04:00', …) */
function everySlots(hours: number): string[] {
  const out: string[] = []
  for (let h = 0; h < 24; h += hours) out.push(`${String(h).padStart(2, '0')}:00`)
  return out
}

/**
 * 다시 뜬 뒤 이어 받은 복제가 첫 회차까지 기다릴 시간 (ms). 재시작이 회차를 놓쳤으면 0 (바로 한 번 따라잡음),
 *  아니면 다음 예약 시각까지 — 재시작할 때마다 복제가 한 번 더 돌지 않게
 */
export function replicaResumeWaitMs(s: ReplicaSchedule, last: number | null, now: number): number {
  if (last === null || !Number.isFinite(last)) return 0
  const due = nextReplicaRun(s, last)
  return due <= now ? 0 : due - now
}

/**
 * from 뒤의 다음 복제 시각 (ms). 'every' 는 지난 복제(last)에서 N시간 뒤 — 지난 복제가 없으면 바로
 */
export function nextReplicaRun(s: ReplicaSchedule, from: number, _last?: number | null): number {
  // 'N시간마다' 는 시계에 맞춘 칸 — 지난 복제가 늦게 끝나거나 '지금 복제'를 눌러도 다음 시각이 밀리지 않음
  //  하루를 자정부터 N시간씩 (24 를 나누지 않는 N 은 그날 마지막 칸 뒤 자정에 다시 시작)
  const times = s.kind === 'every' ? everySlots(s.hours) : s.kind === 'daily' ? s.times : [s.time]
  const tz = s.kind === 'every' ? (s.tz || EVERY_DEFAULT_TZ) : s.tz
  for (let day = 0; day <= 8; day++) {
    const lp = localParts(from + day * 86_400_000, tz)
    if (s.kind === 'weekly' && !s.days.includes(lp.wd)) continue
    for (const t of times) {
      const [h, min] = t.split(':').map(Number)
      const at = zonedInstant(lp.y, lp.m, lp.d, h, min, tz)
      if (at > from) return at
    }
  }
  return from + 86_400_000
}

const DAY_KO = ['일', '월', '화', '수', '목', '금', '토']
const DAY_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

/** '매일 02:00', '매주 월·목 01:30', '4시간마다' */
export function describeReplicaSchedule(s: ReplicaSchedule, ko = true): string {
  if (s.kind === 'every') return ko ? `${s.hours}시간마다 (${everySlots(s.hours).slice(0, 3).join('·')}…)` : `every ${s.hours} h (${everySlots(s.hours).slice(0, 3).join(', ')}…)`
  if (s.kind === 'daily') return ko ? `매일 ${s.times.join(', ')}` : `daily at ${s.times.join(', ')}`
  return ko ? `매주 ${s.days.map(d => DAY_KO[d]).join('·')} ${s.time}` : `weekly ${s.days.map(d => DAY_EN[d]).join(', ')} at ${s.time}`
}
