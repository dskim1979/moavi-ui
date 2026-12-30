// 표시 단위(회 또는 KiB, MiB 등)에서 1·2·5 간격을 고른다. 기록의 실제 값은 바꾸지 않는다.
export function axisScale(peak: number, unit = 1) {
  const value = Math.max(1, peak) / unit
  const raw = value / 4
  const power = 10 ** Math.floor(Math.log10(raw))
  const step = Math.max(1, (raw <= power ? 1 : raw <= 2 * power ? 2 : raw <= 5 * power ? 5 : 10) * power) * unit
  const max = Math.ceil(Math.max(1, peak) / step) * step
  const ticks = Array.from({ length: Math.round(max / step) - 1 }, (_, i) => (i + 1) * step)
  return { max, ticks }
}

// sFlow 막대와 상세 그래프에서도 바이트 단위에 맞춰 같은 간격을 쓴다.
export function byteAxis(peak: number) {
  const value = Math.max(1, peak)
  const { max, ticks } = axisScale(value, 1024 ** Math.floor(Math.log2(value) / 10))
  return { domain: [0, max], ticks: [0, ...ticks, max] }
}

// 서버에서 보이는 날짜와 시각을 기준으로 자정과 날짜 경계를 구분한다.
// 각 표본을 별도로 변환하므로 일광 절약 시간 전환일도 같은 시각끼리 비교한다.
export function serverClock(timeZone?: string) {
  const fmt = new Intl.DateTimeFormat('en-GB', {
    timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  })
  return (at: number) => {
    const { year, month, day, hour, minute, second } = Object.fromEntries(fmt.formatToParts(at).map(p => [p.type, p.value]))
    return {
      date: Date.UTC(+year, +month - 1, +day),
      seconds: +hour * 3600 + +minute * 60 + +second,
      shortDate: `${month}-${day}`, time: `${hour}:${minute}:${second}`,
    }
  }
}

export function eventStamp(iso: string, clock: ReturnType<typeof serverClock>, today: number) {
  const at = Date.parse(iso)
  if (!Number.isFinite(at)) return '—'
  const { date, shortDate, time } = clock(at)
  return date === today ? time : `${shortDate} ${time.slice(0, 5)}`
}
