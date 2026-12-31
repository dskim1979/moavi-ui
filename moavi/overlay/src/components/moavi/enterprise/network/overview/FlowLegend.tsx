import { useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'

export function useLegend<K extends string>() {
  const [hidden, setHidden] = useState<ReadonlySet<K>>(new Set())
  const toggle = (key: K) =>
    setHidden((old) => {
      const next = new Set(old)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  return { hidden, toggle, reset: () => setHidden(new Set()) }
}

export type Legend<K extends string> = ReturnType<typeof useLegend<K>>

export function HiddenFlows({ all, reset }: { all: boolean; reset: () => void }) {
  const t = useTranslations('networkOne')
  return (
    <div className='empty hidden-flows' role='status'>
      {t(all ? 'allHidden' : 'noVisible')} ·
      <button type='button' className='link' onClick={reset}>
        {t('showAll')}
      </button>
    </div>
  )
}

export function FlowLegend<K extends string>({
  legend,
  items,
  count,
  empty,
  clear,
  prefix,
}: {
  legend: Legend<K>
  items: [K, ReactNode, string][]
  count: ReactNode
  empty: boolean
  clear: () => void
  prefix?: string
}) {
  const t = useTranslations('networkOne')
  return (
    <div className='legend flow-legend' role='group' aria-label={t('legend')}>
      {prefix && <span>{prefix}</span>}
      {items.map(([key, symbol, label]) => (
        <button
          type='button'
          key={key}
          className='legend-toggle'
          aria-pressed={!legend.hidden.has(key)}
          onClick={() => legend.toggle(key)}
        >
          {symbol}
          {label}
        </button>
      ))}
      <small aria-live='polite'>{count}</small>
      {!!legend.hidden.size && !empty && (
        <button type='button' className='link' onClick={legend.reset}>
          {t('showAll')}
        </button>
      )}
      <button
        type='button'
        className='link end'
        onClick={() => {
          legend.reset()
          clear()
        }}
      >
        {t('allPaths')}
      </button>
    </div>
  )
}
