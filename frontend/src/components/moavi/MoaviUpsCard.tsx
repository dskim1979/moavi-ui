'use client'

// MOAVI: 설정 > 하드웨어(BMC) 아래 'UPS' — SNMP v2c 로 UPS 상태를 읽을 장비 등록·시험·수정·삭제 (한국어·영문)
//  API: /api/v1/moavi/ups/devices (커뮤니티 문자열은 서버에서 암호화 저장, 화면으로 돌려주지 않음)
//  APC 네트워크 관리 카드는 PowerNet MIB, 그 밖의 UPS 는 표준 UPS-MIB(RFC 1628). 이상은 하드웨어 감시가 알림·메일
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useConfirm } from '@/components/common/useConfirm' // MOAVI: 브라우저 확인 창 대신 화면 확인 창 (TTA-26-03298)
import { useCallback, useEffect, useState } from 'react'

import { useLocale } from 'next-intl'
import {
  Alert, Box, Button, Card, CardContent, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, Grid,
  IconButton, Table, TableBody, TableCell, TableHead, TableRow, TextField, Tooltip, Typography,
} from '@mui/material'

type Device = { id: string; name: string; host: string; port: number; location?: string; hasCommunity: boolean }

const EMPTY = { id: '', name: '', host: '', port: '161', community: '', location: '' }
const API = '/api/v1/moavi/ups/devices'

const TEXT = {
  ko: {
    title: 'UPS', add: 'UPS 등록', edit: 'UPS 수정',
    intro: 'UPS 네트워크 카드(APC NMC 등)를 SNMP v2c 로 읽어 정전·배터리 운전·배터리 교체·과부하를 하드웨어 감시로 알립니다. 조회만 하며 UPS 설정은 바꾸지 않습니다. APC 는 PowerNet MIB, 그 밖의 UPS 는 표준 UPS-MIB(RFC 1628)를 씁니다.',
    empty: '등록된 UPS 가 없습니다.', name: '이름', namePh: '예: 전산실 UPS-1', host: '주소', hostPh: '예: 10.0.0.30', port: 'SNMP 포트',
    community: '커뮤니티 문자열 (읽기 전용)', keep: '비워 두면 기존 값 유지', location: '위치 (선택)', locationPh: '예: 2층 전산실 A열',
    communityHelp: 'UPS 네트워크 카드에서 이 MOAVI 서버만 읽기(Read) 접근할 수 있게 설정하세요. 쓰기(Write) 커뮤니티는 쓰지 마세요.',
    colName: '이름', colHost: '주소', colLocation: '위치', test: '연결 시험', save: '저장', cancel: '취소',
    editTip: '수정', deleteTip: '삭제', confirmDelete: (n: string) => `'${n}' UPS 등록을 삭제할까요?`, err: '오류',
    testOk: (r: any) => `연결 성공 — ${[r.vendor, r.model].filter(Boolean).join(' ') || 'UPS'} (${r.mib === 'apc' ? 'APC PowerNet MIB' : 'UPS-MIB'}) · 배터리 ${r.chargePct ?? '—'}%${r.issues?.length ? ` · 이상: ${r.issues.join(', ')}` : ''}`,
  },
  en: {
    title: 'UPS', add: 'Register UPS', edit: 'Edit UPS',
    intro: 'Reads UPS network cards (APC NMC and others) over SNMP v2c; hardware monitoring alerts on power loss, running on battery, battery replacement and overload. Read only — UPS settings are never changed. APC uses the PowerNet MIB, other UPS units the standard UPS-MIB (RFC 1628).',
    empty: 'No UPS units are registered.', name: 'Name', namePh: 'e.g. Server room UPS-1', host: 'Address', hostPh: 'e.g. 10.0.0.30', port: 'SNMP port',
    community: 'Community string (read-only)', keep: 'Leave empty to keep the current value', location: 'Location (optional)', locationPh: 'e.g. Server room row A',
    communityHelp: 'On the UPS network card, give read access to this MOAVI server only. Do not use a write community.',
    colName: 'Name', colHost: 'Address', colLocation: 'Location', test: 'Test connection', save: 'Save', cancel: 'Cancel',
    editTip: 'Edit', deleteTip: 'Delete', confirmDelete: (n: string) => `Delete the UPS '${n}'?`, err: 'Error',
    testOk: (r: any) => `Connected — ${[r.vendor, r.model].filter(Boolean).join(' ') || 'UPS'} (${r.mib === 'apc' ? 'APC PowerNet MIB' : 'UPS-MIB'}) · battery ${r.chargePct ?? '—'}%${r.issues?.length ? ` · problems: ${r.issues.join(', ')}` : ''}`,
  },
}

