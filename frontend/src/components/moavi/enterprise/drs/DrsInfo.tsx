'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'

import { computeDrsHealthScore } from '@/lib/utils/drs-health'
import { DrsDialog } from './DrsLayout'
import { drsSpread, type DrsClusterIn, type HostBar, type HostTile } from './drsModel'

export function DrsMaintenance({ tiles }: { tiles: HostTile[] }) {
  const detail = useTranslations('drsDetail')
  const [open, setOpen] = useState(false)
  const t = useTranslations('drsOverview')
  return <>
    <button className="da-link" onClick={() => setOpen(true)}><i className="ri-tools-line" />{t('maintenanceLink')}</button>
    <DrsDialog title={t('drain')} icon="ri-tools-line" open={open} onClose={() => setOpen(false)}>
      <div className="da-pad da-stack">
        {tiles.filter(tile => tile.maintenance).map(tile =>
          <strong key={tile.node}>{detail('remaining', {
            node: tile.node, n: tile.vmCount, moves: tile.blocks.filter(b => b.kind === 'vm' && b.moving).length,
          })}</strong>)}
        <div className="da-note">{t('maintenance')}</div>
        <span>{t('drainMode')}</span><span>{t('drainSteps')}</span>
      </div>
    </DrsDialog>
  </>
}

export function DrsScoreInfo({ cluster, close, trend }: {
  cluster: DrsClusterIn; close: () => void; trend: () => void
}) {
  const t = useTranslations('drsOverview')
  const trendText = useTranslations('drsTrend')
  const s = computeDrsHealthScore(cluster.summary, cluster.nodes)
  const factors = [
    [t('memSpread'), s.memSpread.toFixed(1) + t('pp'), s.memSpreadPenalty],
    [t('cpuSpread'), s.cpuSpread.toFixed(1) + t('pp'), s.cpuSpreadPenalty],
    [t('memAvg'), s.avgMem.toFixed(1) + '%', s.memPenalty],
    [t('cpuAvg'), s.avgCpu.toFixed(1) + '%', s.cpuPenalty],
    [t('imbalance'), s.imbalance.toFixed(1) + '%', s.imbalancePenalty],
  ]
  return <DrsDialog open title={t('scoreTitle')} icon="ri-scales-3-line" onClose={close}>
    {cluster.summary && <div className="da-pad da-stack">
      <div className="da-inline"><strong>{s.score} / 100</strong>{t('scoreHint')}</div>
      <table className="da-table">
        <thead><tr><th>{t('factor')}</th><th>{t('value')}</th><th>{t('penalty')}</th></tr></thead>
        <tbody>{factors.map(([label, value, penalty]) =>
          <tr key={label}><td>{label}</td><td>{value}</td><td>{penalty}</td></tr>)}</tbody>
      </table>
      <small>{trendText('thresholds')}</small>
    </div>}
    <div className="da-footer">
      <button className="da-btn primary" onClick={() => { close(); trend() }}>{t('seeTrend')}</button>
    </div>
  </DrsDialog>
}

export function estimatedSpread(bars: HostBar[]) {
  const values = bars.filter(b => b.online).map(b => b.after)
  return values.length < 2 ? null : Math.round(Math.max(...values) - Math.min(...values))
}

export function DrsSpreadInfo({ cluster, bars, known, limit, close }: {
  cluster: DrsClusterIn; bars: Record<'cpu' | 'memory', HostBar[]>; known: boolean; limit?: number; close: () => void
}) {
  const t = useTranslations('drsOverview')
  const common = useTranslations()
  return <DrsDialog open title={t('spread')} icon="ri-bar-chart-2-line" onClose={close}>
    <div className="da-pad da-stack">
      {t('metricHint')}
      <table className="da-table">
        <thead><tr><th>{t('resource')}</th><th>{common('drsPage.currently')}</th><th>{t('after')}</th></tr></thead>
        <tbody>{(['memory', 'cpu'] as const).map(metric => {
          const next = estimatedSpread(bars[metric])
          return <tr key={metric}><td>{t(metric)}</td>
            <td>{next == null ? '—' : Math.round(drsSpread(cluster.nodes || [], metric)) + t('pp')}</td>
            <td>{known && next != null ? next + t('pp') : '—'}</td>
          </tr>
        })}</tbody>
      </table>
      <div className="da-note">{limit ? t('targetHint', { n: limit }) : t('noBand')}</div>
      <small>{t('toneHint')}</small>
    </div>
  </DrsDialog>
}
