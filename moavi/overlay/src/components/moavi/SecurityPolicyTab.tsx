'use client'

import NationalModeCard from '@/components/moavi/NationalModeCard'

// MOAVI: 설정 > 보안 정책 — 컴플라이언스 화면(한국형에서 제외)의 '정책' 탭을 옮겨 옴
//  비밀번호·세션·로그인 잠금·감사 로그 보관·2단계 인증 (저장: /api/v1/compliance/policies, 실제 적용은 기존 로직)
//  국가용 보안요구사항(보안기능 확인서): '국가용 기준 적용' 버튼, 기준에 못 미치는 값 안내
//  접속 허용 IP 카드(AccessIpsCard)는 여기 있고, 화면에는 옆 메뉴 '접속 · 인증서'(AccessControlTab) 에서 보임
//  비밀번호 9자·4종류는 이 값과 상관없이 서버가 항상 지킴, 각 값은 국가용 범위 안에서만 저장됨 (lib/moavi/auth/national.ts)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useCallback, useEffect, useState } from 'react'

import { useLocale, useTranslations } from 'next-intl'
import {
  Alert, Box, Button, Card, CardContent, Chip, CircularProgress, Divider, IconButton, Switch, TextField, Tooltip, Typography,
} from '@mui/material'

import { CardsSkeleton } from '@/components/skeletons'
import { SettingRow, SettingSection } from '@/components/moavi/SettingLayout'
import NumericTextField from '@/components/ui/NumericTextField'
import { useSecurityPolicies } from '@/hooks/useHardeningChecks'
import { useTenant } from '@/contexts/TenantContext'

