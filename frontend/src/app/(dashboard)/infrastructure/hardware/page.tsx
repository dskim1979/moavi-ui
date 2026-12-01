'use client'

// MOAVI 하드웨어 상태 화면 — 모니터링·보고 > 하드웨어 상태 (BMC) (한국어·영문)
//  등록된 서버 BMC(Redfish)의 종합 상태·온도·팬·전원·소비 전력, 이상 항목(원인), BMC 이벤트 로그, 최근 감시 기록 — 보기 전용
//  데이터: GET /api/v1/moavi/hardware (대시보드 위젯·감시와 같은 캐시, 노드 조회 권한 범위). 60초마다 다시 읽음
//  BMC 등록·변경·감시 설정은 관리자에게만 'BMC 관리' 버튼 → 설정 > 하드웨어(BMC)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/(dashboard)/infrastructure/hardware/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { Fragment, useCallback, useEffect, useState } from 'react'

import Link from 'next/link'
import { useLocale } from 'next-intl'
import {
  Alert, Box, Button, Card, CardContent, Chip, Collapse, IconButton, LinearProgress, Table, TableBody, TableCell, TableContainer,
  TableHead, TableRow, ToggleButton, ToggleButtonGroup, Tooltip, Typography,
} from '@mui/material'

import { usePageTitle } from '@/contexts/PageTitleContext'
import MoaviUpsPanel from '@/components/moavi/MoaviUpsPanel'
import MoaviDiskPanel from '@/components/moavi/MoaviDiskPanel'

const TEXT = {
  ko: {
    title: '하드웨어 상태 (BMC)', subtitle: 'BMC(iDRAC·iLO·XCC·Redfish) 기반 하드웨어 상태·감시 기록',
    total: '서버', ok: '정상', warning: '주의', critical: '위험', unreachable: '응답 없음', unknown: '확인 불가', power: '소비 전력 합계',
    all: '전체', problems: '이상만', list: '서버', manage: 'BMC 관리', refresh: '새로 고침',
    colStatus: '상태', colServer: '서버', colNode: '연결 노드', colModel: '모델', colTemp: '최고 온도', colFan: '팬', colPsu: '전원', colWatt: '전력', colChecked: '확인',
    notLinked: '연결 안 됨', issues: '이상 항목', sensors: '온도 센서', psus: '전원공급장치', log: 'BMC 이벤트 로그', info: 'BMC 정보',
    storage: '저장 장치', drives: (n: number) => `디스크 ${n}개`, volume: '볼륨', predicted: '고장 예측',
    nics: '네트워크(NIC) 링크', linkUp: '연결', linkDown: '끊김', linkUnknown: '알 수 없음',
    noIssue: '이상 없음', fw: 'BMC 펌웨어', bios: 'BIOS', serial: '시리얼', powerState: '전원 상태', host: 'BMC 주소',
    events: '최근 감시 기록', noEvents: '기록이 없습니다', kind: { new: '발생', escalated: '등급 상승', recovered: '복구' },
    monitorOn: (t: string) => `감시 중 · 마지막 확인 ${t}`, monitorOff: '하드웨어 감시가 꺼져 있습니다',
    empty: '등록된 서버 BMC 가 없습니다.', emptyAdmin: 'BMC 등록 시 온도·팬·전원 상태·고장 징후 표시.', emptyUser: '관리자에게 BMC 등록을 요청하세요.',
    register: 'BMC 등록', noneProblem: '이상이 있는 서버가 없습니다.', err: '오류', openNode: '인벤토리에서 노드 열기',
  },
  en: {
    title: 'Hardware Health (BMC)', subtitle: 'Server hardware status and monitoring history from BMCs (iDRAC, iLO, XCC, Redfish)',
    total: 'Servers', ok: 'OK', warning: 'Warning', critical: 'Critical', unreachable: 'Not responding', unknown: 'Unknown', power: 'Total power',
    all: 'All', problems: 'Problems only', list: 'Servers', manage: 'Manage BMCs', refresh: 'Refresh',
    colStatus: 'Status', colServer: 'Server', colNode: 'Linked node', colModel: 'Model', colTemp: 'Max temp', colFan: 'Fans', colPsu: 'PSU', colWatt: 'Power', colChecked: 'Checked',
    notLinked: 'Not linked', issues: 'Problems', sensors: 'Temperature sensors', psus: 'Power supplies', log: 'BMC event log', info: 'BMC info',
    storage: 'Storage', drives: (n: number) => `${n} drive(s)`, volume: 'Volume', predicted: 'failure predicted',
    nics: 'Network (NIC) links', linkUp: 'up', linkDown: 'down', linkUnknown: 'unknown',
    noIssue: 'No problems', fw: 'BMC firmware', bios: 'BIOS', serial: 'Serial', powerState: 'Power state', host: 'BMC address',
    events: 'Recent monitoring history', noEvents: 'No records', kind: { new: 'New', escalated: 'Escalated', recovered: 'Recovered' },
    monitorOn: (t: string) => `Monitoring · last check ${t}`, monitorOff: 'Hardware monitoring is off',
    empty: 'No server BMCs are registered.', emptyAdmin: 'Register BMCs to see server temperatures, fans, power and failure signs here.', emptyUser: 'Ask an administrator to register BMCs.',
    register: 'Register BMC', noneProblem: 'No servers have problems.', err: 'Error', openNode: 'Open node in inventory',
  },
}
type Txt = typeof TEXT.ko

