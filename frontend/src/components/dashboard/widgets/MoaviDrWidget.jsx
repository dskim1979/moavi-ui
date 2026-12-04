'use client'

// MOAVI '다른 하이퍼바이저 DR' 위젯 — VMware · XCP-ng 에서 Proxmox 로 복제한 VM 의 보호 상태 (/api/v1/moavi/dr?summary=1)
//  좁게(가로 5칸 이하): 복구 시점(RPO) 준수 링 · 마지막 훈련 · 다음 훈련 · 켜져 있는 테스트 VM
//  넓게: 숫자 4개 + 보호 그룹별 마지막 복제 · RPO · 훈련 결과
//  누르면 사이트 복구 > 다른 하이퍼바이저 보호로. Enterprise 전용
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/dashboard/widgets/ 로 복사합니다. 수정은 moavi/overlay 에서.

import React from 'react'

import { useLocale } from 'next-intl'
import { useRouter } from 'next/navigation'
import { Box, LinearProgress, Typography, useTheme } from '@mui/material'

import { Features, useLicense } from '@/contexts/LicenseContext'
import { useSWRFetch } from '@/hooks/useSWRFetch'
import { useRefreshInterval } from '@/hooks/useRefreshInterval'

import { widgetColors } from './themeColors'

const TEXT = {
  ko: {
    rpo: 'RPO 지키는 VM', protected: '보호 VM', rpoShort: 'RPO 준수', lastDrill: '마지막 훈련', nextDrill: '다음 훈련', tests: '테스트 VM',
    passed: '통과', failed: '실패', running: '진행 중', none: '없음', group: '보호 그룹', lastSync: '마지막 복제', drill: '훈련',
    empty: '보호 중인 VM 이 없습니다', emptyHint: 'VMware · XCP-ng VM 을 Proxmox 로 복제하면 표시됩니다',
    enterprise: '다른 하이퍼바이저 DR 은 Enterprise 기능입니다', error: 'DR 정보를 불러오지 못했습니다', open: '사이트 복구에서 보기',
    ago: s => (s < 3600 ? `${Math.max(1, Math.round(s / 60))}분 전` : s < 86400 ? `${Math.round(s / 3600)}시간 전` : `${Math.round(s / 86400)}일 전`),
  },
  en: {
    rpo: 'VMs within RPO', protected: 'Protected', rpoShort: 'RPO', lastDrill: 'Last drill', nextDrill: 'Next drill', tests: 'Test VMs',
    passed: 'Passed', failed: 'Failed', running: 'Running', none: 'none', group: 'Group', lastSync: 'Last sync', drill: 'Drill',
    empty: 'No protected VMs', emptyHint: 'Shown once VMware or XCP-ng VMs replicate to Proxmox',
    enterprise: 'DR for other hypervisors is an Enterprise feature', error: 'Failed to load DR data', open: 'Open in Site Recovery',
    ago: s => (s < 3600 ? `${Math.max(1, Math.round(s / 60))} min ago` : s < 86400 ? `${Math.round(s / 3600)} h ago` : `${Math.round(s / 86400)} d ago`),
  },
}

