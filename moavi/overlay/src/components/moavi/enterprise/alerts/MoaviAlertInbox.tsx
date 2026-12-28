'use client'

import { Fragment, useMemo, type MouseEvent, type ReactNode } from 'react'

import { useLocale } from 'next-intl'
import { Box, Button, IconButton, Skeleton, Tooltip, Typography } from '@mui/material'
import { alpha, useTheme } from '@mui/material/styles'

import { formatAlertValue } from '@/lib/alerts/formatAlertValue'

import { gaugeOf, groupByResource, type AlertStatus, type InboxAlert } from './alertsModel'
import { SEV_COLOR } from './MoaviAlertsSummary'

const TEXT = {
  ko: {
    kinds: { node: '노드', vm: 'VM', qemu: 'VM', lxc: '컨테이너', storage: '저장소', server: '서버', cluster: '클러스터', ceph: 'Ceph' } as Record<string, string>,
    count: (n: number) => `알림 ${n}`,
    since: (t: string) => `${t}부터`,
    repeat: (n: number) => `${n}번 반복`,
    ackBy: (by: string) => `${by} 확인함`,
    acked: '확인함',
    silencedUntil: (d: string) => `${d}까지 끔`,
    silencedForever: '계속 끔',
    resolved: '해결됨',
    limit: (v: string) => `기준 ${v}`,
    ack: '확인', resolve: '해결로', mute: '잠시 끄기', unmute: '다시 켜기', del: '삭제',
    empty: '이 조건에 맞는 알림이 없어요',
  },
  en: {
    kinds: { node: 'Node', vm: 'VM', qemu: 'VM', lxc: 'Container', storage: 'Storage', server: 'Server', cluster: 'Cluster', ceph: 'Ceph' } as Record<string, string>,
    count: (n: number) => `${n} alert${n === 1 ? '' : 's'}`,
    since: (t: string) => `since ${t}`,
    repeat: (n: number) => `${n}× repeated`,
    ackBy: (by: string) => `acknowledged by ${by}`,
    acked: 'acknowledged',
    silencedUntil: (d: string) => `muted until ${d}`,
    silencedForever: 'muted',
    resolved: 'resolved',
    limit: (v: string) => `limit ${v}`,
    ack: 'Acknowledge', resolve: 'Resolve', mute: 'Mute', unmute: 'Unmute', del: 'Delete',
    empty: 'No alerts match',
  },
}

const KIND_ICON: Record<string, string> = { node: 'ri-server-line', vm: 'ri-computer-line', qemu: 'ri-computer-line', lxc: 'ri-instance-line', storage: 'ri-hard-drive-2-line', server: 'ri-cpu-line', cluster: 'ri-stack-line', ceph: 'ri-database-2-line' }

export interface MoaviAlertInboxProps {
  alerts: InboxAlert[]
  loading?: boolean
  connName: (id: string) => string | undefined
  timeAgo: (iso: string) => string
  onAck: (id: string) => void
  onResolve: (id: string) => void
  onMute: (e: MouseEvent<HTMLElement>, fingerprint: string) => void
  onUnmute: (fingerprint: string) => void
  onDelete: (id: string) => void
  /** 사건 버튼 등 줄 끝에 더 붙일 것 */
  extra?: (a: InboxAlert) => ReactNode
  /** alerts.manage 가 없으면 확인·해결·끄기·삭제 버튼을 감춤 (서버도 거절) */
  canManage?: boolean
}

