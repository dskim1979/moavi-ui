'use client'

// MOAVI: 설정 > 보안 정책 — 컴플라이언스 화면(한국형에서 제외)의 '정책' 탭을 옮겨 옴
//  비밀번호·세션·로그인 잠금·감사 로그 보관·2단계 인증 (저장: /api/v1/compliance/policies, 실제 적용은 기존 로직)
//  국가용 보안요구사항(보안기능 확인서): '국가용 기준 적용' 버튼, 기준에 못 미치는 값 안내, 접속 허용 IP(/api/v1/moavi/access-ips),
//  서버 인증서(/api/v1/moavi/peer-tls — 외부 서버 지문 고정·승인, 기관 CA 등록)
//  비밀번호 9자·4종류는 이 값과 상관없이 서버가 항상 지킴, 각 값은 국가용 범위 안에서만 저장됨 (lib/moavi/auth/national.ts)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useCallback, useEffect, useState } from 'react'

import { useLocale, useTranslations } from 'next-intl'
import {
  Alert, Box, Button, Card, CardContent, Chip, CircularProgress, Divider, FormControlLabel, Grid, IconButton, Switch,
  Tab, Tabs, TextField, Typography,
} from '@mui/material'

import { CardsSkeleton } from '@/components/skeletons'
import NumericTextField from '@/components/ui/NumericTextField'
import { useSecurityPolicies } from '@/hooks/useHardeningChecks'
import LoginLockoutsCard from '@/components/compliance/LoginLockoutsCard' // ProxCenter v1.4.12: 잠긴 계정·IP
import PeerTlsCard from '@/components/moavi/PeerTlsCard'

export default function SecurityPolicyTab() {
  const en = useLocale() === 'en'
  return (
    <Box sx={{ p: 3, overflow: 'auto', height: '100%' }}>
      <Typography variant='body2' color='text.secondary' sx={{ mb: 2.5 }}>
        {en
          ? 'Authentication, session, login lockout and audit log retention rules. Saving applies to all tenant users immediately.'
          : '계정 인증·세션·로그인 잠금·감사 로그 보관 기준. 저장 즉시 테넌트 전체 사용자에 적용.'}
      </Typography>
      <PoliciesTab />
    </Box>
  )
}

// 국가용 보안요구사항 기본값 — 서버의 NATIONAL_POLICY_DEFAULTS(lib/moavi/auth/national.ts)와 같게
const NATIONAL = {
  password_min_length: 9,
  password_require_uppercase: true,
  password_require_lowercase: true,
  password_require_numbers: true,
  password_require_special: true,
  session_timeout_minutes: 10,
  session_max_concurrent: 1,
  login_max_failed_attempts: 5,
  login_lockout_duration_minutes: 15,
}

/** 저장된 값 중 국가용 기준에 못 미치는 것 */
function nationalGaps(p: any, en: boolean): string[] {
  if (!p) return []
  const gaps: string[] = []
  const timeout = Number(p.session_timeout_minutes) || 0
  if (timeout === 0 || timeout > 10) gaps.push(en ? 'Session timeout: 10 minutes or less' : '세션 시간 제한: 10분 이하')
  if (!(Number(p.session_max_concurrent) > 0)) gaps.push(en ? 'Concurrent sessions: limit them (1)' : '최대 동시 세션: 제한 (1개)')
  const fails = Number(p.login_max_failed_attempts) || 0
  if (fails === 0 || fails > 5) gaps.push(en ? 'Lockout: 5 failed attempts or less' : '로그인 잠금: 실패 5회 이하')
  if ((Number(p.login_lockout_duration_minutes) || 0) < 5) gaps.push(en ? 'Lockout duration: 5 minutes or more' : '잠금 시간: 5분 이상')
  return gaps
}

