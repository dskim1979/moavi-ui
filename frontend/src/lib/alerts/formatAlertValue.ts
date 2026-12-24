/**
 * Human form of an alert's measured value: at most one decimal, no trailing
 * ".0", the unit glued for a percentage and spaced otherwise. A stale
 * snapshot reads "8.8 days", not "8.789080648219757%" (discussion #875).
 *
 * The dashboard widgets used to append "%" to every value, which was wrong
 * for anything the orchestrator measures in days, ms or minutes, so the unit
 * now travels with the alert and an absent unit prints the bare number.
 * Returns null when there is nothing to show.
 */
// MOAVI: 화면 언어가 한국어면 단위를 한국어로 (엔진은 단위를 영어 이름으로 저장: s·min·h·days·paths·links·disks)
function moaviLocale(): string {
  if (typeof document === 'undefined') return 'ko'
  const c = /(?:^|;\s*)NEXT_LOCALE=([^;]+)/.exec(document.cookie)
  return (c && decodeURIComponent(c[1])) || document.documentElement.lang || 'ko'
}

function moaviSeconds(sec: number): string {
  const s = Math.round(sec)
  if (s < 60) return `${s}초`
  const m = Math.floor(s / 60)
  if (m < 60) return `${m}분`
  const h = Math.floor(m / 60)
  if (h < 48) return m % 60 ? `${h}시간 ${m % 60}분` : `${h}시간`
  const d = Math.floor(h / 24)
  return h % 24 ? `${d}일 ${h % 24}시간` : `${d}일`
}

function moaviUnitKo(value: number, num: string, unit: string): string | null {
  switch (unit) {
    case 's': return moaviSeconds(value)
    case 'ms': return `${num} ms`
    case 'min': return value >= 120 ? moaviSeconds(value * 60) : `${num}분`
    case 'h': return value >= 48 ? moaviSeconds(value * 3600) : `${num}시간`
    case 'days': case 'day': case 'd': return `${num}일`
    case 'paths': return `경로 ${num}개`
    case 'links': return `링크 ${num}개`
    case 'disks': return `디스크 ${num}개`
    default: return null
  }
}

export function formatAlertValue(value: unknown, unit?: string | null): string | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null
  const num = String(Math.round(value * 10) / 10)
  if (!unit) return num
  if (unit === '%') return `${num}%`
  if (!moaviLocale().startsWith('en')) {
    const ko = moaviUnitKo(value, num, unit)
    if (ko) return ko
  }
  return `${num} ${unit}`
}
