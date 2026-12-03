'use client'

// MOAVI 네트워크 보안 상태 줄 — 대시보드 맨 위: 방화벽 보호 VM · 영역과 허용 규칙 · 관찰된 흐름(막힘·막힐 예정) · 정책 적용
//  대시보드가 이미 읽은 값만 받음 (새 요청 없음). 칸을 누르면 그 내용이 있는 탭으로
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/enterprise/network/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useLocale } from 'next-intl'

import { Box, Skeleton, Typography, alpha } from '@mui/material'

import { MOAVI_BLUE } from '../MoaviEnterpriseModule'
import { srAgo } from '../srDashboard'

const GREEN = '#1D9E75'
const AMBER = '#EF9F27'
const RED = '#E24B4A'

const TEXT = {
  ko: {
    covered: '방화벽 보호 VM', coveredHint: (n: number) => (n ? `보호 안 됨 ${n}대` : '모두 보호됨'), measuring: '세는 중…',
    zones: '영역', zonesHint: (n: number) => `허용 규칙 ${n}`, noZones: '아직 없음',
    flows: '관찰된 흐름', blocked: (n: number) => `막힘 ${n}`, wouldBlock: (n: number) => `적용하면 막힘 ${n}`, allowed: (n: number) => `허용 ${n}`,
    applied: '정책 적용', never: '아직 적용 안 함', pending: '적용 안 된 변경 있음', stopped: '비상 정지 중', upToDate: (ago: string) => `적용됨 · ${ago}`,
  },
  en: {
    covered: 'VMs with firewall', coveredHint: (n: number) => (n ? `${n} unprotected` : 'all protected'), measuring: 'counting…',
    zones: 'Zones', zonesHint: (n: number) => `${n} allow rules`, noZones: 'none yet',
    flows: 'Observed flows', blocked: (n: number) => `${n} blocked`, wouldBlock: (n: number) => `${n} would be blocked`, allowed: (n: number) => `${n} allowed`,
    applied: 'Policy', never: 'never applied', pending: 'changes not applied', stopped: 'emergency stop on', upToDate: (ago: string) => `applied · ${ago}`,
  },
}

export interface MoaviNetPostureProps {
  /** 방화벽이 켜진 VM / 센 VM (아직 모르면 null) */
  coverage: { enabled: number; total: number } | null
  zones: number | null
  allowRules: number
  flows: { blocked: number; wouldBlock: number; allowed: number; total: number } | null
  policy: { appliedAt: string | null; pending: boolean; stopped: boolean } | null
  onOpen?: (what: 'firewall' | 'policy' | 'observation' | 'history') => void
}

function Cell({ icon, color, label, children, onClick, first }: {
  icon: string; color: string; label: string; children: React.ReactNode; onClick?: () => void; first?: boolean
}) {
  return (
    <Box
      component={onClick ? 'button' : 'div'}
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      sx={{
        display: 'flex', alignItems: 'center', gap: 1.5, px: 2, py: 1.5, textAlign: 'left', font: 'inherit', color: 'inherit',
        bgcolor: 'transparent', border: 0, borderLeft: { md: first ? 0 : 1 }, borderTop: { xs: first ? 0 : 1, md: 0 }, borderColor: { xs: 'divider', md: 'divider' },
        cursor: onClick ? 'pointer' : 'default', minWidth: 0,
        '&:hover': onClick ? { bgcolor: 'action.hover' } : {},
        '&:focus-visible': { outline: `2px solid ${MOAVI_BLUE}`, outlineOffset: -2 },
      }}
    >
      <Box sx={{ width: 36, height: 36, borderRadius: 2, display: 'grid', placeItems: 'center', bgcolor: alpha(color, 0.12), color, flexShrink: 0 }}>
        <i className={icon} style={{ fontSize: 19 }} aria-hidden='true' />
      </Box>
      <Box sx={{ minWidth: 0, flex: 1 }}>
        <Typography sx={{ fontSize: '0.72rem', color: 'text.secondary' }}>{label}</Typography>
        {children}
      </Box>
    </Box>
  )
}