function PoliciesTab() {
  const t = useTranslations()
  const en = useLocale() === 'en'
  const { data, isLoading, mutate } = useSecurityPolicies()
  const policies = data?.data

  const [form, setForm] = useState<any>(null)
  const [saving, setSaving] = useState(false)
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null)
  const [policy2faError, setPolicy2faError] = useState<string | null>(null)

  useEffect(() => {
    if (policies && !form) {
      setForm({ ...policies })
    }
  }, [policies, form])

  const handleChange = useCallback((field: string, value: any) => {
    setForm((prev: any) => prev ? { ...prev, [field]: value } : prev)
  }, [])

  const handleSave = useCallback(async () => {
    if (!form) return
    setSaving(true)
    setToast(null)
    setPolicy2faError(null)
    try {
      const res = await fetch('/api/v1/compliance/policies', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      })
      if (!res.ok) {
        const err = await res.json()
        if (err.code === 'E_NEED_OWN_2FA') {
          setPolicy2faError(t('twoFactor.policyNeedOwn2fa'))
          return
        }
        throw new Error(err.error || 'Failed to save')
      }
      mutate()
      setPolicy2faError(null)
      setToast({ type: 'success', message: t('compliance.policiesSaved') })
    } catch (e: any) {
      setToast({ type: 'error', message: e?.message || 'Error' })
    } finally {
      setSaving(false)
    }
  }, [form, mutate, t])

  if (isLoading || !form) return <CardsSkeleton count={4} columns={2} />

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      {toast && (
        <Alert severity={toast.type} onClose={() => setToast(null)}>
          {toast.message}
        </Alert>
      )}

      <NationalNotice
        gaps={nationalGaps(policies, en)}
        en={en}
        onApply={() => setForm((prev: any) => ({ ...(prev || {}), ...NATIONAL }))}
      />

      <Grid container spacing={3} sx={{ alignItems: 'stretch' }}>
        {/* Password Policy */}
        <Grid size={{ xs: 12, md: 6 }}>
          <Card sx={{ height: '100%' }}>
            <CardContent>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 2 }}>
                <i className="ri-lock-password-line" style={{ fontSize: 20 }} />
                <Typography variant="h6">{t('compliance.passwordPolicy')}</Typography>
              </Box>
              <Divider sx={{ mb: 2 }} />
              <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                <NumericTextField
                  type="number"
                  label={t('compliance.minLength')}
                  value={form.password_min_length}
                  onChange={(v) => handleChange('password_min_length', v)}
                  fallback={9}
                  min={9}
                  max={64}
                  size="small"
                  helperText={en
                    ? '9–64. Always upper and lower case, digits and symbols; no user ID, repeats (aaa), sequences (1234, qwer) or the last 3 passwords'
                    : '9~64자. 영문 대·소문자·숫자·특수문자 모두 포함, 아이디·같은 문자 3번 연속·연속 문자(1234, qwer)·최근 비밀번호 3개는 쓸 수 없음'}
                  inputProps={{ min: 9, max: 64 }}
                />
                <FormControlLabel
                  control={<Switch checked disabled />}
                  label={t('compliance.requireUppercase')}
                />
                <FormControlLabel
                  control={<Switch checked disabled />}
                  label={t('compliance.requireLowercase')}
                />
                <FormControlLabel
                  control={<Switch checked disabled />}
                  label={t('compliance.requireNumbers')}
                />
                <FormControlLabel
                  control={<Switch checked disabled />}
                  label={t('compliance.requireSpecial')}
                />
                <Typography variant='caption' color='text.secondary'>
                  {en ? 'Always on (national security requirements)' : '네 가지 모두 항상 켜짐 (국가용 보안요구사항)'}
                </Typography>
              </Box>
            </CardContent>
          </Card>
        </Grid>

        {/* Session Policy */}
        <Grid size={{ xs: 12, md: 6 }}>
          <Card sx={{ height: '100%' }}>
            <CardContent>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 2 }}>
                <i className="ri-time-line" style={{ fontSize: 20 }} />
                <Typography variant="h6">{t('compliance.sessionPolicy')}</Typography>
              </Box>
              <Divider sx={{ mb: 2 }} />
              <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                <NumericTextField
                  type="number"
                  label={t('compliance.sessionTimeout')}
                  value={form.session_timeout_minutes}
                  onChange={(v) => handleChange('session_timeout_minutes', v)}
                  fallback={10}
                  min={1}
                  max={10}
                  size="small"
                  helperText={en ? '1–10 minutes without keyboard or mouse input ends the session' : '1~10분 — 키보드·마우스 입력이 없으면 세션 종료'}
                  inputProps={{ min: 1, max: 10 }}
                />
                <NumericTextField
                  type="number"
                  label={t('compliance.maxConcurrentSessions')}
                  value={form.session_max_concurrent}
                  onChange={(v) => handleChange('session_max_concurrent', v)}
                  fallback={1}
                  min={1}
                  max={10}
                  size="small"
                  helperText={en ? '1–10. A new sign-in ends the oldest sessions past it; read-only roles are exempt' : '1~10 — 넘으면 새로 로그인할 때 이전 세션부터 종료, 읽기 전용 역할은 예외'}
                  inputProps={{ min: 1, max: 10 }}
                />
              </Box>
            </CardContent>
          </Card>
        </Grid>

        {/* Login Policy */}
        <Grid size={{ xs: 12, md: 6 }}>
          <Card sx={{ height: '100%' }}>
            <CardContent>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 2 }}>
                <i className="ri-login-box-line" style={{ fontSize: 20 }} />
                <Typography variant="h6">{t('compliance.loginPolicy')}</Typography>
              </Box>
              <Divider sx={{ mb: 2 }} />
              <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                <NumericTextField
                  type="number"
                  label={t('compliance.maxFailedAttempts')}
                  value={form.login_max_failed_attempts}
                  onChange={(v) => handleChange('login_max_failed_attempts', v)}
                  fallback={5}
                  min={1}
                  max={5}
                  size="small"
                  helperText={en ? '1–5 failures in a row lock the account' : '1~5회 — 연속으로 틀리면 계정 잠금 (성공하기 전까지 누적)'}
                  inputProps={{ min: 1, max: 5 }}
                />
                <NumericTextField
                  type="number"
                  label={t('compliance.lockoutDuration')}
                  value={form.login_lockout_duration_minutes}
                  onChange={(v) => handleChange('login_lockout_duration_minutes', v)}
                  fallback={15}
                  min={5}
                  max={1440}
                  size="small"
                  helperText={en ? '5–1440 minutes' : '5~1440분'}
                  inputProps={{ min: 5, max: 1440 }}
                />
                {/* ProxCenter v1.4.12: IP 별 실패 제한, 앞단 프록시 수(클라이언트 IP 판별) */}
                <NumericTextField
                  type="number"
                  label={t('compliance.ipMaxFailedAttempts')}
                  value={form.login_ip_max_failed_attempts}
                  onChange={(v) => handleChange('login_ip_max_failed_attempts', v)}
                  fallback={0}
                  min={0}
                  size="small"
                  helperText={t('compliance.ipMaxFailedHelper')}
                  inputProps={{ min: 0 }}
                />
                <NumericTextField
                  type="number"
                  label={t('compliance.trustedProxies')}
                  value={form.login_trusted_proxies}
                  onChange={(v) => handleChange('login_trusted_proxies', v)}
                  fallback={0}
                  min={0}
                  max={10}
                  size="small"
                  helperText={t('compliance.trustedProxiesHelper')}
                  inputProps={{ min: 0, max: 10 }}
                />
              </Box>
            </CardContent>
          </Card>
        </Grid>

        {/* Audit Policy */}
        <Grid size={{ xs: 12, md: 6 }}>
          <Card sx={{ height: '100%' }}>
            <CardContent>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 2 }}>
                <i className="ri-file-list-3-line" style={{ fontSize: 20 }} />
                <Typography variant="h6">{t('compliance.auditPolicy')}</Typography>
              </Box>
              <Divider sx={{ mb: 2 }} />
              <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                <NumericTextField
                  type="number"
                  label={t('compliance.retentionDays')}
                  value={form.audit_retention_days}
                  onChange={(v) => handleChange('audit_retention_days', v)}
                  fallback={0}
                  size="small"
                  helperText={t('compliance.retentionHelper')}
                  inputProps={{ min: 1 }}
                />
                <FormControlLabel
                  control={<Switch checked={form.audit_auto_cleanup} onChange={(e) => handleChange('audit_auto_cleanup', e.target.checked)} />}
                  label={t('compliance.autoCleanup')}
                />
              </Box>
            </CardContent>
          </Card>
        </Grid>
      </Grid>

      {/* Two-Factor Authentication Policy */}
      <Card>
        <CardContent>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 2 }}>
            <i className="ri-shield-keyhole-line" style={{ fontSize: 20 }} />
            <Typography variant="h6">{t('compliance.twoFactorPolicy')}</Typography>
          </Box>
          <Divider sx={{ mb: 2 }} />
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
            <FormControlLabel
              control={
                <Switch
                  checked={!!form.require_2fa_for_super_admin}
                  onChange={(e) => {
                    setPolicy2faError(null)
                    handleChange('require_2fa_for_super_admin', e.target.checked)
                  }}
                />
              }
              label={t('twoFactor.policyToggleLabel')}
            />
            <Typography variant="caption" color="text.secondary" sx={{ pl: '42px' }}>
              {t('twoFactor.policyToggleHelp')}
            </Typography>
            {policy2faError && (
              <Alert severity="error" sx={{ mt: 1 }}>
                {policy2faError}
              </Alert>
            )}
          </Box>
        </CardContent>
      </Card>

      {/* Save button — 위 정책 카드들만 저장 (아래 탭은 각자 바로 저장) */}
      <Box sx={{ display: 'flex', justifyContent: 'flex-end' }}>
        <Button
          variant="contained"
          startIcon={saving ? <CircularProgress size={16} color="inherit" /> : <i className="ri-save-line" />}
          onClick={handleSave}
          disabled={saving}
        >
          {saving ? t('common.saving') : t('common.save')}
        </Button>
      </Box>

      {/* MOAVI: 아래쪽은 탭으로 — 접속 허용 IP · 서버 인증서(국가용 ③) · 잠긴 계정·IP(ProxCenter v1.4.12). 각자 따로 저장 */}
      <AccessTabs en={en} />
    </Box>
  )
}

