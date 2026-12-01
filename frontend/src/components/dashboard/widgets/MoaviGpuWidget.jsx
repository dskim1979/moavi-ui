'use client'

// MOAVI GPU 모니터링 위젯 — /api/v1/moavi/gpu (탐지·할당·게스트 nvidia-smi 사용률)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/dashboard/widgets/ 로 복사합니다. 수정은 moavi/overlay 에서.

import React from 'react'

import { useLocale } from 'next-intl'
import { Box, LinearProgress, Tooltip, Typography, useTheme } from '@mui/material'

import { useLicense } from '@/contexts/LicenseContext'
import { useSWRFetch } from '@/hooks/useSWRFetch'
import { MOAVI_ENTERPRISE_FEATURE } from '@/lib/moavi/edition'
import { useRefreshInterval } from '@/hooks/useRefreshInterval'

import { widgetColors } from './themeColors'

const TEXT = {
  ko: {
    total: '전체 GPU', assigned: '할당', idle: '유휴', avg: '평균 사용률',
    none: '탐지된 GPU가 없습니다', noneHint: 'NVIDIA·AMD GPU가 장착된 노드가 연결되면 표시됩니다',
    unassigned: '미할당', gpu: 'GPU', vm: 'VM', util: '사용률', mem: '메모리', temp: '온도',
    enterprise: 'GPU 관리는 Enterprise 기능입니다',
    error: 'GPU 정보를 불러오지 못했습니다', partial: '일부 클러스터 조회 실패',
  },
  en: {
    total: 'Total GPUs', assigned: 'Assigned', idle: 'Idle', avg: 'Avg. utilization',
    none: 'No GPUs detected', noneHint: 'GPUs appear here once a node with NVIDIA or AMD GPUs is connected',
    unassigned: 'Unassigned', gpu: 'GPU', vm: 'VM', util: 'Util', mem: 'Memory', temp: 'Temp',
    enterprise: 'GPU management is an Enterprise feature',
    error: 'Failed to load GPU data', partial: 'Some clusters could not be queried',
  },
}

function utilColor(v) {
  if (v === null || v === undefined) return 'inherit'
  if (v >= 90) return '#DC2626'
  if (v >= 70) return '#D97706'
  return '#1668E3' // 사용률 보통은 블루 (대시보드 위젯 공통)
}

function shortModel(name) {
  return String(name || '')
    .replace(/^.*\[(.+)\]$/, '$1')        // "GA102GL [RTX A6000]" → "RTX A6000"
    .replace(/NVIDIA Corporation\s*/i, '')
    .trim()
}

function Stat({ label, value, color, c }) {
  return (
    <Box sx={{ flex: 1, minWidth: 0, px: 1.25, py: 0.75, borderRadius: 1, bgcolor: c.surfaceHover }}>
      <Typography sx={{ fontSize: '0.68rem', color: 'text.secondary', fontWeight: 700, whiteSpace: 'nowrap' }}>{label}</Typography>
      <Typography sx={{ fontSize: '1.15rem', fontWeight: 800, lineHeight: 1.2, color, fontVariantNumeric: 'tabular-nums' }}>
        {value}
      </Typography>
    </Box>
  )
}

