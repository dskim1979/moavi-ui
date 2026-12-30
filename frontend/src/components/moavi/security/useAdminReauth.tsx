'use client'

// MOAVI: 사용자 정보를 바꾸는 관리 작업의 본인 확인 창 (TTA-26-03298 3차 결함 6)
//  저장 · 삭제 · 세션 종료 · 2FA 변경을 누를 때마다 지금 로그인한 계정의 비밀번호(2FA 계정은 인증 코드도)를 다시 받고,
//  서버(POST /api/v1/moavi/auth/reauth)에서 확인표(60초)를 받아 요청 본문 reauth.ticket 으로 실어 보냄. 틀리면 창 안에 알리고 다시 받음.
//  취소하면 null — 부른 쪽은 아무것도 바꾸지 않음. 비밀번호는 창을 닫으면 지움(상태에 남기지 않음).
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/security/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useCallback, useRef, useState, type ReactNode } from 'react'

import { useLocale } from 'next-intl'

import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, TextField, Typography } from '@mui/material'

export const REAUTH_ERROR_CODE = 'E_REAUTH'

type Cred = { password: string; totpCode?: string }
type Ask = { title: string; error: string; totp: boolean }

const TEXT = {
  ko: {
    title: '본인 확인', body: '사용자 정보를 바꾸는 작업입니다. 보안을 위해 지금 로그인한 계정의 비밀번호를 다시 입력하세요.',
    password: '내 비밀번호', code: '인증 코드 (또는 복구 코드)', codeHint: '2단계 인증 앱의 6자리 코드',
    wrong: '비밀번호 또는 인증 코드가 맞지 않습니다. 여러 번 틀리면 잠시 동안 확인할 수 없습니다.',
    cancel: '취소', ok: '확인',
  },
  en: {
    title: 'Confirm it is you', body: 'This changes a user account. For security, enter the password of the account you are signed in with.',
    password: 'Your password', code: 'Authentication code (or recovery code)', codeHint: '6-digit code of your authenticator app',
    wrong: 'Wrong password or code. After several failures you cannot confirm for a while.',
    cancel: 'Cancel', ok: 'Confirm',
  },
}

