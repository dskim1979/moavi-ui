'use client'

// MOAVI: 설정 > MCP 연동 — 외부 MCP 서버(Zabbix·Grafana·Elasticsearch·NetBox 등)를 등록해 AI 운영 도우미가 함께 조회 (한국어·영문)
//  연결 시험으로 도구 목록을 받아 허용할 도구만 체크 (읽기 전용으로 표시된 도구는 기본 선택)
//  아래 카드: AI 정기 점검 (McpAiChecks — 등록한 서버를 주기적으로 점검해 보고서에 반영)
//  위쪽 카드: Pure Storage 어레이 등록 (PureStorageCard — 포함된 Fusion MCP 를 화면에서 설정)
//  맨 아래 카드: MOAVI MCP 서버 (McpServerCard — 반대 방향, 외부 AI 가 MOAVI 를 조회하도록 토큰 발급)
//  API: /api/v1/moavi/ai/mcp-servers — 화면 문구는 TEXT(ko/en), API 오류 문구는 서버가 화면 언어에 맞춰 돌려줌
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useConfirm } from '@/components/common/useConfirm' // MOAVI: 브라우저 확인 창 대신 화면 확인 창 (TTA-26-03298)
import { useCallback, useEffect, useState } from 'react'

import { useLocale } from 'next-intl'

import { useToast } from '@/contexts/ToastContext'
import {
  Alert, Box, Button, Checkbox, Chip, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel,
  Grid, IconButton, Switch, Table, TableBody, TableCell, TableHead, TableRow, TextField, Tooltip, Typography,
} from '@mui/material'

import McpAiChecks from './McpAiChecks'
import McpServerCard from './McpServerCard'
import PureStorageCard from './PureStorageCard'

type Server = {
  id: string; name: string; url: string; headerName: string; enabled: boolean; adminOnly: boolean
  allowedTools: string[]; description?: string; hasToken: boolean
}
type ProbeTool = { name: string; description: string; readOnly: boolean; blocked?: boolean }

const API = '/api/v1/moavi/ai/mcp-servers'
const EMPTY = { id: '', name: '', url: '', headerName: 'Authorization', token: '', clearToken: false, enabled: true, adminOnly: true, allowedTools: [] as string[], description: '', hasToken: false }

const TEXT = {
  ko: {
    title: 'MCP 연동',
    intro: '다른 시스템(모니터링·로그·자산관리)의 MCP 서버를 등록하면 AI 도우미가 함께 조회해 원인을 분석합니다. 허용한 도구만 사용, 대화는 감사 로그에 기록.',
    add: 'MCP 서버 등록', edit: 'MCP 서버 수정',
    warn: '외부 도구 데이터는 사용자 권한 필터 미적용. 기본은 관리자 대화 전용, 변경·삭제 도구는 허용 금지. 토큰은 읽기 전용 권장.',
    empty: '등록된 MCP 서버가 없습니다',
    colName: '이름', colUrl: '주소', colTools: '허용 도구', colScope: '사용 범위', colState: '상태',
    toolCount: (n: number) => `${n}개`, adminOnly: '관리자만', everyone: '모든 사용자', on: '사용', off: '중지',
    editTip: '수정', deleteTip: '삭제', confirmDelete: (n: string) => `'${n}' MCP 연동을 삭제할까요?`,
    name: '이름', namePh: '예: Zabbix', url: 'MCP 서버 주소 (Streamable HTTP)', urlPh: '예: http://10.0.0.20:8000/mcp',
    header: '인증 헤더', headerHelp: '보통 Authorization (Bearer 자동)', token: '토큰 (선택)', keepToken: '비워 두면 기존 토큰 유지', noAuth: '인증이 없는 서버는 비워 두세요',
    desc: '설명 (선택)', enabled: '사용', adminOnlySwitch: '관리자 대화에서만 사용', clearToken: '저장된 토큰 삭제',
    tools: (n: number) => `허용 도구 (${n})`, test: '연결 시험 · 도구 불러오기', readOnly: '읽기 전용', blocked: '삭제 계열 · 사용 불가',
    allowed: (list: string) => `허용됨: ${list} — 변경은 연결 시험 후`,
    pickHint: '연결 시험으로 도구를 불러와 선택. 허용 도구가 없으면 AI 미사용.',
    testOk: (name: string, n: number) => `연결 성공 — ${name} · 도구 ${n}개`, server: 'MCP 서버', testFail: '연결 실패',
    cancel: '취소', save: '저장', err: '오류',
    deleted: (n: string) => `"${n}" MCP 연동을 삭제했습니다`, deleteFail: (n: string) => `"${n}" MCP 연동을 삭제하지 못했습니다`,
  },
  en: {
    title: 'MCP Integrations',
    intro: 'Register MCP servers of other systems (monitoring, logs, assets) so the AI assistant can query them to analyze causes. Only allowed tools are used; conversations are audit-logged.',
    add: 'Add MCP server', edit: 'Edit MCP server',
    warn: 'External tool data is not filtered by user permissions. Admin conversations only by default; never allow tools that change or delete data. Read-only token recommended.',
    empty: 'No MCP servers registered',
    colName: 'Name', colUrl: 'URL', colTools: 'Allowed tools', colScope: 'Scope', colState: 'State',
    toolCount: (n: number) => `${n}`, adminOnly: 'Admins only', everyone: 'All users', on: 'On', off: 'Off',
    editTip: 'Edit', deleteTip: 'Delete', confirmDelete: (n: string) => `Delete the MCP integration '${n}'?`,
    name: 'Name', namePh: 'e.g. Zabbix', url: 'MCP server URL (Streamable HTTP)', urlPh: 'e.g. http://10.0.0.20:8000/mcp',
    header: 'Auth header', headerHelp: 'Usually Authorization (Bearer added automatically)', token: 'Token (optional)', keepToken: 'Leave empty to keep the current token', noAuth: 'Leave empty for servers without authentication',
    desc: 'Description (optional)', enabled: 'Enabled', adminOnlySwitch: 'Use only in administrator conversations', clearToken: 'Delete the saved token',
    tools: (n: number) => `Allowed tools (${n})`, test: 'Test connection · load tools', readOnly: 'read-only', blocked: 'destructive · not allowed',
    allowed: (list: string) => `Allowed: ${list} — test connection to change`,
    pickHint: 'Test the connection to load tools, then pick. With none allowed the AI skips this server.',
    testOk: (name: string, n: number) => `Connected — ${name} · ${n} tool(s)`, server: 'MCP server', testFail: 'Connection failed',
    cancel: 'Cancel', save: 'Save', err: 'Error',
    deleted: (n: string) => `MCP integration "${n}" deleted`, deleteFail: (n: string) => `Could not delete the MCP integration "${n}"`,
  },
}