function AccessTabs({ en }: { en: boolean }) {
  const [tab, setTab] = useState(0)
  const tabs = [
    { icon: 'ri-computer-line', label: en ? 'Allowed access IPs' : '접속 허용 IP' },
    { icon: 'ri-shield-check-line', label: en ? 'Server certificates' : '서버 인증서' },
    { icon: 'ri-lock-line', label: en ? 'Locked accounts · IPs' : '잠긴 계정 · IP' },
  ]
  return (
    <Box data-testid='security-access-tabs'>
      <Tabs value={tab} onChange={(_, v) => setTab(v)} variant='scrollable' scrollButtons='auto' sx={{ mb: 2, borderBottom: 1, borderColor: 'divider', '& .MuiTab-root': { textTransform: 'none', minHeight: 44 } }}>
        {tabs.map((x, i) => <Tab key={i} value={i} iconPosition='start' icon={<i className={x.icon} style={{ fontSize: 18 }} />} label={x.label} data-testid={`security-tab-${i}`} />)}
      </Tabs>
      {tab === 0 && <AccessIpsCard en={en} />}
      {tab === 1 && <PeerTlsCard en={en} />}
      {tab === 2 && <LoginLockoutsCard />}
    </Box>
  )
}

function NationalNotice({ gaps, en, onApply }: { gaps: string[]; en: boolean; onApply: () => void }) {
  return (
    <Alert
      severity={gaps.length ? 'warning' : 'success'}
      action={
        <Button color='inherit' size='small' onClick={onApply} sx={{ whiteSpace: 'nowrap' }}>
          {en ? 'Apply national baseline' : '국가용 기준 적용'}
        </Button>
      }
    >
      {gaps.length ? (
        <>
          {en
            ? 'Below the national security requirements (security function certificate): '
            : '국가용 보안요구사항(보안기능 확인서) 기준에 못 미치는 항목: '}
          <strong>{gaps.join(' · ')}</strong>
          {en ? '. The button fills in the baseline; press Save to apply.' : '. 버튼을 누르면 기준값을 채웁니다 — 저장을 눌러야 적용됩니다.'}
        </>
      ) : (
        en ? 'Meets the national security requirements for passwords, sessions and lockout.' : '비밀번호·세션·로그인 잠금이 국가용 보안요구사항 기준에 맞습니다.'
      )}
    </Alert>
  )
}

