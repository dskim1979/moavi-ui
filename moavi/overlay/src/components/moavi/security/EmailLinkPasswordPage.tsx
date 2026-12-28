'use client'

// MOAVI: 초대 수락 · 비밀번호 재설정 링크 화면 (TTA-26-03298 3차 결함 2 · 11) — 로그인 없이 염
//  /invite/<값> · /reset-password/<값> 이 같이 씀. 링크를 확인(GET) → 비밀번호(와 초대면 이름)를 받아 저장(POST) → 로그인으로
//  비밀번호 보기 단추는 두지 않음 (국가용 1.5.1, 처음 설정 화면과 같음)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/security/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'

import { useRouter } from 'next/navigation'
import { useLocale } from 'next-intl'

import { Alert, Box, Button, CircularProgress, TextField, Typography } from '@mui/material'

import MoaviWordmark from '@components/moavi/MoaviWordmark'
import MoaviAuthShell from '@components/moavi/MoaviAuthShell'

type Kind = 'invite' | 'reset'
type Check = { state: 'loading' } | { state: 'bad'; error: string } | { state: 'ok'; kind: Kind; email: string }

export default function EmailLinkPasswordPage({ token, expect }: { token: string; expect: Kind }) {
  const router = useRouter()
  const en = useLocale() === 'en'
  const say = (ko: string, e: string) => (en ? e : ko)

  const [check, setCheck] = useState<Check>({ state: 'loading' })
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [done, setDone] = useState(false)

  useEffect(() => {
    let alive = true
    fetch(`/api/v1/moavi/auth/email-link?token=${encodeURIComponent(token)}`, { cache: 'no-store' })
      .then(r => r.json().catch(() => ({})))
      .then(d => {
        if (!alive) return
        if (d?.ok && d.kind === expect) setCheck({ state: 'ok', kind: d.kind, email: d.email })
        else setCheck({ state: 'bad', error: d?.error || say('맞지 않는 링크입니다.', 'This link is not valid.') })
      })
      .catch(() => alive && setCheck({ state: 'bad', error: say('서버에 연결하지 못했습니다.', 'Could not reach the server.') }))
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, expect])

  const mismatch = confirm !== '' && password !== confirm

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    setError('')
    if (password !== confirm) { setError(say('비밀번호가 서로 다릅니다.', 'The passwords do not match.')); return }
    setSaving(true)
    try {
      const r = await fetch('/api/v1/moavi/auth/email-link', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, password, ...(expect === 'invite' && name.trim() ? { name: name.trim() } : {}) }),
      })
      const d = await r.json().catch(() => ({}))
      if (!r.ok || !d?.ok) {
        if (d?.reason === 'password') setError(d.error)
        else setCheck({ state: 'bad', error: d?.error || say('저장하지 못했습니다.', 'Could not save.') })
        return
      }
      setDone(true)
      setTimeout(() => router.push('/login'), 2500)
    } catch {
      setError(say('서버에 연결하지 못했습니다.', 'Could not reach the server.'))
    } finally {
      setSaving(false)
    }
  }

  const title = expect === 'invite' ? say('초대 수락', 'Accept invitation') : say('비밀번호 재설정', 'Reset password')

  return (
    <MoaviAuthShell cardMaxWidth={480}>
      <Box sx={{ width: '100%' }} data-testid='email-link-page'>
        <Box sx={{ display: 'flex', justifyContent: 'center', mb: 4 }}>
          <MoaviWordmark height={56} />
        </Box>
        <Typography variant='h5' sx={{ fontWeight: 700, textAlign: 'center', mb: 1 }}>{title}</Typography>

        {check.state === 'loading' && (
          <Box sx={{ display: 'flex', justifyContent: 'center', py: 4 }}><CircularProgress /></Box>
        )}

        {check.state === 'bad' && (
          <>
            <Alert severity='error' sx={{ mt: 2, mb: 3 }} data-testid='email-link-error'>{check.error}</Alert>
            <Button fullWidth variant='outlined' onClick={() => router.push('/login')}>{say('로그인 화면으로', 'Go to sign-in')}</Button>
          </>
        )}

        {check.state === 'ok' && done && (
          <Alert severity='success' sx={{ mt: 2 }} data-testid='email-link-done'>
            {expect === 'invite'
              ? say('가입이 끝났습니다. 로그인 화면으로 이동합니다.', 'You are all set. Taking you to sign-in.')
              : say('새 비밀번호를 저장했습니다. 이 계정의 다른 로그인은 모두 끊었습니다. 로그인 화면으로 이동합니다.', 'The new password is saved and every other sign-in of this account was ended. Taking you to sign-in.')}
          </Alert>
        )}

        {check.state === 'ok' && !done && (
          <>
            <Typography variant='body2' sx={{ color: 'text.secondary', textAlign: 'center', mb: 3 }}>
              {expect === 'invite'
                ? say(`${check.email} 계정의 비밀번호를 정하면 가입이 끝납니다.`, `Set a password for ${check.email} to finish.`)
                : say(`${check.email} 계정의 새 비밀번호를 정해 주세요.`, `Set a new password for ${check.email}.`)}
            </Typography>
            {error && <Alert severity='error' sx={{ mb: 3 }} data-testid='email-link-form-error'>{error}</Alert>}
            <form onSubmit={submit}>
              {expect === 'invite' && (
                <TextField fullWidth label={say('이름 (선택)', 'Name (optional)')} value={name} onChange={e => setName(e.target.value)} sx={{ mb: 2 }} inputProps={{ maxLength: 200 }} />
              )}
              <TextField fullWidth label={say('이메일', 'Email')} value={check.email} disabled sx={{ mb: 2 }} />
              <TextField
                fullWidth
                required
                autoFocus
                type='password'
                autoComplete='new-password'
                label={say('비밀번호', 'Password')}
                value={password}
                onChange={e => setPassword(e.target.value)}
                sx={{ mb: 2 }}
                helperText={say('9자 이상, 영문 대·소문자·숫자·특수문자 모두 포함', 'At least 9 characters with upper- and lower-case letters, digits and symbols')}
                inputProps={{ 'data-testid': 'email-link-password' }}
              />
              <TextField
                fullWidth
                required
                type='password'
                autoComplete='new-password'
                label={say('비밀번호 확인', 'Confirm password')}
                value={confirm}
                onChange={e => setConfirm(e.target.value)}
                sx={{ mb: 3 }}
                error={mismatch}
                helperText={mismatch ? say('비밀번호가 서로 다릅니다.', 'The passwords do not match.') : ''}
                inputProps={{ 'data-testid': 'email-link-confirm' }}
              />
              <Button fullWidth type='submit' variant='contained' disabled={saving || !password || mismatch} sx={{ py: 1.5 }} data-testid='email-link-submit'>
                {saving ? say('저장 중…', 'Saving…') : expect === 'invite' ? say('비밀번호 정하고 가입', 'Set password and join') : say('새 비밀번호 저장', 'Save new password')}
              </Button>
            </form>
          </>
        )}
      </Box>
    </MoaviAuthShell>
  )
}