export default function MoaviUpsCard() {
  const { confirm, confirmDialog } = useConfirm()
  const L = TEXT[useLocale() === 'ko' ? 'ko' : 'en']
  const [devices, setDevices] = useState<Device[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [form, setForm] = useState<typeof EMPTY | null>(null)
  const [busy, setBusy] = useState<'' | 'test' | 'save'>('')
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch(API)
      const j = await res.json()
      if (!res.ok) throw new Error(j.error || `${L.err} (${res.status})`)
      setDevices(j.devices || [])
      setError('')
    } catch (e: any) {
      setError(e?.message || String(e))
    } finally {
      setLoading(false)
    }
  }, [L.err])

  useEffect(() => { load() }, [load])

  const set = (k: keyof typeof EMPTY, v: string) => setForm(f => (f ? { ...f, [k]: v } : f))
  const payload = () => ({ id: form!.id || undefined, name: form!.name, host: form!.host, port: Number(form!.port) || 161, community: form!.community, location: form!.location })

  const test = async () => {
    setBusy('test')
    setResult(null)
    try {
      const res = await fetch(`${API}?action=test`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload()) })
      const j = await res.json()
      setResult(j.ok ? { ok: true, text: L.testOk(j) } : { ok: false, text: j.error || L.err })
    } catch (e: any) {
      setResult({ ok: false, text: e?.message || String(e) })
    } finally {
      setBusy('')
    }
  }

  const save = async () => {
    setBusy('save')
    setResult(null)
    try {
      const res = await fetch(form!.id ? `${API}?id=${encodeURIComponent(form!.id)}` : API, {
        method: form!.id ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload()),
      })
      const j = await res.json()
      if (!res.ok) throw new Error(j.error || `${L.err} (${res.status})`)
      setForm(null)
      load()
    } catch (e: any) {
      setResult({ ok: false, text: e?.message || String(e) })
    } finally {
      setBusy('')
    }
  }

  const remove = async (d: Device) => {
    if (!(await confirm({ message: L.confirmDelete(d.name) }))) return
    await fetch(`${API}?id=${encodeURIComponent(d.id)}`, { method: 'DELETE' })
    load()
  }

  return (
    <Card variant='outlined' sx={{ mt: 3 }}>
      {confirmDialog}
      <CardContent>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1 }}>
          <i className='ri-battery-charge-line' style={{ fontSize: 20 }} />
          <Typography variant='h6' sx={{ flex: 1 }}>{L.title}</Typography>
          <Button size='small' variant='contained' startIcon={<i className='ri-add-line' />} onClick={() => { setForm({ ...EMPTY }); setResult(null) }}>{L.add}</Button>
        </Box>
        <Typography variant='body2' color='text.secondary' sx={{ mb: 2 }}>{L.intro}</Typography>
        {error && <Alert severity='error' sx={{ mb: 1 }}>{error}</Alert>}
        {loading ? <CircularProgress size={20} /> : !devices.length ? (
          <Typography variant='body2' color='text.secondary'>{L.empty}</Typography>
        ) : (
          <Table size='small'>
            <TableHead>
              <TableRow>
                <TableCell>{L.colName}</TableCell>
                <TableCell>{L.colHost}</TableCell>
                <TableCell>{L.colLocation}</TableCell>
                <TableCell align='right' />
              </TableRow>
            </TableHead>
            <TableBody>
              {devices.map(d => (
                <TableRow key={d.id} hover>
                  <TableCell>{d.name}</TableCell>
                  <TableCell sx={{ fontFamily: 'monospace' }}>{d.host}{d.port !== 161 ? `:${d.port}` : ''}</TableCell>
                  <TableCell>{d.location || '—'}</TableCell>
                  <TableCell align='right' sx={{ whiteSpace: 'nowrap' }}>
                    <Tooltip title={L.editTip}><IconButton size='small' onClick={() => { setForm({ id: d.id, name: d.name, host: d.host, port: String(d.port), community: '', location: d.location || '' }); setResult(null) }}><i className='ri-edit-line' /></IconButton></Tooltip>
                    <Tooltip title={L.deleteTip}><IconButton size='small' color='error' onClick={() => remove(d)}><i className='ri-delete-bin-line' /></IconButton></Tooltip>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>

      <Dialog scroll='body' open={!!form} onClose={() => setForm(null)} maxWidth='sm' fullWidth>
        <DialogTitle>{form?.id ? L.edit : L.add}</DialogTitle>
        {form && (
          <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: '8px !important' }}>
            <Grid container spacing={1.5}>
              <Grid size={{ xs: 12, sm: 6 }}><TextField fullWidth size='small' label={L.name} placeholder={L.namePh} value={form.name} onChange={e => set('name', e.target.value)} /></Grid>
              <Grid size={{ xs: 12, sm: 6 }}><TextField fullWidth size='small' label={L.location} placeholder={L.locationPh} value={form.location} onChange={e => set('location', e.target.value)} /></Grid>
              <Grid size={{ xs: 8 }}><TextField fullWidth size='small' label={L.host} placeholder={L.hostPh} value={form.host} onChange={e => set('host', e.target.value)} /></Grid>
              <Grid size={{ xs: 4 }}><TextField fullWidth size='small' label={L.port} value={form.port} onChange={e => set('port', e.target.value.replace(/\D/g, ''))} /></Grid>
              <Grid size={{ xs: 12 }}>
                <TextField fullWidth size='small' type='password' label={L.community} value={form.community} onChange={e => set('community', e.target.value)}
                  autoComplete='new-password' helperText={form.id ? `${L.keep} · ${L.communityHelp}` : L.communityHelp} />
              </Grid>
            </Grid>
            {result && <Alert severity={result.ok ? 'success' : 'error'}>{result.text}</Alert>}
          </DialogContent>
        )}
        <DialogActions>
          <Button onClick={test} disabled={!!busy} startIcon={busy === 'test' ? <CircularProgress size={16} /> : <i className='ri-plug-line' />}>{L.test}</Button>
          <Box sx={{ flex: 1 }} />
          <Button onClick={() => setForm(null)}>{L.cancel}</Button>
          <Button variant='contained' onClick={save} disabled={!!busy} startIcon={busy === 'save' ? <CircularProgress size={16} color='inherit' /> : <i className='ri-save-line' />}>{L.save}</Button>
        </DialogActions>
      </Dialog>
    </Card>
  )
}
