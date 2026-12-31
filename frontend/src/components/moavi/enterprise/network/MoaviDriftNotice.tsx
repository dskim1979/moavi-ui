'use client'

import { Box, Button, useTheme } from '@mui/material'
import { useTranslations } from 'next-intl'

import { policyScope } from '@/app/(dashboard)/automation/network/components/dashboardAggregate'
import { useIgnoredClusterDrifts } from '@/app/(dashboard)/automation/network/components/microseg/driftIgnore'
import { driftKey } from '@/app/(dashboard)/automation/network/components/microseg/driftLabels'
import { useMergedClusters } from '@/lib/microseg/useMerged'
import { useMicrosegGroup } from '@/lib/microseg/useMicrosegGroup'
import { useClusterDrifts } from '@/lib/microseg/useMicrosegLists'

type Props = {
  connectionId: string
  connections: readonly { id: string }[]
  onOpenDrifts: () => void
}

/** 현황과 확장 지도에서 같은 정책을 공유하는 클러스터의 미해결 불일치를 표시한다. */
export function useDriftCount(connectionId: string, connections: Props['connections']) {
  const group = useMicrosegGroup(connections.length > 1 ? connectionId : '')
  const { readIds } = policyScope(group.clusters, connectionId, connections)
  const { byCluster, errors } = useMergedClusters(readIds, useClusterDrifts)
  const { isIgnored } = useIgnoredClusterDrifts(readIds)

  // 갱신 실패 시 캐시에 남은 이전 건수는 합산하지 않는다.
  let count = 0
  for (const id of readIds) {
    const list = byCluster[id]
    if (id in errors || !list?.computed) continue
    for (const drift of list.drifts) {
      if (!isIgnored(id, driftKey(drift))) count++
    }
  }
  const failed = !!group.error || Object.keys(errors).length > 0
  const known = !failed && !group.loading && readIds.every(id => byCluster[id]?.computed)
  return { count, failed, known }
}

export function DriftTabLabel({ connectionId, connections }: Omit<Props, 'onOpenDrifts'>) {
  const t = useTranslations('networkOne')
  const label = useTranslations('networkView')('drifts')
  const { count, known, failed } = useDriftCount(connectionId, connections)
  return (
    <Box component='span' data-testid='drift-tab' sx={{ display: 'inline-flex', alignItems: 'center', gap: 1 }}>
      {label}
      {(failed || (known && count > 0)) && (
        <Box component='span' sx={{ px: 1.5, borderRadius: 5, fontSize: 13, fontWeight: 700,
          bgcolor: 'action.selected', color: 'text.primary', fontVariantNumeric: 'tabular-nums' }}>
          {failed ? t('checkFailed') : count}
        </Box>
      )}
    </Box>
  )
}

export default function MoaviDriftNotice({ connectionId, connections, onOpenDrifts }: Props) {
  const t = useTranslations('networkDrift')
  const dark = useTheme().palette.mode === 'dark'
  const { count, failed } = useDriftCount(connectionId, connections)
  if (!count && !failed) return null

  return (
    <Box role='status' data-testid='drift-notice' sx={{
      mx: 3, mt: 1, mb: -2, px: 2, py: '3px', minHeight: 36, flexShrink: 0,
      display: 'flex', alignItems: 'center', gap: 1.5, fontSize: 13, lineHeight: 1.5,
      border: '1px solid', borderRadius: 1.5, borderColor: dark ? '#99632c' : '#efb576',
      bgcolor: dark ? '#392b21' : '#fff5e8', color: dark ? '#ffd39c' : '#853900',
    }}>
      <i className='ri-file-list-3-line' aria-hidden='true' style={{ fontSize: 18, flexShrink: 0 }} />
      <Box sx={{ flex: 1, overflowWrap: 'anywhere' }}>
        {count > 0 ? <>
          <strong>{t('driftCount', { count })}</strong> — {t('driftReason')}
          {failed && <strong> · {t('driftPartial')}</strong>}
        </> : <strong>{t('driftUnavailable')}</strong>}
      </Box>
      <Button size='small' color='inherit' onClick={onOpenDrifts} sx={{
        flexShrink: 0, minWidth: 48, minHeight: 28, py: 0, border: '1px solid currentColor',
        textTransform: 'none', fontWeight: 700, '&:focus-visible': { outline: '2px solid', outlineOffset: 1 },
      }}>
        {t('driftReview')}
      </Button>
    </Box>
  )
}
