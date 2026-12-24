'use client'

// MOAVI 쿠버네티스 화면이 함께 쓰는 것: 두 언어 문구, 읽기·바꾸기 호출, 상태 표시, 표
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useCallback, useState, type ReactNode } from 'react'

import { useLocale } from 'next-intl'
import useSWR from 'swr'
import { Alert, Box, Button, Chip, Dialog, DialogActions, DialogContent, LinearProgress, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, TextField, Typography } from '@mui/material'

import AppDialogTitle from '@/components/ui/AppDialogTitle'

export function useT() {
  const en = useLocale() === 'en'

  return useCallback((ko: string, english: string) => (en ? english : ko), [en])
}

export class ApiError extends Error {
  constructor(message: string, public status: number, public code?: string, public body?: any) { super(message) }
}

export async function api<T = any>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init && { ...init, headers: { 'Content-Type': 'application/json' } })
  const j = await res.json().catch(() => null)
  if (!res.ok) throw new ApiError(j?.error || `HTTP ${res.status}`, res.status, j?.code, j)

  return j?.data as T
}
export const BASE = '/api/v1/moavi/kube/clusters'
/** Proxmox 연결 목록 — 다른 화면(사이트 복구·DRS 등)은 같은 주소를 { data } 째로 SWR 에 담으므로 키를 따로 둠 (같은 키면 그쪽 값이 와서 깨짐) */
export const PVE_LIST = ['moavi-kube:pve', '/api/v1/connections?type=pve'] as const
export const pveList = async ([, url]: readonly [string, string]): Promise<{ id: string; name: string }[]> => { const d = await api<any>(url); return Array.isArray(d) ? d : [] }

/** 자주 만나는 오류를 할 일로 바꿔 말함. 나머지는 클러스터가 한 말 그대로 */
export function explain(e: unknown, t: (ko: string, en: string) => string): string {
  const { code, status, message } = e as ApiError
  const known: Record<string, [string, string]> = {
    'kubeconfig.yaml': ['kubeconfig 를 읽을 수 없습니다. 파일 내용을 통째로 붙여 넣었는지 확인하세요.', 'This kubeconfig cannot be read. Paste the whole file.'],
    'kubeconfig.empty': ['kubeconfig 에 접속 대상(context)이 없습니다.', 'The kubeconfig has no context.'],
    'kubeconfig.context': ['사용할 context 를 고르세요.', 'Choose a context.'],
    'kubeconfig.server': ['서버 주소가 없거나 올바르지 않습니다.', 'The server address is missing or not valid.'],
    'kubeconfig.https': ['https 주소만 등록할 수 있습니다.', 'Only https addresses can be added.'],
    'kubeconfig.exec': ['외부 프로그램으로 로그인하는 kubeconfig 는 쓸 수 없습니다. 서비스 계정 토큰이 든 kubeconfig 를 만들어 붙여 넣으세요.', 'A kubeconfig that logs in through a program cannot be used. Paste one that holds a service account token.'],
    'kubeconfig.file': ["인증서가 파일 경로로 적혀 있습니다. 'kubectl config view --raw --flatten' 의 결과를 붙여 넣으세요.", "The certificates are file paths. Paste the output of 'kubectl config view --raw --flatten'."],
    'kubeconfig.auth': ['토큰이나 클라이언트 인증서가 없습니다.', 'There is no token or client certificate.'],
    'kubeconfig.pem': ['인증서 내용이 올바르지 않습니다.', 'The certificate is not valid.'],
    'kubeconfig.insecure': ['인증서 확인을 끈 kubeconfig 는 등록할 수 없습니다. certificate-authority-data 를 넣어 주세요.', 'A kubeconfig that skips certificate checks cannot be added. Give certificate-authority-data.'],
    'store.name': ['같은 이름의 클러스터가 있습니다.', 'A cluster with this name exists.'],
    certificate: ['클러스터 인증서를 확인할 수 없습니다. kubeconfig 의 CA 인증서를 확인하세요.', 'The certificate of the cluster is not trusted. Check the CA in the kubeconfig.'],
    refused: ['클러스터가 접속을 거부했습니다. 주소와 포트, 방화벽을 확인하세요.', 'The connection was refused. Check the address, the port and the firewall.'],
    dns: ['서버 이름을 찾을 수 없습니다.', 'The server name cannot be resolved.'],
    timeout: ['클러스터가 응답하지 않습니다. 네트워크와 방화벽을 확인하세요.', 'The cluster does not answer. Check the network and the firewall.'],
    BlockedAddress: ['이 주소는 클러스터로 등록할 수 없습니다.', 'This address is not allowed for a cluster.'],
    readOnly: ["이 클러스터는 MOAVI 에서 조회 전용입니다. '설정'에서 바꿀 수 있습니다.", 'This cluster is view only in MOAVI. Change it under Settings.'],
    podAccessOff: ["이 클러스터는 파드 접속이 꺼져 있습니다. '설정'에서 켤 수 있습니다.", 'Pod access is off for this cluster. Turn it on under Settings.'],
    'apply.empty': ['적용할 내용이 없습니다. YAML 을 넣어 주세요.', 'There is nothing to apply. Enter YAML.'],
    'apply.tooMany': ['한 번에 200개까지만 적용할 수 있습니다. 나누어 적용하세요.', 'Apply 200 objects at most at a time. Split them.'],
    'apply.incomplete': ['모든 항목에 apiVersion, kind, metadata.name 이 있어야 합니다.', 'Each object needs apiVersion, kind and metadata.name.'],
    'apply.masked': ["가려진 시크릿 값은 적용할 수 없습니다. '값 바꾸기'로 바꾸세요.", "The masked values of a Secret cannot be applied: change them with 'Set key'."],
  }
  if (code && known[code]) return t(...known[code])
  // 파서가 알려 주는 위치·이유는 그대로 덧붙임
  if (code === 'apply.yaml') return `${t('YAML 을 읽을 수 없습니다', 'The YAML cannot be read')}: ${String(message).replace(/^YAML: /, '')}`
  if (status === 424) return t('클러스터가 로그인을 거부했습니다. 토큰이 만료됐으면 설정에서 접속 정보를 바꾸세요.', 'The cluster refused the login. If the token expired, replace the credentials under Settings.')

  return message || String(e)
}

