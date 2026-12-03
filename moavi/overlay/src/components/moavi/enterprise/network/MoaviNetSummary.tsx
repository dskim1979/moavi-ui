'use client'

// MOAVI 네트워크 보안 현황 — 보안 점수 링 · 지금 확인할 것 · 영역 카드
//  대시보드가 이미 읽은 값만 받음 (새 요청 없음). 점수 계산은 netScore (화면과 분리 — 시험 대상)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/enterprise/network/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useLocale } from 'next-intl'

import { Box, ButtonBase, Skeleton, Tooltip, Typography, alpha } from '@mui/material'

import { MOAVI_BLUE } from '../MoaviEnterpriseModule'
import { srAgo } from '../srDashboard'

const GREEN = '#1D9E75'
const AMBER = '#EF9F27'
const RED = '#E24B4A'
const BLOCK_BLUE = '#1565c0'

export interface NetSummaryInput {
  coverage: { enabled: number; total: number } | null
  flows: { blocked: number; wouldBlock: number; allowed: number; total: number; unknownHits: number } | null
  policy: { appliedAt: string | null; pending: boolean; stopped: boolean; zones: number } | null
}

export type NetScorePart = { key: 'coverage' | 'wouldBlock' | 'unknown' | 'policy'; points: number }

/**
 * 보안 점수 (0~100) — 100 에서 깎음
 *  방화벽 없는 VM 비율만큼 최대 40 · 적용하면 막힐 흐름이 있으면 15 · 영역 밖 출발지 비율만큼 최대 15
 *  정책: 비상 정지 30 / 적용한 적 없음(영역 있음) 20 / 적용 안 된 변경 5
 *  모르는 값(아직 안 읽힘)은 깎지 않음
 */
export function netScore(input: NetSummaryInput): { score: number; parts: NetScorePart[] } {
  const parts: NetScorePart[] = []
  const { coverage, flows, policy } = input
  if (coverage && coverage.total > 0) parts.push({ key: 'coverage', points: Math.round((1 - coverage.enabled / coverage.total) * 40) })
  if (flows && flows.wouldBlock > 0) parts.push({ key: 'wouldBlock', points: 15 })
  if (flows && flows.total > 0 && flows.unknownHits > 0) parts.push({ key: 'unknown', points: Math.max(1, Math.round(Math.min(1, (flows.unknownHits / flows.total) * 10) * 15)) })
  if (policy) {
    const p = policy.stopped ? 30 : !policy.appliedAt && policy.zones > 0 ? 20 : policy.pending ? 5 : 0
    if (p) parts.push({ key: 'policy', points: p })
  }
  const lost = parts.reduce((s, p) => s + p.points, 0)
  return { score: Math.max(0, 100 - lost), parts: parts.filter(p => p.points > 0) }
}

