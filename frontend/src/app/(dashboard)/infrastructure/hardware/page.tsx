'use client'

// MOAVI 하드웨어 상태 화면 — 모니터링·보고 > 하드웨어 상태 (한국어·영문)
//  위: 하드웨어 요약 대시보드 — 종합 상태와 서버 BMC·UPS·디스크 수명 카드 (카드를 누르면 그 탭)
//  아래: 탭 — 서버 BMC(Redfish 종합 상태·온도·팬·전원·이상 항목·이벤트 로그) · UPS(MoaviUpsPanel) · 디스크 수명·SMART(MoaviDiskPanel) · 감시 기록
//  처음 탭: 이상이 있는 곳 → 없으면 등록된 BMC → 디스크. 탭은 주소(?tab=)에 남김
//  데이터: GET /api/v1/moavi/hardware · /ups · /disks (노드 조회 권한 범위, 대시보드 위젯·감시와 같은 캐시). 60초마다 다시 읽음 — 보기 전용
//  BMC·UPS·디스크 등록과 감시 설정은 관리자에게만 'BMC 관리'·'등록' 버튼 → 설정 > 하드웨어
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/(dashboard)/infrastructure/hardware/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { Fragment, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'

import Link from 'next/link'
import { useLocale } from 'next-intl'
import {
  Alert, Box, Button, Card, CardActionArea, CardContent, Chip, Collapse, IconButton, LinearProgress, Tab, Table, TableBody, TableCell, TableContainer,
  TableHead, TableRow, Tabs, ToggleButton, ToggleButtonGroup, Tooltip, Typography,
} from '@mui/material'

import { usePageTitle } from '@/contexts/PageTitleContext'
import MoaviUpsPanel from '@/components/moavi/MoaviUpsPanel'
import MoaviDiskPanel from '@/components/moavi/MoaviDiskPanel'
import { moaviText } from '@/lib/moavi/theme/readableColor'

const TEXT = {
  ko: {
    title: '하드웨어 상태', subtitle: '서버 BMC·UPS·노드 디스크(SMART) 상태와 감시 기록',
    total: '서버', ok: '정상', warning: '주의', critical: '위험', unreachable: '응답 없음', unknown: '확인 불가', power: '소비 전력 합계',
    all: '전체', problems: '이상만', list: '서버 BMC', manage: 'BMC 관리', refresh: '새로 고침',
    colStatus: '상태', colServer: '서버', colNode: '연결 노드', colModel: '모델', colTemp: '최고 온도', colFan: '팬', colPsu: '전원', colWatt: '전력', colChecked: '확인',
    notLinked: '연결 안 됨', issues: '이상 항목', sensors: '온도 센서', psus: '전원공급장치', log: 'BMC 이벤트 로그', info: 'BMC 정보',
    storage: '저장 장치', drives: (n: number) => `디스크 ${n}개`, volume: '볼륨', predicted: '고장 예측',
    nics: '네트워크(NIC) 링크', linkUp: '연결', linkDown: '끊김', linkUnknown: '알 수 없음',
    noIssue: '이상 없음', fw: 'BMC 펌웨어', bios: 'BIOS', serial: '시리얼', powerState: '전원 상태', host: 'BMC 주소',
    events: '감시 기록', noEvents: '기록이 없습니다', kind: { new: '발생', escalated: '등급 상승', recovered: '복구' },
    monitorOn: (t: string) => `감시 중 · 마지막 확인 ${t}`, monitorOff: '하드웨어 감시가 꺼져 있습니다',
    empty: '등록된 서버 BMC 가 없습니다', emptyAdmin: 'iDRAC·iLO·XCC 등 BMC 를 등록하면 서버 온도·팬·전원·고장 징후를 함께 봅니다.', emptyUser: '관리자에게 BMC 등록을 요청하세요.',
    register: 'BMC 등록', noneProblem: '이상이 있는 서버가 없습니다.', err: '오류', openNode: '인벤토리에서 노드 열기',
    // 요약 대시보드·탭
    overall: '종합 상태', allOk: '모두 정상', problemsN: (n: number) => `이상 ${n}건`, noDevices: '감시 대상 없음',
    bmcCard: '서버 BMC', upsCard: 'UPS', diskCard: '디스크 수명', notRegistered: '미등록', register2: '등록',
    servers: (n: number) => `서버 ${n}대`, upsN: (n: number) => `UPS ${n}대`, disksN: (n: number) => `디스크 ${n}개`,
    onBattery: (n: number) => `배터리 운전 ${n}`, minRuntime: (m: number) => `최소 남은 시간 ${m}분`, minLife: (p: number) => `최저 남은 수명 ${p}%`,
    diskOff: '디스크 감시 꺼짐', upsEmpty: '등록된 UPS 가 없습니다', upsEmptyAdmin: '설정 > 하드웨어에서 UPS(SNMP)를 등록하면 전원·배터리·부하를 봅니다.',
    diskEmpty: '디스크 정보가 없습니다', diskEmptyHint: '디스크 수명 감시가 꺼져 있거나 볼 수 있는 노드가 없습니다.', settings: '감시 설정',
  },
  en: {
    title: 'Hardware Health', subtitle: 'Server BMC, UPS and node disk (SMART) health with monitoring history',
    total: 'Servers', ok: 'OK', warning: 'Warning', critical: 'Critical', unreachable: 'Not responding', unknown: 'Unknown', power: 'Total power',
    all: 'All', problems: 'Problems only', list: 'Server BMCs', manage: 'Manage BMCs', refresh: 'Refresh',
    colStatus: 'Status', colServer: 'Server', colNode: 'Linked node', colModel: 'Model', colTemp: 'Max temp', colFan: 'Fans', colPsu: 'PSU', colWatt: 'Power', colChecked: 'Checked',
    notLinked: 'Not linked', issues: 'Problems', sensors: 'Temperature sensors', psus: 'Power supplies', log: 'BMC event log', info: 'BMC info',
    storage: 'Storage', drives: (n: number) => `${n} drive(s)`, volume: 'Volume', predicted: 'failure predicted',
    nics: 'Network (NIC) links', linkUp: 'up', linkDown: 'down', linkUnknown: 'unknown',
    noIssue: 'No problems', fw: 'BMC firmware', bios: 'BIOS', serial: 'Serial', powerState: 'Power state', host: 'BMC address',
    events: 'Monitoring history', noEvents: 'No records', kind: { new: 'New', escalated: 'Escalated', recovered: 'Recovered' },
    monitorOn: (t: string) => `Monitoring · last check ${t}`, monitorOff: 'Hardware monitoring is off',
    empty: 'No server BMCs registered', emptyAdmin: 'Register BMCs (iDRAC, iLO, XCC…) to also see server temperatures, fans, power and failure signs.', emptyUser: 'Ask an administrator to register BMCs.',
    register: 'Register BMC', noneProblem: 'No servers have problems.', err: 'Error', openNode: 'Open node in inventory',
    overall: 'Overall', allOk: 'All healthy', problemsN: (n: number) => `${n} problem(s)`, noDevices: 'Nothing monitored',
    bmcCard: 'Server BMCs', upsCard: 'UPS', diskCard: 'Disk life', notRegistered: 'Not registered', register2: 'Register',
    servers: (n: number) => `${n} server(s)`, upsN: (n: number) => `${n} UPS`, disksN: (n: number) => `${n} disk(s)`,
    onBattery: (n: number) => `${n} on battery`, minRuntime: (m: number) => `min runtime ${m} min`, minLife: (p: number) => `lowest life ${p}%`,
    diskOff: 'Disk monitoring off', upsEmpty: 'No UPS registered', upsEmptyAdmin: 'Register a UPS (SNMP) in Settings > Hardware to see power, battery and load.',
    diskEmpty: 'No disk information', diskEmptyHint: 'Disk life monitoring is off or there is no node you can view.', settings: 'Monitoring settings',
  },
}
type Txt = typeof TEXT.ko

const COLOR: Record<string, string> = { OK: '#22c55e', Warning: '#ff9800', Critical: '#f44336', Unknown: '#94a3b8', none: '#64748b' }
const healthOf = (r: any) => (r.status ? r.status.health : 'none')
const RANK: Record<string, number> = { Critical: 0, none: 1, Warning: 2, Unknown: 3, OK: 4 }

/** 종합 등급: 위험 > 주의(응답 없음 포함) > 정상, 대상이 없으면 null */
type Level = 'OK' | 'Warning' | 'Critical' | null
const worst = (...xs: Level[]): Level => (xs.includes('Critical') ? 'Critical' : xs.includes('Warning') ? 'Warning' : xs.includes('OK') ? 'OK' : null)

function HealthChip({ h, L }: { h: string; L: Txt }) {
  const label = h === 'OK' ? L.ok : h === 'Warning' ? L.warning : h === 'Critical' ? L.critical : h === 'none' ? L.unreachable : L.unknown
  return <Chip size='small' label={label} sx={{ height: 22, fontWeight: 700, color: '#fff', bgcolor: COLOR[h] || COLOR.Unknown }} />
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
                        <Typography key={`${b.kind}:${b.name}`} variant='body2' sx={{ ml: 1, color: moaviText(COLOR[b.health] || 'text.primary') }}>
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
                      sx={{ borderColor: n.link === 'up' ? COLOR.OK : 'divider', color: moaviText(n.link === 'up' ? 'text.primary' : 'text.secondary') }} />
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

// ---------------------------------------------------------------- 요약 대시보드

function SummaryCard({ icon, title, level, main, lines, active, onClick, action }: {
  icon: string; title: string; level: Level | 'off'; main: string; lines: string[]; active?: boolean; onClick?: () => void; action?: ReactNode
}) {
  const color = level === 'Critical' ? COLOR.Critical : level === 'Warning' ? COLOR.Warning : level === 'OK' ? COLOR.OK : COLOR.none
  return (
    <Card variant='outlined' sx={{ flex: '1 1 210px', minWidth: 0, borderColor: active ? 'primary.main' : undefined, borderTop: `3px solid ${color}` }}>
      <CardActionArea onClick={onClick} disabled={!onClick} sx={{ height: '100%' }}>
        <CardContent sx={{ py: 1.5, '&:last-child': { pb: 1.5 } }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 0.5 }}>
            <i className={icon} style={{ fontSize: 18, color: moaviText(color) }} />
            <Typography variant='body2' fontWeight={700} color='text.secondary'>{title}</Typography>
          </Box>
          <Typography variant='h5' fontWeight={800} sx={{ color: moaviText(level === 'off' ? 'text.disabled' : color) }}>{main}</Typography>
          {lines.filter(Boolean).map((l, i) => (
            <Typography key={i} variant='caption' color='text.secondary' component='div' noWrap>{l}</Typography>
          ))}
          {action}
        </CardContent>
      </CardActionArea>
    </Card>
  )
}

function EmptyNote({ icon, title, hint, button }: { icon: string; title: string; hint: string; button?: ReactNode }) {
  return (
    <Card variant='outlined'>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, px: 2, py: 2, flexWrap: 'wrap' }}>
        <i className={icon} style={{ fontSize: 24, opacity: 0.5 }} />
        <Box sx={{ flex: '1 1 260px', minWidth: 0 }}>
          <Typography fontWeight={700}>{title}</Typography>
          <Typography variant='body2' color='text.secondary'>{hint}</Typography>
        </Box>
        {button}
      </Box>
    </Card>
  )
}