export default function SecurityPolicyTab() {
  const en = useLocale() === 'en'
  return <PoliciesTab en={en} />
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

/** 이 화면에서 고치는 항목 — '바뀐 항목 N개' 를 셀 때 씀 */
const FIELDS = [
  'password_min_length', 'login_max_failed_attempts', 'login_lockout_duration_minutes', 'session_timeout_minutes',
  'session_max_concurrent', 'require_2fa_for_super_admin', 'login_ip_max_failed_attempts', 'login_trusted_proxies',
  'audit_retention_days', 'audit_auto_cleanup',
]

/** 감사 로그 최소 보관 일수 — 서버의 AUDIT_RETENTION_MIN_DAYS(lib/compliance/policies)와 같게 */
const AUDIT_MIN_DAYS = 30

/** 저장 거절 코드 → 화면 말 (모르는 코드는 서버 문구) */
function saveErrorText(err: any, en: boolean): string {
  switch (err?.code) {
    case 'E_POLICY_PROVIDER_ONLY':
      return en
        ? 'Security policies apply to the whole installation and can only be changed in the default (provider) tenant.'
        : '보안 정책은 설치 전체에 적용되므로 기본(provider) 테넌트에서만 바꿀 수 있습니다.'
    case 'E_AUDIT_RETENTION_TOO_SHORT':
      return en
        ? `Audit log retention must be a whole number of days, at least ${AUDIT_MIN_DAYS}.`
        : `감사 로그 보관 기간은 ${AUDIT_MIN_DAYS}일 이상의 정수(일)여야 합니다.`
    case 'E_COLLECTION_SETTINGS_INVALID':
      return en
        ? 'Invalid compliance collection settings: cache duration must be 0, 1, 5, 15 or 30 minutes, guests in parallel between 1 and 10.'
        : '수집 설정 값이 맞지 않습니다. 캐시 시간은 0·1·5·15·30분, 동시 점검 게스트 수는 1~10 이어야 합니다.'
    case 'E_POLICY_RANGE':
      if (err?.error) return err.error // 서버가 화면 말로 보냄 (국가용 범위)
    // falls through
    default:
      return err?.error ? (en ? `Could not save: ${err.error}` : `저장하지 못했습니다: ${err.error}`) : (en ? 'Could not save' : '저장하지 못했습니다')
  }
}

function PoliciesTab({ en }: { en: boolean }) {
  const t = useTranslations()
  const { data, isLoading, mutate } = useSecurityPolicies()
  const policies = data?.data

  const [form, setForm] = useState<any>(null)
  // 마지막으로 저장된 값 — 바뀐 항목 수와 되돌리기의 기준
  const [base, setBase] = useState<any>(null)
  const [saving, setSaving] = useState(false)
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null)
  const [policy2faError, setPolicy2faError] = useState<string | null>(null)
  // MOAVI: 보안 정책은 기본(provider) 테넌트 한 행 — 다른 테넌트로 바꿔 들어왔으면 보기만
  const { currentTenant } = useTenant()
  const otherTenant = !!currentTenant && currentTenant.id !== 'default'

  useEffect(() => {
    if (policies && !form) {
      setForm({ ...policies })
      setBase({ ...policies })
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
        const err = await res.json().catch(() => ({}))
        if (err.code === 'E_NEED_OWN_2FA') {
          setPolicy2faError(t('twoFactor.policyNeedOwn2fa'))
          return
        }
        throw new Error(saveErrorText(err, en))
      }
      const saved = (await res.json().catch(() => null))?.data || form
      setBase({ ...saved })
      // 저장하는 사이에 더 고친 값은 덮지 않음
      setForm((prev: any) => (prev === form ? { ...saved } : prev))
      mutate()
      setPolicy2faError(null)
      setToast({ type: 'success', message: t('compliance.policiesSaved') })
    } catch (e: any) {
      setToast({ type: 'error', message: e?.message || (en ? 'Could not save' : '저장하지 못했습니다') })
    } finally {
      setSaving(false)
    }
  }, [form, mutate, t, en])

  if (isLoading || !form || !base) return <CardsSkeleton count={4} columns={2} />

  const changed = FIELDS.filter(f => (form[f] ?? null) !== (base[f] ?? null)).length
  const n = (f: string) => Number(form[f]) || 0
  const num = (field: string, fallback: number, min: number, max?: number) => ({
    value: form[field], onChange: (v: number) => handleChange(field, v), fallback, min, max, testId: `policy-${field}`,
  })
  const times = en ? '' : '회'
  const minutes = en ? 'min' : '분'
  const count = en ? '' : '개'

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2.5 }} data-testid='security-policy'>
      {toast && (
        <Alert severity={toast.type} onClose={() => setToast(null)}>
          {toast.message}
        </Alert>
      )}
      {policy2faError && <Alert severity='error'>{policy2faError}</Alert>}
      {otherTenant && (
        <Alert severity='info' data-testid='policy-provider-only'>
          {en
            ? 'Security policies apply to the whole installation. Switch to the default (provider) tenant to change them.'
            : '보안 정책은 설치 전체에 적용됩니다. 바꾸려면 기본(provider) 테넌트로 전환하세요.'}
        </Alert>
      )}

      <NationalNotice
        gaps={nationalGaps(base, en)}
        en={en}
        onApply={() => setForm((prev: any) => ({ ...(prev || {}), ...NATIONAL }))}
      />

      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'repeat(2, minmax(0, 1fr))' }, gap: 2.5 }}>
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2.5, '& > :last-child': { flex: 1 } }}>
          <SettingSection icon='ri-lock-password-line' title={en ? 'Password' : '비밀번호'}>
            <NumberRow
              label={en ? 'Minimum length' : '최소 길이'} hint='9~64' unit={en ? '' : '자'} {...num('password_min_length', 9, 9, 64)}
              help={en
                ? 'No user ID, repeats (aaa), sequences (1234, qwer) or the last 3 passwords'
                : '아이디, 같은 문자 3번 연속, 연속 문자(1234, qwer), 최근 비밀번호 3개는 쓸 수 없음'}
              ok={n('password_min_length') >= 9} rule={en ? '9 or more' : '9자 이상'} en={en}
            />
            <SettingRow
              label={en ? 'Required characters' : '필수 문자'}
              help={en ? 'Always on (national security requirements)' : '네 가지 모두 항상 적용되며 끌 수 없음 (국가용 보안요구사항)'}
            >
              {(en ? ['Upper', 'Lower', 'Digit', 'Symbol'] : ['대문자', '소문자', '숫자', '특수문자']).map(c => (
                <Chip key={c} label={c} size='small' />
              ))}
              <Box sx={{ width: 20, display: 'flex', justifyContent: 'center', color: 'text.secondary' }}>
                <i className='ri-lock-line' style={{ fontSize: 16 }} aria-label={en ? 'Always on' : '항상 적용'} />
              </Box>
            </SettingRow>
          </SettingSection>

          <SettingSection icon='ri-route-line' title={en ? 'Client address' : '접속 주소 판별'}>
            <NumberRow
              label={en ? 'Failed attempts per IP' : 'IP별 실패 허용'} hint={en ? '0 = off' : '0 = 사용 안 함'} unit={times}
              {...num('login_ip_max_failed_attempts', 0, 0)} help={t('compliance.ipMaxFailedHelper')} en={en}
            />
            <NumberRow
              label={en ? 'Reverse proxies in front' : '앞단 프록시 수'} hint='0~10' unit={count}
              {...num('login_trusted_proxies', 0, 0, 10)} help={t('compliance.trustedProxiesHelper')} en={en}
            />
          </SettingSection>
        </Box>

        <SettingSection icon='ri-login-box-line' title={en ? 'Sign-in and sessions' : '로그인과 세션'}>
          <NumberRow
            label={en ? 'Failed sign-ins allowed' : '로그인 실패 허용'} hint='1~5' unit={times} {...num('login_max_failed_attempts', 5, 1, 5)}
            help={en ? 'This many failures in a row lock the account' : '연속으로 틀리면 계정 잠금 (성공하기 전까지 누적)'}
            ok={n('login_max_failed_attempts') > 0 && n('login_max_failed_attempts') <= 5} rule={en ? '5 or less' : '5회 이하'} en={en}
          />
          <NumberRow
            label={en ? 'Lockout duration' : '잠금 시간'} hint='5~1440' unit={minutes} {...num('login_lockout_duration_minutes', 15, 5, 1440)}
            help={en ? 'How long a locked account stays locked' : '잠긴 계정이 다시 로그인할 수 있을 때까지의 시간'}
            ok={n('login_lockout_duration_minutes') >= 5} rule={en ? '5 minutes or more' : '5분 이상'} en={en}
          />
          <NumberRow
            label={en ? 'Session timeout' : '세션 시간 제한'} hint='1~10' unit={minutes} {...num('session_timeout_minutes', 10, 1, 10)}
            help={en ? 'No keyboard or mouse input for this long ends the session' : '키보드·마우스 입력이 없으면 세션 종료'}
            ok={n('session_timeout_minutes') > 0 && n('session_timeout_minutes') <= 10} rule={en ? '10 minutes or less' : '10분 이하'} en={en}
          />
          <NumberRow
            label={en ? 'Concurrent sessions' : '최대 동시 세션'} hint='1~10' unit={count} {...num('session_max_concurrent', 1, 1, 10)}
            help={en
              ? 'A new sign-in ends the oldest sessions past it; read-only roles are exempt'
              : '넘으면 새로 로그인할 때 이전 세션부터 종료, 읽기 전용 역할은 예외'}
            ok={n('session_max_concurrent') > 0} rule={en ? 'limited' : '제한함'} en={en}
          />
          <SettingRow label={en ? 'Require 2FA for super_admin' : 'super_admin 2단계 인증 필수'} help={t('twoFactor.policyToggleHelp')}>
            <Switch
              size='small'
              checked={!!form.require_2fa_for_super_admin}
              onChange={e => { setPolicy2faError(null); handleChange('require_2fa_for_super_admin', e.target.checked) }}
              slotProps={{ input: { role: 'switch', 'aria-label': t('twoFactor.policyToggleLabel') } }}
            />
          </SettingRow>
        </SettingSection>
      </Box>

      <NationalModeCard en={en} />

      <SettingSection icon='ri-file-list-3-line' title={en ? 'Audit log' : '감사 로그'}>
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'repeat(2, minmax(0, 1fr))' }, columnGap: 1.5 }}>
          <NumberRow
            label={en ? 'Retention' : '보존 기간'} hint={en ? `${AUDIT_MIN_DAYS} or more` : `${AUDIT_MIN_DAYS} 이상`} unit={en ? 'days' : '일'}
            {...num('audit_retention_days', AUDIT_MIN_DAYS, AUDIT_MIN_DAYS)} help={t('compliance.retentionHelper', { min: AUDIT_MIN_DAYS })} en={en}
          />
          <SettingRow
            label={t('compliance.autoCleanup')}
            help={en ? 'On: entries older than the retention are permanently deleted' : '켜면 보존 기간보다 오래된 감사 기록을 영구 삭제'}
          >
            <Switch
              size='small'
              checked={!!form.audit_auto_cleanup}
              onChange={e => handleChange('audit_auto_cleanup', e.target.checked)}
              slotProps={{ input: { role: 'switch', 'aria-label': t('compliance.autoCleanup') } }}
            />
          </SettingRow>
        </Box>
      </SettingSection>

      {/* 창이 낮아 스크롤이 생겨도 저장은 늘 보이게 */}
      <Box sx={{ position: 'sticky', bottom: '-12px', zIndex: 2, py: 1, display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 1, bgcolor: 'background.default' }}>
        <Typography variant='caption' color='text.secondary' sx={{ flex: 1 }}>
          {en ? 'Saving applies to all users immediately.' : '저장하면 전체 사용자에게 바로 적용됩니다.'}
        </Typography>
        {changed > 0 && (
          <>
            <Typography variant='body2' color='primary' data-testid='policy-changed'>
              {en ? `${changed} changed` : `바뀐 항목 ${changed}개`}
            </Typography>
            <Button
              variant='outlined' disabled={saving} data-testid='policy-revert'
              onClick={() => { setPolicy2faError(null); setForm({ ...base }) }}
            >
              {en ? 'Revert' : '되돌리기'}
            </Button>
          </>
        )}
        <Button
          variant='contained'
          startIcon={saving ? <CircularProgress size={16} color='inherit' /> : <i className='ri-save-line' />}
          onClick={handleSave}
          disabled={saving || otherTenant}
          data-testid='policy-save'
        >
          {saving ? t('common.saving') : t('common.save')}
        </Button>
      </Box>

      {/* 접속 허용 IP · 서버 인증서 · 잠긴 계정·IP 는 옆 메뉴 '접속 · 인증서'(components/moavi/AccessControlTab) 로 옮김 */}
    </Box>
  )
}

