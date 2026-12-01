'use client'

// MOAVI: 설정 > MCP 연동 > Pure Storage — FlashArray·FlashBlade 를 화면에서 등록 (명령줄 작업 없음)
//  저장하면 moavi-fusion-mcp 컨테이너가 토큰으로 접속을 확인하고 설정을 만들어 다시 뜸 → MCP 연동에 'Pure Storage' 자동 등록
//  API: /api/v1/moavi/pure — 토큰은 서버에 암호화 저장, 화면으로 돌려주지 않음
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/ 로 복사하고, McpTab 이 씁니다.

import { useCallback, useEffect, useState } from 'react'

import { useLocale } from 'next-intl'
import {
  Alert, Box, Button, Card, CardContent, Checkbox, Chip, CircularProgress, Collapse, Dialog, DialogActions, DialogContent,
  DialogTitle, FormControl, FormControlLabel, IconButton, InputLabel, MenuItem, Select, Table, TableBody, TableCell, TableHead,
  TableRow, TextField, Tooltip, Typography,
} from '@mui/material'

type Arr = { id?: string; type: 'FA' | 'FB'; host: string; name?: string; apiVersion?: string; hasToken?: boolean; token?: string }

const API = '/api/v1/moavi/pure'

const TEXT = {
  ko: {
    title: 'Pure Storage (FlashArray · FlashBlade)',
    intro: '어레이 주소·API 토큰을 등록하면 내장 Pure Storage 연동(Fusion MCP)이 접속 확인 후 켜짐. AI 도우미가 조회하며, 아래 “AI 정기 점검”에서 선택하면 운영 현황 보고서에 반영.',
    add: '어레이 추가', edit: '어레이 수정', none: '등록된 어레이가 없습니다',
    colType: '종류', colHost: '관리 주소', colName: '어레이 이름', colApi: 'API', colToken: '토큰',
    fa: 'FlashArray', fb: 'FlashBlade', saved: '저장됨',
    insecure: '어레이 인증서를 확인하지 않음 (사설 인증서)', apply: '저장하고 연결', applying: '접속 확인 중… (최대 1분)',
    ok: (n: number) => `어레이 ${n}대 접속 완료. MCP 연동에 'Pure Storage' 등록됨.`, cleared: 'Pure Storage 연동 설정을 지웠습니다.',
    last: (t: string, ok: boolean) => `마지막 적용 ${t} · ${ok ? '성공' : '실패'}`, log: '접속 기록', hideLog: '기록 숨기기',
    notReady: 'Pure Storage 연동 컨테이너 미준비. MOAVI 최신 버전으로 업그레이드 필요.',
    dlg: {
      type: '종류', host: '관리 주소', hostHelp: '예: https://fa1.example.com (인증서의 호스트 이름 권장)',
      token: 'API 토큰', tokenKeep: '비워 두면 저장된 토큰 유지', tokenHelp: '어레이에서 만든 API 토큰 (읽기 전용 역할 권장)',
      ok: '확인', cancel: '취소',
    },
    tips: [
      '토큰은 어레이마다 권장 — 성능 정보는 어레이별 토큰 필요.',
      '토큰 하나로 같은 fleet 의 다른 어레이까지 조회하려면 array_admin 역할 필요.',
      '토큰은 암호화 저장, 다시 표시 안 됨. 쓰기 도구 미사용(조회 전용).',
    ],
    remove: '삭제', err: '오류',
  },
  en: {
    title: 'Pure Storage (FlashArray · FlashBlade)',
    intro: 'Register array addresses and API tokens; the built-in Pure Storage integration (Fusion MCP) verifies them and starts. The AI assistant can query them; select Pure Storage in “AI scheduled checks” below to add results to the operations report.',
    add: 'Add array', edit: 'Edit array', none: 'No arrays registered',
    colType: 'Type', colHost: 'Management address', colName: 'Array name', colApi: 'API', colToken: 'Token',
    fa: 'FlashArray', fb: 'FlashBlade', saved: 'Saved',
    insecure: 'Do not verify array certificates (self-signed)', apply: 'Save and connect', applying: 'Verifying… (up to 1 minute)',
    ok: (n: number) => `Connected to ${n} array(s). 'Pure Storage' was registered in MCP integrations.`, cleared: 'The Pure Storage configuration was removed.',
    last: (t: string, ok: boolean) => `Last applied ${t} · ${ok ? 'succeeded' : 'failed'}`, log: 'Connection log', hideLog: 'Hide log',
    notReady: 'The Pure Storage container is not ready yet. Upgrade MOAVI to the latest version to use it.',
    dlg: {
      type: 'Type', host: 'Management address', hostHelp: 'e.g. https://fa1.example.com (prefer the host name in the certificate)',
      token: 'API token', tokenKeep: 'Leave empty to keep the saved token', tokenHelp: 'API token created on the array (read-only role recommended)',
      ok: 'OK', cancel: 'Cancel',
    },
    tips: [
      'Add a token for every array — performance data needs a token per array.',
      'To query other arrays in the same fleet through one token, that token needs the array_admin role.',
      'Tokens are stored encrypted and never shown again. Write tools stay disabled (read only).',
    ],
    remove: 'Remove', err: 'Error',
  },
}

