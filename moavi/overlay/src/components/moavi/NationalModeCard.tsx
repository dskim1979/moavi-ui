'use client'

// MOAVI: 설정 > 보안 정책 > 국가용 모드 — 켜기 전에 멈출 것을 보여 주고 켬. 끄기는 서버 콘솔에서만
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useCallback, useEffect, useState } from 'react'

import {
  Alert, Box, Button, Checkbox, Chip, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, Typography,
} from '@mui/material'

import { SettingSection } from '@/components/moavi/SettingLayout'

type Finding = { kind: string; level: 'block' | 'check'; name: string; ko: string; en: string }
type Info = { on: boolean; at?: string; by?: string; canEnable?: boolean }

const KIND: Record<string, [string, string]> = {
  ldap: ['LDAP', 'LDAP'], smtp: ['메일', 'Mail'], syslog: ['syslog 전달', 'Syslog'], webhook: ['알림 채널', 'Notification channel'],
  ai: ['AI', 'AI'], connection: ['연결', 'Connection'], oidc: ['SSO', 'SSO'], dns: ['DNS 인증', 'DNS challenge'],
  logfwd: ['방화벽 로그 전달기', 'Firewall log forwarder'], ups: ['UPS', 'UPS'], cert: ['서버 인증서', 'Server certificate'],
}

export default function NationalModeCard({ en }: { en: boolean }) {
  const [info, setInfo] = useState<Info | null>(null)
  const [open, setOpen] = useState(false)
  const [findings, setFindings] = useState<Finding[] | null>(null)
  const [accept, setAccept] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const load = useCallback(async (check: boolean) => {
    const r = await fetch(`/api/v1/moavi/national-mode${check ? '?check=1' : ''}`, { cache: 'no-store' })
    const j = await r.json().catch(() => ({}))
    if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`)
    return j.data
  }, [])

  useEffect(() => { load(false).then(setInfo, () => {}) }, [load])

  const start = async () => {
    setOpen(true)
    setFindings(null)
    setAccept(false)
    setError('')
    try {
      setFindings((await load(true)).findings ?? [])
    } catch (e: any) {
      setError(e?.message || 'Error')
    }
  }

  const enable = async () => {
    setBusy(true)
    setError('')
    try {
      const r = await fetch('/api/v1/moavi/national-mode', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ on: true, accept }) })
      const j = await r.json().catch(() => ({}))
      if (j.findings) setFindings(j.findings)
      if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`)
      setInfo({ ...info, ...j.data })
      setOpen(false)
    } catch (e: any) {
      setError(e?.message || 'Error')
    } finally {
      setBusy(false)
    }
  }

  if (!info) return null

  return (
    <SettingSection
      icon='ri-government-line'
      title={en ? 'National mode' : '국가용 모드'}
      action={info.on
        ? <Chip size='small' color='success' label={en ? 'On' : '켜짐'} data-testid='national-on' />
        : <Button size='small' variant='outlined' disabled={!info.canEnable} onClick={start} data-testid='national-enable'>{en ? 'Turn on…' : '켜기…'}</Button>}
    >
      <Box sx={{ px: 3, py: 1 }}>
        <Typography variant='body2' color='text.secondary'>
          {en
            ? 'Blocks unencrypted communication with other servers, server certificates that an administrator has not confirmed or that have expired, and ciphers other than AES-GCM.'
            : '다른 서버와의 암호화되지 않은 통신, 관리자가 확인하지 않았거나 만료된 서버 인증서, AES-GCM 이 아닌 암호를 모두 막습니다.'}
        </Typography>
        <Typography variant='caption' color='text.secondary' component='p'>
          {info.on
            ? `${en ? 'Turned on' : '켠 때'}: ${info.at ? new Date(info.at).toLocaleString() : '-'} (${info.by || '-'}) · ${en ? 'To turn off, run on the MOAVI server' : '끄려면 MOAVI 서버에서'}: sudo moavi-keys national off`
            : info.canEnable
              ? (en ? 'Off: everything works as before. Once on, it can be turned off only on the MOAVI server console.' : '꺼짐: 지금까지와 똑같이 동작합니다. 켠 뒤에는 MOAVI 서버 콘솔에서만 끌 수 있습니다.')
              : (en ? 'Only a super admin can turn this on.' : '최고 관리자만 켤 수 있습니다.')}
        </Typography>
      </Box>

      <Dialog open={open} onClose={() => !busy && setOpen(false)} maxWidth='sm' fullWidth>
        <DialogTitle>{en ? 'Turn on national mode' : '국가용 모드 켜기'}</DialogTitle>
        <DialogContent>
          {error && <Alert severity='error' sx={{ mb: 2 }}>{error}</Alert>}
          {!findings && !error && <CircularProgress size={20} />}
          {findings && findings.length === 0 && <Alert severity='success'>{en ? 'Nothing in the current settings will stop working.' : '지금 설정에서 멈추는 항목이 없습니다.'}</Alert>}
          {findings && findings.length > 0 && (
            <>
              <Alert severity='warning' sx={{ mb: 1 }}>{en ? 'These will stop working or need a check. Fix them first if you can.' : '켜면 아래 항목이 멈추거나 확인이 필요합니다. 먼저 고친 뒤 켜는 것이 좋습니다.'}</Alert>
              <Box component='ul' sx={{ m: 0, pl: 2.5, maxHeight: 280, overflow: 'auto' }} data-testid='national-findings'>
                {findings.map(f => (
                  <Typography component='li' variant='body2' key={`${f.kind}|${f.name}`}>
                    <strong>{(KIND[f.kind] ?? [f.kind, f.kind])[en ? 1 : 0]}</strong> {f.name}: {en ? f.en : f.ko}
                  </Typography>
                ))}
              </Box>
              <FormControlLabel
                control={<Checkbox checked={accept} onChange={e => setAccept(e.target.checked)} />}
                label={en ? 'I understand these will stop working' : '위 항목이 멈추는 것을 확인했습니다'}
              />
            </>
          )}
          <Typography variant='caption' color='text.secondary' component='p' sx={{ mt: 1 }}>
            {en
              ? 'Also off in national mode: sFlow collection, Ceph exporter metrics and SPICE consoles, which are not encrypted. The sFlow port (6343) stays published until the install script is run again on the MOAVI server.'
              : '암호화되지 않는 sFlow 수집, Ceph exporter 지표, SPICE 콘솔도 꺼집니다. sFlow 포트(6343)는 MOAVI 서버에서 설치 스크립트를 다시 실행해야 닫힙니다.'}
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setOpen(false)} disabled={busy}>{en ? 'Cancel' : '취소'}</Button>
          <Button variant='contained' onClick={enable} disabled={busy || !findings || (findings.length > 0 && !accept)} data-testid='national-confirm'>
            {en ? 'Turn on' : '켜기'}
          </Button>
        </DialogActions>
      </Dialog>
    </SettingSection>
  )
}