export function useView<T = any>(id: string, view: string | null, params: Record<string, string | undefined | null> = {}, refresh = 0) {
  const q = new URLSearchParams({ view: view ?? '' })
  for (const [k, v] of Object.entries(params)) if (v) q.set(k, v)

  return useSWR<T, ApiError>(view ? `${BASE}/${id}?${q}` : null, (url: string) => api<T>(url), { refreshInterval: refresh, keepPreviousData: true, revalidateOnFocus: false, shouldRetryOnError: false })
}

export const runAction = (id: string, action: string, input: object) => api<any>(`${BASE}/${id}`, { method: 'POST', body: JSON.stringify({ action, input }) })

export const COLORS: Record<string, string> = { ok: '#4caf50', warn: '#ff9800', bad: '#f44336', idle: '#9e9e9e', high: '#f44336', medium: '#ff9800', low: '#9e9e9e' }
export const Dot = ({ level, label }: { level: string; label?: string }) => (
  <Box component='span' role={label ? 'img' : undefined} aria-label={label} sx={{ display: 'inline-block', width: 9, height: 9, borderRadius: '50%', bgcolor: COLORS[level] ?? COLORS.idle, flexShrink: 0 }} />
)
export const State = ({ level, children }: { level: string; children: ReactNode }) => (
  <Box component='span' sx={{ display: 'inline-flex', alignItems: 'center', gap: 1.5 }}><Dot level={level} />{children}</Box>
)

export function size(n: number): string {
  if (!n) return '0'
  const u = ['B', 'KiB', 'MiB', 'GiB', 'TiB', 'PiB']
  const i = Math.min(u.length - 1, Math.floor(Math.log2(Math.abs(n)) / 10))

  return `${(n / 1024 ** i).toFixed(i && n / 1024 ** i < 100 ? 1 : 0)} ${u[i]}`
}
export const cores = (n: number) => (n === 0 ? '0' : n < 1 ? `${Math.round(n * 1000)}m` : n.toFixed(n < 10 ? 1 : 0))

export function useAgo() {
  const t = useT()

  return (iso?: string | null) => {
    if (!iso) return '—'
    const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000)
    if (s < 60) return t('방금', 'now')
    if (s < 3600) return t(`${Math.floor(s / 60)}분 전`, `${Math.floor(s / 60)}m ago`)
    if (s < 86400) return t(`${Math.floor(s / 3600)}시간 전`, `${Math.floor(s / 3600)}h ago`)

    return t(`${Math.floor(s / 86400)}일 전`, `${Math.floor(s / 86400)}d ago`)
  }
}

export const Loading = ({ on }: { on: boolean }) => <Box sx={{ height: 4 }}>{on && <LinearProgress />}</Box>
export function Problem({ error }: { error: unknown }) {
  const t = useT()

  return error ? <Alert severity='error' sx={{ my: 2 }}>{explain(error, t)}</Alert> : null
}

