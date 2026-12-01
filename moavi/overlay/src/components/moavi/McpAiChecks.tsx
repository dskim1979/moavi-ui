'use client'

// MOAVI: 설정 > MCP 연동 > AI 정기 점검 — 등록한 MCP 서버(벤더 무관)를 AI 가 주기적으로 점검해 운영 현황 보고서에 반영
//  점검할 서버 선택·주기·사용률 기준·언어·추가 지시, 지금 점검, 마지막 결과(찾은 항목), 최근 기록
//  API: /api/v1/moavi/ai/checks — McpTab 이 등록된 서버 목록을 넘겨 줌
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useCallback, useEffect, useState } from 'react'

import { useLocale } from 'next-intl'
import {
  Alert, Box, Button, Card, CardContent, Checkbox, Chip, CircularProgress, FormControl, FormControlLabel, InputLabel,
  LinearProgress, MenuItem, Select, Switch, Table, TableBody, TableCell, TableHead, TableRow, TextField, Typography,
} from '@mui/material'

type Srv = { id: string; name: string; enabled: boolean; allowedTools: string[] }

const API = '/api/v1/moavi/ai/checks'
const INTERVALS = [60, 180, 360, 720, 1440]

const TEXT = {
  ko: {
    title: 'AI 정기 점검',
    intro: '등록한 MCP 서버(스토리지·모니터링·네트워크)를 AI 도우미가 주기적으로 조회해 알림·용량·성능·상태 점검. 결과는 운영 현황 보고서(외부 시스템 점검)·종합 판정에 반영. 조회 전용, 쓰기·삭제 도구 미사용.',
    enabled: '정기 점검 사용', interval: '주기', every: (m: number) => (m >= 1440 ? '하루 1회' : `${m / 60}시간마다`),
    servers: '점검할 MCP 서버', noServers: '먼저 MCP 서버 등록·조회 도구 허용 필요', tools: (n: number) => `허용 도구 ${n}개`, noTools: '허용 도구 없음',
    warn: '주의 기준(%)', crit: '위험 기준(%)', lang: '결과 언어', extra: '추가 지시 (선택)', extraHelp: '예: 복제 지연이 5분을 넘으면 주의로 보고',
    save: '저장', saved: '저장했습니다', runNow: '지금 점검', running: '점검 중… (몇 분 걸릴 수 있음)', started: '점검을 시작했습니다',
    cost: '점검마다 AI 호출 비용 발생. 설정 > AI 의 AI 운영 도우미 사용 필요.',
    last: '마지막 점검', never: '아직 점검하지 않았습니다', took: (s: number) => `${s}초`,
    status: { ok: '정상', warning: '주의', critical: '위험', error: '오류' } as Record<string, string>,
    colSev: '등급', colSys: '시스템', colTarget: '대상', colItem: '구분', colMsg: '내용', colAct: '조치',
    item: { alert: '알림', capacity: '용량', performance: '성능', health: '상태', security: '보안', other: '기타' } as Record<string, string>,
    none: '찾은 항목 없음', history: '최근 기록', hist: (n: number) => `${n}건`, err: '오류',
  },
  en: {
    title: 'AI scheduled checks',
    intro: 'The AI assistant periodically queries the MCP servers above (storage, monitoring, network) for alerts, capacity, performance and health. Results feed the operations report (external systems) and verdict. Read only — no write or delete tools.',
    enabled: 'Enable scheduled checks', interval: 'Interval', every: (m: number) => (m >= 1440 ? 'once a day' : `every ${m / 60} h`),
    servers: 'MCP servers to check', noServers: 'Register an MCP server above and allow its read tools first.', tools: (n: number) => `${n} allowed tool(s)`, noTools: 'no allowed tools',
    warn: 'Warning (%)', crit: 'Critical (%)', lang: 'Result language', extra: 'Additional instructions (optional)', extraHelp: 'e.g. report a warning when replication lag exceeds 5 minutes',
    save: 'Save', saved: 'Saved', runNow: 'Check now', running: 'Checking… (may take a few minutes)', started: 'Check started',
    cost: 'Each check makes AI calls. The AI assistant must be enabled in Settings > AI.',
    last: 'Last check', never: 'No check has run yet', took: (s: number) => `${s}s`,
    status: { ok: 'OK', warning: 'Warning', critical: 'Critical', error: 'Error' } as Record<string, string>,
    colSev: 'Severity', colSys: 'System', colTarget: 'Target', colItem: 'Area', colMsg: 'Details', colAct: 'Action',
    item: { alert: 'Alert', capacity: 'Capacity', performance: 'Performance', health: 'Health', security: 'Security', other: 'Other' } as Record<string, string>,
    none: 'No findings', history: 'Recent runs', hist: (n: number) => `${n} finding(s)`, err: 'Error',
  },
}
const SEV: Record<string, 'error' | 'warning' | 'success' | 'default'> = { critical: 'error', warning: 'warning', ok: 'success', error: 'error' }

