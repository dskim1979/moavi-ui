'use client'

// MOAVI: 설정 > 알림 안의 '하드웨어(BMC)' 탭 — 하드웨어 감시 알림 메일 설정을 SMTP·받는 사람과 한 화면에 (한국어·영문)
//  SMTP 서버·보내는 사람·기본 수신자는 같은 화면 '메일' 탭의 값을 그대로 씀 (따로 두지 않음)
//  여기서 정하는 것: 메일 켜기, 보낼 등급, 계속되면 다시 알림, 복구 알림, 메일 언어, (필요할 때만) SMTP 비밀번호 — 바꾸면 바로 저장
//  시험 메일·마지막 메일 결과. 감시 자체(켜기·주기·서버 상태)는 설정 > 하드웨어(BMC)
//  API: /api/v1/moavi/hardware/monitor (관리자·provider 테넌트 — 아니면 onHidden 을 불러 탭을 감춤)
//  NotificationsTab 이 rebrand-moavi.py 패치로 붙임
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useCallback, useEffect, useState } from 'react'

import { useLocale } from 'next-intl'
import {
  Alert, Box, Button, CircularProgress, MenuItem, TextField, Typography,
} from '@mui/material'

import { SettingRow, SettingSection, SmallSelect, SwitchRow } from '@/components/moavi/SettingLayout'

const API = '/api/v1/moavi/hardware/monitor'
const REMIND = [0, 6, 12, 24]

type Cfg = { enabled: boolean; email: boolean; emailMinSeverity: 'warning' | 'critical'; remindHours: number; notifyRecovery: boolean; locale: 'ko' | 'en'; hasSmtpPassword: boolean }
type Mail = { available: boolean; enabled: boolean; host: string; defaultRecipients: string[]; passwordHidden: boolean; needsPassword: boolean }
type LastMail = { at: number; ok: boolean; count: number; to: number; error?: string } | null

const TEXT = {
  ko: {
    title: '하드웨어(BMC) 알림',
    intro: '하드웨어 감시(설정 > 하드웨어(BMC))의 서버 이상·BMC 무응답·복구를 ‘메일’ 탭의 기본 수신자에게 메일 발송. 여러 건은 한 통으로, 변경 즉시 저장.',
    mailOn: '하드웨어 알림 메일 보내기', minSev: '보낼 등급', minWarn: '주의 이상', minCrit: '위험만',
    remind: '계속되면 다시 알림', remindN: (h: number) => (h ? `${h}시간마다` : '안 함'), recovery: '복구되면 알림', lang: '메일 언어',
    monitorOff: '하드웨어 감시 꺼짐, 메일 미발송 — 설정 > 하드웨어(BMC) 에서 켜기',
    mailOff: '‘메일’ 탭의 메일 알림(SMTP)이 꺼져 있어 하드웨어 메일도 미발송.',
    noRcpt: '기본 수신자 없음 — ‘메일’ 탭의 ‘기본 수신자’에 주소 입력 후 저장',
    rcpt: (n: number) => `받는 사람: ‘메일’ 탭의 기본 수신자 ${n}명`,
    needPw: '백엔드가 SMTP 비밀번호를 주지 않음. 하드웨어 알림용으로 한 번 입력 (암호화 저장).',
    smtpPw: 'SMTP 비밀번호 (하드웨어 알림용)', smtpPwKeep: '저장됨 — 바꿀 때만 입력', savePw: '비밀번호 저장', clearPw: '지우기',
    test: '시험 메일 보내기', testOk: (n: number) => `시험 메일을 보냈습니다 (받는 사람 ${n}명)`,
    lastMail: (t: string, ok: boolean, n: number, to: number) => `마지막 하드웨어 알림 메일 ${t} — ${ok ? `보냄 (${n}건, ${to}명)` : '실패'}`,
    saved: '저장했습니다', err: '오류',
  },
  en: {
    title: 'Hardware (BMC) alerts',
    intro: 'Emails server problems, unresponsive BMCs and recoveries from hardware monitoring (Settings > Hardware (BMC)) to the default recipients of the Mail tab. Items are batched; changes save immediately.',
    mailOn: 'Email hardware alerts', minSev: 'Send for', minWarn: 'Warning and above', minCrit: 'Critical only',
    remind: 'Remind while ongoing', remindN: (h: number) => (h ? `every ${h} h` : 'never'), recovery: 'Email on recovery', lang: 'Mail language',
    monitorOff: 'Hardware monitoring is off, so no mail is sent — turn it on under Settings > Hardware (BMC).',
    mailOff: 'Email notifications (SMTP) on the Mail tab are off, so hardware alert mail is not sent either.',
    noRcpt: 'No default recipients — add addresses on the Mail tab and save.',
    rcpt: (n: number) => `Recipients: the ${n} default recipient(s) of the Mail tab`,
    needPw: 'The backend does not return the SMTP password. Enter it once for hardware alert mail (stored encrypted).',
    smtpPw: 'SMTP password (for hardware alerts)', smtpPwKeep: 'Saved — enter only to change', savePw: 'Save password', clearPw: 'Clear',
    test: 'Send test mail', testOk: (n: number) => `Test mail sent (${n} recipient(s))`,
    lastMail: (t: string, ok: boolean, n: number, to: number) => `Last hardware alert mail ${t} — ${ok ? `sent (${n} item(s), ${to} recipient(s))` : 'failed'}`,
    saved: 'Saved', err: 'Error',
  },
}

