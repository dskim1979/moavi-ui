'use client'

// MOAVI: 설정 > 하드웨어(BMC) > 하드웨어 감시 — 등록한 BMC 를 주기적으로 확인해 이상이 생기면 대시보드·상단 알림에 올림 (한국어·영문)
//  감시 켜기·주기·응답 없음 판단 횟수, 지금 점검, 서버별 현재 상태·이상 항목, 최근 기록
//  메일 설정은 설정 > 알림 의 '하드웨어(BMC) 알림' 구역 (MoaviBmcMailSettings — SMTP·받는 사람과 한 곳에) → 여기서는 바로 가기만
//  API: /api/v1/moavi/hardware/monitor — HardwareTab 이 등록 목록 아래에 붙임 (refreshKey 가 바뀌면 다시 읽음)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useCallback, useEffect, useState } from 'react'

import Link from 'next/link'
import { useLocale } from 'next-intl'
import {
  Alert, Box, Button, Card, CardContent, Chip, CircularProgress, Dialog, DialogTitle, DialogContent, Divider, FormControlLabel, Grid, MenuItem, Switch,
  Table, TableBody, TableCell, TableHead, TableRow, TextField, Tooltip, Typography,
} from '@mui/material'

const API = '/api/v1/moavi/hardware/monitor'
const INTERVALS = [1, 5, 10, 30, 60]

type Alarm = { key: string; severity: 'warning' | 'critical'; text: string; since: number; notifiedAt: number | null }
type Srv = { id: string; name: string; node: string | null; checkedAt: number | null; reachable: boolean | null; health: string | null; error: string | null; alarms: Alarm[]; log?: string[] }
type Ev = { at: number; name: string; kind: 'new' | 'escalated' | 'recovered'; severity: 'warning' | 'critical'; text: string }
type View = {
  config: { enabled: boolean; intervalMinutes: number; failThreshold: number; email: boolean }
  state: { running: boolean; lastRunAt: number | null; lastMs: number | null; servers: Srv[]; events: Ev[] }
  mail: { available: boolean; enabled: boolean }
}

const TEXT = {
  ko: {
    title: '하드웨어 감시',
    intro: 'BMC 를 주기적으로 확인해 상태·CPU·메모리·온도·팬·전원 이상이나 BMC 무응답 시 대시보드·상단에 알림. 정상 복귀 시 자동 해제, 운영 현황 보고서에 반영.',
    enabled: '하드웨어 감시 사용', interval: '확인 주기', every: (m: number) => (m >= 60 ? '1시간마다' : `${m}분마다`),
    fails: '응답 없음 판단', failsN: (n: number) => `연속 ${n}회 무응답`,
    runNow: '지금 점검', running: '점검 중…', last: (t: string, s: number) => `마지막 점검 ${t} (${s}초)`, never: '아직 점검하지 않았습니다',
    colSrv: '서버', colState: '상태', colIssues: '현재 이상', colChecked: '확인 시각',
    ok: '정상', warning: '주의', critical: '위험', unknown: '알 수 없음', unreachable: '응답 없음', pending: '확인 전', none: '없음',
    mailed: '메일 보냄', selLog: 'BMC 이벤트 로그 (최근 경고·위험)', cause: '원인',
    mailLink: '알림 메일 설정', mailState: (on: boolean) => (on ? '알림 메일: 켜짐 (설정 > 알림 SMTP·받는 사람)' : '알림 메일: 꺼짐'),
    save: '저장', saved: '저장했습니다', events: '최근 기록', noEvents: '기록 없음',
    kind: { new: '발생', escalated: '등급 상승', recovered: '복구' } as Record<string, string>,
    noServers: '먼저 BMC 를 등록하세요.', err: '오류',
  },
  en: {
    title: 'Hardware monitoring',
    intro: 'Checks BMCs on a schedule and alerts on the dashboard and top bar when health, CPU, memory, temperature, fans or PSUs fail or a BMC stops responding. Alerts clear on recovery and appear in the operations report.',
    enabled: 'Enable hardware monitoring', interval: 'Check interval', every: (m: number) => (m >= 60 ? 'every hour' : `every ${m} min`),
    fails: 'Not responding after', failsN: (n: number) => `${n} failed check(s) in a row`,
    runNow: 'Check now', running: 'Checking…', last: (t: string, s: number) => `Last check ${t} (${s}s)`, never: 'Not checked yet',
    colSrv: 'Server', colState: 'State', colIssues: 'Current issues', colChecked: 'Checked',
    ok: 'OK', warning: 'Warning', critical: 'Critical', unknown: 'Unknown', unreachable: 'Not responding', pending: 'Not checked', none: 'None',
    mailed: 'emailed', selLog: 'BMC event log (recent warnings and errors)', cause: 'Cause',
    mailLink: 'Alert mail settings', mailState: (on: boolean) => (on ? 'Alert mail: on (SMTP and default recipients in Settings > Notifications)' : 'Alert mail: off'),
    save: 'Save', saved: 'Saved', events: 'Recent events', noEvents: 'No events',
    kind: { new: 'New', escalated: 'Escalated', recovered: 'Recovered' } as Record<string, string>,
    noServers: 'Register a BMC first.', err: 'Error',
  },
}