type AccessIp = { ip: string; note: string }

function AccessIpsCard({ en }: { en: boolean }) {
  const [rows, setRows] = useState<AccessIp[] | null>(null)
  const [yourIp, setYourIp] = useState<string | null>(null)
  const [max, setMax] = useState(20)
  const [enforced, setEnforced] = useState(true)
  const [ip, setIp] = useState('')
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState(false)
  const [msg, setMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null)

  const load = useCallback(async () => {
    try {
      const r = await fetch('/api/v1/moavi/access-ips', { cache: 'no-store' })
      const j = await r.json()
      if (!r.ok) throw new Error(j.error || 'Error')
      setRows(j.data.ips || [])
      setYourIp(j.data.yourIp || null)
      setMax(j.data.max || 20)
      setEnforced(j.data.enforced !== false)
    } catch (e: any) {
      setMsg({ type: 'error', text: e?.message || 'Error' })
      setRows([])
    }
  }, [])

  useEffect(() => { load() }, [load])

  const save = async (next: AccessIp[]) => {
    setSaving(true)
    setMsg(null)
    try {
      const r = await fetch('/api/v1/moavi/access-ips', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ips: next }),
      })
      const j = await r.json()
      if (!r.ok) throw new Error(j.error || 'Error')
      setRows(j.data.ips || [])
      setMsg({ type: 'success', text: en ? 'Saved — applies within 30 seconds' : '저장했습니다 — 30초 안에 적용됩니다' })
      return true
    } catch (e: any) {
      setMsg({ type: 'error', text: e?.message || 'Error' })
      return false
    } finally {
      setSaving(false)
    }
  }

  const add = async () => {
    const v = ip.trim()
    if (!v || !rows) return
    if (await save([...rows, { ip: v, note: note.trim() }])) {
      setIp('')
      setNote('')
    }
  }

  return (
    <Card>
      <CardContent>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 2 }}>
          <i className='ri-shield-user-line' style={{ fontSize: 20 }} />
          <Typography variant='h6'>{en ? 'Allowed access IPs' : '접속 허용 IP'}</Typography>
          {yourIp && <Chip size='small' variant='outlined' label={(en ? 'Your IP: ' : '지금 접속한 IP: ') + yourIp} sx={{ ml: 'auto' }} />}
        </Box>
        <Divider sx={{ mb: 2 }} />
        <Typography variant='body2' color='text.secondary' sx={{ mb: 2 }}>
          {en
            ? `Only these administrator terminals can reach MOAVI (sign-in page, screens and API). At least one must stay registered. Single IP addresses only (no range, wildcard or 0.0.0.0), up to ${max}. Saved on its own, separately from the Save button below.`
            : `이 관리용 단말기 IP 에서만 MOAVI 에 접속할 수 있습니다 (로그인 화면·모든 화면·API). 최소 1개는 남아 있어야 합니다. IP 주소 하나씩만(범위·대역·와일드카드·0.0.0.0 안 됨), 최대 ${max}개. 아래 저장 버튼과 따로 바로 저장됩니다.`}
        </Typography>
        {msg && <Alert severity={msg.type} onClose={() => setMsg(null)} sx={{ mb: 2 }}>{msg.text}</Alert>}
        {rows === null ? (
          <CircularProgress size={20} />
        ) : (
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
            {rows.length === 0 && (
              <Typography variant='body2' color='text.secondary'>
                {enforced
                  ? (en ? 'Nothing registered — every access is blocked.' : '등록된 IP 없음 — 모든 접속이 차단됩니다.')
                  : (en ? 'Not started yet — the IP of the next administrator sign-in is registered automatically.' : '아직 시작 전 — 다음 관리자 로그인의 IP 가 자동으로 등록됩니다.')}
              </Typography>
            )}
            {rows.map((r) => (
              <Box key={r.ip} sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
                <Typography variant='body2' sx={{ fontFamily: 'monospace', minWidth: 160 }}>{r.ip}</Typography>
                <Typography variant='body2' color='text.secondary' sx={{ flex: 1 }}>{r.note}</Typography>
                <IconButton
                  size='small'
                  disabled={saving || rows.length <= 1}
                  aria-label={en ? 'Remove' : '빼기'}
                  title={en ? 'Remove' : '빼기'}
                  onClick={() => save(rows.filter((x) => x.ip !== r.ip))}
                >
                  <i className='ri-delete-bin-line' />
                </IconButton>
              </Box>
            ))}
            <Box sx={{ display: 'flex', gap: 1, mt: 1, flexWrap: 'wrap' }}>
              <TextField size='small' label={en ? 'IP address' : 'IP 주소'} value={ip} onChange={(e) => setIp(e.target.value)}
                placeholder={yourIp || '10.0.0.10'} sx={{ width: 200 }} />
              <TextField size='small' label={en ? 'Note' : '메모'} value={note} onChange={(e) => setNote(e.target.value)}
                sx={{ flex: 1, minWidth: 160 }} inputProps={{ maxLength: 100 }} />
              {yourIp && !rows.some((r) => r.ip === yourIp) && (
                <Button size='small' disabled={saving} onClick={() => { setIp(yourIp); if (!note) setNote(en ? 'My PC' : '내 PC') }}>
                  {en ? 'Use my IP' : '내 IP 넣기'}
                </Button>
              )}
              <Button variant='outlined' size='small' disabled={saving || !ip.trim() || rows.length >= max} onClick={add}
                startIcon={<i className='ri-add-line' />}>
                {en ? 'Add' : '추가'}
              </Button>
            </Box>
          </Box>
        )}
      </CardContent>
    </Card>
  )
}
