/**
 * Korea Standard Time helpers for what the server computes: the frontend
 * container runs in UTC while every screen reads in KST (UTC+9, no daylight
 * saving), so a day bucket or a printed time made with the server's own clock
 * is nine hours off. KST has had no DST since 1988, hence a fixed offset.
 */
export const KST_TZ = 'Asia/Seoul'

const KST_OFFSET_MS = 9 * 60 * 60 * 1000
const DAY_MS = 24 * 60 * 60 * 1000

function ms(value: Date | number | string): number {
  return value instanceof Date ? value.getTime() : typeof value === 'number' ? value : new Date(value).getTime()
}

/** `YYYY-MM-DD` of the KST calendar day `value` falls on. */
export function kstDayKey(value: Date | number | string): string {
  return new Date(ms(value) + KST_OFFSET_MS).toISOString().slice(0, 10)
}

/** Epoch ms of 00:00 KST of the day `value` falls on. */
export function kstStartOfDay(value: Date | number | string): number {
  return Math.floor((ms(value) + KST_OFFSET_MS) / DAY_MS) * DAY_MS - KST_OFFSET_MS
}

/** `YYYY-MM-DD HH:MM KST` (`withSeconds` adds `:SS`). Empty for an invalid date. */
export function kstDateTime(value: Date | number | string, withSeconds = false): string {
  const t = ms(value)

  if (!Number.isFinite(t)) return ''
  const iso = new Date(t + KST_OFFSET_MS).toISOString()

  return `${iso.slice(0, 10)} ${iso.slice(11, withSeconds ? 19 : 16)} KST`
}