export default function McpAiChecks({ servers }: { servers: Srv[] }) {
  const en = useLocale() === 'en'
  const L = TEXT[en ? 'en' : 'ko']
  const [cfg, setCfg] = useState<any>(null)
  const [state, setState] = useState<any>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ sev: 'success' | 'error' | 'info'; text: string } | null>(null)

  const load = useCallback(async () => {
    try {
      const r = await fetch(API)
      const j = await r.json().catch(() => ({}))
      if (r.ok) {
        setCfg((c: any) => c ?? j.config)
        setState(j.state)
      }
    } catch {}
  }, [])

  useEffect(() => { load() }, [load])

  const running = !!state?.running
  useEffect(() => {
    if (!running) return
    const id = setInterval(load, 5000)
    return () => clearInterval(id)
  }, [running, load])

  const call = async (url: string, init: RequestInit, ok: string) => {
    setBusy(true)
    setMsg(null)
    try {
      const r = await fetch(url, init)
      const j = await r.json().catch(() => ({}))
      if (!r.ok || j?.error) throw new Error(j?.error || `${L.err} (${r.status})`)
      if (j.config) setCfg(j.config)
      setMsg({ sev: 'success', text: ok })
      setTimeout(load, 800)
    } catch (e: any) {
      setMsg({ sev: 'error', text: e?.message || String(e) })
    } finally {
      setBusy(false)
    }
  }

  const save = () => call(API, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cfg) }, L.saved)
  const runNow = () => call(`${API}?action=run`, { method: 'POST' }, L.started)
  const toggle = (id: string, on: boolean) =>
    setCfg((c: any) => ({ ...c, serverIds: on ? [...new Set([...(c.serverIds || []), id])] : (c.serverIds || []).filter((x: string) => x !== id) }))

  const when = (t: number) => new Date(t).toLocaleString(en ? 'en-GB' : 'ko-KR', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
  const last = state?.last

  if (!cfg) return null

  return (
    <Card variant='outlined'>
      <CardContent sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
        <Box>
          <Typography fontWeight={700}><i className='ri-robot-2-line' style={{ marginRight: 6 }} />{L.title}</Typography>
          <Typography variant='body2' color='text.secondary'>{L.intro}</Typography>
        </Box>

        <Box sx={{ display: 'flex', gap: 2, alignItems: 'center', flexWrap: 'wrap' }}>
          <FormControlLabel control={<Switch checked={!!cfg.enabled} onChange={e => setCfg({ ...cfg, enabled: e.target.checked })} />} label={L.enabled} />
          <FormControl size='small' sx={{ minWidth: 150 }}>
            <InputLabel>{L.interval}</InputLabel>
            <Select label={L.interval} value={cfg.intervalMinutes} onChange={e => setCfg({ ...cfg, intervalMinutes: Number(e.target.value) })}>
              {INTERVALS.map(m => <MenuItem key={m} value={m}>{L.every(m)}</MenuItem>)}
            </Select>
          </FormControl>
          <TextField size='small' type='number' label={L.warn} value={cfg.warnPct} onChange={e => setCfg({ ...cfg, warnPct: Number(e.target.value) })} sx={{ width: 120 }} />
          <TextField size='small' type='number' label={L.crit} value={cfg.critPct} onChange={e => setCfg({ ...cfg, critPct: Number(e.target.value) })} sx={{ width: 120 }} />
          <FormControl size='small' sx={{ minWidth: 120 }}>
            <InputLabel>{L.lang}</InputLabel>
            <Select label={L.lang} value={cfg.locale} onChange={e => setCfg({ ...cfg, locale: String(e.target.value) })}>
              <MenuItem value='ko'>한국어</MenuItem>
              <MenuItem value='en'>English</MenuItem>
            </Select>
          </FormControl>
        </Box>

        <Box>
          <Typography variant='body2' fontWeight={700}>{L.servers}</Typography>
          {!servers.length && <Typography variant='caption' color='text.secondary'>{L.noServers}</Typography>}
          <Box sx={{ display: 'flex', flexWrap: 'wrap', columnGap: 3 }}>
            {servers.map(s => (
              <FormControlLabel key={s.id}
                control={<Checkbox size='small' checked={(cfg.serverIds || []).includes(s.id)} disabled={!s.enabled || !s.allowedTools.length} onChange={e => toggle(s.id, e.target.checked)} />}
                label={<Typography variant='body2'>{s.name} <Box component='span' sx={{ color: 'text.secondary' }}>· {s.allowedTools.length ? L.tools(s.allowedTools.length) : L.noTools}</Box></Typography>} />
            ))}
          </Box>
        </Box>

        <TextField size='small' label={L.extra} helperText={L.extraHelp} value={cfg.extra || ''} onChange={e => setCfg({ ...cfg, extra: e.target.value })} multiline minRows={1} fullWidth />

        <Box sx={{ display: 'flex', gap: 1, alignItems: 'center', flexWrap: 'wrap' }}>
          <Typography variant='caption' color='text.secondary' sx={{ flex: 1 }}>{L.cost}</Typography>
          <Button variant='outlined' onClick={runNow} disabled={busy || running || !(cfg.serverIds || []).length}
            startIcon={running ? <CircularProgress size={14} /> : <i className='ri-play-line' />}>{running ? L.running : L.runNow}</Button>
          <Button variant='contained' onClick={save} disabled={busy}>{L.save}</Button>
        </Box>
        {running && <LinearProgress />}
        {msg && <Alert severity={msg.sev} onClose={() => setMsg(null)}>{msg.text}</Alert>}

        <Box sx={{ display: 'flex', gap: 1, alignItems: 'center', flexWrap: 'wrap' }}>
          <Typography variant='body2' fontWeight={700}>{L.last}</Typography>
          {last
            ? <>
                <Chip size='small' color={SEV[last.status] || 'default'} label={L.status[last.status] || last.status} />
                <Typography variant='caption' color='text.secondary'>{when(last.at)} · {L.took(Math.round((last.ms || 0) / 1000))}{last.servers?.length ? ` · ${last.servers.join(', ')}` : ''}</Typography>
              </>
            : <Typography variant='caption' color='text.secondary'>{L.never}</Typography>}
        </Box>
        {last?.summary && <Typography variant='body2'>{last.summary}</Typography>}
        {last?.error && <Alert severity='error'>{last.error}</Alert>}
        {last?.ok && (
          <Table size='small'>
            <TableHead>
              <TableRow>
                <TableCell>{L.colSev}</TableCell><TableCell>{L.colSys}</TableCell><TableCell>{L.colTarget}</TableCell>
                <TableCell>{L.colItem}</TableCell><TableCell>{L.colMsg}</TableCell><TableCell>{L.colAct}</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {!last.findings?.length && <TableRow><TableCell colSpan={6} align='center' sx={{ color: 'text.secondary' }}>{L.none}</TableCell></TableRow>}
              {(last.findings || []).map((f: any, i: number) => (
                <TableRow key={i}>
                  <TableCell><Chip size='small' color={SEV[f.severity] || 'default'} label={L.status[f.severity] || f.severity} /></TableCell>
                  <TableCell>{f.system || '-'}</TableCell>
                  <TableCell>{f.target}</TableCell>
                  <TableCell>{L.item[f.item] || f.item}</TableCell>
                  <TableCell sx={{ maxWidth: 420 }}>{f.message}</TableCell>
                  <TableCell sx={{ maxWidth: 280 }}>{f.action || '-'}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}

        {state?.history?.length > 1 && (
          <Box>
            <Typography variant='body2' fontWeight={700} sx={{ mb: 0.5 }}>{L.history}</Typography>
            {state.history.slice(0, 10).map((h: any) => (
              <Box key={h.at} sx={{ display: 'flex', gap: 1, alignItems: 'center' }}>
                <Typography variant='caption' sx={{ minWidth: 90, fontFamily: 'monospace' }}>{when(h.at)}</Typography>
                <Chip size='small' variant='outlined' color={SEV[h.status] || 'default'} label={L.status[h.status] || h.status} />
                <Typography variant='caption' color='text.secondary' noWrap>{h.ok ? `${L.hist(h.findings?.length || 0)}${h.summary ? ` · ${h.summary}` : ''}` : h.error}</Typography>
              </Box>
            ))}
          </Box>
        )}
      </CardContent>
    </Card>
  )
}
