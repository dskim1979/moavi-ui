'use client'

import { useMemo, useState, type ComponentProps } from 'react'

import { useTranslations } from 'next-intl'
import { Box, Chip, Collapse, Typography } from '@mui/material'

import { deviceLabel } from '@/components/gpu/GpuInventoryPanel'
import { attentionByKind, attentionItems, type GpuAttention } from '@/lib/gpu/fleet'

import LoadDashboard from './LoadDashboard'

const ATTENTION_ICON: Record<GpuAttention['kind'], { icon: string; color: 'error' | 'warning' | 'default' }> = {
  connectionError: { icon: 'ri-error-warning-line', color: 'error' },
  nodeError: { icon: 'ri-error-warning-line', color: 'error' },
  notIsolated: { icon: 'ri-shield-cross-line', color: 'default' }
}

function AttentionRow({ item }: { item: GpuAttention }) {
  const t = useTranslations('gpu.page.attn')
  const { icon } = ATTENTION_ICON[item.kind]

  let text: string
  switch (item.kind) {
    case 'connectionError':
      text = t('connectionError', { cluster: item.connectionName, error: item.error })
      break
    case 'nodeError':
      text = t('nodeError', { cluster: item.connectionName, node: item.node, error: item.error })
      break
    case 'notIsolated':
      text = t('notIsolated', {
        device: item.device.deviceName || deviceLabel(item.device),
        node: item.device.node,
        cluster: item.device.connectionName
      })
      break
  }

  return (
    <Box
      data-testid='gpu-attention-row'
      data-kind={item.kind}
      sx={{
        display: 'flex',
        alignItems: 'center',
        gap: 1,
        px: 2,
        py: 0.75,
        borderBottom: 1,
        borderColor: 'divider',
        '&:last-child': { borderBottom: 0 }
      }}
    >
      <i className={icon} style={{ fontSize: 16, flexShrink: 0 }} />
      <Typography
        variant='body2'
        sx={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
        title={text}
      >
        {text}
      </Typography>
    </Box>
  )
}

type AttentionGroup = ReturnType<typeof attentionByKind>[number]

/** One chip per kind of thing to look at; a click unfolds its list under the bar (AttentionList). */
function AttentionChips({
  groups,
  open,
  onToggle
}: {
  groups: AttentionGroup[]
  open: GpuAttention['kind'] | null
  onToggle: (kind: GpuAttention['kind']) => void
}) {
  const t = useTranslations('gpu.page')
  // Nothing to flag: no chip at all.
  if (!groups.length) return null
  return (
    <>
      {groups.map(g => (
        <Chip
          key={g.kind}
          data-testid='gpu-attention-chip'
          data-kind={g.kind}
          size='small'
          variant={open === g.kind ? 'filled' : 'outlined'}
          color={ATTENTION_ICON[g.kind].color}
          icon={<i className={ATTENTION_ICON[g.kind].icon} />}
          label={t(`attnChip.${g.kind}`, { count: g.items.length })}
          onClick={() => onToggle(g.kind)}
          aria-expanded={open === g.kind}
        />
      ))}
    </>
  )
}

export default function OverviewTab({ report, ...props }: ComponentProps<typeof LoadDashboard>) {
  const attention = useMemo(() => attentionByKind(attentionItems(report)), [report])
  const [openKind, setOpenKind] = useState<GpuAttention['kind'] | null>(null)
  const openGroup = attention.find(g => g.kind === openKind)
  const chips = <AttentionChips groups={attention} open={openKind} onToggle={k => setOpenKind(o => (o === k ? null : k))} />
  const details = (
    <Collapse in={!!openGroup} unmountOnExit>
      {openGroup?.items.map(item => <AttentionRow key={item.key} item={item} />)}
    </Collapse>
  )
  return (
    <Box data-testid='gpu-overview'>
      {report.devices.some(d => d.kind === 'gpu') ? (
        <LoadDashboard report={report} {...props} attention={chips} details={details} />
      ) : <>
        {chips}{details}
        <NoGpu consoles={report.devices.filter(d => d.kind === 'console').length} />
      </>}
    </Box>
  )
}

/** The empty state of the GPU page: none found, and what was looked at. */
function NoGpu({ consoles }: { consoles: number }) {
  const t = useTranslations('gpu.page')
  return (
    <Box
      data-testid='gpu-none'
      sx={{
        border: 1,
        borderColor: 'divider',
        borderRadius: 2,
        py: 5,
        px: 3,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: 1,
        textAlign: 'center'
      }}
    >
      <i className='ri-cpu-line' style={{ fontSize: 36, opacity: 0.5 }} aria-hidden />
      <Typography variant='subtitle1' sx={{ fontWeight: 700 }}>
        {t('noneTitle')}
      </Typography>
      <Typography variant='body2' color='text.secondary' sx={{ maxWidth: 640 }}>
        {t('noneText', { consoles })}
      </Typography>
    </Box>
  )
}
