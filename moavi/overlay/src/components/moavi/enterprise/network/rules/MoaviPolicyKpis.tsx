'use client'

// MOAVI 정책 > 허용 흐름 — 위쪽 숫자 칸 네 개 (상용 방화벽 정책 화면처럼)
//  영역에 든 VM / 전체 · 이 정책으로 막힌(또는 막힐) 통신 종류 · 적용 대기 · 마지막 적용
//  모두 이미 읽은 정책 · 게스트 · 관찰 목록에서 셈 (새 요청 없음 — 관찰 목록은 영역 한 장과 같은 열쇠)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/enterprise/network/rules/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useMemo, type ReactNode } from 'react'

import { useTranslations } from 'next-intl'

import { Box, ButtonBase, Typography, alpha, useTheme } from '@mui/material'

import { useMicrosegSuggestions } from '@/lib/microseg/useMicrosegLists'
import type { ListSuggestionsParams } from '@/lib/microseg/api'

import { blockedKindCount } from '../netBoard'
import { MOAVI_BLUE } from '../../MoaviEnterpriseModule'

/** 영역 한 장 · 지도 · 현황과 같은 읽기 */
const PENDING_OBSERVED: ListSuggestionsParams = { status: 'pending', limit: 200 }

export default function MoaviPolicyKpis({ connectionId, clusterIds, zones, inZones, guests, pendingCount, lastApplied, onOpenBlocked, onOpenPending, onOpenHistory, now = Date.now() }: {
  connectionId: string
  clusterIds?: readonly string[]
  zones: number
  /** 영역에 든 VM 수 · 전체 VM 수 (게스트를 다 읽기 전엔 null) */
  inZones: number | null
  guests: number | null
  pendingCount: number | null
  /** 마지막 적용 리비전 시각 */
  lastApplied: string | null
  onOpenBlocked: () => void
  onOpenPending: () => void
  onOpenHistory: () => void
  now?: number
}) {
  const t = useTranslations('networkPolicyCards')
  const theme = useTheme()
  const dark = theme.palette.mode === 'dark'
  const one = useTranslations('networkOne')
  const pending = useMicrosegSuggestions(connectionId, PENDING_OBSERVED)
  const blocked = useMemo(() => {
    if (pending.error || !pending.data) return null
    return blockedKindCount(pending.data.filter(s => s.status === 'pending' &&
      (!clusterIds || clusterIds.includes(s.connection_id || connectionId))))
  }, [pending.data, pending.error, connectionId, clusterIds])
  const appliedAt = Date.parse(lastApplied ?? '')
  const minutes = Math.max(0, Math.floor((now - appliedAt) / 60_000))
  const applied = !lastApplied ? t('never') : !Number.isFinite(minutes) ? '—'
    : minutes < 1 ? t('now') : minutes < 60 ? t('minutes', { n: minutes })
      : minutes < 1440 ? t('hours', { n: Math.floor(minutes / 60) }) : t('days', { n: Math.floor(minutes / 1440) })

  // 한 줄 요약 표: 칸막이로 나눈 네 칸 (업무 화면처럼 카드 · 둥근 아이콘 없이), 막힌 통신만 빨간 숫자
  const line = dark ? 'divider' : '#D0D5DD'
  const card = (key: string, _icon: string, c: string, label: string, value: ReactNode, sub: string, onClick: (() => void) | undefined, tinted = false) => (
    <ButtonBase key={key} data-testid={`policy-kpi-${key}`} onClick={onClick} disabled={!onClick} sx={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', justifyContent: 'flex-start', textAlign: 'left', px: 1.75, py: 1.1, minWidth: 0, borderLeft: 1, borderColor: line, '&:first-of-type': { borderLeft: 0 }, '&:hover': { bgcolor: onClick ? alpha(c, 0.05) : undefined } }}>
      <Typography sx={{ fontSize: 13, fontWeight: 600, color: 'text.secondary' }}>{label}</Typography>
      <Typography component='div' sx={{ fontSize: 20, fontWeight: 700, fontVariantNumeric: 'tabular-nums', lineHeight: 1.35, color: tinted ? (dark ? '#ff9ca6' : '#ae2334') : 'text.primary' }}>{value}</Typography>
      <Typography sx={{ fontSize: 12, color: 'text.secondary', overflowWrap: 'anywhere' }}>{sub}</Typography>
    </ButtonBase>
  )
  const n = (v: number | null) => (v == null ? '…' : t('number', { n: v }))

  return (
    <Box data-testid='policy-kpis' sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr 1fr', lg: 'repeat(4, minmax(0, 1fr))' }, mb: 1.5, border: 1, borderColor: line, borderRadius: 1, bgcolor: 'background.paper', overflow: 'hidden' }}>
      {card('members', 'ri-shield-check-fill', MOAVI_BLUE, t('members'), <>{n(inZones)} <Box component='span' sx={{ color: 'text.secondary', fontWeight: 400, fontSize: 12 }}>/ {n(guests)}</Box></>, t('membersSub', { n: zones }), undefined)}
      {card('blocked', 'ri-alarm-warning-fill', theme.palette.error.main, t('blocked'), blocked == null ? (pending.error ? '—' : '…') : t('kinds', { n: blocked }), pending.error ? t('error') : pending.data?.length >= PENDING_OBSERVED.limit ? one('atLimit') : t('blockedSub'), onOpenBlocked, (blocked ?? 0) > 0)}
      {card('pending', 'ri-checkbox-circle-fill', (pendingCount ?? 0) > 0 ? theme.palette.warning.main : theme.palette.success.main, t('pending'), n(pendingCount), pendingCount == null ? '—' : t(pendingCount > 0 ? 'pendingSub' : 'noChanges'), onOpenPending)}
      {card('last', 'ri-calendar-check-fill', '#7C5CFC', t('last'), applied, t('lastSub'), onOpenHistory)}
    </Box>
  )
}
