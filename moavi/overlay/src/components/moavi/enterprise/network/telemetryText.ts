// 경과한 단위까지만 보여 준다. 예를 들어 20,449초는 5시간 40분이다.
export function elapsedTime(seconds: number | null | undefined, locale: string) {
  if (seconds == null || !Number.isFinite(seconds) || seconds < 0) return null
  const unit = (value: number, unit: string) =>
    new Intl.NumberFormat(locale, { style: 'unit', unit, unitDisplay: 'short' }).format(value)
  const s = Math.floor(seconds)
  if (s < 60) return unit(s, 'second')
  const minutes = Math.floor(s / 60)
  if (minutes < 60) return unit(minutes, 'minute')
  const hours = Math.floor(minutes / 60)
  const days = Math.floor(hours / 24)
  const main = days ? unit(days, 'day') : unit(hours, 'hour')
  const rest = days ? hours % 24 : minutes % 60
  return rest ? main + ' ' + unit(rest, days ? 'hour' : 'minute') : main
}

export function telemetryDetail(detail: string | undefined, locale: string, silent: (duration: string) => string) {
  return detail?.replace(/nothing received for (\d+)s/i, (original, seconds) => {
    const duration = elapsedTime(Number(seconds), locale)
    return duration ? silent(duration) : original
  })
}
