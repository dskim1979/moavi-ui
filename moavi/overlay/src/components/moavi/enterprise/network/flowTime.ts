import { useFormatter } from 'next-intl'

export function useFlowTime() {
  const format = useFormatter()
  const clock = (date: Date | number, seconds = true) => format.dateTime(date, {
    hourCycle: 'h23', hour: '2-digit', minute: '2-digit', second: seconds ? '2-digit' : undefined,
  })
  const date = (value: Date) => format.dateTime(value, { dateStyle: 'full' })
  const dateTime = (value: string) => {
    const time = Date.parse(value)
    if (!Number.isFinite(time)) return '—'
    return format.dateTime(time, { hourCycle: 'h23', dateStyle: 'medium', timeStyle: 'medium' })
  }
  return { clock, date, dateTime }
}