export default function McpTab() {
  const { confirm, confirmDialog } = useConfirm()
  const toast = useToast()
  const [removing, setRemoving] = useState('')
  const L = TEXT[useLocale() === 'en' ? 'en' : 'ko']
  const [servers, setServers] = useState<Server[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [form, setForm] = useState<typeof EMPTY | null>(null)
  const [probe, setProbe] = useState<{ ok: boolean; text: string; tools?: ProbeTool[] } | null>(null)
  const [busy, setBusy] = useState<'' | 'test' | 'save'>('')

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch(API)
      const j = await res.json()
      if (!res.ok) throw new Error(j.error || `${L.err} (${res.status})`)
      setServers(j.servers || [])
      setError('')
    } catch (e: any) {
      setError(e?.message || String(e))
    } finally {
      setLoading(false)
    }
  }, [L])

  useEffect(() => { load() }, [load])

  const open = (s?: Server) => {
    setForm(s ? { ...EMPTY, ...s, token: '', clearToken: false } : { ...EMPTY })
    setProbe(null)
  }
  const set = (k: keyof typeof EMPTY, v: any) => setForm(f => (f ? { ...f, [k]: v } : f))
  const body = () => ({
    id: form!.id || undefined, name: form!.name, url: form!.url, headerName: form!.headerName, token: form!.token, clearToken: form!.clearToken,
    enabled: form!.enabled, adminOnly: form!.adminOnly, allowedTools: form!.allowedTools, description: form!.description,
  })

  const test = async () => {
    setBusy('test')
    setProbe(null)
    try {
      const res = await fetch(`${API}?action=test`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body()) })
      const j = await res.json()
      if (!j.ok) return setProbe({ ok: false, text: j.error || L.testFail })
      const tools: ProbeTool[] = j.tools || []
      setProbe({ ok: true, text: L.testOk(`${j.serverName || L.server}${j.serverVersion ? ` ${j.serverVersion}` : ''}`, tools.length), tools })
      // 처음 등록이면 읽기 전용 도구를 기본 선택
      setForm(f => (f && !f.id && f.allowedTools.length === 0 ? { ...f, allowedTools: tools.filter(t => t.readOnly && !t.blocked).map(t => t.name) } : f))
    } catch (e: any) {
      setProbe({ ok: false, text: e?.message || String(e) })
    } finally {
      setBusy('')
    }
  }

  const save = async () => {
    setBusy('save')
    try {
      const res = await fetch(form!.id ? `${API}?id=${encodeURIComponent(form!.id)}` : API, {
        method: form!.id ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body()),
      })
      const j = await res.json()
      if (!res.ok) throw new Error(j.error || `${L.err} (${res.status})`)
      setForm(null)
      load()
    } catch (e: any) {
      setProbe({ ok: false, text: e?.message || String(e) })
    } finally {
      setBusy('')
    }
  }

  const remove = async (s: Server) => {
    if (!(await confirm({ message: L.confirmDelete(s.name) }))) return
    setRemoving(s.id)
    try {
      const res = await fetch(`${API}?id=${encodeURIComponent(s.id)}`, { method: 'DELETE' })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(j?.error || `${L.err} (${res.status})`)
      toast.success(L.deleted(s.name))
    } catch (e: any) {
      toast.error(`${L.deleteFail(s.name)}: ${e?.message || String(e)}`)
    } finally {
      setRemoving('')
      load()
    }
  }

  const toggleTool = (name: string) => setForm(f => (f ? { ...f, allowedTools: f.allowedTools.includes(name) ? f.allowedTools.filter(x => x !== name) : [...f.allowedTools, name] } : f))

  return (
    <Box sx={{ p: 3, overflow: 'auto', height: '100%', display: 'flex', flexDirection: 'column', gap: 2 }}>
      {confirmDialog}
      <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 2 }}>
        <Box sx={{ flex: 1 }}>
          <Typography variant='h6'>{L.title}</Typography>
          <Typography variant='body2' color='text.secondary'>{L.intro}</Typography>
        </Box>
        <Button variant='contained' startIcon={<i className='ri-add-line' />} onClick={() => open()}>{L.add}</Button>
      </Box>

      <Alert severity='warning' icon={<i className='ri-shield-keyhole-line' />}>{L.warn}</Alert>

      {/* MOAVI 에 포함된 Pure Storage 연동 — 어레이를 화면에서 등록 */}
      <PureStorageCard onChanged={load} />

      {error && <Alert severity='error'>{error}</Alert>}

      {loading ? <CircularProgress size={24} /> : servers.length === 0 ? (
        <Box sx={{ textAlign: 'center', py: 6, opacity: 0.7 }}>
          <i className='ri-plug-2-line' style={{ fontSize: 32, opacity: 0.5 }} />
          <Typography sx={{ mt: 1 }}>{L.empty}</Typography>
        </Box>
      ) : (
        <Table size='small'>
          <TableHead>
            <TableRow>
              <TableCell>{L.colName}</TableCell><TableCell>{L.colUrl}</TableCell><TableCell>{L.colTools}</TableCell><TableCell>{L.colScope}</TableCell><TableCell>{L.colState}</TableCell><TableCell />
            </TableRow>
          </TableHead>
          <TableBody>
            {servers.map(s => (
              <TableRow key={s.id} hover>
                <TableCell sx={{ fontWeight: 600 }}>{s.name}{s.description && <Typography variant='caption' display='block' color='text.secondary'>{s.description}</Typography>}</TableCell>
                <TableCell sx={{ fontFamily: 'monospace', fontSize: '0.8rem', maxWidth: 280, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s.url}</TableCell>
                <TableCell>{L.toolCount(s.allowedTools.length)}</TableCell>
                <TableCell>{s.adminOnly ? <Chip size='small' variant='outlined' label={L.adminOnly} /> : <Chip size='small' variant='outlined' color='info' label={L.everyone} />}</TableCell>
                <TableCell>{s.enabled ? <Chip size='small' color='success' label={L.on} /> : <Chip size='small' label={L.off} />}</TableCell>
                <TableCell align='right' sx={{ whiteSpace: 'nowrap' }}>
                  <Tooltip title={L.editTip}><IconButton size='small' onClick={() => open(s)}><i className='ri-edit-line' /></IconButton></Tooltip>
                  <Tooltip title={L.deleteTip}><span><IconButton size='small' color='error' disabled={removing === s.id} onClick={() => remove(s)} aria-label={L.deleteTip}><i className='ri-delete-bin-line' /></IconButton></span></Tooltip>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}

      {/* 등록한 MCP 서버를 AI 가 주기적으로 점검 → 운영 현황 보고서 */}
      <McpAiChecks servers={servers} />

      {/* 반대 방향: 외부 AI(Claude·Gemini·사내 LLM)가 MOAVI 를 조회 — MOAVI MCP 서버 토큰 */}
      <McpServerCard />

      <Dialog open={!!form} onClose={() => setForm(null)} maxWidth='md' fullWidth>
        <DialogTitle>{form?.id ? L.edit : L.add}</DialogTitle>
        {form && (
          <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: '8px !important' }}>
            <Grid container spacing={1.5}>
              <Grid size={{ xs: 12, sm: 5 }}><TextField fullWidth size='small' label={L.name} placeholder={L.namePh} value={form.name} onChange={e => set('name', e.target.value)} /></Grid>
              <Grid size={{ xs: 12, sm: 7 }}><TextField fullWidth size='small' label={L.url} placeholder={L.urlPh} value={form.url} onChange={e => set('url', e.target.value)} /></Grid>
              <Grid size={{ xs: 12, sm: 5 }}><TextField fullWidth size='small' label={L.header} value={form.headerName} onChange={e => set('headerName', e.target.value)} helperText={L.headerHelp} /></Grid>
              <Grid size={{ xs: 12, sm: 7 }}>
                <TextField fullWidth size='small' type='password' label={L.token} value={form.token} onChange={e => set('token', e.target.value)} autoComplete='new-password'
                  helperText={form.id && form.hasToken ? L.keepToken : L.noAuth} />
              </Grid>
              <Grid size={{ xs: 12 }}><TextField fullWidth size='small' label={L.desc} value={form.description} onChange={e => set('description', e.target.value)} /></Grid>
            </Grid>
            <Box sx={{ display: 'flex', gap: 3, flexWrap: 'wrap' }}>
              <FormControlLabel control={<Switch checked={form.enabled} onChange={e => set('enabled', e.target.checked)} />} label={L.enabled} />
              <FormControlLabel control={<Switch checked={form.adminOnly} onChange={e => set('adminOnly', e.target.checked)} />} label={L.adminOnlySwitch} />
              {form.id && form.hasToken && <FormControlLabel control={<Switch checked={form.clearToken} onChange={e => set('clearToken', e.target.checked)} />} label={L.clearToken} />}
            </Box>

            <Box>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1 }}>
                <Typography variant='subtitle2' sx={{ fontWeight: 700, flex: 1 }}>{L.tools(form.allowedTools.length)}</Typography>
                <Button size='small' variant='outlined' onClick={test} disabled={!!busy || !form.url}
                  startIcon={busy === 'test' ? <CircularProgress size={14} /> : <i className='ri-plug-line' />}>{L.test}</Button>
              </Box>
              {probe && <Alert severity={probe.ok ? 'success' : 'error'} sx={{ mb: 1 }}>{probe.text}</Alert>}
              {probe?.tools?.length ? (
                <Box sx={{ maxHeight: 280, overflowY: 'auto', border: 1, borderColor: 'divider', borderRadius: 1 }}>
                  {probe.tools.map(t => (
                    <Box key={t.name} sx={{ display: 'flex', alignItems: 'flex-start', gap: 1, px: 1, py: 0.5, borderBottom: 1, borderColor: 'divider' }}>
                      <Checkbox size='small' checked={!t.blocked && form.allowedTools.includes(t.name)} disabled={!!t.blocked} onChange={() => toggleTool(t.name)} sx={{ p: 0.5 }} />
                      <Box sx={{ minWidth: 0, opacity: t.blocked ? 0.6 : 1 }}>
                        <Typography sx={{ fontFamily: 'monospace', fontSize: '0.8rem', fontWeight: 600 }}>
                          {t.name} {t.readOnly && <Chip size='small' label={L.readOnly} color='success' variant='outlined' sx={{ height: 18, fontSize: '0.65rem', ml: 0.5 }} />}
                          {t.blocked && <Chip size='small' label={L.blocked} color='error' variant='outlined' sx={{ height: 18, fontSize: '0.65rem', ml: 0.5 }} />}
                        </Typography>
                        <Typography variant='caption' color='text.secondary' sx={{ display: 'block' }}>{t.description}</Typography>
                      </Box>
                    </Box>
                  ))}
                </Box>
              ) : form.allowedTools.length ? (
                <Typography variant='caption' color='text.secondary'>{L.allowed(form.allowedTools.join(', '))}</Typography>
              ) : (
                <Typography variant='caption' color='text.secondary'>{L.pickHint}</Typography>
              )}
            </Box>
          </DialogContent>
        )}
        <DialogActions>
          <Button onClick={() => setForm(null)}>{L.cancel}</Button>
          <Button variant='contained' onClick={save} disabled={!!busy} startIcon={busy === 'save' ? <CircularProgress size={16} color='inherit' /> : <i className='ri-save-line' />}>{L.save}</Button>
        </DialogActions>
      </Dialog>
    </Box>
  )
}
