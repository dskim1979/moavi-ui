'use client'

// MOAVI: 사용자 초대 · 초대 다시 보내기 · 비밀번호 재설정 링크 보내기 (TTA-26-03298 3차 결함 2 · 11)
//  - 메일 알림이 꺼져 있거나 SMTP 서버가 없으면 단추를 막고 까닭과 설정 위치를 보여 줌 (보내는 API 도 409 로 거절)
//  - 보내기 전에 관리자 본인 확인(재인증)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/security/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useCallback, useEffect, useState } from 'react'

import { useLocale } from 'next-intl'

import {
  Alert, Box, Button, Chip, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, TextField, Typography,
} from '@mui/material'

import { useAdminReauth } from '@/components/moavi/security/useAdminReauth'

export type MailReady = { loading: boolean; ready: boolean; message: string }

/** 초대 · 재설정 링크 메일을 보낼 수 있는지 (설정 > 알림 > 메일) */
export function useMailReady(active = true): MailReady & { reload: () => void } {
  const [state, setState] = useState<MailReady>({ loading: true, ready: false, message: '' })
  const [round, setRound] = useState(0)
  useEffect(() => {
    if (!active) return
    let alive = true
    fetch('/api/v1/moavi/users/mail-ready', { cache: 'no-store' })
      .then(r => r.json().catch(() => ({})))
      .then(d => { if (alive) setState({ loading: false, ready: !!d?.ready, message: String(d?.message || d?.error || '') }) })
      .catch(() => { if (alive) setState({ loading: false, ready: false, message: '' }) })
    return () => { alive = false }
  }, [active, round])
  const reload = useCallback(() => setRound(r => r + 1), [])
  return { ...state, reload }
}

const SETTINGS_HREF = '/settings?tab=notifications'

export function MailNotReady({ mail, en }: { mail: MailReady; en: boolean }) {
  if (mail.loading || mail.ready) return null
  return (
    <Alert severity='warning' data-testid='mail-not-ready' sx={{ mb: 2 }}
      action={<Button color='inherit' size='small' href={SETTINGS_HREF}>{en ? 'Open settings' : '메일 설정 열기'}</Button>}>
      {mail.message || (en ? 'Email is not set up, so no email can be sent.' : '메일 발송이 설정되지 않아 메일을 보낼 수 없습니다.')}
    </Alert>
  )
}

const splitEmails = (raw: string) => [...new Set(raw.split(/[,;\r\n]+/).map(x => x.trim().toLowerCase()).filter(Boolean))]

type InviteResult = { email: string; status: 'sent' | 'exists' | 'invalid' | 'failed'; error?: string }

/** 사용자 초대: 쉼표 · 세미콜론 · 줄바꿈으로 여러 주소 */
export function InviteUsersDialog({ open, onClose, onDone, mail }: { open: boolean; onClose: () => void; onDone: () => void; mail: MailReady }) {
  const en = useLocale() !== 'ko'
  const say = (ko: string, e: string) => (en ? e : ko)
  const reauth = useAdminReauth()
  const [raw, setRaw] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [results, setResults] = useState<InviteResult[] | null>(null)

  useEffect(() => { if (open) { setRaw(''); setError(''); setResults(null) } }, [open])

  const emails = splitEmails(raw)
  const send = async () => {
    setError('')
    setBusy(true)
    try {
      const res = await reauth.fetch('/api/v1/moavi/users/invite', { method: 'POST', body: { emails } }, say('사용자 초대', 'Invite users'))
      if (!res) return
      const d = await res.json().catch(() => ({}))
      if (!res.ok) { setError(d?.error || say('초대하지 못했습니다', 'Could not invite')); return }
      setResults(d.data as InviteResult[])
      onDone()
    } catch {
      setError(say('연결 오류', 'Connection error'))
    } finally {
      setBusy(false)
    }
  }

  const statusText: Record<InviteResult['status'], string> = {
    sent: say('보냄', 'Sent'), exists: say('이미 있음', 'Exists'), invalid: say('주소 오류', 'Invalid'), failed: say('실패', 'Failed'),
  }
  const statusColor: Record<InviteResult['status'], 'success' | 'default' | 'warning' | 'error'> = { sent: 'success', exists: 'default', invalid: 'warning', failed: 'error' }

  return (
    <Dialog scroll="body" open={open} onClose={busy ? undefined : onClose} maxWidth='sm' fullWidth data-testid='invite-users-dialog'>
      <DialogTitle sx={{ display: 'flex', alignItems: 'center', gap: 1 }}><i className='ri-mail-send-line' />{say('사용자 초대', 'Invite users')}</DialogTitle>
      <DialogContent>
        <MailNotReady mail={mail} en={en} />
        {results ? (
          <Box data-testid='invite-results' sx={{ display: 'flex', flexDirection: 'column', gap: 1, mt: 0.5 }}>
            {results.map(r => (
              <Box key={r.email} sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
                <Chip size='small' variant='outlined' color={statusColor[r.status]} label={statusText[r.status]} sx={{ minWidth: 72 }} />
                <Typography variant='body2' sx={{ fontWeight: 500 }}>{r.email}</Typography>
                {r.error && <Typography variant='caption' color='text.secondary' sx={{ minWidth: 0 }} noWrap title={r.error}>{r.error}</Typography>}
              </Box>
            ))}
            <Typography variant='caption' color='text.secondary' sx={{ mt: 1 }}>
              {say('받은 사람이 메일의 링크(72시간, 한 번)에서 비밀번호를 정하면 로그인할 수 있습니다. 역할은 사용자 편집에서 주세요.', 'Each person sets a password from the link in the email (72 hours, once), then can sign in. Give roles in Edit user.')}
            </Typography>
          </Box>
        ) : (
          <>
            <Typography variant='body2' color='text.secondary' sx={{ mb: 2 }}>
              {say('초대할 사람의 이메일 주소를 넣으세요. 여러 명은 쉼표(,)로 구분합니다 (한 번에 20명까지). 각 주소로 비밀번호를 정하는 링크가 메일로 갑니다.',
                'Enter the email addresses to invite, separated by commas (up to 20 at a time). Each address gets an email with a link to set a password.')}
            </Typography>
            <TextField
              fullWidth multiline minRows={3} autoFocus
              label={say('이메일 주소', 'Email addresses')}
              placeholder='kim@example.com, lee@example.com'
              value={raw}
              onChange={e => setRaw(e.target.value)}
              disabled={!mail.ready || busy}
              helperText={emails.length > 0 ? say(`${emails.length}명`, `${emails.length} address(es)`) : ' '}
              inputProps={{ 'data-testid': 'invite-emails' }}
            />
            {error && <Alert severity='error' sx={{ mt: 1.5 }}>{error}</Alert>}
          </>
        )}
      </DialogContent>
      <DialogActions>
        {results ? (
          <Button variant='contained' onClick={onClose}>{say('닫기', 'Close')}</Button>
        ) : (
          <>
            <Button onClick={onClose} disabled={busy}>{say('취소', 'Cancel')}</Button>
            <Button variant='contained' data-testid='invite-send' onClick={send}
              disabled={busy || !mail.ready || emails.length === 0 || emails.length > 20}
              startIcon={busy ? <CircularProgress size={16} /> : <i className='ri-mail-send-line' />}>
              {say('초대 메일 보내기', 'Send invitations')}
            </Button>
          </>
        )}
      </DialogActions>
      {reauth.dialog}
    </Dialog>
  )
}