function MoaviGpuWidget() {
  const locale = useLocale()
  const L = TEXT[String(locale).startsWith('ko') ? 'ko' : 'en']
  const theme = useTheme()
  const isDark = theme.palette.mode === 'dark'
  const c = widgetColors(isDark)
  const refreshInterval = useRefreshInterval(30000)
  // Enterprise 전용 — 커뮤니티판·라이선스 없음이면 조회하지 않고 안내만 (lib/moavi/edition.ts)
  const { hasFeature, loading: licenseLoading } = useLicense()
  const licensed = hasFeature(MOAVI_ENTERPRISE_FEATURE)
  const { data, error, isLoading } = useSWRFetch(licensed ? '/api/v1/moavi/gpu' : null, { refreshInterval })

  if (!licenseLoading && !licensed) {
    return <Box sx={{ p: 2, fontSize: '0.8rem', opacity: 0.7 }}>{L.enterprise}</Box>
  }
  if (isLoading && !data) {
    return <Box sx={{ p: 2 }}><LinearProgress /></Box>
  }
  if (error || data?.error) {
    return <Box sx={{ p: 2, fontSize: '0.8rem', opacity: 0.7 }}>{L.error}</Box>
  }

  const s = data?.summary || {}
  const gpus = data?.gpus || []

  return (
    <Box sx={{ height: '100%', display: 'flex', flexDirection: 'column', gap: 1, p: 1.25, overflow: 'hidden' }}>
      <Box sx={{ display: 'flex', gap: 1 }}>
        <Stat label={L.total} value={s.total ?? 0} color={theme.palette.primary.main} c={c} />
        <Stat label={L.assigned} value={s.assigned ?? 0} color={theme.palette.info.main} c={c} />
        <Stat label={L.idle} value={s.idle ?? 0} color={c.textSecondary} c={c} />
        <Stat label={L.avg} value={s.avgUtil === null || s.avgUtil === undefined ? '—' : `${s.avgUtil}%`} color={utilColor(s.avgUtil)} c={c} />
      </Box>

      {gpus.length === 0 ? (
        <Box sx={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', textAlign: 'center', opacity: 0.7 }}>
          <i className='ri-cpu-line' style={{ fontSize: 28, opacity: 0.5 }} />
          <Typography sx={{ fontSize: '0.85rem', fontWeight: 600, mt: 0.5 }}>{L.none}</Typography>
          <Typography sx={{ fontSize: '0.72rem', color: 'text.secondary' }}>{L.noneHint}</Typography>
        </Box>
      ) : (
        <Box sx={{ flex: 1, minHeight: 0, overflowY: 'auto' }}>
          <Box
            sx={{
              display: 'grid', gridTemplateColumns: 'minmax(120px,1.6fr) minmax(90px,1.2fr) minmax(90px,1.3fr) 70px 56px',
              columnGap: 1, px: 0.5, py: 0.5, fontSize: '0.68rem', fontWeight: 700, color: 'text.secondary',
              position: 'sticky', top: 0, bgcolor: 'background.paper', zIndex: 1,
            }}
          >
            <span>{L.gpu}</span><span>{L.vm}</span><span>{L.util}</span><span>{L.mem}</span><span>{L.temp}</span>
          </Box>
          {gpus.map(g => {
            // vGPU 는 VM 별 사용률 중 가장 높은 값 (GPU 전체 사용률은 호스트 드라이버에서만 보임)
            const vm = g.vgpus?.length ? g.vgpus.filter(v => v.metrics?.util !== null && v.metrics?.util !== undefined).sort((a, b) => b.metrics.util - a.metrics.util)[0] : null
            const m = g.metrics || vm?.metrics || null
            const note = g.metricsNote || (g.vgpus?.length && !vm ? g.vgpus[0].metricsNote : null)
            const memPct = m?.memTotalMiB ? Math.round((m.memUsedMiB / m.memTotalMiB) * 100) : null
            return (
              <Box
                key={`${g.connId}/${g.node}/${g.pciId}`}
                sx={{
                  display: 'grid', gridTemplateColumns: 'minmax(120px,1.6fr) minmax(90px,1.2fr) minmax(90px,1.3fr) 70px 56px',
                  columnGap: 1, alignItems: 'center', px: 0.5, py: 0.75, fontSize: '0.78rem',
                  borderTop: '1px solid', borderColor: 'divider',
                }}
              >
                <Tooltip title={`${g.vendor} ${g.model} · ${g.cluster} / ${g.node} · ${g.pciId}${g.iommuGroup !== null ? ` · IOMMU ${g.iommuGroup}` : ''}`}>
                  <Box sx={{ minWidth: 0 }}>
                    <Typography noWrap sx={{ fontSize: '0.8rem', fontWeight: 700 }}>{shortModel(g.model)}</Typography>
                    <Typography noWrap sx={{ fontSize: '0.68rem', color: 'text.secondary' }}>{g.node} · {g.pciId.replace(/^0000:/, '')}</Typography>
                  </Box>
                </Tooltip>
                <Box sx={{ minWidth: 0 }}>
                  {g.vm ? (
                    <Typography noWrap sx={{ fontSize: '0.78rem' }}>
                      <Box component='span' sx={{ display: 'inline-block', width: 7, height: 7, borderRadius: '50%', mr: 0.75, bgcolor: g.vm.status === 'running' ? '#16A34A' : c.textFaint }} />
                      {g.vm.name} <Box component='span' sx={{ color: 'text.secondary' }}>({g.vm.vmid})</Box>
                    </Typography>
                  ) : g.vgpus?.length ? (
                    <Tooltip title={g.vgpus.map(v => `${v.name} (${v.vmid}) · ${v.profile}`).join('\n')}>
                      <Typography noWrap sx={{ fontSize: '0.78rem' }}>
                        <Box component='span' sx={{ fontWeight: 700, color: '#7c3aed', mr: 0.5 }}>vGPU ×{g.vgpus.length}</Box>
                        <Box component='span' sx={{ color: 'text.secondary' }}>{g.vgpus.map(v => v.name).join(', ')}</Box>
                      </Typography>
                    </Tooltip>
                  ) : (
                    <Typography sx={{ fontSize: '0.75rem', color: 'text.secondary' }}>{L.unassigned}</Typography>
                  )}
                </Box>
                <Box sx={{ minWidth: 0 }}>
                  {m?.util !== null && m?.util !== undefined ? (
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
                      <LinearProgress
                        variant='determinate' value={Math.min(100, m.util)}
                        sx={{ flex: 1, height: 6, borderRadius: 3, bgcolor: c.surfaceSubtle, '& .MuiLinearProgress-bar': { bgcolor: utilColor(m.util) } }}
                      />
                      <Box component='span' sx={{ fontVariantNumeric: 'tabular-nums', fontSize: '0.72rem', minWidth: 30, textAlign: 'right' }}>{m.util}%</Box>
                    </Box>
                  ) : (
                    <Tooltip title={note || ''}>
                      <Typography noWrap sx={{ fontSize: '0.72rem', color: 'text.secondary' }}>{note || '—'}</Typography>
                    </Tooltip>
                  )}
                </Box>
                <Tooltip title={m?.memTotalMiB ? `${m.memUsedMiB} / ${m.memTotalMiB} MiB` : ''}>
                  <Typography sx={{ fontSize: '0.72rem', fontVariantNumeric: 'tabular-nums', opacity: memPct === null ? 0.45 : 1 }}>
                    {memPct === null ? '—' : `${memPct}%`}
                  </Typography>
                </Tooltip>
                <Typography sx={{ fontSize: '0.72rem', fontVariantNumeric: 'tabular-nums', color: m?.tempC >= 85 ? '#DC2626' : 'inherit', opacity: m?.tempC ? 1 : 0.45 }}>
                  {m?.tempC ? `${m.tempC}°C` : '—'}
                </Typography>
              </Box>
            )
          })}
        </Box>
      )}

      {data?.errors?.length > 0 && (
        <Tooltip title={data.errors.map(e => `${e.connection}: ${e.error}`).join('\n')}>
          <Typography sx={{ fontSize: '0.68rem', color: 'warning.main' }}>
            <i className='ri-error-warning-line' /> {L.partial}
          </Typography>
        </Tooltip>
      )}
    </Box>
  )
}

export default React.memo(MoaviGpuWidget)
