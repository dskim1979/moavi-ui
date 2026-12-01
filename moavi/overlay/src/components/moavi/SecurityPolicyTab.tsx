'use client'

// MOAVI: 설정 > 보안 정책 — 컴플라이언스 화면(한국형에서 제외)의 '정책' 탭을 옮겨 옴
//  비밀번호·세션·로그인 잠금·감사 로그 보관·2단계 인증 (저장: /api/v1/compliance/policies, 실제 적용은 기존 로직)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useCallback, useEffect, useState } from 'react'

import { useLocale, useTranslations } from 'next-intl'
import {
  Alert, Box, Button, Card, CardContent, CircularProgress, Divider, FormControlLabel, Grid, Switch, Typography,
} from '@mui/material'

import { CardsSkeleton } from '@/components/skeletons'
import NumericTextField from '@/components/ui/NumericTextField'
import { useSecurityPolicies } from '@/hooks/useHardeningChecks'
import LoginLockoutsCard from '@/components/compliance/LoginLockoutsCard' // ProxCenter v1.4.12: 잠긴 계정·IP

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

function PoliciesTab() {
  const t = useTranslations()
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
                  fallback={0}
                  max={128}
                  size="small"
                  inputProps={{ min: 1, max: 128 }}
                />
                <FormControlLabel
                  control={<Switch checked={form.password_require_uppercase} onChange={(e) => handleChange('password_require_uppercase', e.target.checked)} />}
                  label={t('compliance.requireUppercase')}
                />
                <FormControlLabel
                  control={<Switch checked={form.password_require_lowercase} onChange={(e) => handleChange('password_require_lowercase', e.target.checked)} />}
                  label={t('compliance.requireLowercase')}
                />
                <FormControlLabel
                  control={<Switch checked={form.password_require_numbers} onChange={(e) => handleChange('password_require_numbers', e.target.checked)} />}
                  label={t('compliance.requireNumbers')}
                />
                <FormControlLabel
                  control={<Switch checked={form.password_require_special} onChange={(e) => handleChange('password_require_special', e.target.checked)} />}
                  label={t('compliance.requireSpecial')}
                />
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
                  fallback={0}
                  min={0}
                  size="small"
                  helperText={t('compliance.sessionTimeoutHelper')}
                  inputProps={{ min: 0 }}
                />
                <NumericTextField
                  type="number"
                  label={t('compliance.maxConcurrentSessions')}
                  value={form.session_max_concurrent}
                  onChange={(v) => handleChange('session_max_concurrent', v)}
                  fallback={0}
                  min={0}
                  size="small"
                  helperText={t('compliance.maxConcurrentHelper')}
                  inputProps={{ min: 0 }}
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
                  fallback={0}
                  min={0}
                  size="small"
                  helperText={t('compliance.maxFailedHelper')}
                  inputProps={{ min: 0 }}
                />
                <NumericTextField
                  type="number"
                  label={t('compliance.lockoutDuration')}
                  value={form.login_lockout_duration_minutes}
                  onChange={(v) => handleChange('login_lockout_duration_minutes', v)}
                  fallback={0}
                  min={0}
                  size="small"
                  helperText={t('compliance.lockoutHelper')}
                  inputProps={{ min: 0 }}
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

      {/* Save button */}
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

      {/* ProxCenter v1.4.12: 로그인 정책으로 잠긴 계정·IP (풀기) */}
      <LoginLockoutsCard />
    </Box>
  )
}
