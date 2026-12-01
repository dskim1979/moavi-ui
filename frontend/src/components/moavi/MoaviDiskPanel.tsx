'use client'

// MOAVI: 모니터링 > 하드웨어 상태(BMC) 화면의 '디스크 수명 (SMART)' 구역 — 노드별 디스크 남은 수명·SMART 상태 (5분마다 새로 고침)
//  API: /api/v1/moavi/disks (노드 조회 권한이 있는 노드만). 디스크 감시를 끄거나 디스크가 없으면 그리지 않음
//  남은 수명: 관리자 규칙으로 계산한 값은 '추정' 표시 (설정 > 하드웨어(BMC) > 디스크 수명 감시)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { Fragment, useCallback, useEffect, useState } from 'react'

import Link from 'next/link'
import { useLocale } from 'next-intl'
import { Box, Card, Chip, LinearProgress, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Tooltip, Typography } from '@mui/material'

const COLOR: Record<string, string> = { ok: '#16A34A', warning: '#D97706', critical: '#DC2626', unknown: '#64748b' }

const TEXT = {
  ko: {
    title: '디스크 수명 (SMART)', colStatus: '상태', colNode: '노드', colDisk: '디스크', colType: '종류', colLife: '남은 수명', colHours: '사용 시간', colTemp: '온도', colIssues: '이상 항목',
    ok: '정상', warning: '주의', critical: '위험', unknown: '확인 불가', est: '추정', none: '—', noSmart: 'SMART 정보 없음',
    years: (h: number) => `${h.toLocaleString()}시간 (${(h / 8760).toFixed(1)}년)`, readErr: '노드를 읽지 못함', manage: '감시 설정',
    ruleTip: (b: string) => `관리자 지정 규칙으로 계산 (SMART ${b}) — 제조사 공식 값이 아님`, pveTip: 'Proxmox 가 SMART 로 계산한 값', smartTip: 'SMART 표준 값 (사용률)',
    summary: (n: number, w: number, c: number) => `디스크 ${n}개${c ? ` · 위험 ${c}` : ''}${w ? ` · 주의 ${w}` : ''}`,
  },
  en: {
    title: 'Disk life (SMART)', colStatus: 'Status', colNode: 'Node', colDisk: 'Disk', colType: 'Type', colLife: 'Life left', colHours: 'Power-on', colTemp: 'Temp', colIssues: 'Issues',
    ok: 'OK', warning: 'Warning', critical: 'Critical', unknown: 'Unknown', est: 'est.', none: '—', noSmart: 'No SMART data',
    years: (h: number) => `${h.toLocaleString()} h (${(h / 8760).toFixed(1)} y)`, readErr: 'Could not read the node', manage: 'Monitoring settings',
    ruleTip: (b: string) => `Calculated with an administrator rule (SMART ${b}) — not a vendor value`, pveTip: 'Calculated by Proxmox from SMART', smartTip: 'SMART standard value (percentage used)',
    summary: (n: number, w: number, c: number) => `${n} disk(s)${c ? ` · ${c} critical` : ''}${w ? ` · ${w} warning` : ''}`,
  },
}


