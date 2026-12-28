'use client'

// MOAVI '다른 하이퍼바이저 DR' 위젯 — 기존 '사이트 복구'(SRM) 위젯과 같은 모양
//  머리: 이름 · 상태 칩 → 보호 점수 링(RPO 준수 50% · 마지막 훈련 30% · 오류 20%) → RPO 준수 · 훈련 통과 → 복제 · 복제 중 · 오류
//  자료: /api/v1/moavi/dr?summary=1 (VMware · XCP-ng 에서 Proxmox 로 복제한 VM). 누르면 사이트 복구 > VMware → Proxmox DR 로. Enterprise 전용
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/dashboard/widgets/ 로 복사합니다. 수정은 moavi/overlay 에서.

import React from 'react'

import { useLocale } from 'next-intl'
import { useRouter } from 'next/navigation'
import { Box, Chip, CircularProgress, Stack, Typography, useTheme } from '@mui/material'

import { Features, useLicense } from '@/contexts/LicenseContext'
import { useSWRFetch } from '@/hooks/useSWRFetch'
import { useRefreshInterval } from '@/hooks/useRefreshInterval'

import { widgetColors } from './themeColors'
import { moaviText } from '@/lib/moavi/theme/readableColor'

const TEXT = {
  ko: {
    title: 'VMware → Proxmox DR', score: '보호 점수', healthy: '정상', attention: '주의 필요', critical: '위험',
    rpo: 'RPO 준수', drill: '훈련', replicas: '복제', syncing: '복제 중', errors: '오류',
    ok: '정상', warn: '주의', bad: '오류', noJobs: '보호 중인 VM 이 없습니다', open: '사이트 복구에서 보기',
  },
  en: {
    title: 'VMware → Proxmox DR', score: 'Protection score', healthy: 'Healthy', attention: 'Needs attention', critical: 'Critical',
    rpo: 'RPO', drill: 'Drill', replicas: 'Replicas', syncing: 'Syncing', errors: 'Errors',
    ok: 'Healthy', warn: 'Attention', bad: 'Error', noJobs: 'No protected VMs', open: 'Open in Site Recovery',
  },
}

function statColor(value, good, warn) {
  if (value >= good) return '#16A34A'
  if (value >= warn) return '#D97706'
  return '#DC2626'
}

