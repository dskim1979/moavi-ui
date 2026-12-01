'use client'

// MOAVI VM 상태 상황판 — 모니터링·보고 > VM 상태 감시 (한국어·영문)
//  숫자(전체·실행·비정상·응답 없음 의심·관리자 종료·점검 중), 이상 VM 카드(점검 중 표시·감시 끄기·인벤토리 열기),
//  점검 중·감시 끔 목록, VM 찾아서 점검 중 표시, 최근 기록, 전체 화면(상황실 모니터), 응답 없음 의심 기준(관리자)
//  데이터: GET /api/v1/moavi/vm-health?all=1 (서버 감시 결과 — 30초마다 다시 읽음, PVE 를 부르지 않음)
//  변경: POST ?action=vm (그 VM 의 설정 변경 권한) · ?action=settings (설정 관리 권한) — 감사 로그
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/(dashboard)/infrastructure/vm-health/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import Link from 'next/link'
import { useLocale } from 'next-intl'
import {
  Alert, Box, Button, Card, CardContent, Chip, IconButton, InputAdornment, LinearProgress, MenuItem, Select, Table, TableBody,
  TableCell, TableHead, TableRow, TextField, Tooltip, Typography,
} from '@mui/material'

import { usePageTitle } from '@/contexts/PageTitleContext'
import { MOAVI_VM_COLORS, moaviHealthText, moaviStatusText } from '@/components/moavi/moaviVmHealth'

const TEXT = {
  ko: {
    title: 'VM 상태 감시', subtitle: '관리자 종료와 예기치 않은 종료, 실행 중 응답 없음을 한눈에 — 상황실 전체 화면',
    total: '전체 VM', running: '실행 중', abnormal: '비정상', hang: '응답 없음 의심', admin: '관리자 종료', maint: '점검 중',
    problems: '이상 VM', noProblem: '이상 VM 이 없습니다', quiet: '점검 중 · 감시 끔', noQuiet: '없음',
    markMaint: '점검 중 표시', unmarkMaint: '점검 끝', watchOff: '감시 끄기', watchOn: '감시 켜기', open: '인벤토리에서 열기',
    note: '메모 (선택)', find: 'VM 찾기 (이름·VMID)', events: '최근 기록', noEvents: '기록이 없습니다',
    when: '시각', vm: 'VM', where: '클러스터 · 노드', what: '내용', by: '작업자',
    kind: { 'unexpected-stop': '예기치 않은 종료', 'admin-stop': '관리자 종료', started: '시작', 'hang-suspect': '응답 없음 의심', unresponsive: '응답 없음', recovered: '회복' } as Record<string, string>,
    full: '전체 화면', exitFull: '전체 화면 끝', refresh: '새로 고침', last: (t: string) => `마지막 확인 ${t}`,
    suspect: '의심 기준', minutes: '분', save: '저장', saved: '저장했습니다', err: '오류',
    errors: (n: number) => `연결 ${n}곳을 확인하지 못했습니다`, since: '부터', guide: '점검 중·감시 끔인 VM 은 경보·알림음·메일을 내지 않습니다.',
    agentNone: '게스트 에이전트 없음 — 확인 불가', confirm: '이 VM 을 점검 중으로 표시할까요? 경보·메일이 멈춥니다.',
  },
  en: {
    title: 'VM Health', subtitle: 'Admin stops, unexpected stops and hung VMs at a glance — full screen for the operations room',
    total: 'VMs', running: 'Running', abnormal: 'Abnormal', hang: 'Possibly hung', admin: 'Stopped by admin', maint: 'Maintenance',
    problems: 'Problem VMs', noProblem: 'No problem VMs', quiet: 'Maintenance · monitoring off', noQuiet: 'None',
    markMaint: 'Mark maintenance', unmarkMaint: 'End maintenance', watchOff: 'Turn off monitoring', watchOn: 'Turn on monitoring', open: 'Open in inventory',
    note: 'Note (optional)', find: 'Find VM (name or VMID)', events: 'Recent history', noEvents: 'No records',
    when: 'Time', vm: 'VM', where: 'Cluster · node', what: 'Event', by: 'By',
    kind: { 'unexpected-stop': 'Unexpected stop', 'admin-stop': 'Stopped by admin', started: 'Started', 'hang-suspect': 'Possibly hung', unresponsive: 'Not responding', recovered: 'Recovered' } as Record<string, string>,
    full: 'Full screen', exitFull: 'Exit full screen', refresh: 'Refresh', last: (t: string) => `Last check ${t}`,
    suspect: 'Hung after', minutes: 'min', save: 'Save', saved: 'Saved', err: 'Error',
    errors: (n: number) => `${n} connection(s) could not be checked`, since: 'since', guide: 'VMs in maintenance or with monitoring off raise no alerts, sounds or mail.',
    agentNone: 'No guest agent — cannot confirm', confirm: 'Mark this VM as in maintenance? Alerts and mail will stop.',
  },
}

