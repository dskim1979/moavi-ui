'use client'

// MOAVI: 인벤토리 노드 > 디스크 탭의 작은 표시 (rebrand-moavi.py 가 NodeTabs 에 패치로 붙임)
//  MoaviDiskFlag     — 상태 칸 앞: MOAVI 디스크 감시가 찾은 이상(SMART 임계값·불량 섹터·수명 기준 이하 등)이 있으면 경고 아이콘 + 내용
//  MoaviDiskLifeMark — 마모도 칸 뒤: 수명 값의 출처 (관리자 규칙으로 계산한 값이면 '추정'), 남은 수명·사용 시간·온도
//  값: disks route 에 붙인 moaviLife·moaviLifeSource·moaviLifeBasis·moaviAlarms·moaviHours·moaviTempC (lib/moavi/disks/view.ts)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useLocale } from 'next-intl'
import { Box, Tooltip, Typography } from '@mui/material'

const TEXT = {
  ko: {
    est: '추정', left: (n: number) => `남은 수명 ${n}%`, hours: (h: number) => `사용 ${h.toLocaleString()}시간 (약 ${(h / 8760).toFixed(1)}년)`, temp: (t: number) => `온도 ${t}°C`,
    rule: (b: string) => `관리자 지정 규칙으로 계산 (SMART ${b}) — 제조사 공식 값이 아님. 설정 > 하드웨어(BMC) > 디스크 수명 감시`,
    pve: 'Proxmox 가 SMART 로 계산한 값', smart: 'SMART 표준 값 (사용률)',
  },
  en: {
    est: 'est.', left: (n: number) => `${n}% life left`, hours: (h: number) => `${h.toLocaleString()} power-on hours (~${(h / 8760).toFixed(1)} years)`, temp: (t: number) => `${t}°C`,
    rule: (b: string) => `Calculated with an administrator rule (SMART ${b}) — not a vendor value. Settings > Hardware (BMC) > Disk life monitoring`,
    pve: 'Calculated by Proxmox from SMART', smart: 'SMART standard value (percentage used)',
  },
}

export function MoaviDiskFlag({ disk }: { disk: any }) {
  const alarms: { severity: string; text: string }[] = Array.isArray(disk?.moaviAlarms) ? disk.moaviAlarms : []
  if (!alarms.length) return null
  const crit = alarms.some(a => a.severity === 'critical')
  return (
    <Tooltip title={<Box sx={{ whiteSpace: 'pre-line' }}>{alarms.map(a => `${a.severity === 'critical' ? '●' : '▲'} ${a.text}`).join('\n')}</Box>}>
      <i className={crit ? 'ri-close-circle-fill' : 'ri-error-warning-fill'}
        style={{ fontSize: 16, marginRight: 4, verticalAlign: 'middle', color: `var(--mui-palette-${crit ? 'error' : 'warning'}-main)` }} />
    </Tooltip>
  )
}

export function MoaviDiskLifeMark({ disk }: { disk: any }) {
  const L = TEXT[useLocale() === 'en' ? 'en' : 'ko']
  if (disk?.moaviLife == null) return null
  const src = disk.moaviLifeSource
  const lines = [
    L.left(disk.moaviLife),
    src === 'rule' ? L.rule(disk.moaviLifeBasis || '') : src === 'pve' ? L.pve : L.smart,
    disk.moaviHours != null ? L.hours(disk.moaviHours) : '',
    disk.moaviTempC != null ? L.temp(disk.moaviTempC) : '',
  ].filter(Boolean)
  return (
    <Tooltip title={<Box sx={{ whiteSpace: 'pre-line' }}>{lines.join('\n')}</Box>}>
      <Typography variant='caption' color='text.secondary' sx={{ cursor: 'help', textDecoration: 'underline dotted' }}>
        {src === 'rule' ? L.est : <i className='ri-information-line' />}
      </Typography>
    </Tooltip>
  )
}
