'use client'

// MOAVI 정책 > 허용 흐름 — 위쪽 숫자 칸 네 개 (상용 방화벽 정책 화면처럼)
//  영역에 든 VM / 전체 · 이 정책으로 막힌(또는 막힐) 통신 종류 · 적용 대기 · 마지막 적용
//  모두 이미 읽은 정책 · 게스트 · 관찰 목록에서 셈 (새 요청 없음 — 관찰 목록은 영역 한 장과 같은 열쇠)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/enterprise/network/rules/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useMemo, type ReactNode } from 'react'

import { useLocale } from 'next-intl'

import { Box, ButtonBase, Typography, alpha, useTheme } from '@mui/material'

import { useMicrosegSuggestions } from '@/lib/microseg/useMicrosegLists'
import type { ListSuggestionsParams } from '@/lib/microseg/api'

import { MOAVI_BLUE } from '../../MoaviEnterpriseModule'

/** 영역 한 장 · 지도 · 현황과 같은 읽기 */
const PENDING_OBSERVED: ListSuggestionsParams = { status: 'pending', limit: 200 }

const TEXT = {
  ko: {
    failed: '통신 기록을 불러오지 못했습니다.', waiting: '변경 내역 확인 중…',
    members: '영역에 든 VM', membersSub: (z: number) => `영역 ${z}개 · 들어간 VM / 전체 VM`,
    blocked: '막힌 통신', kinds: (n: number) => `${n}종류`, blockedSub: '허용 흐름 밖이라 막혔거나(적용) 막힐(관찰) 통신',
    pending: '적용 대기', pendingSub: (n: number) => (n > 0 ? '적용해야 Proxmox 에 반영됨' : '변경 요청 없음'),
    last: '마지막 적용', lastSub: '정책 · 적용 이력', never: '아직 없음',
    ago: (m: number) => (m < 1 ? '방금' : m < 60 ? `${m}분 전` : m < 1440 ? `${Math.floor(m / 60)}시간 전` : `${Math.floor(m / 1440)}일 전`),
  },
  en: {
    failed: 'Could not load traffic records.', waiting: 'Checking changes…',
    members: 'VMs in zones', membersSub: (z: number) => `${z} zones · VMs in a zone / all VMs`,
    blocked: 'Blocked traffic', kinds: (n: number) => `${n} kinds`, blockedSub: 'outside the allowed flows: blocked (enforce) or to be (observe)',
    pending: 'Pending', pendingSub: (n: number) => (n > 0 ? 'reaches Proxmox once applied' : 'no change'),
    last: 'Last applied', lastSub: 'policy · history', never: 'not yet',
    ago: (m: number) => (m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.floor(m / 60)} h ago` : `${Math.floor(m / 1440)} d ago`),
  },
}

export default function MoaviPolicyKpis({ connectionId, zones, inZones, guests, pendingCount, lastApplied, onOpenBlocked, onOpenPending, onOpenHistory, now = Date.now() }: {
  connectionId: string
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
  const L = TEXT[useLocale() !== 'ko' ? 'en' : 'ko']
  const theme = useTheme()
  const dark = theme.palette.mode === 'dark'
  const pending = useMicrosegSuggestions(connectionId, PENDING_OBSERVED)
  const blocked = useMemo(() => (pending.data ? new Set(pending.data.map(s => `${s.src_zone_id || s.src_ip}>${s.dst_zone_id || s.dst_ip}>${s.proto}/${s.dport}`)).size : null), [pending.data])
  const minutes = lastApplied ? Math.max(0, Math.floor((now - Date.parse(lastApplied)) / 60_000)) : null

  // 표시하는 값과 이동 동작은 그대로 두고 한 줄로 정렬한다.
  const line = dark ? 'divider' : '#D0D5DD'
  const card = (key: string, icon: string, c: string, label: string, value: ReactNode, sub: string, onClick: (() => void) | undefined, tinted = false) => (
    <ButtonBase key={key} data-testid={`policy-kpi-${key}`} onClick={onClick} disabled={!onClick} sx={{ display: 'grid', gridTemplateColumns: 'auto minmax(0,1fr) auto', columnGap: 1, textAlign: 'left', px: 1.75, py: 1.1, minWidth: 0, borderLeft: 1, borderColor: line, '&:first-of-type': { borderLeft: 0 }, '&:nth-of-type(3)': { borderLeft: { xs: 0, lg: 1 }, borderColor: line }, '&:nth-of-type(n+3)': { borderTop: { xs: 1, lg: 0 }, borderColor: line }, '&:hover': { bgcolor: onClick ? alpha(c, 0.05) : undefined } }}>
      <Box component='i' aria-hidden className={icon} sx={{ borderRadius: '50%', color: dark ? 'text.primary' : c, bgcolor: alpha(c, .12), p: 0.8, fontSize: 17 }} />
      <Typography sx={{ fontSize: 13, fontWeight: 600 }}>{label}</Typography>
      <Typography component='div' sx={{ fontSize: 18, fontWeight: 700, lineHeight: 1.35, color: tinted ? (dark ? 'error.light' : 'error.dark') : 'text.primary' }}>{value}</Typography>
      <Typography sx={{ gridColumn: '1 / -1', fontSize: 11.5, color: 'text.secondary', overflowWrap: 'anywhere' }}>{sub}</Typography>
    </ButtonBase>
  )
  const n = (v: number | null) => (v == null ? '…' : v.toLocaleString())

  return (
    <Box data-testid='policy-kpis' sx={{ display: 'grid', gridTemplateColumns: { xs: 'repeat(2, minmax(0, 1fr))', lg: 'repeat(4, minmax(0, 1fr))' }, mb: 1.5, border: 1, borderColor: line, borderRadius: '12px', bgcolor: 'background.paper', overflow: 'hidden' }}>
      {card('members', 'ri-shield-check-fill', MOAVI_BLUE, L.members, <>{n(inZones)} <Box component='span' sx={{ color: 'text.secondary', fontWeight: 400, fontSize: 12 }}>/ {n(guests)}</Box></>, L.membersSub(zones), undefined)}
      {card('blocked', 'ri-alarm-warning-fill', theme.palette.error.main, L.blocked, blocked == null ? (pending.error ? '—' : '…') : L.kinds(blocked), pending.error && blocked == null ? L.failed : L.blockedSub, onOpenBlocked, (blocked ?? 0) > 0)}
      {card('pending', 'ri-checkbox-circle-fill', (pendingCount ?? 0) > 0 ? theme.palette.warning.main : theme.palette.success.main, L.pending, n(pendingCount), pendingCount == null ? L.waiting : L.pendingSub(pendingCount), onOpenPending)}
      {card('last', 'ri-calendar-check-fill', '#7C5CFC', L.last, minutes == null ? L.never : L.ago(minutes), L.lastSub, onOpenHistory)}
    </Box>
  )
}
