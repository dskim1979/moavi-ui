// MOAVI 사이트 복구 · 다른 하이퍼바이저 보호 — 예약 DR 훈련의 일정
//  '매주 일 03:00' · '매월 마지막 일요일 03:00' · '매월 둘째 토요일 02:00' (예약한 사람의 시간대 기준)
//  화면과 서버가 같이 씀 (Node 전용 모듈 없음)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/dr/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { localParts, zonedInstant } from '@/lib/migration/warm/replica-schedule'

export type DrillSchedule =
  | { kind: 'weekly'; day: number; time: string; tz: string }                 // day: 0=일 … 6=토
  | { kind: 'monthly'; week: 1 | 2 | 3 | 4 | 'last'; day: number; time: string; tz: string }

const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/

function tzOk(tz: unknown): tz is string {
  if (typeof tz !== 'string' || !tz || tz.length > 64) return false
  try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return true } catch { return false }
}

/** 들어온 값 검사 — 틀리면 null */
export function parseDrillSchedule(v: unknown): DrillSchedule | null {
  if (!v || typeof v !== 'object') return null
  const s = v as Record<string, any>
  const dayOk = Number.isInteger(s.day) && s.day >= 0 && s.day <= 6
  if (!dayOk || typeof s.time !== 'string' || !HHMM.test(s.time) || !tzOk(s.tz)) return null
  if (s.kind === 'weekly') return { kind: 'weekly', day: s.day, time: s.time, tz: s.tz }
  if (s.kind === 'monthly' && (s.week === 'last' || [1, 2, 3, 4].includes(s.week))) return { kind: 'monthly', week: s.week, day: s.day, time: s.time, tz: s.tz }
  return null
}

/** 그 달(y, m)의 n번째(또는 마지막) wd 요일의 날짜 */
function nthWeekdayOfMonth(y: number, m: number, wd: number, week: 1 | 2 | 3 | 4 | 'last'): number {
  const daysIn = new Date(Date.UTC(y, m, 0)).getUTCDate()
  const firstWd = new Date(Date.UTC(y, m - 1, 1)).getUTCDay()
  const first = 1 + ((wd - firstWd + 7) % 7)
  if (week !== 'last') return first + (week - 1) * 7
  let d = first
  while (d + 7 <= daysIn) d += 7
  return d
}

/** from 뒤의 다음 훈련 시각 (ms) */
export function nextDrillRun(s: DrillSchedule, from: number): number {
  const [h, min] = s.time.split(':').map(Number)
  if (s.kind === 'weekly') {
    for (let day = 0; day <= 8; day++) {
      const lp = localParts(from + day * 86_400_000, s.tz)
      if (lp.wd !== s.day) continue
      const at = zonedInstant(lp.y, lp.m, lp.d, h, min, s.tz)
      if (at > from) return at
    }
    return from + 7 * 86_400_000
  }
  const lp = localParts(from, s.tz)
  for (let k = 0; k < 3; k++) {
    const y = lp.y + Math.floor((lp.m - 1 + k) / 12)
    const m = ((lp.m - 1 + k) % 12) + 1
    const at = zonedInstant(y, m, nthWeekdayOfMonth(y, m, s.day, s.week), h, min, s.tz)
    if (at > from) return at
  }
  return from + 31 * 86_400_000
}

const DAY_KO = ['일요일', '월요일', '화요일', '수요일', '목요일', '금요일', '토요일']
const DAY_EN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const WEEK_KO: Record<string, string> = { 1: '첫째', 2: '둘째', 3: '셋째', 4: '넷째', last: '마지막' }
const WEEK_EN: Record<string, string> = { 1: 'first', 2: 'second', 3: 'third', 4: 'fourth', last: 'last' }

/** '매주 일요일 03:00', '매월 마지막 일요일 03:00' */
export function describeDrillSchedule(s: DrillSchedule, ko = true): string {
  if (s.kind === 'weekly') return ko ? `매주 ${DAY_KO[s.day]} ${s.time}` : `every ${DAY_EN[s.day]} at ${s.time}`
  return ko ? `매월 ${WEEK_KO[String(s.week)]} ${DAY_KO[s.day]} ${s.time}` : `${WEEK_EN[String(s.week)]} ${DAY_EN[s.day]} of each month at ${s.time}`
}
