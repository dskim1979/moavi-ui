'use client'

// MOAVI 하드웨어 상태 위젯 — /api/v1/moavi/hardware (BMC Redfish: iDRAC·iLO·XCC·Supermicro 등)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/dashboard/widgets/ 로 복사합니다. 수정은 moavi/overlay 에서.

import React from 'react'

import Link from 'next/link'
import { useLocale } from 'next-intl'
import { Box, Button, LinearProgress, Tooltip, Typography, useTheme } from '@mui/material'

import { useSWRFetch } from '@/hooks/useSWRFetch'
import { useRefreshInterval } from '@/hooks/useRefreshInterval'

import { widgetColors } from './themeColors'

const TEXT = {
  ko: {
    total: '전체 서버', ok: '정상', warn: '경고·위험', down: '연결 실패', power: '소비 전력',
    none: '등록된 BMC가 없습니다', noneHint: 'iDRAC·iLO 등 서버 관리 포트(BMC)를 등록하면 하드웨어 상태가 표시됩니다',
    register: 'BMC 등록', server: '서버', state: '상태', temp: '최고 온도', fan: '팬', psu: '전원', watts: '전력',
    on: '켜짐', off: '꺼짐', error: '하드웨어 정보를 불러오지 못했습니다', unreachable: '연결 실패',
    health: { OK: '정상', Warning: '경고', Critical: '위험', Unknown: '확인 불가' },
  },
  en: {
    total: 'Servers', ok: 'Healthy', warn: 'Warn/Crit', down: 'Unreachable', power: 'Power',
    none: 'No BMC registered', noneHint: 'Register server management ports (iDRAC, iLO…) to see hardware health',
    register: 'Register BMC', server: 'Server', state: 'State', temp: 'Max temp', fan: 'Fans', psu: 'PSU', watts: 'Power',
    on: 'On', off: 'Off', error: 'Failed to load hardware data', unreachable: 'Unreachable',
    health: { OK: 'Healthy', Warning: 'Warning', Critical: 'Critical', Unknown: 'Unknown' },
  },
}

const HEALTH_COLOR = { OK: '#16A34A', Warning: '#D97706', Critical: '#DC2626', Unknown: '#94A3B8' } // 대시보드 위젯 공통 상태 색
const GRID = 'minmax(130px,1.7fr) 64px 70px 58px 58px 62px'

function Stat({ label, value, color, c }) {
  return (
    <Box sx={{ flex: 1, minWidth: 0, px: 1.25, py: 0.75, borderRadius: 1, bgcolor: c.surfaceHover }}>
      <Typography sx={{ fontSize: '0.68rem', color: 'text.secondary', fontWeight: 700, whiteSpace: 'nowrap' }}>{label}</Typography>
      <Typography noWrap sx={{ fontSize: '1.15rem', fontWeight: 800, lineHeight: 1.2, color, fontVariantNumeric: 'tabular-nums' }}>{value}</Typography>
    </Box>
  )
}

function countOk(items, pred = () => true) {
  const list = (items || []).filter(pred)
  return { ok: list.filter(x => x.health === 'OK' || x.health === 'Unknown').length, total: list.length, bad: list.find(x => x.health === 'Warning' || x.health === 'Critical') }
}