export default function BmcMonitorCard({ refreshKey = 0, serverLink }: {
  refreshKey?: number
  serverLink?: (id: string, name: string) => React.ReactNode
}) {
  const [history, setHistory] = useState(false)
  const locale = useLocale() === 'ko' ? 'ko' : 'en'
  const L = TEXT[locale]
  const [view, setView] = useState<View | null>(null)
  const [form, setForm] = useState<{ enabled: boolean; intervalMinutes: number; failThreshold: number } | null>(null)
  const [busy, setBusy] = useState<'' | 'save' | 'run'>('')
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  const apply = (v: View) => {
    setView(v)
    setForm({ enabled: v.config.enabled, intervalMinutes: v.config.intervalMinutes, failThreshold: v.config.failThreshold })
  }

  const load = useCallback(async () => {
    try {
      const res = await fetch(API)
      const j = await res.json()
      if (!res.ok) throw new Error(j.error || `${L.err} (${res.status})`)
      apply(j)
    } catch (e: any) {
      setMsg({ ok: false, text: e?.message || String(e) })
    }
  }, [L])

  useEffect(() => { load() }, [load, refreshKey])

  const call = async (kind: 'save' | 'run') => {
    setBusy(kind)
    setMsg(null)
    try {
      const res = await fetch(kind === 'save' ? API : `${API}?action=run`, {
        method: kind === 'save' ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' },
        body: kind === 'save' ? JSON.stringify(form) : undefined,
      })
      const j = await res.json()
      if (!res.ok) throw new Error(j.error || `${L.err} (${res.status})`)
      apply(j)
      if (kind === 'save') setMsg({ ok: true, text: L.saved })
    } catch (e: any) {
      setMsg({ ok: false, text: e?.message || String(e) })
    } finally {
      setBusy('')
    }
  }

  if (!view || !form) return msg ? <Alert severity='error'>{msg.text}</Alert> : <Card variant='outlined'><CardContent><CircularProgress size={20} /></CardContent></Card>

  const set = (k: string, v: any) => setForm(f => (f ? { ...f, [k]: v } : f))
  const fmt = (ms: number | null) => (ms ? new Date(ms).toLocaleString(locale === 'en' ? 'en-GB' : 'ko-KR', { hour12: false }) : '-')
  const st = view.state
  const mailOn = view.config.email && view.mail.available && view.mail.enabled

  const stateChip = (s: Srv) => {
    if (s.reachable === null) return <Chip size='small' variant='outlined' label={L.pending} />
    if (s.alarms.some(a => a.key === 'unreachable')) return <Chip size='small' color='error' label={L.unreachable} />
    const worst = s.alarms.some(a => a.severity === 'critical') ? 'critical' : s.alarms.length ? 'warning' : s.health === 'OK' || s.reachable ? 'ok' : 'unknown'
    const color = worst === 'critical' ? 'error' : worst === 'warning' ? 'warning' : worst === 'ok' ? 'success' : 'default'
    return <Chip size='small' color={color as any} label={(L as any)[worst]} />
  }

  const records = st.events.length === 0 ? (
    <Typography variant='caption' color='text.secondary'>{L.noEvents}</Typography>
  ) : (
    <Box sx={serverLink ? undefined : { maxHeight: 240, overflow: 'auto' }}>
      {st.events.slice(0, 30).map((e, i) => (
        <Typography key={i} variant='body2' sx={{ py: 0.25 }}>
          <Box component='span' sx={{ color: 'text.secondary', mr: 1, fontFamily: 'monospace', fontSize: '0.8rem' }}>{fmt(e.at)}</Box>
          <Chip size='small' variant='outlined' sx={{ mr: 1, height: 20 }}
            color={e.kind === 'recovered' ? 'success' : e.severity === 'critical' ? 'error' : 'warning'} label={L.kind[e.kind]} />
          <b>{e.name}</b> — {e.text}
        </Typography>
      ))}
    </Box>
  )

  return (
    <Card variant='outlined'>
      <CardContent sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        <Box>
          <Typography variant='h6' sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            <i className='ri-alarm-warning-line' /> {L.title}
          </Typography>
          <Typography variant='body2' color='text.secondary'>{L.intro}</Typography>
        </Box>

        <Grid container spacing={1.5} alignItems='center'>
          <Grid size={{ xs: 12, md: 4 }}>
            <FormControlLabel control={<Switch checked={form.enabled} onChange={e => set('enabled', e.target.checked)} />} label={L.enabled} />
          </Grid>
          <Grid size={{ xs: 6, md: 4 }}>
            <TextField select fullWidth size='small' label={L.interval} value={form.intervalMinutes} onChange={e => set('intervalMinutes', Number(e.target.value))}>
              {INTERVALS.map(m => <MenuItem key={m} value={m}>{L.every(m)}</MenuItem>)}
            </TextField>
          </Grid>
          <Grid size={{ xs: 6, md: 4 }}>
            <TextField select fullWidth size='small' label={L.fails} value={form.failThreshold} onChange={e => set('failThreshold', Number(e.target.value))}>
              {[1, 2, 3, 5].map(n => <MenuItem key={n} value={n}>{L.failsN(n)}</MenuItem>)}
            </TextField>
          </Grid>
        </Grid>

        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap' }}>
          <Button variant='contained' size='small' onClick={() => call('save')} disabled={!!busy}
            startIcon={busy === 'save' ? <CircularProgress size={14} color='inherit' /> : <i className='ri-save-line' />}>{L.save}</Button>
          <Button variant='outlined' size='small' onClick={() => call('run')} disabled={!!busy || !st.servers.length}
            startIcon={busy === 'run' ? <CircularProgress size={14} /> : <i className='ri-refresh-line' />}>
            {busy === 'run' ? L.running : L.runNow}
          </Button>
          <Typography variant='caption' color='text.secondary'>
            {st.lastRunAt ? L.last(fmt(st.lastRunAt), Math.round((st.lastMs || 0) / 1000)) : L.never}
          </Typography>
          <Box sx={{ flex: 1 }} />
          <Typography variant='caption' color='text.secondary'>{L.mailState(mailOn)}</Typography>
          <Button component={Link} href='/settings?tab=notifications' size='small' startIcon={<i className='ri-mail-settings-line' />}>{L.mailLink}</Button>
        </Box>
        {msg && <Alert severity={msg.ok ? 'success' : 'error'} onClose={() => setMsg(null)}>{msg.text}</Alert>}

        {st.servers.length === 0 ? (
          <Typography variant='body2' color='text.secondary'>{L.noServers}</Typography>
        ) : (
          <Table size='small'>
            <TableHead>
              <TableRow>
                <TableCell>{L.colSrv}</TableCell>
                <TableCell>{L.colState}</TableCell>
                <TableCell>{L.colIssues}</TableCell>
                <TableCell>{L.colChecked}</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {st.servers.map(s => (
                <TableRow key={s.id}>
                  <TableCell sx={{ fontWeight: 600 }}>{serverLink?.(s.id, s.name) ?? s.name}{s.node && <Typography variant='caption' color='text.secondary' component='div'>{s.node}</Typography>}</TableCell>
                  <TableCell>{stateChip(s)}</TableCell>
                  <TableCell>
                    {s.alarms.length === 0
                      ? <Typography variant='caption' color='text.secondary'>{s.error && s.reachable === false ? s.error : L.none}</Typography>
                      : (
                        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
                          {s.alarms.map(a => {
                            // '시스템 종합 상태 Critical — 원인: …' → 첫 줄 상태, 다음 줄 원인
                            const [head, ...rest] = a.text.split(' — ')
                            return (
                              <Tooltip key={a.key} title={`${fmt(a.since)}${a.notifiedAt ? ` · ${L.mailed} ${fmt(a.notifiedAt)}` : ''}`}>
                                <Box>
                                  <Typography variant='body2' sx={{ color: a.severity === 'critical' ? 'error.main' : 'warning.main' }}>
                                    {a.severity === 'critical' ? '●' : '▲'} {head}{a.notifiedAt ? ' ✉' : ''}
                                  </Typography>
                                  {rest.length > 0 && (
                                    <Typography variant='caption' color='text.secondary' component='div' sx={{ pl: 2, wordBreak: 'break-word' }}>
                                      {rest.join(' — ')}
                                    </Typography>
                                  )}
                                </Box>
                              </Tooltip>
                            )
                          })}
                          {(s.log || []).length > 0 && (
                            <Box sx={{ mt: 0.5, pl: 2, borderLeft: '2px solid', borderColor: 'divider' }}>
                              <Typography variant='caption' fontWeight={700} component='div'>{L.selLog}</Typography>
                              {s.log!.map((l, i) => (
                                <Typography key={i} variant='caption' color='text.secondary' component='div' sx={{ fontFamily: 'monospace', wordBreak: 'break-word' }}>{l}</Typography>
                              ))}
                            </Box>
                          )}
                        </Box>
                      )}
                  </TableCell>
                  <TableCell sx={{ whiteSpace: 'nowrap' }}>{fmt(s.checkedAt)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}

        <Divider />
        {serverLink ? (
          <>
            <Button onClick={() => setHistory(true)}>{L.events} ({Math.min(st.events.length, 30)})</Button>
            <Dialog open={history} onClose={() => setHistory(false)} scroll='body' fullWidth maxWidth='md'>
              <DialogTitle>{L.events}</DialogTitle>
              <DialogContent>
                {records}
                <Button onClick={() => setHistory(false)}>{locale === 'ko' ? '닫기' : 'Close'}</Button>
              </DialogContent>
            </Dialog>
          </>
        ) : <><Typography variant='subtitle2' fontWeight={700}>{L.events}</Typography>{records}</>}
      </CardContent>
    </Card>
  )
}