function ReauthDialog({ ask, busy, onSubmit, onCancel }: { ask: Ask; busy: boolean; onSubmit: (c: Cred) => void; onCancel: () => void }) {
  const L = TEXT[useLocale() !== 'ko' ? 'en' : 'ko']
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const ready = password !== '' && (!ask.totp || code.trim() !== '')
  const submit = () => { if (ready && !busy) onSubmit(ask.totp ? { password, totpCode: code.trim() } : { password }) }
  return (
    <Dialog scroll="body" open onClose={busy ? undefined : onCancel} maxWidth='xs' fullWidth data-testid='admin-reauth'>
      <DialogTitle>{L.title}</DialogTitle>
      <DialogContent>
        <Typography variant='body2' sx={{ color: 'text.secondary', mb: 1.5 }}>{ask.title ? `${ask.title} — ` : ''}{L.body}</Typography>
        {ask.error && <Alert severity='error' sx={{ mb: 1.5 }}>{ask.error}</Alert>}
        <TextField autoFocus fullWidth type='password' label={L.password} value={password} onChange={e => setPassword(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') submit() }} inputProps={{ autoComplete: 'current-password', 'data-testid': 'admin-reauth-password' }} sx={{ mb: ask.totp ? 1.5 : 0 }} />
        {ask.totp && <TextField fullWidth label={L.code} helperText={L.codeHint} value={code} onChange={e => setCode(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') submit() }} inputProps={{ autoComplete: 'one-time-code', inputMode: 'text', 'data-testid': 'admin-reauth-code' }} />}
      </DialogContent>
      <DialogActions>
        <Button onClick={onCancel} disabled={busy}>{L.cancel}</Button>
        <Button variant='contained' onClick={submit} disabled={!ready || busy} data-testid='admin-reauth-ok'>{L.ok}</Button>
      </DialogActions>
    </Dialog>
  )
}

/**
 * const reauth = useAdminReauth()
 * const res = await reauth.fetch(url, { method: 'PATCH', body }, '사용자 수정')   // 취소면 null
 * 요청이 여럿인 저장: const ticket = await reauth.ticket('역할 변경'); 그 뒤 본문마다 { ...body, reauth: { ticket } }
 * … {reauth.dialog}
 */
export function useAdminReauth(): {
  ticket: (title?: string) => Promise<string | null>
  fetch: (url: string, init: { method: string; body?: Record<string, unknown> }, title?: string) => Promise<Response | null>
  dialog: ReactNode
} {
  const en = useLocale() !== 'ko'
  const [ask, setAsk] = useState<Ask | null>(null)
  const [busy, setBusy] = useState(false)
  const waiting = useRef<((c: Cred | null) => void) | null>(null)
  // 창을 새로 열 때마다 입력칸을 비우려고 열쇠를 바꿈
  const [round, setRound] = useState(0)

  const askOnce = (next: Ask) => new Promise<Cred | null>(resolve => {
    waiting.current = resolve
    setRound(r => r + 1)
    setAsk(next)
  })

  // 비밀번호(와 코드)를 받아 서버에서 확인표를 받아 옴. 저장할 때마다 새로 받음
  const ticket = useCallback(async (title = '') => {
    let error = ''
    let totp = false
    // 무엇을 물을지 먼저: 다시 물을 비밀값이 없는 SSO 계정은 창 없이 확인표를 받음, 2FA 계정은 처음부터 코드 칸
    let skipAsk = false
    try {
      const m = await window.fetch('/api/v1/moavi/auth/reauth', { method: 'GET' })
      const d = m.ok ? await m.json().catch(() => ({})) : {}
      skipAsk = d?.ask === 'none'
      totp = d?.ask === 'totp'
    } catch { /* 모르면 그냥 물음 */ }
    for (;;) {
      const cred: Cred | null = skipAsk ? { password: '' } : await askOnce({ title, error, totp })
      skipAsk = false
      if (!cred) { setAsk(null); return null }
      setBusy(true)
      try {
        const res = await window.fetch('/api/v1/moavi/auth/reauth', {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...cred, operation: 'admin_action' }),
        })
        const data = await res.json().catch(() => ({}))
        if (res.ok && typeof data?.ticket === 'string') { setAsk(null); return data.ticket as string }
        if (res.status === 403 && data?.code === REAUTH_ERROR_CODE) {
          // 처음엔 비밀번호만 받았는데 2FA 계정이면: 코드 칸을 보이고 오류 없이 다시
          error = !cred.totpCode && data.totp ? '' : TEXT[en ? 'en' : 'ko'].wrong
          totp = totp || !!data.totp
          continue
        }
        error = typeof data?.error === 'string' ? data.error : TEXT[en ? 'en' : 'ko'].wrong
      } catch {
        error = en ? 'Connection error' : '연결 오류'
      } finally {
        setBusy(false)
      }
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [en])

  const run = useCallback(async (url: string, init: { method: string; body?: Record<string, unknown> }, title = '') => {
    const t = await ticket(title)
    if (!t) return null
    return window.fetch(url, { method: init.method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...(init.body ?? {}), reauth: { ticket: t } }) })
  }, [ticket])

  const dialog = ask ? (
    <ReauthDialog key={round} ask={ask} busy={busy}
      onSubmit={c => { const w = waiting.current; waiting.current = null; w?.(c) }}
      onCancel={() => { const w = waiting.current; waiting.current = null; w?.(null) }} />
  ) : null

  return { ticket, fetch: run, dialog }
}

/**
 * 확인표를 실어 보내는 fetch: JSON 본문에 reauth.ticket 을 더함(본문이 없으면 { reauth } 만).
 * 요청이 여럿인 저장에서 reauth.ticket() 으로 받은 확인표를 한 번에 씀.
 */
export function fetchWithTicket(ticket: string) {
  return (url: string, init: RequestInit = {}) => {
    let body: Record<string, unknown> = {}
    if (typeof init.body === 'string' && init.body !== '') {
      try { body = JSON.parse(init.body) } catch { body = {} }
    }
    return window.fetch(url, {
      ...init,
      headers: { ...(init.headers as Record<string, string> | undefined), 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...body, reauth: { ticket } }),
    })
  }
}