const TEXT = {
  ko: {
    score: '보안 점수', good: '좋음', fair: '보통', poor: '위험', checks: (n: number) => (n ? `확인 ${n}건` : '확인할 것 없음'),
    how: '100점에서 뺀 점수',
    part: { coverage: '방화벽 없는 VM', wouldBlock: '적용하면 막힐 흐름', unknown: '영역 밖 출발지', policy: '정책 상태' } as Record<NetScorePart['key'], string>,
    noFw: (n: number) => `방화벽 없는 VM ${n}대`, noFwSub: (on: number, all: number) => `${all}대 중 ${on}대만 보호 중`, allFw: '모든 VM 이 방화벽으로 보호됨',
    blocked: (n: number) => `막힌 흐름 ${n}개`, blockedSub: '의도한 차단인지 확인', noBlocked: '막힌 흐름 없음',
    would: (n: number) => `적용하면 막힐 흐름 ${n}개`, wouldSub: '허용할지 정해야 함', noWould: '적용하면 막힐 흐름 없음',
    unknown: (n: number) => `영역 밖 출발지 ${n.toLocaleString()}회`, unknownSub: '모르는 주소에서 온 통신', noUnknown: '영역 밖 출발지 없음',
    stopped: '비상 정지 중', stoppedSub: '마이크로세그가 꺼져 있음', never: '아직 적용 안 함', neverSub: '영역을 만든 뒤 적용해야 지켜짐',
    pending: '적용 안 된 변경 있음', pendingSub: '미리 보고 적용', applied: '정책 적용됨', appliedSub: (ago: string) => ago,
    zones: '영역', zonesSub: (n: number, hits: number) => `${n}개 · 적중 ${hits.toLocaleString()}`, hits: '적중', vms: (n: number) => `VM ${n}`,
    newZone: '새 영역', newZoneSub: '서로 통신하는 VM 을 묶어 지키기', outside: '영역 밖', outsideSub: '알 수 없는 주소', noZones: '아직 영역이 없습니다',
    spike: '급증', up: '늘어남', down: '줄어듦', usual: '평소와 비슷', newTraffic: '새 통신',
    baselineTip: (recent: number, avg: number) => `최근 24시간 ${Math.round(recent).toLocaleString()}회 · 평소 하루 ${Math.round(avg).toLocaleString()}회 (지난 7일) · 띠 = 같은 시간대 평소 범위`,
  },
  en: {
    score: 'Security score', good: 'Good', fair: 'Fair', poor: 'At risk', checks: (n: number) => (n ? `${n} to check` : 'nothing to check'),
    how: 'Points taken off 100',
    part: { coverage: 'VMs without firewall', wouldBlock: 'Flows that would be blocked', unknown: 'Sources outside zones', policy: 'Policy state' } as Record<NetScorePart['key'], string>,
    noFw: (n: number) => `${n} VMs without firewall`, noFwSub: (on: number, all: number) => `${on} of ${all} protected`, allFw: 'Every VM is protected by the firewall',
    blocked: (n: number) => `${n} blocked flows`, blockedSub: 'check they are meant to be', noBlocked: 'No blocked flow',
    would: (n: number) => `${n} flows would be blocked`, wouldSub: 'decide whether to allow', noWould: 'Nothing would be blocked',
    unknown: (n: number) => `${n.toLocaleString()} hits from outside zones`, unknownSub: 'traffic from unknown addresses', noUnknown: 'No source outside zones',
    stopped: 'Emergency stop on', stoppedSub: 'micro-segmentation is off', never: 'Never applied', neverSub: 'apply to enforce the zones',
    pending: 'Changes not applied', pendingSub: 'review and apply', applied: 'Policy applied', appliedSub: (ago: string) => ago,
    zones: 'Zones', zonesSub: (n: number, hits: number) => `${n} · ${hits.toLocaleString()} hits`, hits: 'hits', vms: (n: number) => `${n} VMs`,
    newZone: 'New zone', newZoneSub: 'group VMs that talk to each other', outside: 'Outside', outsideSub: 'unknown addresses', noZones: 'No zone yet',
    spike: 'spike', up: 'up', down: 'down', usual: 'as usual', newTraffic: 'new traffic',
    baselineTip: (recent: number, avg: number) => `last 24 h ${Math.round(recent).toLocaleString()} hits · usual day ${Math.round(avg).toLocaleString()} (last 7 days) · band = usual range at that time`,
  },
}

export type NetSummaryZone = {
  key: string; name: string; color: string; hits: number; percent: number; members: number | null; spark: number[]; onOpen?: () => void
  /** MOAVI: 평소 대비 (최근 24시간 ÷ 지난 날 하루 평균) — 없으면 배지 없음 */
  baseline?: { ratio: number | null; recent: number; avgDay: number; level: 'spike' | 'up' | 'down' | 'normal' | 'new'; band: Array<{ lo: number; hi: number }> } | null
}
export type NetSummaryTarget = 'firewall' | 'blocked' | 'wouldBlock' | 'unknown' | 'policy' | 'newZone'

