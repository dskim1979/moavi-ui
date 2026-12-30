import { formatDateTime } from '@/lib/i18n/date'
import { KST_TZ } from '@/lib/i18n/kst'

export function flowTime(value: string, locale: string) {
  const time = Date.parse(value)
  if (!Number.isFinite(time)) return '—'
  return formatDateTime(time, locale, {
    timeZone: KST_TZ, hourCycle: 'h23', dateStyle: 'medium', timeStyle: 'medium',
  })
}
