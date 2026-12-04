// MOAVI: Proxmox 로 복제 — 예약(스케줄). 이관의 '동기화 간격'이 아니라 백업처럼 '매일 02:00', '매주 월·목 01:30', 'N시간마다'
//  시각은 예약한 사람의 시간대(IANA, 예: Asia/Seoul) 기준 — 서버(컨테이너)가 UTC 여도 맞게
//  화면과 엔진이 같이 씀 (Node 전용 모듈 없음)
// 이 파일은 MOAVI 가 더한 것 (frontend 에 직접, overlay 아님).

export type ReplicaSchedule =
  | { kind: 'daily'; times: string[]; tz: string }
  | { kind: 'weekly'; days: number[]; time: string; tz: string } // days: 0=일 … 6=토
  | { kind: 'every'; hours: number }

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
  if (s.kind === 'every' && Number.isInteger(s.hours) && s.hours >= 1 && s.hours <= 24) return { kind: 'every', hours: s.hours }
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

/**
 * from 뒤의 다음 복제 시각 (ms). 'every' 는 지난 복제(last)에서 N시간 뒤 — 지난 복제가 없으면 바로
 */
export function nextReplicaRun(s: ReplicaSchedule, from: number, last?: number | null): number {
  if (s.kind === 'every') return Math.max(from, (last ?? from) + s.hours * 3_600_000)
  const times = s.kind === 'daily' ? s.times : [s.time]
  for (let day = 0; day <= 8; day++) {
    const lp = localParts(from + day * 86_400_000, s.tz)
    if (s.kind === 'weekly' && !s.days.includes(lp.wd)) continue
    for (const t of times) {
      const [h, min] = t.split(':').map(Number)
      const at = zonedInstant(lp.y, lp.m, lp.d, h, min, s.tz)
      if (at > from) return at
    }
  }
  return from + 86_400_000
}

const DAY_KO = ['일', '월', '화', '수', '목', '금', '토']
const DAY_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

/** '매일 02:00', '매주 월·목 01:30', '4시간마다' */
export function describeReplicaSchedule(s: ReplicaSchedule, ko = true): string {
  if (s.kind === 'every') return ko ? `${s.hours}시간마다` : `every ${s.hours} h`
  if (s.kind === 'daily') return ko ? `매일 ${s.times.join(', ')}` : `daily at ${s.times.join(', ')}`
  return ko ? `매주 ${s.days.map(d => DAY_KO[d]).join('·')} ${s.time}` : `weekly ${s.days.map(d => DAY_EN[d]).join(', ')} at ${s.time}`
}