// ---------------------------------------------------------------- 탭: 서버 BMC

function BmcTab({ data, loading, load, L, fmt, en }: { data: any; loading: boolean; load: () => void; L: Txt; fmt: (s: any) => string; en: boolean }) {
  const [filter, setFilter] = useState('all')
  const [open, setOpen] = useState<Record<string, boolean>>({})
  const s = data?.summary || {}
  const rows: any[] = [...(data?.servers || [])].sort((a, b) => RANK[healthOf(a)] - RANK[healthOf(b)] || String(a.name).localeCompare(String(b.name)))
  const shown = filter === 'problems' ? rows.filter(r => healthOf(r) !== 'OK') : rows

  if (data && !data.configured) {
    return (
      <EmptyNote icon='ri-server-line' title={L.empty} hint={data.canManage ? L.emptyAdmin : L.emptyUser}
        button={data.canManage && <Button size='small' variant='contained' component={Link} href='/settings?tab=hardware' startIcon={<i className='ri-add-line' />}>{L.register}</Button>} />
    )
  }

  return (
    <Card variant='outlined'>
      <Box sx={{ display: 'flex', alignItems: 'center', px: 2, py: 1.25, gap: 1, flexWrap: 'wrap' }}>
        <Typography fontWeight={700}>{L.list}</Typography>
        <Typography variant='caption' color='text.secondary' sx={{ flex: 1 }}>
          {data?.monitor ? (data.monitor.enabled === false ? L.monitorOff : L.monitorOn(fmt(data.monitor.lastRunAt))) : ''}
          {s.powerWatts ? ` · ${L.power} ${s.powerWatts.toLocaleString()} W` : ''}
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
                      {st?.issues?.length > 0 && <Typography variant='caption' sx={{ color: moaviText(COLOR[h] || 'text.secondary') }} noWrap component='div'>{st.issues[0]}{st.issues.length > 1 ? ` ${en ? `+${st.issues.length - 1}` : `외 ${st.issues.length - 1}건`}` : ''}</Typography>}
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
  )
}