const GREEN = '#16A34A', AMBER = '#D97706', RED = '#DC2626'
const fmt = (iso, ko) => (iso ? new Date(iso).toLocaleString(ko ? 'ko-KR' : 'en-GB', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—')

function Ring({ ok, total, c }) {
  const pct = total ? ok / total : 0
  const color = !total ? c.textFaint : ok === total ? GREEN : pct >= 0.8 ? AMBER : RED
  const circ = 2 * Math.PI * 14
  return (
    <Box sx={{ position: 'relative', width: 56, height: 56, flexShrink: 0 }}>
      <svg viewBox='0 0 36 36' style={{ width: '100%', height: '100%', transform: 'rotate(-90deg)' }}>
        <circle cx='18' cy='18' r='14' fill='none' stroke={c.surfaceSubtle} strokeWidth='3' />
        <circle cx='18' cy='18' r='14' fill='none' stroke={color} strokeWidth='3' strokeDasharray={`${pct * circ} ${circ}`} strokeLinecap='round' />
      </svg>
    </Box>
  )
}

function Stat({ label, value, color, c }) {
  return (
    <Box sx={{ flex: 1, minWidth: 0, px: 1.25, py: 0.75, borderRadius: 1, bgcolor: c.surfaceHover }}>
      <Typography sx={{ fontSize: '0.68rem', color: 'text.secondary', fontWeight: 700, whiteSpace: 'nowrap' }}>{label}</Typography>
      <Typography sx={{ fontSize: '1.1rem', fontWeight: 800, lineHeight: 1.2, color }}>{value}</Typography>
    </Box>
  )
}

function Row({ label, value, color }) {
  return (
    <Box sx={{ display: 'flex', fontSize: '0.75rem', py: 0.25 }}>
      <Box component='span' sx={{ color: 'text.secondary' }}>{label}</Box>
      <Box sx={{ flex: 1 }} />
      <Box component='span' sx={{ color, fontWeight: 600 }}>{value}</Box>
    </Box>
  )
}

function MoaviDrWidget({ config }) {
  const ko = !String(useLocale()).startsWith('en')
  const L = TEXT[ko ? 'ko' : 'en']
  const theme = useTheme()
  const c = widgetColors(theme.palette.mode === 'dark')
  const router = useRouter()
  const refreshInterval = useRefreshInterval(30000)
  const { hasFeature, loading: licenseLoading } = useLicense()
  const licensed = hasFeature(Features.MOAVI_REPLICA)
  const { data, error, isLoading } = useSWRFetch(licensed ? `/api/v1/moavi/dr?summary=1&lang=${ko ? 'ko' : 'en'}` : null, { refreshInterval })
  const go = () => router.push('/automation/site-recovery?tab=hypervisor')

  if (!licenseLoading && !licensed) return <Box sx={{ p: 2, fontSize: '0.8rem', opacity: 0.7 }}>{L.enterprise}</Box>
  if (isLoading && !data) return <Box sx={{ p: 2 }}><LinearProgress /></Box>
  if (error || data?.error || !data?.data) return <Box sx={{ p: 2, fontSize: '0.8rem', opacity: 0.7 }}>{L.error}</Box>

  const { kpis: k, groups } = data.data
  const late = k.protected - k.rpoOk
  const ld = k.lastDrill
  const ldColor = !ld ? 'text.secondary' : ld.state === 'passed' ? GREEN : RED
  const wide = Number(config?.w ?? 0) >= 6

  if (k.protected === 0) {
    return (
      <Box onClick={go} sx={{ height: '100%', cursor: 'pointer', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', textAlign: 'center', p: 2, opacity: 0.75 }}>
        <i className='ri-shield-flash-line' style={{ fontSize: 28, opacity: 0.5 }} />
        <Typography sx={{ fontSize: '0.85rem', fontWeight: 600, mt: 0.5 }}>{L.empty}</Typography>
        <Typography sx={{ fontSize: '0.72rem', color: 'text.secondary' }}>{L.emptyHint}</Typography>
      </Box>
    )
  }

  const border = late > 0 || ld?.state === 'failed' ? `2px solid ${ld?.state === 'failed' ? RED : AMBER}` : '2px solid transparent'

  if (!wide) {
    return (
      <Box onClick={go} title={L.open} sx={{ height: '100%', cursor: 'pointer', p: 1.25, borderRadius: 1, border, display: 'flex', flexDirection: 'column', gap: 1, overflow: 'hidden' }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25 }}>
          <Ring ok={k.rpoOk} total={k.protected} c={c} />
          <Box>
            <Typography sx={{ fontSize: '1.3rem', fontWeight: 800, lineHeight: 1.1 }}>{k.rpoOk}/{k.protected}</Typography>
            <Typography sx={{ fontSize: '0.72rem', color: 'text.secondary' }}>{L.rpo}</Typography>
          </Box>
        </Box>
        <Box>
          <Row label={L.lastDrill} value={ld ? `${ld.state === 'passed' ? L.passed : L.failed} · ${fmt(ld.at, ko)}` : L.none} color={ldColor} />
          <Row label={L.nextDrill} value={k.nextDrillAt ? fmt(k.nextDrillAt, ko) : L.none} />
          <Row label={L.tests} value={k.testsRunning || 0} />
        </Box>
      </Box>
    )
  }

  return (
    <Box onClick={go} title={L.open} sx={{ height: '100%', cursor: 'pointer', p: 1.25, borderRadius: 1, border, display: 'flex', flexDirection: 'column', gap: 1, overflow: 'hidden' }}>
      <Box sx={{ display: 'flex', gap: 1 }}>
        <Stat label={L.protected} value={k.protected} color={theme.palette.primary.main} c={c} />
        <Stat label={L.rpoShort} value={`${k.rpoOk}/${k.protected}`} color={late ? AMBER : GREEN} c={c} />
        <Stat label={L.lastDrill} value={ld ? (ld.state === 'passed' ? L.passed : L.failed) : L.none} color={ldColor} c={c} />
        <Stat label={L.tests} value={k.testsRunning || 0} color={c.textSecondary} c={c} />
      </Box>
      <Box sx={{ flex: 1, minHeight: 0, overflowY: 'auto' }}>
        <Box sx={{ display: 'grid', gridTemplateColumns: '1.4fr 1fr 1fr 0.8fr', columnGap: 1, px: 0.5, py: 0.5, fontSize: '0.68rem', fontWeight: 700, color: 'text.secondary' }}>
          <span>{L.group}</span><span>{L.lastSync}</span><span>RPO</span><span>{L.drill}</span>
        </Box>
        {groups.map(g => {
          const ok = g.rpoOk === g.vms
          const age = g.lastSyncAt ? (Date.now() - Date.parse(g.lastSyncAt)) / 1000 : null
          return (
            <Box key={g.id} sx={{ display: 'grid', gridTemplateColumns: '1.4fr 1fr 1fr 0.8fr', columnGap: 1, alignItems: 'center', px: 0.5, py: 0.6, fontSize: '0.78rem', borderTop: '1px solid', borderColor: 'divider' }}>
              <Typography noWrap sx={{ fontSize: '0.78rem', fontWeight: 600 }}>{g.name}</Typography>
              <Box component='span' sx={{ color: ok ? undefined : AMBER }}>{age != null ? L.ago(age) : '—'}</Box>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
                <Box sx={{ flex: 1, height: 6, borderRadius: 3, bgcolor: c.surfaceSubtle, overflow: 'hidden' }}>
                  <Box sx={{ width: `${g.vms ? (g.rpoOk / g.vms) * 100 : 0}%`, height: '100%', bgcolor: ok ? GREEN : AMBER }} />
                </Box>
                <span>{g.rpoOk}/{g.vms}</span>
              </Box>
              <Box component='span' sx={{ color: g.drillRunning ? undefined : !g.lastDrill ? 'text.secondary' : g.lastDrill.state === 'passed' ? GREEN : RED }}>
                {g.drillRunning ? L.running : !g.lastDrill ? '—' : g.lastDrill.state === 'passed' ? L.passed : L.failed}
              </Box>
            </Box>
          )
        })}
      </Box>
    </Box>
  )
}

export default MoaviDrWidget