const COLOR: Record<string, string> = { OK: '#22c55e', Warning: '#ff9800', Critical: '#f44336', Unknown: '#94a3b8', none: '#64748b' }
const healthOf = (r: any) => (r.status ? r.status.health : 'none')
const RANK: Record<string, number> = { Critical: 0, none: 1, Warning: 2, Unknown: 3, OK: 4 }

function HealthChip({ h, L }: { h: string; L: Txt }) {
  const label = h === 'OK' ? L.ok : h === 'Warning' ? L.warning : h === 'Critical' ? L.critical : h === 'none' ? L.unreachable : L.unknown
  return <Chip size='small' label={label} sx={{ height: 22, fontWeight: 700, color: '#fff', bgcolor: COLOR[h] || COLOR.Unknown }} />
}

function Stat({ label, value, color }: { label: string; value: any; color?: string }) {
  return (
    <Card variant='outlined' sx={{ flex: '1 1 130px' }}>
      <CardContent sx={{ py: 1.5, '&:last-child': { pb: 1.5 } }}>
        <Typography variant='caption' color='text.secondary' fontWeight={700}>{label}</Typography>
        <Typography variant='h5' fontWeight={800} sx={{ color }}>{value}</Typography>
      </CardContent>
    </Card>
  )
}

const maxTemp = (st: any) => {
  const v = (st?.temps || []).map((t: any) => t.value).filter((x: any) => typeof x === 'number')
  return v.length ? Math.max(...v) : null
}
const okCount = (list: any[] = [], f: (x: any) => boolean = x => x.health === 'OK') => `${list.filter(f).length}/${list.length}`