export default function PureStorageCard({ onChanged }: { onChanged?: () => void }) {
  const en = useLocale() === 'en'
  const L = TEXT[en ? 'en' : 'ko']
  const [arrays, setArrays] = useState<Arr[]>([])
  const [insecure, setInsecure] = useState(false)
  const [applied, setApplied] = useState<any>(null)
  const [available, setAvailable] = useState(true)
  const [dirty, setDirty] = useState(false)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ sev: 'success' | 'error' | 'info'; text: string } | null>(null)
  const [showLog, setShowLog] = useState(false)
  const [edit, setEdit] = useState<{ index: number; a: Arr } | null>(null)

  const take = (j: any) => {
    setArrays(Array.isArray(j?.arrays) ? j.arrays : [])
    setInsecure(!!j?.insecure)
    setApplied(j?.applied || null)
    if (typeof j?.available === 'boolean') setAvailable(j.available)
  }

  const load = useCallback(async () => {
    try {
      const r = await fetch(API)
      const j = await r.json().catch(() => ({}))
      if (r.ok) take(j)
    } catch {}
  }, [])

  useEffect(() => { load() }, [load])

  const apply = async () => {
    setBusy(true)
    setMsg(null)
    try {
      const r = await fetch(API, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ arrays: arrays.map(a => ({ id: a.id, type: a.type, host: a.host, token: a.token || undefined })), insecure }),
      })
      const j = await r.json().catch(() => ({}))
      if (!r.ok || j?.error) {
        if (j?.arrays) setApplied(j.applied || null)
        setMsg({ sev: 'error', text: j?.error || `${L.err} (${r.status})` })
        setShowLog(true)
        return
      }
      take(j)
      setDirty(false)
      setMsg({ sev: 'success', text: j.arrays?.length ? L.ok(j.arrays.length) : L.cleared })
      onChanged?.()
    } catch (e: any) {
      setMsg({ sev: 'error', text: e?.message || String(e) })
    } finally {
      setBusy(false)
    }
  }

  const saveRow = () => {
    if (!edit) return
    const next = [...arrays]
    if (edit.index < 0) next.push(edit.a)
    else next[edit.index] = edit.a
    setArrays(next)
    setDirty(true)
    setEdit(null)
  }

  const when = (t: number) => new Date(t).toLocaleString(en ? 'en-GB' : 'ko-KR', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })

  return (
    <Card variant='outlined'>
      <CardContent sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
        <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 2 }}>
          <Box sx={{ flex: 1 }}>
            <Typography fontWeight={700}><i className='ri-database-2-line' style={{ marginRight: 6 }} />{L.title}</Typography>
            <Typography variant='body2' color='text.secondary'>{L.intro}</Typography>
          </Box>
          <Button size='small' variant='outlined' startIcon={<i className='ri-add-line' />} disabled={!available || busy}
            onClick={() => setEdit({ index: -1, a: { type: 'FA', host: '', token: '' } })}>{L.add}</Button>
        </Box>

        {!available && <Alert severity='info'>{L.notReady}</Alert>}

        <Table size='small'>
          <TableHead>
            <TableRow>
              <TableCell>{L.colType}</TableCell>
              <TableCell>{L.colHost}</TableCell>
              <TableCell>{L.colName}</TableCell>
              <TableCell>{L.colApi}</TableCell>
              <TableCell>{L.colToken}</TableCell>
              <TableCell align='right' />
            </TableRow>
          </TableHead>
          <TableBody>
            {!arrays.length && <TableRow><TableCell colSpan={6} align='center' sx={{ color: 'text.secondary', py: 2.5 }}>{L.none}</TableCell></TableRow>}
            {arrays.map((a, i) => (
              <TableRow key={a.id || `new-${i}`}>
                <TableCell><Chip size='small' variant='outlined' label={a.type === 'FB' ? L.fb : L.fa} /></TableCell>
                <TableCell sx={{ fontFamily: 'monospace', fontSize: 13 }}>{a.host}</TableCell>
                <TableCell>{a.name || '—'}</TableCell>
                <TableCell><Typography variant='caption'>{a.apiVersion || '—'}</Typography></TableCell>
                <TableCell>{a.token ? <Chip size='small' color='info' variant='outlined' label='●●●●' /> : a.hasToken ? <Chip size='small' variant='outlined' label={L.saved} /> : '—'}</TableCell>
                <TableCell align='right' sx={{ whiteSpace: 'nowrap' }}>
                  <IconButton size='small' disabled={busy} onClick={() => setEdit({ index: i, a: { ...a, token: '' } })}><i className='ri-edit-line' /></IconButton>
                  <Tooltip title={L.remove}>
                    <IconButton size='small' disabled={busy} onClick={() => { setArrays(arrays.filter((_, k) => k !== i)); setDirty(true) }}><i className='ri-delete-bin-line' /></IconButton>
                  </Tooltip>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>

        <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, flexWrap: 'wrap' }}>
          <FormControlLabel control={<Checkbox size='small' checked={insecure} onChange={e => { setInsecure(e.target.checked); setDirty(true) }} />}
            label={<Typography variant='body2'>{L.insecure}</Typography>} />
          <Box sx={{ flex: 1 }} />
          {applied && <Typography variant='caption' color='text.secondary'>{L.last(when(applied.at), !!applied.ok)}</Typography>}
          <Button variant='contained' onClick={apply} disabled={!available || busy || (!dirty && !!applied?.ok)}
            startIcon={busy ? <CircularProgress size={16} color='inherit' /> : <i className='ri-plug-line' />}>
            {busy ? L.applying : L.apply}
          </Button>
        </Box>

        {msg && <Alert severity={msg.sev} onClose={() => setMsg(null)}>{msg.text}</Alert>}
        {applied?.log && (
          <Box>
            <Button size='small' onClick={() => setShowLog(!showLog)}>{showLog ? L.hideLog : L.log}</Button>
            <Collapse in={showLog}>
              <Box sx={{ p: 1.5, borderRadius: 1, bgcolor: 'action.hover', fontFamily: 'monospace', fontSize: 12, whiteSpace: 'pre-wrap', maxHeight: 220, overflow: 'auto' }}>
                {applied.log}
              </Box>
            </Collapse>
          </Box>
        )}

        <Box>
          {L.tips.map(t => <Typography key={t} variant='caption' color='text.secondary' component='div'>· {t}</Typography>)}
        </Box>
      </CardContent>

      <Dialog open={!!edit} onClose={() => setEdit(null)} maxWidth='sm' fullWidth>
        <DialogTitle>{edit && edit.index >= 0 ? L.edit : L.add}</DialogTitle>
        {edit && (
          <DialogContent dividers sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <FormControl size='small' fullWidth>
              <InputLabel>{L.dlg.type}</InputLabel>
              <Select label={L.dlg.type} value={edit.a.type} onChange={e => setEdit({ ...edit, a: { ...edit.a, type: e.target.value as 'FA' | 'FB' } })}>
                <MenuItem value='FA'>{L.fa}</MenuItem>
                <MenuItem value='FB'>{L.fb}</MenuItem>
              </Select>
            </FormControl>
            <TextField size='small' label={L.dlg.host} helperText={L.dlg.hostHelp} value={edit.a.host} autoFocus
              onChange={e => setEdit({ ...edit, a: { ...edit.a, host: e.target.value.trim() } })} />
            <TextField size='small' type='password' autoComplete='new-password' label={L.dlg.token}
              helperText={edit.a.hasToken ? L.dlg.tokenKeep : L.dlg.tokenHelp} value={edit.a.token || ''}
              onChange={e => setEdit({ ...edit, a: { ...edit.a, token: e.target.value } })} />
          </DialogContent>
        )}
        <DialogActions>
          <Button onClick={() => setEdit(null)}>{L.dlg.cancel}</Button>
          <Button variant='contained' disabled={!edit?.a.host || (!edit?.a.token && !edit?.a.hasToken)} onClick={saveRow}>{L.dlg.ok}</Button>
        </DialogActions>
      </Dialog>
    </Card>
  )
}