// ---------------------------------------------------------------- 탭: 감시 기록

function EventsTab({ data, L, fmt }: { data: any; L: Txt; fmt: (s: any) => string }) {
  const events: any[] = [...(data?.events || [])].sort((a, b) => String(b.at).localeCompare(String(a.at)))
  return (
    <Card variant='outlined'>
      <TableContainer sx={{ maxHeight: 520 }}>
        <Table size='small' stickyHeader>
          <TableBody>
            {events.slice(0, 200).map((e, i) => (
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
  )
}

// ---------------------------------------------------------------- 화면

type TabKey = 'bmc' | 'ups' | 'disks' | 'events'
const TABS: TabKey[] = ['bmc', 'ups', 'disks', 'events']

async function getJson(url: string) {
  const res = await fetch(url)
  const j = await res.json().catch(() => ({}))
  if (!res.ok || j?.error) throw new Error(j?.error || `HTTP ${res.status}`)
  return j
}

export default function MoaviHardwarePage() {
  const en = useLocale() === 'en'
  const L = TEXT[en ? 'en' : 'ko']
  const { setPageInfo } = usePageTitle()
  const [bmc, setBmc] = useState<any>(null)
  const [ups, setUps] = useState<any>(null)
  const [disks, setDisks] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [tab, setTab] = useState<TabKey | null>(null)

  useEffect(() => {
    setPageInfo(L.title, L.subtitle, 'ri-heart-pulse-line')
    return () => setPageInfo('', '', '')
  }, [setPageInfo, L])

  // 주소의 ?tab= (다른 화면·알림에서 바로 그 탭으로)
  useEffect(() => {
    try {
      const t = new URLSearchParams(window.location.search).get('tab') as TabKey | null
      if (t && TABS.includes(t)) setTab(t)
    } catch {}
  }, [])

  const choose = (t: TabKey) => {
    setTab(t)
    try {
      const u = new URL(window.location.href)
      u.searchParams.set('tab', t)
      window.history.replaceState(null, '', u.toString())
    } catch {}
  }

  const load = useCallback(async () => {
    setLoading(true)
    const [b, u, d] = await Promise.allSettled([getJson('/api/v1/moavi/hardware'), getJson('/api/v1/moavi/ups'), getJson('/api/v1/moavi/disks')])
    if (b.status === 'fulfilled') { setBmc(b.value); setError('') } else setError(String(b.reason?.message || b.reason))
    if (u.status === 'fulfilled') setUps(u.value)
    if (d.status === 'fulfilled') setDisks(d.value)
    setLoading(false)
  }, [])

  useEffect(() => {
    load()
    const id = setInterval(load, 60_000)
    return () => clearInterval(id)
  }, [load])

  const fmt = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString(en ? 'en-US' : 'ko-KR', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—')

  // ---- 요약 계산
  const sum = useMemo(() => {
    const s = bmc?.summary || {}
    const bmcOn = !!bmc?.configured
    const bmcBad = (s.critical || 0) + (s.warning || 0) + (s.unreachable || 0)
    const bmcLevel: Level = !bmcOn ? null : s.critical ? 'Critical' : (s.warning || s.unreachable) ? 'Warning' : 'OK'

    const devs: any[] = ups?.devices || []
    const upsH = devs.map(d => (d.status ? d.status.health : 'none'))
    const upsBad = upsH.filter(h => h !== 'OK').length
    const onBattery = devs.filter(d => d.status?.source === 'battery').length
    const runtimes = devs.map(d => d.status?.runtimeMin).filter((x: any) => typeof x === 'number')
    const upsLevel: Level = !devs.length ? null : upsH.includes('Critical') || onBattery ? 'Critical' : upsBad ? 'Warning' : 'OK'

    const all: any[] = disks?.enabled ? (disks.nodes || []).flatMap((n: any) => n.disks || []) : []
    const dCrit = all.filter(d => d.state === 'critical').length
    const dWarn = all.filter(d => d.state === 'warning').length
    const lives = all.map(d => d.lifePct).filter((x: any) => typeof x === 'number')
    const diskLevel: Level = !all.length ? null : dCrit ? 'Critical' : dWarn ? 'Warning' : 'OK'

    return {
      bmcOn, bmcBad, bmcLevel, s,
      devs, upsBad, onBattery, minRuntime: runtimes.length ? Math.min(...runtimes) : null, upsLevel,
      diskCount: all.length, dCrit, dWarn, minLife: lives.length ? Math.min(...lives) : null, diskLevel, diskOn: !!disks?.enabled,
      overall: worst(bmcLevel, upsLevel, diskLevel),
      problems: bmcBad + upsBad + dCrit + dWarn,
      events: (bmc?.events || []).length,
    }
  }, [bmc, ups, disks])

  // 처음 탭: 이상이 있는 곳 → 등록된 BMC → 디스크 → UPS
  const current: TabKey = tab
    ?? (sum.bmcLevel && sum.bmcLevel !== 'OK' ? 'bmc'
      : sum.upsLevel && sum.upsLevel !== 'OK' ? 'ups'
      : sum.diskLevel && sum.diskLevel !== 'OK' ? 'disks'
      : sum.bmcOn ? 'bmc' : sum.diskCount ? 'disks' : sum.devs.length ? 'ups' : 'bmc')

  const dot = (lv: Level) => lv && lv !== 'OK'
    ? <Box component='span' sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: COLOR[lv], display: 'inline-block', ml: 0.75 }} />
    : null
  const tabLabel = (text: string, n: number | null, lv: Level) => (
    <Box sx={{ display: 'flex', alignItems: 'center' }}>{text}{n != null ? <Typography component='span' variant='caption' color='text.secondary' sx={{ ml: 0.75 }}>{n}</Typography> : null}{dot(lv)}</Box>
  )
  const lvText = (lv: Level) => (lv === 'Critical' ? L.critical : lv === 'Warning' ? L.warning : L.ok)
  const canManage = !!bmc?.canManage

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      {/* ---- 하드웨어 요약 대시보드 ---- */}
      <Box sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap' }}>
        <SummaryCard icon='ri-heart-pulse-line' title={L.overall} level={sum.overall ?? 'off'}
          main={sum.overall ? (sum.problems ? L.problemsN(sum.problems) : L.allOk) : L.noDevices}
          lines={[[sum.bmcOn && L.servers(sum.s.total || 0), sum.devs.length && L.upsN(sum.devs.length), sum.diskCount && L.disksN(sum.diskCount)].filter(Boolean).join(' · ')]} />
        <SummaryCard icon='ri-server-line' title={L.bmcCard} level={sum.bmcLevel ?? 'off'} active={current === 'bmc'} onClick={() => choose('bmc')}
          main={sum.bmcOn ? (sum.bmcBad ? L.problemsN(sum.bmcBad) : lvText('OK')) : L.notRegistered}
          lines={sum.bmcOn
            ? [`${L.servers(sum.s.total || 0)} · ${L.ok} ${sum.s.ok || 0}${sum.s.warning ? ` · ${L.warning} ${sum.s.warning}` : ''}${sum.s.critical ? ` · ${L.critical} ${sum.s.critical}` : ''}${sum.s.unreachable ? ` · ${L.unreachable} ${sum.s.unreachable}` : ''}`,
               sum.s.powerWatts ? `${L.power} ${sum.s.powerWatts.toLocaleString()} W` : '']
            : [canManage ? L.register : L.emptyUser]} />
        <SummaryCard icon='ri-battery-charge-line' title={L.upsCard} level={sum.upsLevel ?? 'off'} active={current === 'ups'} onClick={() => choose('ups')}
          main={sum.devs.length ? (sum.onBattery ? L.onBattery(sum.onBattery) : sum.upsBad ? L.problemsN(sum.upsBad) : lvText('OK')) : L.notRegistered}
          lines={sum.devs.length ? [L.upsN(sum.devs.length), sum.minRuntime != null ? L.minRuntime(sum.minRuntime) : ''] : ['']} />
        <SummaryCard icon='ri-hard-drive-2-line' title={L.diskCard} level={sum.diskLevel ?? 'off'} active={current === 'disks'} onClick={() => choose('disks')}
          main={sum.diskCount ? (sum.dCrit + sum.dWarn ? L.problemsN(sum.dCrit + sum.dWarn) : lvText('OK')) : sum.diskOn ? '—' : L.diskOff}
          lines={sum.diskCount ? [`${L.disksN(sum.diskCount)}${sum.dCrit ? ` · ${L.critical} ${sum.dCrit}` : ''}${sum.dWarn ? ` · ${L.warning} ${sum.dWarn}` : ''}`, sum.minLife != null ? L.minLife(sum.minLife) : ''] : ['']} />
      </Box>

      {error && <Alert severity='error'>{error}</Alert>}

      {/* ---- 탭 ---- */}
      <Box sx={{ borderBottom: 1, borderColor: 'divider', display: 'flex', alignItems: 'center' }}>
        <Tabs value={current} onChange={(_, v) => choose(v)} variant='scrollable' scrollButtons='auto' sx={{ flex: 1, minHeight: 40, '& .MuiTab-root': { minHeight: 40, textTransform: 'none' } }}>
          <Tab value='bmc' icon={<i className='ri-server-line' />} iconPosition='start' label={tabLabel(L.bmcCard, sum.bmcOn ? sum.s.total || 0 : null, sum.bmcLevel)} />
          <Tab value='ups' icon={<i className='ri-battery-charge-line' />} iconPosition='start' label={tabLabel(L.upsCard, sum.devs.length || null, sum.upsLevel)} />
          <Tab value='disks' icon={<i className='ri-hard-drive-2-line' />} iconPosition='start' label={tabLabel(L.diskCard, sum.diskCount || null, sum.diskLevel)} />
          <Tab value='events' icon={<i className='ri-history-line' />} iconPosition='start' label={tabLabel(L.events, sum.events || null, null)} />
        </Tabs>
        {canManage && (
          <Button size='small' component={Link} href='/settings?tab=hardware' startIcon={<i className='ri-settings-3-line' />} sx={{ ml: 1, whiteSpace: 'nowrap' }}>{L.settings}</Button>
        )}
      </Box>

      {current === 'bmc' && <BmcTab data={bmc} loading={loading} load={load} L={L} fmt={fmt} en={en} />}
      {current === 'ups' && (sum.devs.length
        ? <MoaviUpsPanel />
        : <EmptyNote icon='ri-battery-charge-line' title={L.upsEmpty} hint={canManage ? L.upsEmptyAdmin : L.emptyUser.replace('BMC', 'UPS')}
            button={canManage && <Button size='small' variant='outlined' component={Link} href='/settings?tab=hardware' startIcon={<i className='ri-add-line' />}>{L.register2}</Button>} />)}
      {current === 'disks' && (sum.diskCount
        ? <MoaviDiskPanel />
        : <EmptyNote icon='ri-hard-drive-2-line' title={L.diskEmpty} hint={L.diskEmptyHint}
            button={canManage && <Button size='small' variant='outlined' component={Link} href='/settings?tab=hardware' startIcon={<i className='ri-settings-3-line' />}>{L.settings}</Button>} />)}
      {current === 'events' && <EventsTab data={bmc} L={L} fmt={fmt} />}
    </Box>
  )
}