/** 받은 알림 — 자원별로 묶고, 줄마다 색 띠·게이지·꼭 필요한 버튼만 */
export default function MoaviAlertInbox({ alerts, loading, connName, timeAgo, onAck, onResolve, onMute, onUnmute, onDelete, extra, canManage = true }: MoaviAlertInboxProps) {
  const locale = useLocale()
  const L = TEXT[locale === 'en' ? 'en' : 'ko']
  const theme = useTheme()
  const dark = theme.palette.mode === 'dark'
  const groups = useMemo(() => groupByResource(alerts), [alerts])

  if (loading && !alerts.length) {
    return <Box sx={{ display: 'grid', gap: 1 }}>{[0, 1, 2].map(i => <Skeleton key={i} variant='rounded' height={64} />)}</Box>
  }
  if (!groups.length) {
    return (
      <Box sx={{ py: 6, textAlign: 'center', color: 'text.secondary' }}>
        <i className='ri-checkbox-circle-line' style={{ fontSize: 36, color: 'var(--mui-palette-success-main)' }} aria-hidden='true' />
        <Typography sx={{ fontSize: '0.85rem', mt: 1 }}>{L.empty}</Typography>
      </Box>
    )
  }

  const sub = (a: InboxAlert) => {
    const parts: string[] = []
    if (a.status === 'active') parts.push(L.since(timeAgo(a.first_seen_at || a.last_seen_at)))
    else parts.push(timeAgo(a.last_seen_at))
    if (a.occurrences > 1) parts.push(L.repeat(a.occurrences))
    if (a.status === 'acknowledged') parts.push(a.acknowledged_by ? L.ackBy(a.acknowledged_by) : L.acked)
    if (a.status === 'silenced') parts.push(a.silenced_until ? L.silencedUntil(new Date(a.silenced_until).toLocaleString(locale === 'en' ? 'en-US' : 'ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })) : L.silencedForever)
    if (a.status === 'resolved') parts.push(L.resolved)
    return parts.join(' · ')
  }

  const btn = { textTransform: 'none', fontSize: '0.76rem', py: 0.25, px: 1.25, minWidth: 0, whiteSpace: 'nowrap' } as const
  const actions = (a: InboxAlert) => {
    const st: AlertStatus = a.status
    return (
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
        {extra?.(a)}
        {canManage && st === 'active' && <Button size='small' variant='outlined' sx={btn} onClick={() => onAck(a.id)}>{L.ack}</Button>}
        {canManage && st === 'acknowledged' && <Button size='small' variant='outlined' color='success' sx={btn} onClick={() => onResolve(a.id)}>{L.resolve}</Button>}
        {canManage && (st === 'active' || st === 'acknowledged') && a._fingerprint && (
          <Button size='small' variant='text' sx={{ ...btn, color: 'text.secondary' }} onClick={e => onMute(e, a._fingerprint!)} endIcon={<i className='ri-arrow-down-s-line' />}>{L.mute}</Button>
        )}
        {canManage && st === 'silenced' && a._fingerprint && <Button size='small' variant='text' sx={btn} onClick={() => onUnmute(a._fingerprint!)}>{L.unmute}</Button>}
        {canManage && <Tooltip title={L.del}>
          <IconButton size='small' aria-label={L.del} onClick={() => onDelete(a.id)} sx={{ color: 'text.disabled', '&:hover': { color: 'error.main' } }}>
            <i className='ri-delete-bin-line' style={{ fontSize: 16 }} />
          </IconButton>
        </Tooltip>}
      </Box>
    )
  }

  return (
    <Box data-testid='alert-inbox' sx={{ border: 1, borderColor: 'divider', borderRadius: 3, overflow: 'hidden', bgcolor: 'background.paper' }}>
      {groups.map((g, gi) => {
        const conn = connName(g.connectionId)
        const kind = L.kinds[g.resourceType] ?? g.resourceType
        const named = g.name !== g.resource && g.resource ? `${kind} ${g.resource}` : kind
        return (
          <Fragment key={g.key}>
            <Box data-testid='alert-group' sx={{ display: 'flex', alignItems: 'center', gap: 1, px: 1.75, py: 0.9, bgcolor: dark ? alpha('#fff', 0.03) : alpha('#0A2A66', 0.03), borderTop: gi ? 1 : 0, borderColor: 'divider' }}>
              <i className={KIND_ICON[g.resourceType] ?? 'ri-alarm-warning-line'} style={{ fontSize: 16, opacity: 0.7 }} aria-hidden='true' />
              <Typography sx={{ fontWeight: 700, fontSize: '0.84rem' }}>{g.name}</Typography>
              <Typography sx={{ fontSize: '0.74rem', color: 'text.secondary' }}>{[named, conn, L.count(g.alerts.length)].filter(Boolean).join(' · ')}</Typography>
            </Box>
            {g.alerts.map(a => {
              const gauge = gaugeOf(a)
              const c = SEV_COLOR[a.severity] ?? SEV_COLOR.info
              const quiet = a.status !== 'active'
              return (
                <Box key={a.id} data-testid='alert-row' sx={{ display: 'grid', gridTemplateColumns: { xs: '4px minmax(0,1fr)', md: '4px minmax(0,1fr) 150px auto' }, columnGap: 1.5, rowGap: 0.75, alignItems: 'center', pr: 1.5, py: 1, borderTop: 1, borderColor: 'divider' }}>
                  <Box sx={{ alignSelf: 'stretch', bgcolor: c, opacity: quiet ? 0.45 : 1, gridRow: { xs: 'span 3', md: 'auto' } }} />
                  <Box sx={{ minWidth: 0 }}>
                    <Typography sx={{ fontSize: '0.82rem', fontWeight: 600, color: quiet ? 'text.secondary' : 'text.primary' }}>{a.message}</Typography>
                    <Typography sx={{ fontSize: '0.72rem', color: 'text.secondary' }}>{sub(a)}</Typography>
                  </Box>
                  <Box sx={{ minWidth: 0 }}>
                    {gauge ? (
                      <Tooltip title={`${formatAlertValue(a.current_value, a.unit)} / ${formatAlertValue(a.threshold, a.unit)}`} disableInteractive>
                        <Box data-testid='alert-gauge'>
                          <Box sx={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.7rem', color: 'text.secondary' }}>
                            <Box component='span' sx={{ fontWeight: 700, color: gauge.over ? c : 'text.secondary' }}>{formatAlertValue(a.current_value, a.unit)}</Box>
                            <span>{L.limit(formatAlertValue(a.threshold, a.unit))}</span>
                          </Box>
                          <Box sx={{ position: 'relative', height: 6, borderRadius: 3, bgcolor: 'action.hover', mt: 0.4 }}>
                            <Box sx={{ width: `${gauge.valuePct}%`, height: '100%', borderRadius: 3, bgcolor: c, opacity: quiet ? 0.5 : 1 }} />
                            <Box sx={{ position: 'absolute', left: `${gauge.thresholdPct}%`, top: -2, width: 1.5, height: 10, bgcolor: 'text.primary' }} />
                          </Box>
                        </Box>
                      </Tooltip>
                    ) : null}
                  </Box>
                  {actions(a)}
                </Box>
              )
            })}
          </Fragment>
        )
      })}
    </Box>
  )
}

/** 상태 알약 — 확인 안 함 / 확인함 / 해결됨 / 잠시 끔 / 전체 */
export function MoaviAlertStatusPills({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const ko = useLocale() !== 'en'
  const items: Array<[string, string]> = ko
    ? [['active', '확인 안 함'], ['acknowledged', '확인함'], ['resolved', '해결됨'], ['silenced', '잠시 끔'], ['all', '전체']]
    : [['active', 'Open'], ['acknowledged', 'Acknowledged'], ['resolved', 'Resolved'], ['silenced', 'Muted'], ['all', 'All']]
  return (
    <Box role='radiogroup' aria-label={ko ? '상태' : 'Status'} sx={{ display: 'flex', gap: 0.75, flexWrap: 'wrap' }}>
      {items.map(([v, label]) => {
        const on = value === v
        return (
          <Box key={v} component='button' type='button' role='radio' aria-checked={on} onClick={() => onChange(v)}
            sx={{ font: 'inherit', fontSize: '0.76rem', fontWeight: on ? 700 : 500, cursor: 'pointer', px: 1.25, py: 0.4, borderRadius: 5, border: 1,
              borderColor: on ? 'transparent' : 'divider', bgcolor: on ? 'action.selected' : 'transparent', color: on ? 'text.primary' : 'text.secondary',
              '&:hover': { bgcolor: 'action.hover' }, '&:focus-visible': { outline: '2px solid #1668E3', outlineOffset: 2 } }}>
            {label}
          </Box>
        )
      })}
    </Box>
  )
}