function Ring({ score, color }: { score: number; color: string }) {
  const r = 46, c = 2 * Math.PI * r
  return (
    <Box component='svg' viewBox='0 0 120 120' sx={{ width: 104, height: 104, display: 'block' }} aria-hidden>
      <circle cx='60' cy='60' r={r} fill='none' stroke='currentColor' strokeOpacity={0.08} strokeWidth='11' />
      <circle cx='60' cy='60' r={r} fill='none' stroke={color} strokeWidth='11' strokeLinecap='round' strokeDasharray={`${(score / 100) * c} ${c}`} transform='rotate(-90 60 60)' style={{ transition: 'stroke-dasharray .6s' }} />
    </Box>
  )
}

function Spark({ values, color, band }: { values: number[]; color: string; band?: Array<{ lo: number; hi: number }> }) {
  if (values.length < 2 || (!values.some(v => v > 0) && !band?.some(b => b.hi > 0))) return null
  const max = Math.max(1, ...values, ...(band ?? []).map(b => b.hi)), w = 84, h = 30
  const x = (i: number) => (i / (values.length - 1)) * w
  const y = (v: number) => h - 2 - (v / max) * (h - 4)
  const pts = values.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ')
  // 평소 범위 띠 (같은 시간대 지난 날 최소~최대)
  const bandPath = band && band.length === values.length
    ? `M${band.map((b, i) => `${x(i).toFixed(1)} ${y(b.hi).toFixed(1)}`).join(' L')} L${[...band].reverse().map((b, i) => `${x(band.length - 1 - i).toFixed(1)} ${y(b.lo).toFixed(1)}`).join(' L')} Z`
    : ''
  return (
    <Box component='svg' viewBox={`0 0 ${w} ${h}`} sx={{ width: w, height: h, flexShrink: 0, color: 'text.primary' }} aria-hidden>
      {bandPath && <path d={bandPath} fill='currentColor' opacity={0.1} />}
      <polyline points={pts} fill='none' stroke={color} strokeWidth='2' strokeLinejoin='round' strokeLinecap='round' />
    </Box>
  )
}

/** 평소 대비 배지 */
function BaselineBadge({ b, L }: { b: NonNullable<NetSummaryZone['baseline']>; L: (typeof TEXT)['ko'] }) {
  const ratio = b.ratio === null ? '' : b.ratio >= 10 ? `×${Math.round(b.ratio)}` : `×${b.ratio.toFixed(1)}`
  const look = b.level === 'spike' ? { bg: RED, fg: '#fff', text: `${ratio} ${L.spike}` }
    : b.level === 'up' ? { bg: alpha(AMBER, 0.2), fg: '#854F0B', text: `${ratio} ${L.up}` }
      : b.level === 'down' ? { bg: alpha(MOAVI_BLUE, 0.13), fg: MOAVI_BLUE, text: `${ratio} ${L.down}` }
        : b.level === 'new' ? { bg: alpha(MOAVI_BLUE, 0.13), fg: MOAVI_BLUE, text: L.newTraffic }
          : { bg: 'action.hover', fg: 'text.secondary', text: `${ratio} ${L.usual}` }
  return (
    <Tooltip title={L.baselineTip(b.recent, b.avgDay)} arrow>
      <Box component='span' data-testid='net-zone-baseline' data-level={b.level} sx={{ px: 0.9, py: 0.15, borderRadius: 1.5, fontSize: '0.7rem', fontWeight: 700, bgcolor: look.bg, color: look.fg, whiteSpace: 'nowrap' }}>{look.text}</Box>
    </Tooltip>
  )
}

