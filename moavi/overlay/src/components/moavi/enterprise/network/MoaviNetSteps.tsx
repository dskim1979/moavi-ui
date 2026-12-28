'use client'

// MOAVI 네트워크 보안 현황 맨 위 — 일하는 순서 다섯 칸 (관찰 → 제안 → 검토 → 적용 → 감시)
// 이미 읽은 정책 · 관찰 흐름만 씀 (따로 읽지 않음). 지금 할 단계가 굵게 보이고, 누르면 그 화면으로 감.
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/enterprise/network/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useLocale } from 'next-intl'

import { Box, ButtonBase, Typography, alpha } from '@mui/material'

import { MOAVI_BLUE } from '../MoaviEnterpriseModule'
import { srAgo } from '../srDashboard'

export type NetStepTarget = 'map' | 'observation' | 'policy' | 'history'
export type NetStepsInput = {
  /** 영역 수: 들어오기 관찰 중 · 적용 중 */
  observing: number
  enforcing: number
  /** 막힌 통신 · 적용하면 막힐 통신 (종류 수) */
  blocked: number
  wouldBlock: number
  /** 적용 안 한 변경이 있음 */
  pending: boolean
  appliedAt: string | null
  stopped: boolean
}
export type NetStepKey = 'observe' | 'suggest' | 'review' | 'apply' | 'watch'

/** 지금 할 단계: 긴급 중지 → 적용 / 막힌 · 막힐 통신 → 제안 / 변경 대기 → 검토 / 관찰 중 영역 → 관찰 / 그 밖 → 감시 */
export function currentNetStep(i: NetStepsInput): NetStepKey {
  if (i.stopped) return 'apply'
  if (i.blocked + i.wouldBlock > 0) return 'suggest'
  if (i.pending) return 'review'
  if (i.observing > 0) return 'observe'
  return 'watch'
}

const TEXT = {
  ko: {
    label: '일하는 순서', hint: '지금 할 단계가 굵게 보입니다',
    observe: '관찰', suggest: '제안', review: '검토', apply: '적용', watch: '감시',
    observing: (n: number) => (n ? `관찰 중인 영역 ${n}개` : '관찰 중인 영역 없음'),
    suggesting: (b: number, w: number) => (b + w ? `막힌 · 막힐 통신 ${b + w}종류` : '판단할 통신 없음'),
    reviewing: (p: boolean) => (p ? '적용 안 한 변경 있음' : '변경 대기 없음'),
    applying: (stopped: boolean, at: string | null) => (stopped ? '긴급 중지됨' : at ? `마지막 적용 ${srAgo(at, false)}` : '아직 적용 안 함'),
    watching: (n: number) => (n ? `적용 중인 영역 ${n}개` : '적용 중인 영역 없음'),
  },
  en: {
    label: 'Workflow', hint: 'The step to do now is in bold',
    observe: 'Observe', suggest: 'Suggest', review: 'Review', apply: 'Apply', watch: 'Watch',
    observing: (n: number) => (n ? `${n} zone(s) observed` : 'No zone observed'),
    suggesting: (b: number, w: number) => (b + w ? `${b + w} blocked or would-block` : 'Nothing to decide'),
    reviewing: (p: boolean) => (p ? 'Unapplied changes' : 'No pending change'),
    applying: (stopped: boolean, at: string | null) => (stopped ? 'Emergency stop' : at ? `Last applied ${srAgo(at, true)}` : 'Never applied'),
    watching: (n: number) => (n ? `${n} zone(s) enforced` : 'No zone enforced'),
  },
}

export default function MoaviNetSteps({ input, onOpen }: { input: NetStepsInput; onOpen: (target: NetStepTarget) => void }) {
  const L = TEXT[useLocale() === 'en' ? 'en' : 'ko']
  const now = currentNetStep(input)
  const steps: Array<{ key: NetStepKey; title: string; sub: string; target: NetStepTarget }> = [
    { key: 'observe', title: L.observe, sub: L.observing(input.observing), target: 'map' },
    { key: 'suggest', title: L.suggest, sub: L.suggesting(input.blocked, input.wouldBlock), target: 'observation' },
    { key: 'review', title: L.review, sub: L.reviewing(input.pending), target: 'policy' },
    { key: 'apply', title: L.apply, sub: L.applying(input.stopped, input.appliedAt), target: 'history' },
    { key: 'watch', title: L.watch, sub: L.watching(input.enforcing), target: 'map' },
  ]
  return (
    <Box component='section' aria-label={L.label} data-testid='moavi-net-steps' sx={{ mb: 2, p: 1.75, borderRadius: 3.5, border: 1, borderColor: 'divider', bgcolor: 'background.paper' }}>
      <Typography sx={{ fontSize: 13, color: 'text.secondary', mb: 1.25 }}>{L.label} — {L.hint}</Typography>
      <Box component='ol' sx={{ listStyle: 'none', m: 0, p: 0, display: 'grid', gridTemplateColumns: { xs: 'repeat(2, minmax(0, 1fr))', md: 'repeat(5, minmax(0, 1fr))' }, gap: 1.25 }}>
        {steps.map((s, i) => {
          const on = s.key === now
          return (
            <Box component='li' key={s.key}>
              <ButtonBase
                onClick={() => onOpen(s.target)}
                aria-current={on ? 'step' : undefined}
                data-testid={`moavi-net-step-${s.key}`}
                sx={{ width: '100%', display: 'block', textAlign: 'left', borderRadius: 2, px: 1.5, py: 1.1, border: on ? 2 : 1, borderColor: on ? MOAVI_BLUE : 'divider', bgcolor: on ? alpha(MOAVI_BLUE, 0.08) : 'transparent' }}
              >
                <Typography component='span' sx={{ display: 'block', fontSize: 12, color: on ? MOAVI_BLUE : 'text.secondary', fontWeight: on ? 700 : 500 }}>{i + 1} {s.title}</Typography>
                <Typography component='span' sx={{ display: 'block', fontSize: 14, fontWeight: on ? 700 : 400, color: 'text.primary' }}>{s.sub}</Typography>
              </ButtonBase>
            </Box>
          )
        })}
      </Box>
    </Box>
  )
}
