'use client'

// MOAVI: 설정 > 알림 안의 '하드웨어(BMC)' 탭 — 하드웨어 감시 알림 메일 설정을 SMTP·받는 사람과 한 화면에 (한국어·영문)
//  SMTP 서버·보내는 사람·기본 수신자는 같은 화면 '메일' 탭의 값을 그대로 씀 (따로 두지 않음)
//  여기서 정하는 것: 메일 켜기, 보낼 등급, 계속되면 다시 알림, 복구 알림, 메일 언어 — 바꾸면 바로 저장
//  마지막 메일 결과. 감시 자체(켜기·주기·서버 상태)는 설정 > 하드웨어(BMC)
//  2026-12-24: SMTP 비밀번호 칸·시험 메일 단추를 없앰 — 메일 탭과 중복. 메일은 엔진이 메일 탭의 저장값으로 보냄, 시험은 메일 탭 [테스트 전송]
//  API: /api/v1/moavi/hardware/monitor (관리자·provider 테넌트 — 아니면 onHidden 을 불러 탭을 감춤)
//  NotificationsTab 이 rebrand-moavi.py 패치로 붙임
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useCallback, useEffect, useState } from 'react'

import { useFormatter, useTranslations } from 'next-intl'
import {
  Alert, Box, CircularProgress, MenuItem, Typography,
} from '@mui/material'

import { SettingRow, SettingSection, SmallSelect, SwitchRow } from '@/components/moavi/SettingLayout'

const API = '/api/v1/moavi/hardware/monitor'
const REMIND = [0, 6, 12, 24]

type Cfg = { enabled: boolean; email: boolean; emailMinSeverity: 'warning' | 'critical'; remindHours: number; notifyRecovery: boolean; locale: 'ko' | 'en' }
type Mail = { available: boolean; enabled: boolean; host: string; defaultRecipients: string[] }
type LastMail = { at: number; ok: boolean; count: number; to: number; error?: string } | null

export default function MoaviBmcMailSettings({ onHidden }: { onHidden?: () => void }) {
  const t = useTranslations('settingsMail')
  const common = useTranslations('common')
  const format = useFormatter()
  const [cfg, setCfg] = useState<Cfg | null>(null)
  const [mail, setMail] = useState<Mail | null>(null)
  const [lastMail, setLastMail] = useState<LastMail>(null)
  const [hidden, setHidden] = useState(false)
  const [busy, setBusy] = useState<'' | 'save'>('')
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
      if (!res.ok) throw new Error(j.error || `${common('error')} (${res.status})`)
      apply(j)
    } catch (e: any) {
      setMsg({ ok: false, text: e?.message || String(e) })
    }
  }, [common])

  useEffect(() => { load() }, [load])
  useEffect(() => { if (hidden) onHidden?.() }, [hidden]) // eslint-disable-line react-hooks/exhaustive-deps

  const save = async (patch: Record<string, any>) => {
    setBusy('save')
    setMsg(null)
    try {
      const res = await fetch(API, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(patch) })
      const j = await res.json()
      if (!res.ok) throw new Error(j.error || `${common('error')} (${res.status})`)
      apply(j)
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
  const fmt = (ms: number) => format.dateTime(ms, { dateStyle: 'medium', timeStyle: 'medium', hourCycle: 'h23' })

  return (
    <SettingSection icon='ri-server-line' title={t('title')} desc={t('intro')} action={busy === 'save' ? <CircularProgress size={14} /> : undefined}>
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1, px: 3, py: 1, '&:empty': { display: 'none' } }}>
        {!cfg.enabled && <Alert severity='warning'>{t('monitorOff')}</Alert>}
        {mail.available && !mail.enabled && <Alert severity='info'>{t('mailOff')}</Alert>}
        {mail.available && mail.enabled && !mail.defaultRecipients.length && <Alert severity='warning'>{t('noRcpt')}</Alert>}

      </Box>
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'repeat(2, minmax(0, 1fr))' }, columnGap: 2.5 }}>
        <SwitchRow label={t('mailOn')} checked={cfg.email} onChange={v => set('email', v)} />
        <SwitchRow label={t('recovery')} checked={cfg.notifyRecovery} onChange={v => set('notifyRecovery', v)} disabled={!cfg.email} />
        <SettingRow label={t('minSev')}>
          <SmallSelect label={t('minSev')} width={180} value={cfg.emailMinSeverity} onChange={v => set('emailMinSeverity', v)} disabled={!cfg.email}>
            <MenuItem value='warning'>{t('minWarn')}</MenuItem>
            <MenuItem value='critical'>{t('minCrit')}</MenuItem>
          </SmallSelect>
        </SettingRow>
        <SettingRow label={t('remind')}>
          <SmallSelect label={t('remind')} width={180} value={cfg.remindHours} onChange={v => set('remindHours', Number(v))} disabled={!cfg.email}>
            {REMIND.map(h => <MenuItem key={h} value={h}>{h ? t('hours', { n: h }) : t('never')}</MenuItem>)}
          </SmallSelect>
        </SettingRow>
        <SettingRow label={t('lang')}>
          <SmallSelect label={t('lang')} width={180} value={cfg.locale} onChange={v => set('locale', v)} disabled={!cfg.email}>
            <MenuItem value='ko'>한국어</MenuItem>
            <MenuItem value='en'>English</MenuItem>
          </SmallSelect>
        </SettingRow>
      </Box>

      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1, px: 3, py: 1 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap' }}>
          {mail.defaultRecipients.length > 0 && <Typography variant='caption' color='text.secondary'>{t('rcpt', { n: mail.defaultRecipients.length })}</Typography>}
          <Typography variant='caption' color='text.secondary'>{t('testHint')}</Typography>
        </Box>
        {lastMail && (
          <Typography variant='caption' color={lastMail.ok ? 'text.secondary' : 'error.main'}>
            {t(lastMail.ok ? 'sent' : 'failed', { time: fmt(lastMail.at), n: lastMail.count, to: lastMail.to })}{lastMail.error ? ` — ${lastMail.error}` : ''}
          </Typography>
        )}
        {msg && <Alert severity={msg.ok ? 'success' : 'error'} onClose={() => setMsg(null)}>{msg.text}</Alert>}
      </Box>
    </SettingSection>
  )
}