function Todo({ tone, icon, title, sub, onClick, testId }: { tone: string | null; icon: string; title: string; sub?: string; onClick?: () => void; testId: string }) {
  const ok = tone === null
  const color = ok ? GREEN : tone
  return (
    <ButtonBase
      data-testid={testId}
      disabled={!onClick}
      onClick={onClick}
      sx={{
        display: 'flex', alignItems: 'center', gap: 1.5, px: 1.75, py: 1.4, borderRadius: 3, textAlign: 'left', justifyContent: 'flex-start', width: '100%',
        bgcolor: ok ? 'action.hover' : alpha(color, 0.08), transition: 'background-color .15s, transform .15s',
        '&:hover': onClick ? { bgcolor: ok ? 'action.selected' : alpha(color, 0.14), transform: 'translateY(-1px)' } : {},
      }}
    >
      <Box sx={{ width: 36, height: 36, borderRadius: 2.5, display: 'grid', placeItems: 'center', flexShrink: 0, bgcolor: ok ? alpha(GREEN, 0.15) : color, color: ok ? GREEN : '#fff' }}>
        <i className={ok ? 'ri-checkbox-circle-line' : icon} style={{ fontSize: 18 }} aria-hidden='true' />
      </Box>
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography sx={{ fontSize: '0.8rem', fontWeight: ok ? 500 : 700, color: ok ? 'text.secondary' : 'text.primary' }} noWrap>{title}</Typography>
        {sub && <Typography sx={{ fontSize: '0.72rem', color: 'text.secondary' }} noWrap>{sub}</Typography>}
      </Box>
      {onClick && !ok && <i className='ri-arrow-right-s-line' style={{ fontSize: 18, opacity: 0.5 }} aria-hidden='true' />}
    </ButtonBase>
  )
}

