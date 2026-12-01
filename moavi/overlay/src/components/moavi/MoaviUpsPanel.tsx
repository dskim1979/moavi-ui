'use client'

// MOAVI: 모니터링 > 하드웨어 상태(BMC) 화면의 'UPS' 구역 — 등록된 UPS 의 전원·배터리·부하 (1분마다 새로 고침)
//  API: /api/v1/moavi/ups. 등록이 없으면 아무것도 그리지 않음
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useCallback, useEffect, useState } from 'react'

import { useLocale } from 'next-intl'
import { Box, Card, Chip, LinearProgress, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Typography } from '@mui/material'

const COLOR: Record<string, string> = { OK: '#16A34A', Warning: '#D97706', Critical: '#DC2626', none: '#64748b' }

const TEXT = {
  ko: {
    title: 'UPS', colStatus: '상태', colName: 'UPS', colPower: '전원', colBattery: '배터리', colRuntime: '남은 시간', colLoad: '부하', colInput: '입력 전압', colTemp: '온도',
    ok: '정상', warning: '주의', critical: '위험', unreachable: '응답 없음',
    source: { online: '정상 전원', battery: '배터리 운전', bypass: '바이패스', boost: '전압 보정(승압)', trim: '전압 보정(감압)', off: '출력 없음', other: '기타', unknown: '알 수 없음' } as Record<string, string>,
    replace: '교체 필요', min: (n: number) => `${n}분`,
  },
  en: {
    title: 'UPS', colStatus: 'Status', colName: 'UPS', colPower: 'Power', colBattery: 'Battery', colRuntime: 'Runtime', colLoad: 'Load', colInput: 'Input', colTemp: 'Temp',
    ok: 'OK', warning: 'Warning', critical: 'Critical', unreachable: 'Not responding',
    source: { online: 'Utility power', battery: 'On battery', bypass: 'Bypass', boost: 'Boost', trim: 'Trim', off: 'No output', other: 'Other', unknown: 'Unknown' } as Record<string, string>,
    replace: 'replace', min: (n: number) => `${n} min`,
  },
}

export default function MoaviUpsPanel() {
  const L = TEXT[useLocale() === 'en' ? 'en' : 'ko']
  const [data, setData] = useState<any>(null)
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch('/api/v1/moavi/ups')
      const j = await res.json().catch(() => null)
      if (res.ok && j && !j.error) setData(j)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
    const id = setInterval(load, 60_000)
    return () => clearInterval(id)
  }, [load])

  if (!data?.devices?.length) return null
  const label = (h: string) => (h === 'OK' ? L.ok : h === 'Warning' ? L.warning : h === 'Critical' ? L.critical : L.unreachable)

  return (
    <Card variant='outlined'>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, px: 2, py: 1.25 }}>
        <i className='ri-battery-charge-line' />
        <Typography fontWeight={700}>{L.title}</Typography>
      </Box>
      {loading && <LinearProgress />}
      <TableContainer>
        <Table size='small'>
          <TableHead>
            <TableRow>
              <TableCell>{L.colStatus}</TableCell>
              <TableCell>{L.colName}</TableCell>
              <TableCell>{L.colPower}</TableCell>
              <TableCell align='right'>{L.colBattery}</TableCell>
              <TableCell align='right'>{L.colRuntime}</TableCell>
              <TableCell align='right'>{L.colLoad}</TableCell>
              <TableCell align='right'>{L.colInput}</TableCell>
              <TableCell align='right'>{L.colTemp}</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {data.devices.map((d: any) => {
              const st = d.status
              const h = st ? st.health : 'none'
              return (
                <TableRow key={d.id}>
                  <TableCell><Chip size='small' label={label(h)} sx={{ height: 22, fontWeight: 700, color: '#fff', bgcolor: COLOR[h] || COLOR.none }} /></TableCell>
                  <TableCell>
                    <Typography variant='body2' fontWeight={600}>{d.name}</Typography>
                    <Typography variant='caption' color='text.secondary' component='div' noWrap>
                      {st ? [st.vendor, st.model].filter(Boolean).join(' ') : d.error}{d.location ? ` · ${d.location}` : ''}
                    </Typography>
                    {st?.issues?.length > 0 && <Typography variant='caption' sx={{ color: COLOR[h] }} component='div'>{st.issues.join(', ')}</Typography>}
                  </TableCell>
                  <TableCell sx={{ color: st?.source === 'battery' ? COLOR.Critical : undefined, fontWeight: st?.source === 'battery' ? 700 : undefined }}>{st ? L.source[st.source] || st.source : '—'}</TableCell>
                  <TableCell align='right'>
                    {st?.chargePct != null ? `${st.chargePct}%` : '—'}
                    {st?.replaceBattery && <Typography variant='caption' sx={{ color: COLOR.Warning, display: 'block' }}>{L.replace}</Typography>}
                  </TableCell>
                  <TableCell align='right'>{st?.runtimeMin != null ? L.min(st.runtimeMin) : '—'}</TableCell>
                  <TableCell align='right'>{st?.loadPct != null ? `${st.loadPct}%` : '—'}</TableCell>
                  <TableCell align='right'>{st?.inputVolts != null ? `${st.inputVolts} V` : '—'}</TableCell>
                  <TableCell align='right'>{st?.tempC != null ? `${st.tempC}°C` : '—'}</TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </TableContainer>
    </Card>
  )
}