export default function MoaviNetPosture({ coverage, zones, allowRules, flows, policy, onOpen }: MoaviNetPostureProps) {
  const L = TEXT[useLocale() === 'en' ? 'en' : 'ko']
  const en = useLocale() === 'en'
  const big = { fontSize: '1.15rem', fontWeight: 700, lineHeight: 1.25, fontVariantNumeric: 'tabular-nums' } as const
  const hint = { fontSize: '0.7rem', color: 'text.secondary' } as const

  const pct = coverage && coverage.total ? Math.round((coverage.enabled / coverage.total) * 100) : null
  const covColor = pct === null ? '#888780' : pct >= 90 ? GREEN : pct >= 60 ? AMBER : RED
  const flowColor = !flows ? '#888780' : flows.blocked ? RED : flows.wouldBlock ? AMBER : GREEN
  const polColor = !policy ? '#888780' : policy.stopped ? RED : policy.pending || !policy.appliedAt ? AMBER : GREEN

  return (
    <Box
      data-testid='net-posture'
      sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: 'repeat(4, minmax(0, 1fr))' }, border: 1, borderColor: 'divider', borderRadius: 3, overflow: 'hidden', bgcolor: 'background.paper', mb: 2.5 }}
    >
      <Cell first icon='ri-shield-check-line' color={covColor} label={L.covered} onClick={onOpen ? () => onOpen('firewall') : undefined}>
        {coverage ? (
          <>
            <Typography sx={big}>{coverage.enabled} <Box component='span' sx={{ fontSize: '0.8rem', color: 'text.secondary', fontWeight: 500 }}>/ {coverage.total}</Box></Typography>
            <Box sx={{ height: 5, borderRadius: 3, bgcolor: 'action.hover', mt: 0.5, overflow: 'hidden' }}>
              <Box sx={{ height: '100%', width: `${pct ?? 0}%`, bgcolor: covColor }} />
            </Box>
            <Typography sx={{ ...hint, mt: 0.25, color: coverage.total - coverage.enabled ? AMBER : 'text.secondary' }}>{L.coveredHint(coverage.total - coverage.enabled)}</Typography>
          </>
        ) : <><Skeleton width={60} /><Typography sx={hint}>{L.measuring}</Typography></>}
      </Cell>

      <Cell icon='ri-shape-2-line' color={MOAVI_BLUE} label={L.zones} onClick={onOpen ? () => onOpen('policy') : undefined}>
        {zones === null ? <Skeleton width={40} /> : (
          <>
            <Typography sx={big}>{zones || '—'}</Typography>
            <Typography sx={hint}>{zones ? L.zonesHint(allowRules) : L.noZones}</Typography>
          </>
        )}
      </Cell>

      <Cell icon='ri-radar-line' color={flowColor} label={L.flows} onClick={onOpen ? () => onOpen('observation') : undefined}>
        {!flows ? <Skeleton width={60} /> : (
          <>
            <Typography sx={big}>{flows.total.toLocaleString()}</Typography>
            <Typography sx={hint}>
              {flows.blocked > 0 && <Box component='span' sx={{ color: RED, fontWeight: 600 }}>{L.blocked(flows.blocked)} · </Box>}
              {flows.wouldBlock > 0 && <Box component='span' sx={{ color: AMBER, fontWeight: 600 }}>{L.wouldBlock(flows.wouldBlock)} · </Box>}
              {L.allowed(flows.allowed)}
            </Typography>
          </>
        )}
      </Cell>

      <Cell icon={policy?.stopped ? 'ri-alarm-warning-line' : 'ri-upload-cloud-2-line'} color={polColor} label={L.applied} onClick={onOpen ? () => onOpen('history') : undefined}>
        {!policy ? <Skeleton width={80} /> : (
          <>
            <Typography sx={{ ...big, fontSize: '0.95rem', color: polColor }}>
              {policy.stopped ? L.stopped : policy.appliedAt ? L.upToDate(srAgo(policy.appliedAt, en)) : L.never}
            </Typography>
            {policy.pending && !policy.stopped && <Typography sx={{ ...hint, color: AMBER, fontWeight: 600 }}>{L.pending}</Typography>}
          </>
        )}
      </Cell>
    </Box>
  )
}
