// MOAVI Site Recovery 대시보드 계산 (화면과 분리 — 테스트 대상)
//  활동 기록 문장(엔진이 영어로 남김) → 화면 언어 · 과거 전송 속도 묶기 · 단위 표시
//  엔진 문장: modules/replication/engine.ts addLog — 형식이 바뀌면 여기도
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/enterprise/ 로 복사합니다. 수정은 moavi/overlay 에서.

export type ActivityKind = 'ok' | 'disk' | 'warn' | 'fail' | 'info'

/** 엔진의 동기화 기록 한 줄 → { 글, 종류 }. 모르는 형식은 원문 그대로 */
export function srActivityText(message: string, en: boolean): { text: string; kind: ActivityKind } {
  const m = String(message || '')
  let r: RegExpMatchArray | null
  if ((r = m.match(/^Sync ended: (\d+) synced, (\d+) not$/))) {
    const ok = Number(r[1]), bad = Number(r[2])
    return {
      kind: bad ? 'warn' : 'ok',
      text: en ? `Sync finished — ${ok} VM${ok === 1 ? '' : 's'} synced${bad ? `, ${bad} failed` : ', no failures'}`
        : `동기화 완료 — VM ${ok}대 성공${bad ? `, ${bad}대 실패` : ', 실패 없음'}`,
    }
  }
  if ((r = m.match(/^VM (\d+)(?: \((.+?)\))?: synced (\d+) disk\(s\)$/))) {
    const name = r[2] ? ` ${r[2]}` : ''
    return { kind: 'disk', text: en ? `VM ${r[1]}${name} — ${r[3]} disk${r[3] === '1' ? '' : 's'} synced` : `VM ${r[1]}${name} — 디스크 ${r[3]}개 동기화` }
  }
  if ((r = m.match(/^VM (\d+): replica removed for a full reseed$/))) {
    return { kind: 'warn', text: en ? `VM ${r[1]} — replica removed for a full reseed` : `VM ${r[1]} — 전체 재동기화를 위해 복제본 삭제` }
  }
  if ((r = m.match(/^VM (\d+)(?: \((.+?)\))?: ([\s\S]+)$/))) {
    const name = r[2] ? ` ${r[2]}` : ''
    return { kind: 'fail', text: en ? `VM ${r[1]}${name} — failed: ${r[3]}` : `VM ${r[1]}${name} — 실패: ${r[3]}` }
  }
  if ((r = m.match(/^Sync failed: ([\s\S]+)$/))) return { kind: 'fail', text: en ? `Sync failed: ${r[1]}` : `동기화 실패: ${r[1]}` }
  if (m === 'Sync cancelled by the operator') return { kind: 'warn', text: en ? 'Sync cancelled by the operator' : '운영자가 동기화를 취소함' }
  if (m === 'No guest matches the job') return { kind: 'warn', text: en ? 'No VM matches the job' : '작업에 맞는 VM 이 없음' }
  return { kind: 'info', text: m }
}

export type BwWindow = '24h' | '7d' | '30d'
export const BW_WINDOWS: Record<BwWindow, { ms: number; bucketMs: number }> = {
  '24h': { ms: 24 * 3600_000, bucketMs: 30 * 60_000 },
  '7d': { ms: 7 * 24 * 3600_000, bucketMs: 3 * 3600_000 },
  '30d': { ms: 30 * 24 * 3600_000, bucketMs: 12 * 3600_000 },
}

export type BwSample = { timestamp: string; bytes_per_sec: number }

/**
 * 작업별 과거 전송 속도 → 원본→대상 경로별 시간 묶음 (묶음 안 최고 속도)
 *  series: 경로 이름 → 그 경로 작업들의 표본. 빈 묶음은 0 (그래프가 끊기지 않게)
 */
export function srBucketThroughput(series: Record<string, BwSample[]>, window: BwWindow, now = Date.now()) {
  const { ms, bucketMs } = BW_WINDOWS[window]
  const start = Math.floor((now - ms) / bucketMs) * bucketMs
  const n = Math.ceil((now - start) / bucketMs)
  const keys = Object.keys(series)
  const rows: Array<Record<string, number>> = Array.from({ length: n }, (_, i) => {
    const row: Record<string, number> = { t: start + i * bucketMs }
    for (const k of keys) row[k] = 0
    return row
  })
  let peak = 0, sum = 0, count = 0
  for (const k of keys) {
    for (const s of series[k] || []) {
      const at = Date.parse(s.timestamp)
      const v = Number(s.bytes_per_sec) || 0
      if (!Number.isFinite(at) || at < start || at > now) continue
      const i = Math.min(n - 1, Math.floor((at - start) / bucketMs))
      rows[i][k] = Math.max(rows[i][k], v)
      peak = Math.max(peak, v)
      sum += v
      count++
    }
  }
  return { rows, keys, peak, avg: count ? sum / count : 0, count }
}

export function srBytes(bytes: number): string {
  const u = ['B', 'KB', 'MB', 'GB', 'TB']
  let v = Math.max(0, Number(bytes) || 0), i = 0
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i++ }
  return `${v >= 10 || i === 0 ? Math.round(v) : v.toFixed(1)} ${u[i]}`
}

export const srRate = (bps: number) => `${srBytes(bps)}/s`

export function srDuration(sec: number, en: boolean): string {
  const s = Math.max(0, Math.round(sec))
  if (s < 60) return en ? `${s}s` : `${s}초`
  if (s < 3600) return en ? `${Math.round(s / 60)}m` : `${Math.round(s / 60)}분`
  if (s < 86400) return en ? `${Math.round(s / 3600)}h` : `${Math.round(s / 3600)}시간`
  return en ? `${Math.round(s / 86400)}d` : `${Math.round(s / 86400)}일`
}

export function srAgo(iso: string | number | null | undefined, en: boolean, now = Date.now()): string {
  const at = typeof iso === 'number' ? iso : Date.parse(String(iso || ''))
  if (!Number.isFinite(at)) return '—'
  const s = Math.max(0, Math.round((now - at) / 1000))
  if (s < 10) return en ? 'just now' : '방금'
  return en ? `${srDuration(s, true)} ago` : `${srDuration(s, false)} 전`
}

/** 앞으로 남은 시간 — 'N분 뒤' / 'in Nm', 지났으면 '곧' */
export function srIn(iso: string | number | null | undefined, en: boolean, now = Date.now()): string {
  const at = typeof iso === 'number' ? iso : Date.parse(String(iso || ''))
  if (!Number.isFinite(at)) return '—'
  const s = Math.round((at - now) / 1000)
  if (s < 30) return en ? 'soon' : '곧'
  return en ? `in ${srDuration(s, true)}` : `${srDuration(s, false)} 뒤`
}