export interface Column<R> { head: string; cell: (r: R) => ReactNode; width?: number | string }
export function Rows<R>({ rows, columns, empty, onPick, keyOf, max = 600 }: { rows: R[]; columns: Column<R>[]; empty: string; onPick?: (r: R) => void; keyOf: (r: R, i: number) => string; max?: number | string }) {
  if (!rows.length) return <Typography color='text.secondary' sx={{ py: 8, textAlign: 'center' }}>{empty}</Typography>

  return (
    <TableContainer sx={{ maxHeight: max }}>
      <Table size='small' stickyHeader>
        <TableHead><TableRow>{columns.map(c => <TableCell key={c.head} sx={{ whiteSpace: 'nowrap', width: c.width }}>{c.head}</TableCell>)}</TableRow></TableHead>
        <TableBody>
          {rows.map((r, i) => (
            <TableRow key={keyOf(r, i)} hover={!!onPick} tabIndex={onPick ? 0 : undefined} onClick={onPick && (() => onPick(r))} onKeyDown={onPick && (e => { if (e.key === 'Enter' && e.target === e.currentTarget) onPick(r) })} sx={onPick ? { cursor: 'pointer' } : undefined}>
              {columns.map(c => <TableCell key={c.head} sx={{ maxWidth: 420, overflow: 'hidden', textOverflow: 'ellipsis' }}>{c.cell(r)}</TableCell>)}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableContainer>
  )
}

/** 작은 빨간 글씨: 어두운 화면에서는 밝은 빨강이라야 읽힘 */
export const BAD_TEXT = { color: 'error.main', '[data-dark] &': { color: '#FF8A8A' } }

export const Section = ({ title, note, action, children }: { title: ReactNode; note?: ReactNode; action?: ReactNode; children: ReactNode }) => (
  <Box component='section' sx={{ border: 1, borderColor: 'divider', borderRadius: 2, p: 5, mb: 5, minWidth: 0, bgcolor: 'background.paper' }}>
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 3, mb: 4, flexWrap: 'wrap' }}><Typography variant='subtitle1' component='h2' fontWeight={700} color='text.primary'>{title}</Typography>{note && <Typography variant='body2' color='text.secondary'>{note}</Typography>}{action && <Box sx={{ ml: 'auto' }}>{action}</Box>}</Box>
    {children}
  </Box>
)

export const Meter = ({ value, of, text }: { value: number; of: number; text: string }) => {
  const p = of > 0 ? Math.min(100, (value / of) * 100) : 0

  return <Box sx={{ minWidth: 110 }}><Typography variant='caption'>{text}</Typography><LinearProgress variant='determinate' value={p} color={p > 90 ? 'error' : p > 75 ? 'warning' : 'primary'} aria-label={text} /></Box>
}

export const Tags = ({ items }: { items: string[] }) => <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>{items.map(x => <Chip key={x} size='small' label={x} />)}</Box>

/** 확인하고 실행. typed 를 주면 그 글자를 적어야 누를 수 있음 (되돌릴 수 없는 작업) */
export function Confirm({ title, text, typed, button, danger, children, onRun, onClose }: { title: string; text?: ReactNode; typed?: string; button: string; danger?: boolean; children?: ReactNode; onRun: () => Promise<unknown>; onClose: () => void }) {
  const t = useT()
  const [value, setValue] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const go = async () => {
    setBusy(true)
    setError(null)
    try { await onRun(); onClose() } catch (e) { setError(e) } finally { setBusy(false) }
  }

  return (
    <Dialog open onClose={busy ? undefined : onClose} maxWidth='sm' fullWidth>
      <AppDialogTitle onClose={busy ? undefined : onClose}>{title}</AppDialogTitle>
      <DialogContent>
        {busy && <LinearProgress sx={{ mb: 2 }} />}
        <Problem error={error} />
        {text && <Typography variant='body2' sx={{ mb: 3, whiteSpace: 'pre-line' }}>{text}</Typography>}
        {children}
        {typed && <TextField fullWidth size='small' sx={{ mt: 2 }} label={t(`확인을 위해 '${typed}' 입력`, `Type '${typed}' to confirm`)} value={value} onChange={e => setValue(e.target.value)} />}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>{t('취소', 'Cancel')}</Button>
        <Button variant='contained' color={danger ? 'error' : 'primary'} disabled={busy || (!!typed && value !== typed)} onClick={go}>{button}</Button>
      </DialogActions>
    </Dialog>
  )
}

export const DiffView = ({ lines }: { lines: { op: string; text: string }[] }) => (
  <Box component='pre' sx={{ m: 0, p: 2, fontSize: 12, fontFamily: 'monospace', overflow: 'auto', maxHeight: 360, bgcolor: 'action.hover', borderRadius: 1 }}>
    {lines.map((l, i) => <Box key={i} component='div' sx={{ color: l.op === '+' ? 'success.main' : l.op === '-' ? 'error.main' : 'text.secondary', whiteSpace: 'pre' }}>{l.op} {l.text}</Box>)}
  </Box>
)
