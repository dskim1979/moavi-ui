'use client'

import { useState } from 'react'
import { useFormatter, useTranslations } from 'next-intl'
import { Alert, Box, Button, ButtonBase, Chip, IconButton, MenuItem, Select } from '@mui/material'
import type { MicrosegSuggestion } from '@/lib/microseg/types'
import { useResolveSuggestions } from '@/app/(dashboard)/automation/network/components/microseg/observationParts'
import {
  FlowActions,
  FlowExceptionDialog,
  useFlowExceptions,
} from '@/app/(dashboard)/automation/network/components/microseg/ObservationActions'
import type { MicrosegSubTabProps } from '@/app/(dashboard)/automation/network/components/microseg/microsegTabTypes'
import { netBorder, netHead, netRow } from './NetPanels'
import { flowService } from './netBlast'

export type DecisionProps = MicrosegSubTabProps & {
  limit: number
  seenCount: number
  rows: MicrosegSuggestion[]
  reload: () => Promise<unknown>
  selected: string
  choose: (id: string) => void
  loading: boolean
  failed: boolean
}

export default function DecisionList(props: DecisionProps) {
  const { rows, reload, connectionId, policy, reloadPolicy, selected, choose, goToSubTab, loading, failed } = props
  const t = useTranslations('networkAdmin')
  const n = useTranslations('networkLayout')
  const format = useFormatter()
  const [sort, setSort] = useState('latest')
  const [exceptionId, setExceptionId] = useState('')
  const { busy, resolve, failure, clearFailure } = useResolveSuggestions(connectionId, policy.version, reloadPolicy, reload)
  const exceptionOf = useFlowExceptions(connectionId, policy, props.clusterName)
  const names = new Map(policy.zones.map((z) => [z.id, z.name]))
  const item = rows.find((s) => s.id === selected)
  const exception = item && exceptionOf(item)
  const from = (s: MicrosegSuggestion) => names.get(s.src_zone_id) || s.src_ip || t('unassigned')
  const to = (s: MicrosegSuggestion) => names.get(s.dst_zone_id) || s.dst_ip || t('unassigned')
  const stamp = (s: MicrosegSuggestion) =>
    Number.isFinite(Date.parse(s.last_seen)) ? format.dateTime(Date.parse(s.last_seen), { dateStyle: 'short', timeStyle: 'short' }) : '—'
  const sorted = [...rows].sort((a, b) => (sort === 'latest' ? Date.parse(b.last_seen) - Date.parse(a.last_seen) : b.hits - a.hits))
  return (
    <>
      <Box sx={netHead}>
        <i className='ri-inbox-line' />
        {t('decide')} <Chip size='small' color='primary' variant='outlined' label={failed || loading ? '—' : rows.length} />
        {item ? (
          <IconButton size='small' sx={{ ml: 'auto' }} onClick={() => choose('')} aria-label={n('close')}>
            <i className='ri-close-line' />
          </IconButton>
        ) : (
          <Select
            size='small'
            value={sort}
            inputProps={{ 'aria-label': t('decide') }}
            onChange={(e) => setSort(e.target.value)}
            sx={{ ml: 'auto', fontSize: 12 }}
          >
            <MenuItem value='latest'>{t('latest')}</MenuItem>
            <MenuItem value='frequent'>{t('frequent')}</MenuItem>
          </Select>
        )}
      </Box>
      {failure && (
        <Alert severity='error' onClose={clearFailure}>
          {failure}
        </Alert>
      )}
      <Box sx={{ flex: 1, overflowY: 'auto', minHeight: 0 }}>
        {failed ? (
          <Alert severity='warning'>{n('unavailable')}</Alert>
        ) : loading ? (
          <Box sx={{ p: 2 }}>…</Box>
        ) : item ? (
          <Box sx={{ p: 2.5, display: 'grid', gap: 2, fontSize: 14 }}>
            <strong>
              {from(item)} → {to(item)}
            </strong>
            <Box>
              {item.src_ip} → {item.dst_ip}
            </Box>
            <strong>
              {flowService(item).toUpperCase()} · {t(item.kind === 'blocked' ? 'blocked' : 'would')}
            </strong>
            {stamp(item)} · ×{format.number(item.hits)}
            {item.pairs?.map((pair, i) => (
              <Box key={i}>
                {pair.src_ip} → {pair.dst_ip} · ×{format.number(pair.hits)}
              </Box>
            ))}
            <Box sx={{ '& > div': { flexWrap: 'wrap', gap: 1 } }}>
              <FlowActions
                variant='buttons'
                suggestion={item}
                source={from(item)}
                destination={to(item)}
                busy={busy}
                onResolve={async (action, prefix) => {
                  if ((await resolve([item.id], action, prefix))?.resolved) choose('')
                }}
                exception={exception ? { source: item.src_ip, destination: item.dst_ip, open: () => setExceptionId(item.id) } : undefined}
              />
            </Box>
            {exception && exceptionId === item.id && (
              <FlowExceptionDialog
                {...props}
                exception={exception}
                onClose={() => setExceptionId('')}
                onSaved={() => {
                  setExceptionId('')
                  choose('')
                }}
              />
            )}
          </Box>
        ) : sorted.length ? (
          sorted.map((s) => (
            <ButtonBase
              key={s.id}
              onClick={() => choose(s.id)}
              sx={{
                ...netRow,
                width: '100%',
                flexWrap: 'nowrap',
                textAlign: 'left',
                minHeight: 71,
                px: 1.75,
                py: 1,
                borderBottom: netBorder,
                '&:hover': { bgcolor: 'action.hover' },
              }}
            >
              <Chip
                size='small'
                color={s.kind === 'blocked' ? 'error' : 'warning'}
                variant='outlined'
                sx={{ fontSize: 11 }}
                label={t(s.kind === 'blocked' ? 'blocked' : 'would')}
              />
              <Box sx={{ flex: 1, minWidth: 0, fontSize: 14 }}>
                <strong>
                  {from(s)} → {to(s)}
                </strong>
                <Box color='text.secondary' fontSize={12} mt={0.75}>
                  {flowService(s).toUpperCase()}
                </Box>
              </Box>
              <Box sx={{ textAlign: 'right', fontSize: 14 }}>
                <strong>×{format.number(s.hits)}</strong>
                <Box sx={{ fontSize: 11, color: 'text.secondary', mt: 0.75 }}>{stamp(s)}</Box>
              </Box>
              ›
            </ButtonBase>
          ))
        ) : (
          <Box sx={{ p: 2 }}>{t('empty')}</Box>
        )}
      </Box>
      <Box sx={{ ...netRow, p: 1.75, borderTop: netBorder, bgcolor: 'action.hover', fontSize: 12 }}>
        {props.seenCount >= props.limit ? t('pendingLimit', { count: props.limit }) : t('setupHint')}
        <Button size='small' onClick={() => goToSubTab('observation')}>
          {n('blocked')} ›
        </Button>
      </Box>
    </>
  )
}