function ScoreRing({ score, size = 44, c }) {
  const color = statColor(score, 80, 50)
  const circ = 2 * Math.PI * 14
  return (
    <Box sx={{ position: 'relative', width: size, height: size, flexShrink: 0 }}>
      <svg viewBox='0 0 36 36' style={{ width: '100%', height: '100%', transform: 'rotate(-90deg)' }}>
        <circle cx='18' cy='18' r='14' fill='none' stroke={c.surfaceSubtle} strokeWidth='3' />
        <circle cx='18' cy='18' r='14' fill='none' stroke={color} strokeWidth='3' strokeDasharray={`${(score / 100) * circ} ${circ}`} strokeLinecap='round' style={{ transition: 'stroke-dasharray 0.6s ease' }} />
      </svg>
      <Box sx={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <Typography variant='body2' sx={{ fontWeight: 800, fontSize: '0.9286rem', color: moaviText(color) }}>{score}</Typography>
      </Box>
    </Box>
  )
}

/** 보호 점수 — RPO 준수 50% · 마지막 훈련(통과 100 / 실패 0 / 없음 50) 30% · 오류(그룹마다 10점 감점) 20% */
export function drScore(k, errors) {
  const rpo = k.protected ? (k.rpoOk / k.protected) * 100 : 0
  const drill = !k.lastDrill ? 50 : k.lastDrill.state === 'passed' ? 100 : 0
  return Math.round(rpo * 0.5 + drill * 0.3 + Math.max(0, 100 - errors * 10) * 0.2)
}

function MoaviDrWidget() {
  const ko = !String(useLocale()).startsWith('en')
  const L = TEXT[ko ? 'ko' : 'en']
  const theme = useTheme()
  const isDark = theme.palette.mode === 'dark'
  const c = widgetColors(isDark)
  const router = useRouter()
  const refreshInterval = useRefreshInterval(30000)
  const { hasFeature, loading: licenseLoading } = useLicense()
  const licensed = hasFeature(Features.MOAVI_REPLICA)
  const { data, isLoading } = useSWRFetch(licensed ? `/api/v1/moavi/dr?summary=1&lang=${ko ? 'ko' : 'en'}` : null, { refreshInterval })
  const go = () => router.push('/automation/site-recovery?tab=hypervisor')

  const shell = (children, center = false, extra = {}) => (
    <Box
      onClick={go}
      title={L.open}
      sx={{
        bgcolor: isDark ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.03)',
        border: '1px solid', borderColor: isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)',
        borderRadius: 'var(--proxcenter-card-radius)', p: 1.5, height: '100%', display: 'flex', flexDirection: 'column', overflow: 'hidden', cursor: 'pointer',
        ...(center && { alignItems: 'center', justifyContent: 'center' }),
        transition: 'border-color 0.2s, box-shadow 0.2s',
        '&:hover': { borderColor: isDark ? 'rgba(255,255,255,0.15)' : 'rgba(0,0,0,0.12)', boxShadow: isDark ? '0 2px 8px rgba(0,0,0,0.3)' : '0 2px 8px rgba(0,0,0,0.08)' },
        ...extra,
      }}
    >
      {children}
    </Box>
  )
  const title = (
    <Typography variant='caption' sx={{ color: 'text.secondary', fontWeight: 600, textTransform: 'uppercase', letterSpacing: 0.5, fontSize: '0.7143rem' }}>{L.title}</Typography>
  )

  if (!licenseLoading && !licensed) {
    return shell(<>
      <i className='ri-vip-crown-fill' style={{ fontSize: '2.2857rem', color: 'var(--mui-palette-warning-main)', marginBottom: 8 }} />
      <Typography variant='caption' sx={{ color: 'text.secondary' }}>Enterprise</Typography>
    </>, true)
  }
  if ((isLoading && !data) || licenseLoading) return shell(<CircularProgress size={24} sx={{ color: 'text.secondary' }} />, true)

  const k = data?.data?.kpis
  if (!k || k.protected === 0) {
    return shell(<>
      <Box sx={{ mb: 1.5 }}>{title}</Box>
      <Box sx={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
        <i className='ri-shield-flash-line' style={{ fontSize: '2rem', color: c.textFaint, marginBottom: 4 }} />
        <Typography variant='caption' sx={{ color: 'text.secondary' }}>{L.noJobs}</Typography>
      </Box>
    </>)
  }

  const late = k.protected - k.rpoOk
  const score = drScore(k, late)
  const rpoPct = Math.round((k.rpoOk / k.protected) * 100)
  const drillPct = k.lastDrill ? Math.round((k.lastDrill.passed / Math.max(1, k.lastDrill.vms)) * 100) : null
  const state = k.lastDrill?.state === 'failed' || rpoPct < 50 ? 'bad' : late > 0 ? 'warn' : 'ok'
  const stateColor = state === 'ok' ? 'success' : state === 'warn' ? 'warning' : 'error'
  const syncing = k.syncing ?? 0

  const cell = (value, label, color, bg) => (
    <Box sx={{ flex: 1, p: 0.75, borderRadius: 1, textAlign: 'center', bgcolor: bg }}>
      <Typography variant='h6' sx={{ fontWeight: 900, lineHeight: 1, color: moaviText(color), fontFamily: 'inherit', fontVariantNumeric: 'tabular-nums' }}>{value}</Typography>
      <Typography variant='caption' sx={{ color: c.textMuted, fontSize: '0.5714rem' }}>{label}</Typography>
    </Box>
  )

  return shell(<>
    <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 1.5 }}>
      {title}
      <Chip size='small' label={L[state]} color={stateColor} sx={{ height: 20, fontSize: '0.7143rem', fontWeight: 700 }} />
    </Box>
    <Stack spacing={1} sx={{ flex: 1 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, p: 1, borderRadius: 1, bgcolor: `${statColor(score, 80, 50)}10`, border: '1px solid', borderColor: `${statColor(score, 80, 50)}25` }}>
        <ScoreRing score={score} c={c} />
        <Box>
          <Typography variant='caption' sx={{ color: c.textMuted, fontSize: '0.6429rem', display: 'block' }}>{L.score}</Typography>
          <Typography variant='body2' sx={{ fontWeight: 700, lineHeight: 1.2 }}>{score >= 80 ? L.healthy : score >= 50 ? L.attention : L.critical}</Typography>
        </Box>
      </Box>
      <Stack direction='row' spacing={0.75}>
        {cell(`${rpoPct}%`, L.rpo, statColor(rpoPct, 90, 60), `${statColor(rpoPct, 90, 60)}12`)}
        {cell(drillPct === null ? '—' : `${drillPct}%`, L.drill, drillPct === null ? c.textFaint : statColor(drillPct, 100, 50), drillPct === null ? 'rgba(0,0,0,0.04)' : `${statColor(drillPct, 100, 50)}12`)}
      </Stack>
      <Stack direction='row' spacing={0.75}>
        {cell(k.protected, L.replicas, '#14B8A6', 'rgba(59,130,246,0.1)')}
        {cell(syncing, L.syncing, '#38BDF8', syncing > 0 ? 'rgba(99,102,241,0.15)' : 'rgba(99,102,241,0.06)')}
        {cell(late, L.errors, late > 0 ? '#DC2626' : c.textFaint, late > 0 ? 'rgba(239,68,68,0.15)' : 'rgba(239,68,68,0.06)')}
      </Stack>
    </Stack>
  </>)
}

export default React.memo(MoaviDrWidget)
