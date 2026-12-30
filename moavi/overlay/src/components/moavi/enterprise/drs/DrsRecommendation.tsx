'use client'

import { useTheme } from '@mui/material'
import { useTranslations } from 'next-intl'

import { GuestGlyph, NodeGlyph } from '@/components/ui/glyphs'
import { drsRecImpact, type DrsClusterIn, type DrsRecIn } from './drsModel'

export default function DrsRecommendation({ rec, cluster, clusterName, statuses, priority, status, score, reason, created }: {
  rec: DrsRecIn & { guest_type?: string; confirmation_count?: number }
  cluster?: DrsClusterIn
  clusterName: string
  statuses: { guest?: string; source?: string; target?: string }
  priority: string
  status: string
  score: string
  reason: string
  created: string
}) {
  const theme = useTheme()
  const t = useTranslations()
  const nodes = (cluster?.nodes || []).filter(node => Number.isFinite(node.memory_usage)).sort((a, b) => b.memory_usage - a.memory_usage)
  const avg = nodes.reduce((sum, node) => sum + node.memory_usage, 0) / nodes.length
  const impact = cluster && drsRecImpact(cluster, rec)
  const ct = rec.guest_type === 'lxc'
  const dotBorder = theme.palette.background.paper
  return <>
    <div className="da-inline">
      <GuestGlyph type={rec.guest_type} status={statuses.guest} dotBorder={dotBorder} />
      <b>{rec.vm_name || 'VM ' + rec.vmid}</b>
      <small>{t(ct ? 'drsPage.container' : 'drsPage.vm')} · {t(ct ? 'drsPage.ctidLabel' : 'drsPage.vmidLabel')} {rec.vmid}</small>
      <span className="da-chip amber">{priority}</span><span className="da-chip">{status}</span>
      <small style={{ marginLeft: 'auto' }}>{clusterName}</small>
    </div>
    <small>{t('drsOverview.reason')} · {reason}</small>
    <div className="da-inline">
      <b>{t('drsOverview.score')}</b>
      <span>{score}</span>
      {rec.confirmation_count > 1 && <span>{t('drsPage.confirmationTooltip', { count: rec.confirmation_count })}</span>}
      <small>{t('drsPage.createdOn')} {created}</small>
    </div>
    <div className="da-ends">
      {(['from', 'to'] as const).map(key => {
        const source = key === 'from'
        const im = impact?.[key]
        return <div className="da-inline da-box" key={key}>
          <NodeGlyph status={source ? statuses.source : statuses.target} dark={theme.palette.mode === 'dark'} dotBorder={dotBorder} />
          <b>{source ? rec.source_node : rec.target_node}</b>
          <span className={'da-chip ' + (source ? 'blue' : 'teal')}>{t('drsOverview.' + key)}</span>
          {im && <span style={{ marginLeft: 'auto' }}>{t('drsOverview.memory')}　{Math.round(im.before)}% → <b>{Math.round(im.after)}%</b></span>}
        </div>
      })}
    </div>
    {nodes.length >= 2 && <div className="da-box">
      <div className="da-inline"><b>{t('drsOverview.nodeMemory')}</b>
        <small style={{ marginLeft: 'auto' }}>{t('drsOverview.avgLine', { value: avg.toFixed(1) })}</small>
      </div>
      <div className="da-memory">
        {nodes.map(node => <div key={node.node}>
          <div className={'da-column ' + (node.node === rec.source_node ? 'blue' : node.node === rec.target_node ? 'teal' : 'low')}>
            <i style={{ bottom: avg + '%' }} />
            <span>{Number(node.memory_usage.toFixed(1))}%</span>
            <b style={{ height: Math.min(100, node.memory_usage) + '%' }} />
          </div>
          {node.node}
        </div>)}
      </div>
    </div>}
  </>
}