function MoaviHardwareWidget() {
  const locale = useLocale()
  const L = TEXT[String(locale).startsWith('ko') ? 'ko' : 'en']
  const theme = useTheme()
  const c = widgetColors(theme.palette.mode === 'dark')
  const refreshInterval = useRefreshInterval(60000)
  const { data, error, isLoading } = useSWRFetch('/api/v1/moavi/hardware', { refreshInterval })

  if (isLoading && !data) return <Box sx={{ p: 2 }}><LinearProgress /></Box>
  if (error || data?.error) return <Box sx={{ p: 2, fontSize: '0.8rem', opacity: 0.7 }}>{L.error}</Box>

  const s = data?.summary || {}
  const rows = [...(data?.servers || [])].sort((a, b) => {
    const rank = r => (!r.status ? 1 : { Critical: 0, Warning: 2, Unknown: 3, OK: 4 }[r.status.health] ?? 3)
    return rank(a) - rank(b) || a.name.localeCompare(b.name)
  })

  if (!rows.length) {
    return (
      <Box sx={{ height: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', textAlign: 'center', p: 2, opacity: 0.85 }}>
        <i className='ri-server-line' style={{ fontSize: 28, opacity: 0.5 }} />
        <Typography sx={{ fontSize: '0.85rem', fontWeight: 600, mt: 0.5 }}>{L.none}</Typography>
        <Typography sx={{ fontSize: '0.72rem', color: 'text.secondary', mb: 1 }}>{L.noneHint}</Typography>
        {data?.canManage && (
          <Button size='small' variant='outlined' component={Link} href='/settings?tab=hardware' startIcon={<i className='ri-add-line' />}>{L.register}</Button>
        )}
      </Box>
    )
  }

  return (
    <Box sx={{ height: '100%', display: 'flex', flexDirection: 'column', gap: 1, p: 1.25, overflow: 'hidden' }}>
      <Box sx={{ display: 'flex', gap: 1 }}>
        <Stat label={L.total} value={s.total ?? 0} color={theme.palette.primary.main} c={c} />
        <Stat label={L.ok} value={s.ok ?? 0} color={HEALTH_COLOR.OK} c={c} />
        <Stat label={L.warn} value={`${s.warning ?? 0} / ${s.critical ?? 0}`} color={(s.critical ? HEALTH_COLOR.Critical : s.warning ? HEALTH_COLOR.Warning : c.textSecondary)} c={c} />
        <Stat label={L.down} value={s.unreachable ?? 0} color={s.unreachable ? HEALTH_COLOR.Critical : c.textSecondary} c={c} />
        <Stat label={L.power} value={s.powerWatts ? `${Math.round(s.powerWatts).toLocaleString()} W` : '—'} color={c.textSecondary} c={c} />
      </Box>

      <Box sx={{ flex: 1, minHeight: 0, overflowY: 'auto' }}>
        <Box sx={{ display: 'grid', gridTemplateColumns: GRID, columnGap: 1, px: 0.5, py: 0.5, fontSize: '0.68rem', fontWeight: 700, color: 'text.secondary', position: 'sticky', top: 0, bgcolor: 'background.paper', zIndex: 1 }}>
          <span>{L.server}</span><span>{L.state}</span><span>{L.temp}</span><span>{L.fan}</span><span>{L.psu}</span><span>{L.watts}</span>
        </Box>
        {rows.map(r => {
          const st = r.status
          const h = st ? st.health : null
          const color = st ? HEALTH_COLOR[h] : HEALTH_COLOR.Critical
          const hottest = st?.temps?.length ? st.temps.reduce((a, b) => ((b.value ?? -1) > (a.value ?? -1) ? b : a)) : null
          const fans = countOk(st?.fans)
          const psus = countOk(st?.psus, p => p.present)
          const tip = st
            ? [
                `${st.vendor}${st.bmcFirmware ? ` (fw ${st.bmcFirmware})` : ''} · ${r.host}`,
                [st.manufacturer, st.model].filter(Boolean).join(' ') + (st.serial ? ` · S/N ${st.serial}` : ''),
                st.cpu?.count ? `CPU ${st.cpu.count}× ${st.cpu.model}` : '',
                st.memory?.totalGiB ? `메모리 ${st.memory.totalGiB} GiB` : '',
                ...(st.issues?.length ? ['', ...st.issues.map(i => `⚠ ${i}`)] : []),
              ].filter(x => x !== '').join('\n')
            : `${r.host}\n${r.error || L.unreachable}`
          return (
            <Tooltip key={r.id} title={<Box sx={{ whiteSpace: 'pre-line', fontSize: '0.75rem' }}>{tip}</Box>} placement='top-start'>
              <Box sx={{ display: 'grid', gridTemplateColumns: GRID, columnGap: 1, alignItems: 'center', px: 0.5, py: 0.75, fontSize: '0.78rem', borderTop: '1px solid', borderColor: 'divider' }}>
                <Box sx={{ minWidth: 0, display: 'flex', alignItems: 'center', gap: 0.75 }}>
                  <Box sx={{ width: 8, height: 8, flexShrink: 0, borderRadius: '50%', bgcolor: color, boxShadow: h && h !== 'OK' ? `0 0 0 3px ${color}33` : 'none' }} />
                  <Box sx={{ minWidth: 0 }}>
                    <Typography noWrap sx={{ fontSize: '0.8rem', fontWeight: 700 }}>{r.name}</Typography>
                    <Typography noWrap sx={{ fontSize: '0.68rem', color: 'text.secondary' }}>
                      {st ? [st.vendor.replace(/^(Dell|HPE|Lenovo|Fujitsu|Huawei) /, ''), st.model].filter(Boolean).join(' · ') : r.error || L.unreachable}
                    </Typography>
                  </Box>
                </Box>
                <Box>
                  {st ? (
                    <>
                      <Typography sx={{ fontSize: '0.74rem', fontWeight: 700, color }}>{L.health[h] || h}</Typography>
                      <Typography sx={{ fontSize: '0.66rem', color: 'text.secondary' }}>{/on/i.test(st.powerState) ? L.on : /off/i.test(st.powerState) ? L.off : st.powerState || '—'}</Typography>
                    </>
                  ) : (
                    <Typography sx={{ fontSize: '0.72rem', fontWeight: 700, color: HEALTH_COLOR.Critical }}>{L.unreachable}</Typography>
                  )}
                </Box>
                <Typography noWrap sx={{ fontSize: '0.72rem', fontVariantNumeric: 'tabular-nums', color: hottest && hottest.health !== 'OK' && hottest.health !== 'Unknown' ? HEALTH_COLOR[hottest.health] : 'inherit', opacity: hottest ? 1 : 0.45 }}>
                  {hottest ? `${Math.round(hottest.value)}°C` : '—'}
                </Typography>
                <Typography sx={{ fontSize: '0.72rem', fontVariantNumeric: 'tabular-nums', color: fans.bad ? HEALTH_COLOR[fans.bad.health] : 'inherit', opacity: fans.total ? 1 : 0.45 }}>
                  {fans.total ? `${fans.ok}/${fans.total}` : '—'}
                </Typography>
                <Typography sx={{ fontSize: '0.72rem', fontVariantNumeric: 'tabular-nums', color: psus.bad ? HEALTH_COLOR[psus.bad.health] : 'inherit', opacity: psus.total ? 1 : 0.45 }}>
                  {psus.total ? `${psus.ok}/${psus.total}` : '—'}
                </Typography>
                <Typography sx={{ fontSize: '0.72rem', fontVariantNumeric: 'tabular-nums', opacity: st?.powerWatts ? 1 : 0.45 }}>
                  {st?.powerWatts ? `${Math.round(st.powerWatts)} W` : '—'}
                </Typography>
              </Box>
            </Tooltip>
          )
        })}
      </Box>
    </Box>
  )
}

export default React.memo(MoaviHardwareWidget)