function Detail({ r, L }: { r: any; L: Txt }) {
  const st = r.status
  return (
    <Box sx={{ p: 2, display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' }, bgcolor: 'action.hover' }}>
      <Box>
        <Typography variant='subtitle2' fontWeight={700} sx={{ mb: 0.5 }}>{L.issues}</Typography>
        {r.error && <Alert severity='error' sx={{ py: 0, mb: 1 }}>{r.error}</Alert>}
        {st?.issues?.length
          ? st.issues.map((x: string, i: number) => <Typography key={i} variant='body2' sx={{ lineHeight: 1.6 }}>• {x}</Typography>)
          : !r.error && <Typography variant='body2' color='text.secondary'>{L.noIssue}</Typography>}
        {st?.log?.length > 0 && (
          <>
            <Typography variant='subtitle2' fontWeight={700} sx={{ mt: 1.5, mb: 0.5 }}>{L.log}</Typography>
            <Box sx={{ p: 1, borderRadius: 1, bgcolor: 'background.paper', fontFamily: 'monospace', fontSize: 12, whiteSpace: 'pre-wrap', maxHeight: 200, overflow: 'auto' }}>
              {st.log.join('\n')}
            </Box>
          </>
        )}
      </Box>
      <Box>
        {st && (
          <>
            <Typography variant='subtitle2' fontWeight={700} sx={{ mb: 0.5 }}>{L.sensors}</Typography>
            <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75, mb: 1.5 }}>
              {(st.temps || []).map((t: any) => (
                <Chip key={t.name} size='small' variant='outlined' label={`${t.name} ${t.value ?? '—'}${t.value != null ? '°C' : ''}`}
                  sx={{ borderColor: t.health === 'OK' ? 'divider' : COLOR[t.health], color: t.health === 'OK' ? 'text.primary' : COLOR[t.health] }} />
              ))}
            </Box>
            <Typography variant='subtitle2' fontWeight={700} sx={{ mb: 0.5 }}>{L.psus}</Typography>
            <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75, mb: 1.5 }}>
              {(st.psus || []).map((p: any) => (
                <Chip key={p.name} size='small' variant='outlined' label={`${p.name}${p.watts != null ? ` ${p.watts}W` : ''}`}
                  sx={{ borderColor: p.health === 'OK' ? 'divider' : COLOR[p.health], color: p.health === 'OK' ? 'text.primary' : COLOR[p.health] }} />
              ))}
            </Box>
            {st.storage?.length > 0 && (
              <>
                <Typography variant='subtitle2' fontWeight={700} sx={{ mb: 0.5 }}>{L.storage}</Typography>
                <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5, mb: 1.5 }}>
                  {st.storage.map((s: any) => (
                    <Box key={s.name}>
                      <Chip size='small' variant='outlined' label={`${s.name} · ${L.drives(s.drives)}`}
                        sx={{ borderColor: s.health === 'OK' || s.health === 'Unknown' ? 'divider' : COLOR[s.health], color: s.health === 'OK' || s.health === 'Unknown' ? 'text.primary' : COLOR[s.health] }} />
                      {(s.bad || []).map((b: any) => (
                        <Typography key={`${b.kind}:${b.name}`} variant='body2' sx={{ ml: 1, color: COLOR[b.health] || 'text.primary' }}>
                          • {b.kind === 'volume' ? `${L.volume} ` : ''}{b.name} {b.health}{b.predicted ? ` (${L.predicted})` : ''}
                        </Typography>
                      ))}
                    </Box>
                  ))}
                </Box>
              </>
            )}
            {st.nics?.length > 0 && (
              <>
                <Typography variant='subtitle2' fontWeight={700} sx={{ mb: 0.5 }}>{L.nics}</Typography>
                <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75, mb: 1.5 }}>
                  {st.nics.map((n: any) => (
                    <Chip key={n.id} size='small' variant='outlined'
                      label={`${n.name} ${n.link === 'up' ? L.linkUp : n.link === 'down' ? L.linkDown : L.linkUnknown}${n.link === 'up' && n.speedMbps ? ` ${n.speedMbps >= 1000 ? `${n.speedMbps / 1000}G` : `${n.speedMbps}M`}` : ''}`}
                      sx={{ borderColor: n.link === 'up' ? COLOR.OK : 'divider', color: n.link === 'up' ? 'text.primary' : 'text.secondary' }} />
                  ))}
                </Box>
              </>
            )}
            <Typography variant='subtitle2' fontWeight={700} sx={{ mb: 0.5 }}>{L.info}</Typography>
            <Box sx={{ display: 'grid', gridTemplateColumns: 'auto 1fr', columnGap: 2, rowGap: 0.25, fontSize: 13 }}>
              {[[L.host, r.host], [L.fw, `${st.vendor || ''} ${st.bmcModel || ''} ${st.bmcFirmware || ''}`.trim()], [L.bios, st.biosVersion], [L.serial, st.serial], [L.powerState, st.powerState]]
                .filter(([, v]) => v)
                .map(([k, v]) => (
                  <Fragment key={k}>
                    <Typography variant='body2' color='text.secondary'>{k}</Typography>
                    <Typography variant='body2' sx={{ wordBreak: 'break-all' }}>{v}</Typography>
                  </Fragment>
                ))}
            </Box>
          </>
        )}
      </Box>
    </Box>
  )
}