function NumberRow({ label, hint, help, unit, value, onChange, fallback, min, max, ok, rule, en, testId }: {
  label: string; hint: string; help: string; unit: string; value: number; onChange: (v: number) => void
  fallback: number; min: number; max?: number; ok?: boolean; rule?: string; en: boolean; testId: string
}) {
  const state = ok
    ? (en ? `Meets the national baseline: ${rule}` : `국가용 기준 충족: ${rule}`)
    : (en ? `Below the national baseline: ${rule}` : `국가용 기준 미달: ${rule}`)
  return (
    <SettingRow label={label} hint={hint} help={help}>
      <NumericTextField
        type='number' size='small' value={value} onChange={onChange} fallback={fallback} min={min} max={max}
        inputProps={{ min, max, 'aria-label': label, 'aria-description': help, 'data-testid': testId }}
        sx={{ '&&': { m: 0 }, width: 84, '& input': { py: 0.5, px: 1, textAlign: 'right' } }}
      />
      <Typography variant='caption' color='text.secondary' sx={{ width: 28 }}>{unit}</Typography>
      <Box sx={{ width: 20, display: 'flex', justifyContent: 'center' }}>
        {rule && (
          <Tooltip title={state}>
            <Box component='span' role='img' aria-label={state} sx={{ display: 'flex', color: ok ? 'success.main' : 'warning.main' }}>
              <i className={ok ? 'ri-check-line' : 'ri-alert-line'} style={{ fontSize: 18 }} />
            </Box>
          </Tooltip>
        )}
      </Box>
    </SettingRow>
  )
}

function NationalNotice({ gaps, en, onApply }: { gaps: string[]; en: boolean; onApply: () => void }) {
  return (
    <Alert
      severity={gaps.length ? 'warning' : 'success'}
      sx={{ py: 0.25, alignItems: 'center' }}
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

export function AccessIpsCard({ en }: { en: boolean }) {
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
            ? `Only these administrator terminals can reach MOAVI (sign-in page, screens and API). At least one must stay registered. Single IP addresses only (no range, wildcard or 0.0.0.0), up to ${max}. Adding or removing one saves it immediately.`
            : `이 관리용 단말기 IP 에서만 MOAVI 에 접속할 수 있습니다 (로그인 화면·모든 화면·API). 최소 1개는 남아 있어야 합니다. IP 주소 하나씩만(범위·대역·와일드카드·0.0.0.0 안 됨), 최대 ${max}개. 추가하거나 빼면 바로 저장됩니다.`}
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