export default function MoaviDiskPanel() {
  const L = TEXT[useLocale() === 'en' ? 'en' : 'ko']
  const [data, setData] = useState<any>(null)
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch('/api/v1/moavi/disks')
      const j = await res.json().catch(() => null)
      if (res.ok && j && !j.error) setData(j)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
    const id = setInterval(load, 5 * 60_000)
    return () => clearInterval(id)
  }, [load])

  const nodes: any[] = data?.enabled ? data.nodes || [] : []
  const total = nodes.reduce((s, n) => s + (n.disks?.length || 0), 0)
  if (!nodes.length || (!total && !nodes.some(n => n.error))) return null
  const all = nodes.flatMap(n => n.disks || [])
  const crit = all.filter(d => d.state === 'critical').length
  const warn = all.filter(d => d.state === 'warning').length
  const label = (s: string) => (L as any)[s] || L.unknown
  const th = data?.thresholds || { warnPct: 20, critPct: 10 }
  const lifeColor = (p: number) => (p <= th.critPct ? COLOR.critical : p <= th.warnPct ? COLOR.warning : COLOR.ok)

  return (
    <Card variant='outlined'>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, px: 2, py: 1.25, flexWrap: 'wrap' }}>
        <i className='ri-hard-drive-2-line' />
        <Typography fontWeight={700}>{L.title}</Typography>
        <Typography variant='body2' color='text.secondary'>{L.summary(total, warn, crit)}</Typography>
        {data?.canManage && (
          <Typography variant='caption' component={Link} href='/settings?tab=hardware' sx={{ ml: 'auto', color: 'text.secondary' }}>{L.manage}</Typography>
        )}
      </Box>
      {loading && <LinearProgress />}
      <TableContainer>
        <Table size='small'>
          <TableHead>
            <TableRow>
              <TableCell>{L.colStatus}</TableCell>
              <TableCell>{L.colNode}</TableCell>
              <TableCell>{L.colDisk}</TableCell>
              <TableCell>{L.colType}</TableCell>
              <TableCell sx={{ minWidth: 150 }}>{L.colLife}</TableCell>
              <TableCell align='right'>{L.colHours}</TableCell>
              <TableCell align='right'>{L.colTemp}</TableCell>
              <TableCell>{L.colIssues}</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {nodes.map(n => (
              <Fragment key={`${n.connId}|${n.node}`}>
                {n.error && !n.disks?.length && (
                  <TableRow>
                    <TableCell><Chip size='small' label={L.unknown} sx={{ height: 22, fontWeight: 700, color: '#fff', bgcolor: COLOR.unknown }} /></TableCell>
                    <TableCell>{n.node}</TableCell>
                    <TableCell colSpan={6}><Typography variant='caption' color='text.secondary'>{L.readErr}: {n.error}</Typography></TableCell>
                  </TableRow>
                )}
                {(n.disks || []).map((d: any) => (
                  <TableRow key={d.key}>
                    <TableCell><Chip size='small' label={label(d.state)} sx={{ height: 22, fontWeight: 700, color: '#fff', bgcolor: COLOR[d.state] || COLOR.unknown }} /></TableCell>
                    <TableCell>
                      <Typography variant='body2' component={Link} href={`/infrastructure/inventory?selectType=node&selectId=${n.connId}:${n.node}`} sx={{ color: 'inherit', textDecoration: 'none', '&:hover': { textDecoration: 'underline' } }}>{n.node}</Typography>
                    </TableCell>
                    <TableCell>
                      <Typography variant='body2' fontWeight={600}>{d.devpath}</Typography>
                      <Typography variant='caption' color='text.secondary' component='div' noWrap sx={{ maxWidth: 260 }}>{[d.model, d.serial].filter(Boolean).join(' · ')}</Typography>
                    </TableCell>
                    <TableCell>{String(d.type || '').toUpperCase()}</TableCell>
                    <TableCell>
                      {d.lifePct != null ? (
                        <Tooltip title={d.lifeSource === 'rule' ? L.ruleTip(d.lifeBasis || '') : d.lifeSource === 'pve' ? L.pveTip : L.smartTip}>
                          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                            <LinearProgress variant='determinate' value={d.lifePct}
                              sx={{ width: 70, height: 8, borderRadius: 1, bgcolor: 'action.hover', '& .MuiLinearProgress-bar': { bgcolor: lifeColor(d.lifePct) } }} />
                            <Typography variant='body2' fontWeight={600}>{d.lifePct}%</Typography>
                            {d.lifeSource === 'rule' && <Typography variant='caption' color='text.secondary'>{L.est}</Typography>}
                          </Box>
                        </Tooltip>
                      ) : <Typography variant='caption' color='text.secondary'>{d.smartRead ? L.none : L.noSmart}</Typography>}
                    </TableCell>
                    <TableCell align='right' sx={{ whiteSpace: 'nowrap' }}>{d.hours != null ? L.years(d.hours) : L.none}</TableCell>
                    <TableCell align='right'>{d.tempC != null ? `${d.tempC}°C` : L.none}</TableCell>
                    <TableCell>
                      {d.alarms?.length ? d.alarms.map((a: any, i: number) => (
                        <Typography key={i} variant='caption' component='div' sx={{ color: a.severity === 'critical' ? COLOR.critical : COLOR.warning, lineHeight: 1.4 }}>
                          {a.severity === 'critical' ? '●' : '▲'} {a.text}
                        </Typography>
                      )) : <Typography variant='caption' color='text.secondary'>{L.none}</Typography>}
                    </TableCell>
                  </TableRow>
                ))}
              </Fragment>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
    </Card>
  )
}