/** 한 사람에게: 초대 다시 보내기(kind=invite) · 비밀번호 재설정 링크 보내기(kind=reset) */
export function SendEmailLinkDialog({ open, onClose, user, kind, mail }: {
  open: boolean; onClose: () => void; user: { id: string; email: string } | null; kind: 'invite' | 'reset'; mail: MailReady
}) {
  const en = useLocale() !== 'ko'
  const say = (ko: string, e: string) => (en ? e : ko)
  const reauth = useAdminReauth()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [sent, setSent] = useState(false)

  useEffect(() => { if (open) { setError(''); setSent(false) } }, [open])
  if (!user) return null

  const title = kind === 'invite' ? say('초대 다시 보내기', 'Resend invitation') : say('비밀번호 재설정 링크 보내기', 'Send password reset link')
  const send = async () => {
    setError('')
    setBusy(true)
    try {
      const res = await reauth.fetch(`/api/v1/moavi/users/${encodeURIComponent(user.id)}/email-link`, { method: 'POST', body: { kind } }, title)
      if (!res) return
      const d = await res.json().catch(() => ({}))
      if (!res.ok) { setError(d?.error || say('보내지 못했습니다', 'Could not send')); return }
      setSent(true)
    } catch {
      setError(say('연결 오류', 'Connection error'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog scroll="body" open={open} onClose={busy ? undefined : onClose} maxWidth='xs' fullWidth data-testid='email-link-dialog'>
      <DialogTitle sx={{ display: 'flex', alignItems: 'center', gap: 1 }}><i className={kind === 'invite' ? 'ri-mail-send-line' : 'ri-lock-password-line'} />{title}</DialogTitle>
      <DialogContent>
        <MailNotReady mail={mail} en={en} />
        {sent ? (
          <Alert severity='success' data-testid='email-link-sent'>{say(`${user.email} 로 메일을 보냈습니다.`, `Sent to ${user.email}.`)}</Alert>
        ) : (
          <Typography variant='body2'>
            {kind === 'invite'
              ? say(`${user.email} 로 초대 메일을 다시 보냅니다. 앞서 보낸 초대 링크는 더 쓸 수 없습니다. 새 링크는 72시간, 한 번 쓸 수 있습니다.`,
                `Sends a new invitation to ${user.email}. The earlier link stops working; the new one works once, for 72 hours.`)
              : say(`${user.email} 로 비밀번호 재설정 링크를 보냅니다. 링크는 1시간, 한 번 쓸 수 있고, 새 비밀번호를 정하면 이 사용자의 모든 로그인이 끊어집니다. 지금 비밀번호는 그때까지 그대로입니다.`,
                `Sends a password reset link to ${user.email}. It works once, for 1 hour; setting a new password signs this user out everywhere. The current password keeps working until then.`)}
          </Typography>
        )}
        {error && <Alert severity='error' sx={{ mt: 1.5 }}>{error}</Alert>}
      </DialogContent>
      <DialogActions>
        {sent ? <Button variant='contained' onClick={onClose}>{say('닫기', 'Close')}</Button> : (
          <>
            <Button onClick={onClose} disabled={busy}>{say('취소', 'Cancel')}</Button>
            <Button variant='contained' data-testid='email-link-send' onClick={send} disabled={busy || !mail.ready}
              startIcon={busy ? <CircularProgress size={16} /> : <i className='ri-mail-send-line' />}>
              {say('메일 보내기', 'Send email')}
            </Button>
          </>
        )}
      </DialogActions>
      {reauth.dialog}
    </Dialog>
  )
}