export default function MoaviHardwarePage() {
  const en = useLocale() === 'en'
  const L = TEXT[en ? 'en' : 'ko']
  const { setPageInfo } = usePageTitle()
  const [data, setData] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [filter, setFilter] = useState('all')
  const [open, setOpen] = useState<Record<string, boolean>>({})

  useEffect(() => {
    setPageInfo(L.title, L.subtitle, 'ri-heart-pulse-line')
    return () => setPageInfo('', '', '')
  }, [setPageInfo, L])

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch('/api/v1/moavi/hardware')
      const j = await res.json().catch(() => ({}))
      if (!res.ok || j?.error) throw new Error(j?.error || `${L.err} (${res.status})`)
      setData(j)
      setError('')
    } catch (e: any) {
      setError(e?.message || String(e))
    } finally {
      setLoading(false)
    }
  }, [L])

  useEffect(() => {
    load()
    const id = setInterval(load, 60_000)
    return () => clearInterval(id)
  }, [load])

  const fmt = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString(en ? 'en-US' : 'ko-KR', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—')
  const s = data?.summary || {}
  const rows: any[] = [...(data?.servers || [])].sort((a, b) => RANK[healthOf(a)] - RANK[healthOf(b)] || String(a.name).localeCompare(String(b.name)))
  const shown = filter === 'problems' ? rows.filter(r => healthOf(r) !== 'OK') : rows
  const events: any[] = [...(data?.events || [])].sort((a, b) => String(b.at).localeCompare(String(a.at)))

  if (data && !data.configured) {
    return (
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <MoaviUpsPanel />
      <MoaviDiskPanel />
      <Card variant='outlined'>
        <CardContent sx={{ textAlign: 'center', py: 6 }}>
          <i className='ri-heart-pulse-line' style={{ fontSize: 48, opacity: 0.3 }} />
          <Typography variant='h6' sx={{ mt: 1 }}>{L.empty}</Typography>
          <Typography variant='body2' color='text.secondary' sx={{ mb: 2 }}>{data.canManage ? L.emptyAdmin : L.emptyUser}</Typography>
          {data.canManage && <Button variant='contained' component={Link} href='/settings?tab=hardware' startIcon={<i className='ri-add-line' />}>{L.register}</Button>}
        </CardContent>
      </Card>
      </Box>
    )
  }

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <Box sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap' }}>
        <Stat label={L.total} value={s.total ?? '—'} />
        <Stat label={L.ok} value={s.ok ?? '—'} color={COLOR.OK} />
        <Stat label={L.warning} value={s.warning ?? '—'} color={s.warning ? COLOR.Warning : undefined} />
        <Stat label={L.critical} value={s.critical ?? '—'} color={s.critical ? COLOR.Critical : undefined} />
        <Stat label={L.unreachable} value={s.unreachable ?? '—'} color={s.unreachable ? COLOR.none : undefined} />
        <Stat label={L.power} value={s.powerWatts ? `${s.powerWatts.toLocaleString()} W` : '—'} />
      </Box>

      {error && <Alert severity='error'>{error}</Alert>}

      <Card variant='outlined'>
        <Box sx={{ display: 'flex', alignItems: 'center', px: 2, py: 1.25, gap: 1, flexWrap: 'wrap' }}>
          <Typography fontWeight={700}>{L.list}</Typography>
          <Typography variant='caption' color='text.secondary' sx={{ flex: 1 }}>
            {data?.monitor ? (data.monitor.enabled === false ? L.monitorOff : L.monitorOn(fmt(data.monitor.lastRunAt))) : ''}
          </Typography>
          <ToggleButtonGroup size='small' exclusive value={filter} onChange={(_, v) => v && setFilter(v)}>
            <ToggleButton value='all' sx={{ px: 1.5 }}>{L.all}</ToggleButton>
            <ToggleButton value='problems' sx={{ px: 1.5 }}>{L.problems}</ToggleButton>
          </ToggleButtonGroup>
          {data?.canManage && (
            <Button size='small' variant='outlined' component={Link} href='/settings?tab=hardware' startIcon={<i className='ri-settings-3-line' />}>{L.manage}</Button>
          )}
          <Tooltip title={L.refresh}>
            <span><IconButton size='small' onClick={load} disabled={loading}><i className='ri-refresh-line' /></IconButton></span>
          </Tooltip>
        </Box>
        {loading && <LinearProgress />}
        <TableContainer>
          <Table size='small'>
            <TableHead>
              <TableRow>
                <TableCell width={36} />
                <TableCell>{L.colStatus}</TableCell>
                <TableCell>{L.colServer}</TableCell>
                <TableCell>{L.colNode}</TableCell>
                <TableCell>{L.colModel}</TableCell>
                <TableCell align='right'>{L.colTemp}</TableCell>
                <TableCell align='right'>{L.colFan}</TableCell>
                <TableCell align='right'>{L.colPsu}</TableCell>
                <TableCell align='right'>{L.colWatt}</TableCell>
                <TableCell align='right'>{L.colChecked}</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {shown.map(r => {
                const st = r.status, h = healthOf(r), t = maxTemp(st), isOpen = !!open[r.id]
                return (
                  <Fragment key={r.id}>
                    <TableRow hover sx={{ cursor: 'pointer', '& > td': { borderBottom: isOpen ? 'none' : undefined } }} onClick={() => setOpen(o => ({ ...o, [r.id]: !o[r.id] }))}>
                      <TableCell><i className={isOpen ? 'ri-arrow-down-s-line' : 'ri-arrow-right-s-line'} /></TableCell>
                      <TableCell><HealthChip h={h} L={L} /></TableCell>
                      <TableCell>
                        <Typography variant='body2' fontWeight={600}>{r.name}</Typography>
                        {st?.issues?.length > 0 && <Typography variant='caption' sx={{ color: COLOR[h] || 'text.secondary' }} noWrap component='div'>{st.issues[0]}{st.issues.length > 1 ? ` ${en ? `+${st.issues.length - 1}` : `외 ${st.issues.length - 1}건`}` : ''}</Typography>}
                        {!st && r.error && <Typography variant='caption' color='text.secondary' noWrap component='div'>{r.error}</Typography>}
                      </TableCell>
                      <TableCell onClick={e => e.stopPropagation()}>
                        {r.node && r.connId
                          ? <Tooltip title={L.openNode}><Link href={`/infrastructure/inventory?selectType=node&selectId=${r.connId}:${r.node}`} style={{ color: 'var(--mui-palette-primary-main)' }}>{r.node}</Link></Tooltip>
                          : <Typography variant='caption' color='text.disabled'>{r.node || L.notLinked}</Typography>}
                      </TableCell>
                      <TableCell><Typography variant='body2' noWrap>{st ? `${st.manufacturer || ''} ${st.model || ''}`.trim() || '—' : '—'}</Typography></TableCell>
                      <TableCell align='right'>{t != null ? `${t}°C` : '—'}</TableCell>
                      <TableCell align='right'>{st?.fans?.length ? okCount(st.fans) : '—'}</TableCell>
                      <TableCell align='right'>{st?.psus?.length ? okCount(st.psus, (p: any) => p.present !== false && p.health === 'OK') : '—'}</TableCell>
                      <TableCell align='right'>{st?.powerWatts != null ? `${st.powerWatts} W` : '—'}</TableCell>
                      <TableCell align='right'><Typography variant='caption' color='text.secondary'>{fmt(r.checkedAt)}</Typography></TableCell>
                    </TableRow>
                    <TableRow>
                      <TableCell colSpan={10} sx={{ p: 0, borderBottom: isOpen ? undefined : 'none' }}>
                        <Collapse in={isOpen} unmountOnExit><Detail r={r} L={L} /></Collapse>
                      </TableCell>
                    </TableRow>
                  </Fragment>
                )
              })}
              {data && !shown.length && (
                <TableRow><TableCell colSpan={10} sx={{ textAlign: 'center', py: 3, color: 'text.secondary' }}>{L.noneProblem}</TableCell></TableRow>
              )}
            </TableBody>
          </Table>
        </TableContainer>
      </Card>

      <MoaviUpsPanel />
      <MoaviDiskPanel />

      <Card variant='outlined'>
        <Box sx={{ px: 2, py: 1.25 }}><Typography fontWeight={700}>{L.events}</Typography></Box>
        <TableContainer sx={{ maxHeight: 360 }}>
          <Table size='small' stickyHeader>
            <TableBody>
              {events.slice(0, 100).map((e, i) => (
                <TableRow key={`${e.at}-${e.serverId}-${i}`}>
                  <TableCell sx={{ whiteSpace: 'nowrap', width: 120 }}><Typography variant='caption' color='text.secondary'>{fmt(e.at)}</Typography></TableCell>
                  <TableCell sx={{ width: 100 }}>
                    <Chip size='small' variant='outlined' label={(L.kind as any)[e.kind] || e.kind}
                      sx={{ height: 20, fontSize: 11, borderColor: e.kind === 'recovered' ? COLOR.OK : e.severity === 'critical' ? COLOR.Critical : COLOR.Warning, color: e.kind === 'recovered' ? COLOR.OK : e.severity === 'critical' ? COLOR.Critical : COLOR.Warning }} />
                  </TableCell>
                  <TableCell sx={{ whiteSpace: 'nowrap', width: 160 }}><Typography variant='body2' fontWeight={600}>{e.name}</Typography></TableCell>
                  <TableCell><Typography variant='body2'>{e.text}</Typography></TableCell>
                </TableRow>
              ))}
              {!events.length && <TableRow><TableCell sx={{ textAlign: 'center', py: 3, color: 'text.secondary' }}>{L.noEvents}</TableCell></TableRow>}
            </TableBody>
          </Table>
        </TableContainer>
      </Card>
    </Box>
  )
}
