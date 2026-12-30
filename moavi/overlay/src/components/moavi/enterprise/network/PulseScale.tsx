import { useTranslations } from 'next-intl'
import { PULSE_SCALE, pulseReading, type PulseMetric, type ReadingInput } from './pulseVolume'

const number = (n?: number | null) => n == null || !Number.isFinite(n) ? '—' : n.toLocaleString('en-US', { maximumFractionDigits: 4 })

export function PulseScale({ metric }: { metric: PulseMetric }) {
  const t = useTranslations('pulseScale')
  const bounds = PULSE_SCALE[metric]
  return <span data-testid='pulse-scale' style={{ display: 'inline-flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px 14px' }}>
    <b>{t('width')} · {t(metric)}</b>
    {PULSE_SCALE.steps.map(({ width }, i) => <span key={width} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
      <svg width={32} height={10} aria-hidden><path d='M4 5H28' stroke='currentColor' strokeWidth={width} strokeLinecap='round'/></svg>
      {t(i < bounds.length ? 'under' : 'above', { value: number(bounds[Math.min(i, bounds.length - 1)]) })}
    </span>)}
  </span>
}

export function usePulseDescription(metric: PulseMetric) {
  const t = useTranslations('pulseScale')
  return (l: ReadingInput) => {
    const { value, level } = pulseReading(l, metric)
    const packets = l.volume?.packets
    const reading = value == null ? t('missing') : number(value) + ' ' + t(metric)
    const counts = metric === 'hits' ? t('total', { hits: number(l.hits) }) : t('counts', {
      packets: number(packets && packets > 0 ? packets : null), bytes: number(l.volume?.bytes), hits: number(l.hits),
    })
    return [t('level', { n: level + 1 }), reading, counts].join(' · ')
  }
}
