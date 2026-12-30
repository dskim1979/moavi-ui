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
    members: '영역에 든 VM', membersSub: (z: number) => `영역 ${z}개 · 들어간 VM / 전체 VM`,
    blocked: '막힌 통신', kinds: (n: number) => `${n}종류`, blockedSub: '허용 흐름 밖이라 막혔거나(적용) 막힐(관찰) 통신',
    pending: '적용 대기', pendingSub: (n: number) => (n > 0 ? '적용해야 Proxmox 에 반영됨' : '변경 요청 없음'),
    last: '마지막 적용', lastSub: '정책 · 적용 이력', never: '아직 없음',
    ago: (m: number) => (m < 1 ? '방금' : m < 60 ? `${m}분 전` : m < 1440 ? `${Math.floor(m / 60)}시간 전` : `${Math.floor(m / 1440)}일 전`),
  },
  en: {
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
  const L = TEXT[useLocale() === 'en' ? 'en' : 'ko']
  const theme = useTheme()
  const dark = theme.palette.mode === 'dark'
  const pending = useMicrosegSuggestions(connectionId, PENDING_OBSERVED)
  const blocked = useMemo(() => (pending.data ? new Set(pending.data.map(s => `${s.src_zone_id || s.src_ip}>${s.dst_zone_id || s.dst_ip}>${s.proto}/${s.dport}`)).size : null), [pending.data])
  const minutes = lastApplied ? Math.max(0, Math.floor((now - Date.parse(lastApplied)) / 60_000)) : null

  const card = (key: string, icon: string, c: string, label: string, value: ReactNode, sub: string, onClick: (() => void) | undefined, tinted = false) => (
    <ButtonBase key={key} data-testid={`policy-kpi-${key}`} onClick={onClick} disabled={!onClick} sx={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-start', gap: 1.75, textAlign: 'left', px: 2.25, py: 1.75, borderRadius: 3, border: 1, borderColor: tinted ? alpha(c, 0.35) : 'divider', bgcolor: tinted ? alpha(c, dark ? 0.14 : 0.06) : 'background.paper', '&:hover': { borderColor: c } }}>
      <Box sx={{ width: 44, height: 44, borderRadius: '50%', display: 'grid', placeItems: 'center', bgcolor: alpha(c, 0.14), color: c, flexShrink: 0 }}><i className={icon} style={{ fontSize: 22 }} /></Box>
      <Box sx={{ minWidth: 0 }}>
        <Typography sx={{ fontSize: 13, color: 'text.secondary', fontWeight: 600 }}>{label}</Typography>
        <Typography component='div' sx={{ fontSize: 20, fontWeight: 600, lineHeight: 1.25 }}>{value}</Typography>
        <Typography sx={{ fontSize: 12, color: 'text.secondary' }} noWrap>{sub}</Typography>
      </Box>
    </ButtonBase>
  )
  const n = (v: number | null) => (v == null ? '…' : v.toLocaleString())

  return (
    <Box data-testid='policy-kpis' sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr 1fr', lg: 'repeat(4, minmax(0, 1fr))' }, gap: 1.5, mb: 2 }}>
      {card('members', 'ri-shield-check-fill', MOAVI_BLUE, L.members, <>{n(inZones)} <Box component='span' sx={{ color: 'text.secondary', fontWeight: 500, fontSize: 15 }}>/ {n(guests)}</Box></>, L.membersSub(zones), undefined)}
      {card('blocked', 'ri-alarm-warning-fill', theme.palette.error.main, L.blocked, blocked == null ? '…' : L.kinds(blocked), L.blockedSub, onOpenBlocked, (blocked ?? 0) > 0)}
      {card('pending', 'ri-checkbox-circle-fill', (pendingCount ?? 0) > 0 ? theme.palette.warning.main : theme.palette.success.main, L.pending, n(pendingCount), L.pendingSub(pendingCount ?? 0), onOpenPending)}
      {card('last', 'ri-calendar-check-fill', '#7C5CFC', L.last, minutes == null ? L.never : L.ago(minutes), L.lastSub, onOpenHistory)}
    </Box>
  )
}
