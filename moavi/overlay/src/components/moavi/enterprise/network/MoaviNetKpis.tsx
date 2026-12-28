'use client'

// MOAVI 현황 맨 위 — 숫자 네 개: 보호 중 VM · 막힌 통신(지금 판단) · 적용 대기 · 마지막 적용
//  예전의 일하는 순서 · 보안 점수 · 영역 카드를 이 네 개로 줄임 (같은 값). 누르면 그 일을 하는 화면. 이미 읽은 값만
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/enterprise/network/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useLocale } from 'next-intl'

import { Box, ButtonBase, Skeleton, Typography, alpha, useTheme } from '@mui/material'

import { srAgo } from '../srDashboard'

export type NetKpisInput = {
  coverage: { enabled: number; total: number } | null
  /** 막힘 + 적용하면 막힘 (종류 수) */
  blocked: number | null
  pending: number | null
  appliedAt: string | null
  stopped: boolean
}
export type NetKpiTarget = 'guests' | 'blocked' | 'policy'

const TEXT = {
  ko: {
    covered: '보호 중 VM', coveredSub: (n: number) => (n ? `방화벽 없는 VM ${n}대 — 보기` : '모든 VM 보호 중'),
    blocked: '지금 판단할 통신', blockedSub: (n: number) => (n ? '업무 통신이면 허용, 아니면 무시' : '판단할 통신 없음'), kinds: (n: number) => `${n}종류`,
    pending: '적용 대기', pendingSub: (n: number) => (n ? '정책에서 검토하고 적용' : '바뀐 것 없음'),
    applied: '마지막 적용', never: '아직 없음', stopped: '긴급 중지 중', stoppedSub: '정책에서 다시 켜기', appliedSub: '정책 › 적용 이력',
  },
  en: {
    covered: 'Protected VMs', coveredSub: (n: number) => (n ? `${n} VMs without firewall — see` : 'Every VM protected'),
    blocked: 'Blocked traffic', blockedSub: (n: number) => (n ? 'Allow business traffic, dismiss the rest' : 'Nothing to decide'), kinds: (n: number) => `${n} kinds`,
    pending: 'Waiting to apply', pendingSub: (n: number) => (n ? 'Review and apply in Policy' : 'No change'),
    applied: 'Last applied', never: 'never', stopped: 'Emergency stop', stoppedSub: 'Turn back on in Policy', appliedSub: 'Policy › History',
  },
}

export default function MoaviNetKpis({ input, loading, onOpen }: { input: NetKpisInput; loading?: boolean; onOpen: (target: NetKpiTarget) => void }) {
  const theme = useTheme()
  const dark = theme.palette.mode === 'dark'
  const en = useLocale() === 'en'
  const L = TEXT[en ? 'en' : 'ko']
  const { coverage, blocked, pending, appliedAt, stopped } = input
  const uncovered = coverage ? coverage.total - coverage.enabled : 0

  const tile = (key: string, label: string, value: string, sub: string, tone: 'danger' | 'warn' | 'plain', target: NetKpiTarget) => {
    const c = tone === 'danger' ? theme.palette.error : tone === 'warn' ? theme.palette.warning : null
    return (
      <ButtonBase key={key} onClick={() => onOpen(target)} data-testid={`moavi-kpi-${key}`}
        sx={{ display: 'block', textAlign: 'left', p: 1.75, borderRadius: 3, border: 1, borderColor: c ? alpha(c.main, 0.45) : 'divider', bgcolor: c ? alpha(c.main, dark ? 0.14 : 0.07) : 'background.paper', '&:hover': { borderColor: c ? c.main : 'text.secondary' } }}>
        <Typography sx={{ fontSize: 12.5, fontWeight: 600, color: c ? c[dark ? 'light' : 'dark'] : 'text.secondary' }}>{label}</Typography>
        {loading ? <Skeleton width={80} height={34} /> : <Typography sx={{ fontSize: 20, fontWeight: 700, lineHeight: 1.25, color: c ? c[dark ? 'light' : 'dark'] : 'text.primary' }}>{value}</Typography>}
        <Typography sx={{ fontSize: 12, color: 'text.secondary', mt: 0.25 }} noWrap>{sub}</Typography>
      </ButtonBase>
    )
  }

  return (
    <Box data-testid='moavi-net-kpis' sx={{ display: 'grid', gridTemplateColumns: { xs: 'repeat(2, minmax(0, 1fr))', md: 'repeat(4, minmax(0, 1fr))' }, gap: 1.5, mb: 2 }}>
      {tile('covered', L.covered, coverage ? `${coverage.enabled} / ${coverage.total}` : '—', L.coveredSub(uncovered), uncovered > 0 ? 'warn' : 'plain', 'guests')}
      {tile('blocked', L.blocked, blocked == null ? '—' : L.kinds(blocked), L.blockedSub(blocked ?? 0), blocked ? 'danger' : 'plain', 'blocked')}
      {tile('pending', L.pending, pending == null ? '—' : String(pending), L.pendingSub(pending ?? 0), pending ? 'warn' : 'plain', 'policy')}
      {stopped
        ? tile('applied', L.stopped, '■', L.stoppedSub, 'danger', 'policy')
        : tile('applied', L.applied, appliedAt ? srAgo(appliedAt, en) : L.never, L.appliedSub, 'plain', 'policy')}
    </Box>
  )
}