export default function MoaviNetSummary({ input, zones, totalHits, outsideHits, loading, onOpen }: {
  input: NetSummaryInput
  zones: NetSummaryZone[]
  totalHits: number
  outsideHits: number
  /** 관찰된 흐름을 아직 읽는 중 */
  loading?: boolean
  onOpen?: (what: NetSummaryTarget) => void
}) {
  const L = TEXT[useLocale() === 'en' ? 'en' : 'ko']
  const en = useLocale() === 'en'
  const { score, parts } = netScore(input)
  const scoreColor = score >= 80 ? GREEN : score >= 55 ? AMBER : RED
  const { coverage, flows, policy } = input
  const open = (what: NetSummaryTarget) => (onOpen ? () => onOpen(what) : undefined)

  // 지금 확인할 것 — 문제 있는 것부터, 최대 4칸
  type Item = { key: string; tone: string | null; icon: string; title: string; sub?: string; target?: NetSummaryTarget }
  const items: Item[] = []
  if (coverage) {
    const off = coverage.total - coverage.enabled
    items.push(off > 0
      ? { key: 'fw', tone: RED, icon: 'ri-shield-cross-line', title: L.noFw(off), sub: L.noFwSub(coverage.enabled, coverage.total), target: 'firewall' }
      : { key: 'fw', tone: null, icon: '', title: L.allFw })
  }
  if (policy) {
    if (policy.stopped) items.push({ key: 'pol', tone: RED, icon: 'ri-alarm-warning-line', title: L.stopped, sub: L.stoppedSub, target: 'policy' })
    else if (!policy.appliedAt && policy.zones > 0) items.push({ key: 'pol', tone: AMBER, icon: 'ri-upload-cloud-2-line', title: L.never, sub: L.neverSub, target: 'policy' })
    else if (policy.pending) items.push({ key: 'pol', tone: AMBER, icon: 'ri-sparkling-line', title: L.pending, sub: L.pendingSub, target: 'policy' })
    else if (policy.appliedAt) items.push({ key: 'pol', tone: null, icon: '', title: L.applied, sub: L.appliedSub(srAgo(policy.appliedAt, en)) })
  }
  if (flows) {
    items.push(flows.wouldBlock > 0
      ? { key: 'would', tone: RED, icon: 'ri-error-warning-line', title: L.would(flows.wouldBlock), sub: L.wouldSub, target: 'wouldBlock' }
      : { key: 'would', tone: null, icon: '', title: L.noWould })
    items.push(flows.blocked > 0
      ? { key: 'blocked', tone: BLOCK_BLUE, icon: 'ri-hand', title: L.blocked(flows.blocked), sub: L.blockedSub, target: 'blocked' }
      : { key: 'blocked', tone: null, icon: '', title: L.noBlocked })
    items.push(flows.unknownHits > 0
      ? { key: 'unknown', tone: AMBER, icon: 'ri-question-line', title: L.unknown(flows.unknownHits), sub: L.unknownSub, target: 'unknown' }
      : { key: 'unknown', tone: null, icon: '', title: L.noUnknown })
  }
  const problems = items.filter(i => i.tone !== null)
  const shown = [...problems, ...items.filter(i => i.tone === null)].slice(0, 4)
  const label = score >= 80 ? L.good : score >= 55 ? L.fair : L.poor
  const maxZoneHits = Math.max(1, ...zones.map(z => z.hits))

  return (
    <Box data-testid='net-summary' sx={{ border: 1, borderColor: 'divider', borderRadius: 4, bgcolor: 'background.paper', p: { xs: 2, md: 2.5 }, mb: 2.5 }}>
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '150px minmax(0, 1fr)' }, gap: 2.5, alignItems: 'center' }}>
        {/* 보안 점수 */}
        <Tooltip
          arrow
          title={parts.length ? (
            <Box sx={{ p: 0.5 }}>
              <Typography sx={{ fontSize: 12, fontWeight: 700, mb: 0.5 }}>{L.how}</Typography>
              {parts.map(p => <Typography key={p.key} sx={{ fontSize: 12 }}>{L.part[p.key]} −{p.points}</Typography>)}
            </Box>
          ) : ''}
        >
          <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', position: 'relative' }} data-testid='net-score'>
            <Box sx={{ position: 'relative' }}>
              <Ring score={score} color={scoreColor} />
              <Box sx={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', textAlign: 'center' }}>
                <Box>
                  <Typography sx={{ fontSize: '1.6rem', fontWeight: 800, lineHeight: 1, color: scoreColor }} data-testid='net-score-value'>{score}</Typography>
                  <Typography sx={{ fontSize: '0.7rem', color: 'text.secondary', mt: 0.25 }}>{L.score}</Typography>
                </Box>
              </Box>
            </Box>
            <Box sx={{ mt: 1, px: 1.25, py: 0.3, borderRadius: 5, fontSize: '0.74rem', fontWeight: 700, color: scoreColor, bgcolor: alpha(scoreColor, 0.13) }}>
              {label} · {L.checks(problems.length)}
            </Box>
          </Box>
        </Tooltip>

        {/* 지금 확인할 것 */}
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, minmax(0, 1fr))' }, gap: 1.25 }}>
          {loading && !items.length
            ? [0, 1, 2, 3].map(i => <Skeleton key={i} variant='rounded' height={64} sx={{ borderRadius: 3 }} />)
            : shown.map(i => (
              <Todo key={i.key} testId={`net-todo-${i.key}`} tone={i.tone} icon={i.icon} title={i.title} sub={i.sub} onClick={i.target ? open(i.target) : undefined} />
            ))}
        </Box>
      </Box>

      {/* 영역 카드 */}
      <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 1, mt: 3, mb: 1.25 }}>
        <Typography sx={{ fontSize: '0.875rem', fontWeight: 700 }}>{L.zones}</Typography>
        <Typography sx={{ fontSize: '0.75rem', color: 'text.secondary' }}>{L.zonesSub(zones.length, totalHits)}</Typography>
      </Box>
      <Box data-testid='net-zone-cards' sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))', gap: 1.25 }}>
        {zones.map(z => (
          <ButtonBase
            key={z.key}
            data-testid={`net-zone-${z.key}`}
            disabled={!z.onOpen}
            onClick={z.onOpen}
            sx={{
              display: 'block', textAlign: 'left', borderRadius: 3.5, p: 1.75, bgcolor: alpha(z.color, 0.08), border: '1px solid', borderColor: z.baseline?.level === 'spike' ? RED : alpha(z.color, 0.18),
              transition: 'transform .15s, box-shadow .15s', '&:hover': z.onOpen ? { transform: 'translateY(-2px)', boxShadow: `0 6px 18px ${alpha(z.color, 0.18)}` } : {},
            }}
          >
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
              <Box sx={{ width: 30, height: 30, borderRadius: 2, bgcolor: z.color, color: '#fff', display: 'grid', placeItems: 'center', flexShrink: 0 }}>
                <i className='ri-shield-fill' style={{ fontSize: 15 }} aria-hidden='true' />
              </Box>
              <Typography sx={{ fontWeight: 700, fontSize: '0.82rem', flex: 1, minWidth: 0 }} noWrap>{z.name}</Typography>
              {z.members !== null && <Typography sx={{ fontSize: '0.72rem', color: 'text.secondary', flexShrink: 0 }}>{L.vms(z.members)}</Typography>}
            </Box>
            <Box sx={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 1, mt: 1.25 }}>
              <Box>
                <Typography sx={{ fontSize: '1.1rem', fontWeight: 800, lineHeight: 1.15, fontVariantNumeric: 'tabular-nums' }}>{z.hits.toLocaleString()}</Typography>
                <Typography sx={{ fontSize: '0.72rem', color: 'text.secondary' }}>{L.hits} · {Math.round(z.percent)}%</Typography>
                {z.baseline && <Box sx={{ mt: 0.5 }}><BaselineBadge b={z.baseline} L={L} /></Box>}
              </Box>
              <Spark values={z.spark} color={z.color} band={z.baseline?.band} />
            </Box>
            <Box sx={{ height: 4, borderRadius: 2, bgcolor: alpha(z.color, 0.15), mt: 1, overflow: 'hidden' }}>
              <Box sx={{ height: '100%', width: `${(z.hits / maxZoneHits) * 100}%`, bgcolor: z.color, borderRadius: 2 }} />
            </Box>
          </ButtonBase>
        ))}
        {outsideHits > 0 && (
          <ButtonBase onClick={open('unknown')} disabled={!onOpen} data-testid='net-zone-outside'
            sx={{ display: 'block', textAlign: 'left', borderRadius: 3.5, p: 1.75, border: '1.5px dashed', borderColor: 'divider' }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
              <Box sx={{ width: 30, height: 30, borderRadius: 2, bgcolor: 'action.hover', display: 'grid', placeItems: 'center' }}><i className='ri-global-line' style={{ fontSize: 15, opacity: 0.7 }} aria-hidden='true' /></Box>
              <Typography sx={{ fontWeight: 700, fontSize: '0.82rem', color: 'text.secondary' }}>{L.outside}</Typography>
            </Box>
            <Typography sx={{ fontSize: '1.1rem', fontWeight: 800, mt: 1.25 }}>{outsideHits.toLocaleString()}</Typography>
            <Typography sx={{ fontSize: '0.72rem', color: 'text.secondary' }}>{L.outsideSub}</Typography>
          </ButtonBase>
        )}
        <ButtonBase onClick={open('newZone')} disabled={!onOpen} data-testid='net-zone-new'
          sx={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', justifyContent: 'center', textAlign: 'left', borderRadius: 3.5, p: 1.75, border: '1.5px dashed', borderColor: alpha(MOAVI_BLUE, 0.4), color: MOAVI_BLUE, minHeight: 120 }}>
          <i className='ri-add-circle-line' style={{ fontSize: 22 }} aria-hidden='true' />
          <Typography sx={{ fontWeight: 700, fontSize: '0.82rem', mt: 0.5 }}>{zones.length ? L.newZone : L.noZones}</Typography>
          <Typography sx={{ fontSize: '0.72rem', color: 'text.secondary' }}>{L.newZoneSub}</Typography>
        </ButtonBase>
      </Box>
    </Box>
  )
}
