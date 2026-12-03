// MOAVI 현황 영역 카드 — 평소 대비 (엔진의 마이크로세그 트래픽 기록 7일, 3시간 단위)
//  지금 = 최근 24시간 적중, 평소 = 그 앞 날들의 하루 평균 → 배수. 추이선 = 최근 24시간 3시간 칸 8개, 띠 = 같은 칸의 지난 날 최소~최대
//  영역은 출발 영역(src_zone) 기준 — 현황 영역 카드(출발 영역으로 묶음)와 같게. 기록의 영역 이름은 대소문자 무시
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/enterprise/network/ 로 복사합니다. 수정은 moavi/overlay 에서.

export type TrafficBucket = { at: string; zone: string; src_zone: string; hits: number; direction?: string }
export type ZoneBaseline = { recent: number; avgDay: number; ratio: number | null; spark: number[]; band: Array<{ lo: number; hi: number }>; level: 'spike' | 'up' | 'down' | 'normal' | 'new' }

const DAY = 86_400_000
const SLOTS = 8 // 3시간 칸

export function zoneBaselines(buckets: TrafficBucket[], now = Date.now()): Map<string, ZoneBaseline> {
  // 출발 영역 → [며칠 전][칸] 합
  const grid = new Map<string, number[][]>()
  for (const b of buckets) {
    const at = Date.parse(b.at)
    if (!Number.isFinite(at) || at > now) continue
    const back = Math.floor((now - at) / DAY)
    if (back > 6) continue
    const slot = SLOTS - 1 - Math.min(SLOTS - 1, Math.floor(((now - at) % DAY) / (DAY / SLOTS)))
    const key = ((b.direction === 'out' ? b.zone : b.src_zone) || '').toLowerCase()
    const g = grid.get(key) ?? Array.from({ length: 7 }, () => new Array(SLOTS).fill(0))
    g[back][slot] += Number(b.hits) || 0
    grid.set(key, g)
  }
  const out = new Map<string, ZoneBaseline>()
  for (const [key, g] of grid) {
    const spark = g[0]
    const recent = spark.reduce((a, b) => a + b, 0)
    const pastDays = g.slice(1).filter(d => d.some(v => v > 0))
    const avgDay = pastDays.length ? pastDays.reduce((n, d) => n + d.reduce((a, b) => a + b, 0), 0) / pastDays.length : 0
    const band = spark.map((_, i) => {
      const vals = g.slice(1).map(d => d[i])
      return { lo: Math.min(...vals), hi: Math.max(...vals) }
    })
    const ratio = avgDay > 0 ? recent / avgDay : null
    const level: ZoneBaseline['level'] = ratio === null ? (recent > 0 ? 'new' : 'normal')
      : ratio >= 3 && recent >= 100 ? 'spike'
        : ratio >= 1.5 ? 'up'
          : ratio <= 0.4 && avgDay >= 100 ? 'down' : 'normal'
    out.set(key, { recent, avgDay, ratio, spark, band, level })
  }
  return out
}