export default function MoaviBmcMailSettings({ onHidden }: { onHidden?: () => void }) {
  const locale = useLocale() === 'en' ? 'en' : 'ko'
  const L = TEXT[locale]
  const [cfg, setCfg] = useState<Cfg | null>(null)
  const [mail, setMail] = useState<Mail | null>(null)
  const [lastMail, setLastMail] = useState<LastMail>(null)
  const [hidden, setHidden] = useState(false)
  const [pw, setPw] = useState('')
  const [busy, setBusy] = useState<'' | 'save' | 'test'>('')
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  const apply = (j: any) => {
    setCfg(j.config)
    setMail(j.mail)
    setLastMail(j.state?.lastMail || null)
  }

  const load = useCallback(async () => {
    try {
      const res = await fetch(API)
      if (res.status === 401 || res.status === 403) { setHidden(true); return }
      const j = await res.json()
      if (!res.ok) throw new Error(j.error || `${L.err} (${res.status})`)
      apply(j)
    } catch (e: any) {
      setMsg({ ok: false, text: e?.message || String(e) })
    }
  }, [L])

  useEffect(() => { load() }, [load])
  useEffect(() => { if (hidden) onHidden?.() }, [hidden]) // eslint-disable-line react-hooks/exhaustive-deps

  const save = async (patch: Record<string, any>) => {
    setBusy('save')
    setMsg(null)
    try {
      const res = await fetch(API, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(patch) })
      const j = await res.json()
      if (!res.ok) throw new Error(j.error || `${L.err} (${res.status})`)
      apply(j)
      if ('smtpPassword' in patch) { setPw(''); setMsg({ ok: true, text: L.saved }) }
    } catch (e: any) {
      setMsg({ ok: false, text: e?.message || String(e) })
    } finally {
      setBusy('')
    }
  }

  const test = async () => {
    setBusy('test')
    setMsg(null)
    try {
      const res = await fetch(`${API}?action=test-mail`, { method: 'POST' })
      const j = await res.json()
      if (!res.ok || j.ok === false) throw new Error(j.error || `${L.err} (${res.status})`)
      setMsg({ ok: true, text: L.testOk(j.to) })
    } catch (e: any) {
      setMsg({ ok: false, text: e?.message || String(e) })
    } finally {
      setBusy('')
    }
  }

  if (hidden) return null
  if (!cfg || !mail) {
    return msg ? <Alert severity='error' sx={{ mb: 3 }}>{msg.text}</Alert> : null
  }

  const set = (k: keyof Cfg, v: any) => { setCfg(c => (c ? { ...c, [k]: v } : c)); save({ [k]: v }) }
  const fmt = (ms: number) => new Date(ms).toLocaleString(locale === 'en' ? 'en-GB' : 'ko-KR', { hour12: false })
  const showPw = mail.needsPassword || mail.passwordHidden || cfg.hasSmtpPassword

  return (
    <SettingSection icon='ri-server-line' title={L.title} desc={L.intro} action={busy === 'save' ? <CircularProgress size={14} /> : undefined}>
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1, px: 3, py: 1, '&:empty': { display: 'none' } }}>
        {!cfg.enabled && <Alert severity='warning'>{L.monitorOff}</Alert>}
        {mail.available && !mail.enabled && <Alert severity='info'>{L.mailOff}</Alert>}
        {mail.available && mail.enabled && !mail.defaultRecipients.length && <Alert severity='warning'>{L.noRcpt}</Alert>}
        {mail.available && mail.needsPassword && !cfg.hasSmtpPassword && <Alert severity='warning'>{L.needPw}</Alert>}

      </Box>
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'repeat(2, minmax(0, 1fr))' }, columnGap: 2.5 }}>
        <SwitchRow label={L.mailOn} checked={cfg.email} onChange={v => set('email', v)} />
        <SwitchRow label={L.recovery} checked={cfg.notifyRecovery} onChange={v => set('notifyRecovery', v)} disabled={!cfg.email} />
        <SettingRow label={L.minSev}>
          <SmallSelect label={L.minSev} width={180} value={cfg.emailMinSeverity} onChange={v => set('emailMinSeverity', v)} disabled={!cfg.email}>
            <MenuItem value='warning'>{L.minWarn}</MenuItem>
            <MenuItem value='critical'>{L.minCrit}</MenuItem>
          </SmallSelect>
        </SettingRow>
        <SettingRow label={L.remind}>
          <SmallSelect label={L.remind} width={180} value={cfg.remindHours} onChange={v => set('remindHours', Number(v))} disabled={!cfg.email}>
            {REMIND.map(h => <MenuItem key={h} value={h}>{L.remindN(h)}</MenuItem>)}
          </SmallSelect>
        </SettingRow>
        <SettingRow label={L.lang}>
          <SmallSelect label={L.lang} width={180} value={cfg.locale} onChange={v => set('locale', v)} disabled={!cfg.email}>
            <MenuItem value='ko'>한국어</MenuItem>
            <MenuItem value='en'>English</MenuItem>
          </SmallSelect>
        </SettingRow>
      </Box>

      {showPw && (
        <SettingRow label={L.smtpPw} hint={cfg.hasSmtpPassword ? L.smtpPwKeep : undefined}>
          <TextField size='small' type='password' autoComplete='new-password' value={pw} onChange={e => setPw(e.target.value)}
            slotProps={{ htmlInput: { 'aria-label': L.smtpPw } }} sx={{ '&&': { m: 0 }, width: 280, '& input': { py: 1.25, px: 2 } }} />
          <Button size='small' variant='outlined' disabled={!pw || !!busy} onClick={() => save({ smtpPassword: pw })}>{L.savePw}</Button>
          {cfg.hasSmtpPassword && <Button size='small' color='error' disabled={!!busy} onClick={() => save({ smtpPassword: null })}>{L.clearPw}</Button>}
        </SettingRow>
      )}

      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1, px: 3, py: 1 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap' }}>
          <Button variant='outlined' size='small' onClick={test} disabled={!!busy || !mail.available || !cfg.email}
            startIcon={busy === 'test' ? <CircularProgress size={14} /> : <i className='ri-mail-check-line' />}>{L.test}</Button>
          {mail.defaultRecipients.length > 0 && <Typography variant='caption' color='text.secondary'>{L.rcpt(mail.defaultRecipients.length)}</Typography>}
        </Box>
        {lastMail && (
          <Typography variant='caption' color={lastMail.ok ? 'text.secondary' : 'error.main'}>
            {L.lastMail(fmt(lastMail.at), lastMail.ok, lastMail.count, lastMail.to)}{lastMail.error ? ` — ${lastMail.error}` : ''}
          </Typography>
        )}
        {msg && <Alert severity={msg.ok ? 'success' : 'error'} onClose={() => setMsg(null)}>{msg.text}</Alert>}
      </Box>
    </SettingSection>
  )
}