const RANK: Record<string, number> = { unresponsive: 0, 'unexpected-stop': 1, 'hang-suspect': 2 }
const PROBLEM = new Set(Object.keys(RANK))
const invHref = (v: any) => `/infrastructure/inventory?vmid=${v.vmid}&connId=${v.connId}&node=${encodeURIComponent(v.node || '')}&type=${v.type || 'qemu'}`

function Kpi({ label, value, color, big }: { label: string; value: number; color: string; big?: boolean }) {
  return (
    <Card variant='outlined' sx={{ flex: '1 1 140px', minWidth: 120, borderColor: value && color !== 'inherit' ? `${color}66` : 'divider' }}>
      <CardContent sx={{ py: 1.25, '&:last-child': { pb: 1.25 } }}>
        <Typography sx={{ fontSize: '0.75rem', fontWeight: 700, color: 'text.secondary' }}>{label}</Typography>
        <Typography sx={{ fontSize: big ? '2.2rem' : '1.7rem', fontWeight: 800, lineHeight: 1.15, color: value ? color : 'text.disabled', fontVariantNumeric: 'tabular-nums' }}>{value}</Typography>
      </CardContent>
    </Card>
  )
}

export default function MoaviVmHealthPage() {
  const en = useLocale() === 'en'
  const L = TEXT[en ? 'en' : 'ko']
  const { setPageInfo } = usePageTitle()
  const boardRef = useRef<HTMLDivElement>(null)
  const [data, setData] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState('')
  const [full, setFull] = useState(false)
  const [q, setQ] = useState('')
  const [note, setNote] = useState('')
  const [minutes, setMinutes] = useState(5)

  useEffect(() => {
    setPageInfo(L.title, L.subtitle, 'ri-pulse-ai-line')
    return () => setPageInfo('', '', '')
  }, [setPageInfo, L])

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/v1/moavi/vm-health?all=1', { cache: 'no-store' })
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
    const id = setInterval(load, 30_000)
    return () => clearInterval(id)
  }, [load])

  useEffect(() => { if (data?.suspectMinutes) setMinutes(data.suspectMinutes) }, [data?.suspectMinutes])

  useEffect(() => {
    const on = () => setFull(!!document.fullscreenElement)
    document.addEventListener('fullscreenchange', on)
    return () => document.removeEventListener('fullscreenchange', on)
  }, [])

  const toggleFull = () => {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {})
    else boardRef.current?.requestFullscreen?.().catch(() => {})
  }

  const post = async (action: string, body: any, key: string) => {
    setBusy(key)
    try {
      const res = await fetch(`/api/v1/moavi/vm-health?action=${action}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      const j = await res.json().catch(() => ({}))
      if (!res.ok || j?.error) throw new Error(j?.error || `${L.err} (${res.status})`)
      setMsg(L.saved)
      await load()
    } catch (e: any) {
      setError(e?.message || String(e))
    } finally {
      setBusy('')
    }
  }

  const setVm = (v: any, patch: any) => post('vm', { connId: v.connId, vmid: v.vmid, ...patch }, `${v.connId}:${v.vmid}`)

  const fmt = (ms?: number) => (ms ? new Date(ms).toLocaleString(en ? 'en-US' : 'ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—')

  const list: any[] = useMemo(() => Object.values(data?.vms || {}), [data])
  const isQuiet = (v: any) => !!v.maintenance || v.watch === false
  const problems = list.filter(v => PROBLEM.has(v.state) && !isQuiet(v)).sort((a, b) => RANK[a.state] - RANK[b.state] || (b.since || 0) - (a.since || 0))
  const quiet = list.filter(isQuiet).sort((a, b) => String(a.name).localeCompare(String(b.name)))
  const count = (pred: (v: any) => boolean) => list.filter(pred).length
  const k = {
    total: list.length,
    running: count(v => v.state === 'running' || v.state === 'hang-suspect' || v.state === 'unresponsive'),
    abnormal: count(v => (v.state === 'unexpected-stop' || v.state === 'unresponsive') && !isQuiet(v)),
    hang: count(v => v.state === 'hang-suspect' && !isQuiet(v)),
    admin: count(v => v.state === 'admin-stop'),
    maint: count(v => !!v.maintenance),
  }
  const ql = q.trim().toLowerCase()
  const found = ql ? list.filter(v => !isQuiet(v) && (String(v.name).toLowerCase().includes(ql) || String(v.vmid) === ql)).slice(0, 8) : []

  const actions = (v: any) => {
    const key = `${v.connId}:${v.vmid}`
    return (
      <Box sx={{ display: 'flex', gap: 0.5, flexWrap: 'wrap' }}>
        <Button size='small' variant='outlined' disabled={busy === key} onClick={() => setVm(v, { maintenance: !v.maintenance, note: v.maintenance ? undefined : note })}
          startIcon={<i className={v.maintenance ? 'ri-check-line' : 'ri-tools-line'} />}>
          {v.maintenance ? L.unmarkMaint : L.markMaint}
        </Button>
        <Button size='small' variant='text' disabled={busy === key} onClick={() => setVm(v, { watch: v.watch === false })}
          startIcon={<i className={v.watch === false ? 'ri-eye-line' : 'ri-eye-off-line'} />}>
          {v.watch === false ? L.watchOn : L.watchOff}
        </Button>
        <Tooltip title={L.open}><IconButton size='small' component={Link} href={invHref(v)}><i className='ri-external-link-line' /></IconButton></Tooltip>
      </Box>
    )
  }

  return (
    <Box ref={boardRef} sx={{ display: 'flex', flexDirection: 'column', gap: 2, ...(full ? { bgcolor: 'background.default', p: 3, height: '100vh', overflowY: 'auto' } : {}) }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
        {full && <Typography variant='h5' sx={{ fontWeight: 800, mr: 1 }}>{L.title}</Typography>}
        <Typography sx={{ fontSize: '0.8rem', color: 'text.secondary' }}>{L.last(fmt(data?.lastRunAt))}</Typography>
        {data?.errors > 0 && <Chip size='small' color='warning' variant='outlined' label={L.errors(data.errors)} />}
        <Box sx={{ flex: 1 }} />
        {data?.canSettings && !full && (
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
            <Typography sx={{ fontSize: '0.8rem' }}>{L.suspect}</Typography>
            <Select size='small' value={minutes} onChange={e => setMinutes(Number(e.target.value))} sx={{ minWidth: 80 }}>
              {[2, 3, 5, 10, 15, 30, 60].map(m => <MenuItem key={m} value={m}>{m} {L.minutes}</MenuItem>)}
            </Select>
            <Button size='small' variant='outlined' disabled={busy === 'settings' || minutes === data?.suspectMinutes} onClick={() => post('settings', { suspectMinutes: minutes }, 'settings')}>{L.save}</Button>
          </Box>
        )}
        <Button size='small' variant='outlined' onClick={() => { setLoading(true); load() }} startIcon={<i className='ri-refresh-line' />}>{L.refresh}</Button>
        <Button size='small' variant='contained' onClick={toggleFull} startIcon={<i className={full ? 'ri-fullscreen-exit-line' : 'ri-fullscreen-line'} />}>{full ? L.exitFull : L.full}</Button>
      </Box>

      {loading && !data && <LinearProgress />}
      {error && <Alert severity='error' onClose={() => setError('')}>{error}</Alert>}
      {msg && <Alert severity='success' onClose={() => setMsg('')}>{msg}</Alert>}

      <Box sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap' }}>
        <Kpi label={L.total} value={k.total} color='inherit' big={full} />
        <Kpi label={L.running} value={k.running} color='#4caf50' big={full} />
        <Kpi label={L.abnormal} value={k.abnormal} color={MOAVI_VM_COLORS['unexpected-stop']} big={full} />
        <Kpi label={L.hang} value={k.hang} color={MOAVI_VM_COLORS['hang-suspect']} big={full} />
        <Kpi label={L.admin} value={k.admin} color={MOAVI_VM_COLORS['admin-stop']} big={full} />
        <Kpi label={L.maint} value={k.maint} color={MOAVI_VM_COLORS.maintenance} big={full} />
      </Box>

      <Box>
        <Typography variant='h6' sx={{ fontWeight: 700, mb: 1 }}>{L.problems} {problems.length > 0 && `(${problems.length})`}</Typography>
        {!problems.length ? (
          <Card variant='outlined'><CardContent sx={{ textAlign: 'center', py: 3, color: 'text.secondary' }}><i className='ri-checkbox-circle-line' style={{ fontSize: 28, color: '#4caf50' }} /><Typography>{L.noProblem}</Typography></CardContent></Card>
        ) : (
          <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: { xs: '1fr', md: 'repeat(2, 1fr)', xl: full ? 'repeat(4, 1fr)' : 'repeat(3, 1fr)' } }}>
            {problems.map(v => {
              const color = MOAVI_VM_COLORS[v.state]
              return (
                <Card key={`${v.connId}:${v.vmid}`} variant='outlined' sx={{ borderLeft: `5px solid ${color}`, bgcolor: `${color}0d` }}>
                  <CardContent sx={{ py: 1.5, '&:last-child': { pb: 1.5 }, display: 'flex', flexDirection: 'column', gap: 0.75 }}>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                      <i className={v.state === 'unexpected-stop' ? 'ri-shut-down-line' : v.state === 'unresponsive' ? 'ri-error-warning-fill' : 'ri-time-line'} style={{ fontSize: 20, color }} />
                      <Typography noWrap sx={{ fontWeight: 800, fontSize: full ? '1.1rem' : '0.95rem', flex: 1, minWidth: 0 }}>{v.name} <span style={{ fontWeight: 400, opacity: 0.6 }}>({v.vmid})</span></Typography>
                      <Chip size='small' label={moaviStatusText(v.state, en)} sx={{ bgcolor: color, color: '#fff', fontWeight: 700 }} />
                    </Box>
                    <Typography sx={{ fontSize: '0.78rem', color: 'text.secondary' }}>{v.cluster} · {v.node} · {fmt(v.since)} {L.since}</Typography>
                    <Typography sx={{ fontSize: '0.8rem' }}>{moaviHealthText(v, en)}</Typography>
                    {!full && actions(v)}
                  </CardContent>
                </Card>
              )
            })}
          </Box>
        )}
      </Box>

      {!full && (
        <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', lg: '1fr 1fr' } }}>
          <Card variant='outlined'>
            <CardContent>
              <Typography variant='h6' sx={{ fontWeight: 700 }}>{L.quiet}</Typography>
              <Typography sx={{ fontSize: '0.78rem', color: 'text.secondary', mb: 1.5 }}>{L.guide}</Typography>
              <Box sx={{ display: 'flex', gap: 1, mb: 1 }}>
                <TextField size='small' fullWidth placeholder={L.find} value={q} onChange={e => setQ(e.target.value)}
                  InputProps={{ startAdornment: <InputAdornment position='start'><i className='ri-search-line' /></InputAdornment> }} />
                <TextField size='small' placeholder={L.note} value={note} onChange={e => setNote(e.target.value)} sx={{ width: 200 }} inputProps={{ maxLength: 200 }} />
              </Box>
              {found.map(v => (
                <Box key={`f-${v.connId}:${v.vmid}`} sx={{ display: 'flex', alignItems: 'center', gap: 1, py: 0.5, borderTop: '1px solid', borderColor: 'divider' }}>
                  <Typography noWrap sx={{ flex: 1, minWidth: 0, fontSize: '0.85rem' }}>{v.name} <span style={{ opacity: 0.6 }}>({v.vmid} · {v.node})</span></Typography>
                  {actions(v)}
                </Box>
              ))}
              {!quiet.length ? (
                <Typography sx={{ fontSize: '0.85rem', color: 'text.secondary', mt: 1 }}>{L.noQuiet}</Typography>
              ) : quiet.map(v => (
                <Box key={`q-${v.connId}:${v.vmid}`} sx={{ display: 'flex', alignItems: 'center', gap: 1, py: 0.75, borderTop: '1px solid', borderColor: 'divider' }}>
                  <Box sx={{ width: 8, height: 8, borderRadius: '50%', flexShrink: 0, bgcolor: v.maintenance ? MOAVI_VM_COLORS.maintenance : '#9e9e9e' }} />
                  <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Typography noWrap sx={{ fontSize: '0.85rem', fontWeight: 600 }}>{v.name} <span style={{ fontWeight: 400, opacity: 0.6 }}>({v.vmid} · {v.node})</span></Typography>
                    <Typography noWrap sx={{ fontSize: '0.72rem', color: 'text.secondary' }}>{moaviHealthText(v, en)}</Typography>
                  </Box>
                  {actions(v)}
                </Box>
              ))}
            </CardContent>
          </Card>

          <Card variant='outlined'>
            <CardContent>
              <Typography variant='h6' sx={{ fontWeight: 700, mb: 1 }}>{L.events}</Typography>
              {!data?.events?.length ? (
                <Typography sx={{ fontSize: '0.85rem', color: 'text.secondary' }}>{L.noEvents}</Typography>
              ) : (
                <Box sx={{ maxHeight: 420, overflowY: 'auto' }}>
                  <Table size='small' stickyHeader>
                    <TableHead><TableRow><TableCell>{L.when}</TableCell><TableCell>{L.vm}</TableCell><TableCell>{L.where}</TableCell><TableCell>{L.what}</TableCell><TableCell>{L.by}</TableCell></TableRow></TableHead>
                    <TableBody>
                      {data.events.map((e: any, i: number) => {
                        const c = e.kind === 'started' || e.kind === 'recovered' ? '#4caf50' : MOAVI_VM_COLORS[e.kind] || 'inherit'
                        return (
                          <TableRow key={`${e.key}-${e.at}-${i}`}>
                            <TableCell sx={{ whiteSpace: 'nowrap' }}>{fmt(e.at)}</TableCell>
                            <TableCell>{e.name} <span style={{ opacity: 0.6 }}>({e.vmid})</span></TableCell>
                            <TableCell sx={{ whiteSpace: 'nowrap' }}>{e.cluster} · {e.node}</TableCell>
                            <TableCell sx={{ color: c, fontWeight: 600, whiteSpace: 'nowrap' }}>{L.kind[e.kind] || e.kind}</TableCell>
                            <TableCell>{e.by || '—'}</TableCell>
                          </TableRow>
                        )
                      })}
                    </TableBody>
                  </Table>
                </Box>
              )}
            </CardContent>
          </Card>
        </Box>
      )}
    </Box>
  )
}
