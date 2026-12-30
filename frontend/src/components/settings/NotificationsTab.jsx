'use client'

import { mt } from '@/components/moavi/MT' // MOAVI: 영어로 박힌 문구의 한국어 표시
import { useEffect, useRef, useState } from 'react'
import { useTranslations, useLocale } from 'next-intl'

import { Alert, Box, Button, Chip, CircularProgress, FormControlLabel, MenuItem, Switch, TextField, Typography } from '@mui/material'

import NumericTextField from '@/components/ui/NumericTextField'
import MoaviBmcMailSettings from '@/components/moavi/MoaviBmcMailSettings' // MOAVI: 하드웨어(BMC) 알림 메일
import NotificationChannelsCard from '@/components/settings/NotificationChannelsCard'
import NotificationRetentionCard from '@/components/settings/NotificationRetentionCard'
import {
  SettingActionBar,
  SettingColumns,
  SettingRow,
  SettingSection,
  SettingStack,
  SettingTabPanel,
  SettingTabs,
  SmallSelect,
  SwitchRow,
  TextRow
} from '@/components/moavi/SettingLayout' // MOAVI: 탭 네 개 · 두 칸 배치
import NotificationCategoryHelp from '@/components/settings/NotificationCategoryHelp'
import NotificationSlaRow from '@/components/settings/NotificationSlaRow'
import { useLicense, Features } from '@/contexts/LicenseContext'
import { moaviText } from '@/lib/moavi/theme/readableColor'
import {
  formatRecipients,
  invalidRecipients,
  isValidRecipient,
  normalizeRecipients,
  parseRecipients
} from '@/lib/notifications/recipients'

async function fetchJson(url, init) {
  const r = await fetch(url, init)
  const text = await r.text()
  let json = null

  try {
    json = text ? JSON.parse(text) : null
  } catch {}

  if (!r.ok) throw new Error(json?.error || text || `HTTP ${r.status}`)
  
return json
}

export default function NotificationsTab({ jump } = {}) {
  const root = useRef(null)
  const mail = useTranslations('settingsMail')
  const t = useTranslations()
  const locale = useLocale()
  const en = locale === 'en'
  const { hasFeature } = useLicense()
  const [settings, setSettings] = useState(null)
  const [categoryMinSeverity, setCategoryMinSeverity] = useState({})
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState(false)
  const [testingConnection, setTestingConnection] = useState(false)
  const [message, setMessage] = useState(null)
  const [tab, setTab] = useState(0)
  const [noBmc, setNoBmc] = useState(false) // 하드웨어 알림을 볼 수 없는 계정이면 그 탭을 감춤
  const [testEmail, setTestEmail] = useState('')

  // The field owns its raw text. Deriving the displayed value from the parsed
  // array instead would swallow every separator as it is typed, since a
  // trailing comma parses to nothing and the re-render puts the old text back.
  const [recipientsText, setRecipientsText] = useState('')

  // Half-typed addresses are invalid by definition, so the warning waits for
  // the field to lose focus instead of flashing red on every keystroke.
  const [recipientsFocused, setRecipientsFocused] = useState(false)

  const loadSettings = async () => {
    setLoading(true)

    try {
      const data = await fetchJson('/api/v1/orchestrator/notifications/settings')
      const recipients = normalizeRecipients(data?.email?.default_recipients)

      // MOAVI: 백엔드 기본 보내는 사람 이름(원 제품명)은 MOAVI 로 — 저장하면 메일에도 반영

      const fromName = data?.email?.smtp_from_name === 'Prox' + 'Center' ? 'MOAVI' : data?.email?.smtp_from_name

      setSettings(data?.email ? { ...data, email: { ...data.email, smtp_from_name: fromName, default_recipients: recipients } } : data)
      setRecipientsText(formatRecipients(recipients))
      setCategoryMinSeverity(
        data?.category_min_severity && typeof data.category_min_severity === 'object'
          ? { ...data.category_min_severity }
          : {}
      )
      setMessage(null)
    } catch (err) {
      setMessage({ type: 'error', text: t('notifications.loadingError') + ' ' + err.message })
    } finally {
      setLoading(false)
    }
  }

  const saveSettings = async () => {
    setSaving(true)

    try {
      await fetchJson('/api/v1/orchestrator/notifications/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...settings, category_min_severity: categoryMinSeverity })
      })
      setMessage({ type: 'success', text: t('notifications.savedSuccess') })
    } catch (err) {
      setMessage({ type: 'error', text: t('notifications.saveError') + ' ' + err.message })
    } finally {
      setSaving(false)
    }
  }

  const testConnection = async () => {
    setTestingConnection(true)

    try {
      const result = await fetchJson('/api/v1/orchestrator/notifications/test-connection', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ locale, config: settings?.email })
      })

      if (result.success) {
        setMessage({ type: 'success', text: t('notifications.smtp.connected') })
      } else {
        setMessage({ type: 'error', text: t('notifications.smtp.connectionFailed') + ' ' + result.error })
      }
    } catch (err) {
      setMessage({ type: 'error', text: t('notifications.error') + ' ' + err.message })
    } finally {
      setTestingConnection(false)
    }
  }

  const sendTestEmail = async () => {
    if (!testEmail) {
      setMessage({ type: 'warning', text: t('notifications.enterEmail') })

return
    }

    setTesting(true)

    try {
      await fetchJson('/api/v1/orchestrator/notifications/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ recipient: testEmail.trim(), locale, config: settings?.email })
      })
      setMessage({ type: 'success', text: t('notifications.testEmailSent', { email: testEmail }) })
    } catch (err) {
      setMessage({ type: 'error', text: t('notifications.sendFailed') + ' ' + err.message })
    } finally {
      setTesting(false)
    }
  }

  useEffect(() => {
    loadSettings()
  }, [])

  // Search switches panels in place so drafts and save boundaries survive.
  useEffect(() => {
    if (!jump) return
    if (jump.target === 'bmc') setTab(noBmc ? 0 : 2)
    else setTab(jump.target === 'types' ? 1 : ['channels', 'retention', 'url'].includes(jump.target) ? 3 : 0)
  }, [jump, noBmc])

  useEffect(() => {
    if (loading || !jump?.target || !root.current) return
    const fields = {
      recipients: en ? 'notifications.emailAddresses' : 'notifications.defaultRecipients',
      smtpPort: 'notifications.smtp.port', smtp: 'notifications.smtp.server',
      user: 'notifications.smtp.username', password: 'notifications.smtp.password', senderName: 'notifications.smtp.senderName',
      test: 'notifications.smtp.testEmail', upgrade: 'settingsMail.upgrade', skip: 'notifications.smtp.skipCertErrors',
      rate: 'notifications.rateLimit', sender: 'notifications.smtp.senderEmail', url: 'notifications.publicUrl', retention: 'notifications.retention.label'
    }
    const label = fields[jump.target]
    const panel = root.current.querySelectorAll('[role=tabpanel]')[tab]
    if (!panel || !label) return
    const input = Array.from(panel.querySelectorAll('input')).find(el => el.getAttribute('aria-label') === t(label))
    if (!input) return
    const focus = () => { input.focus(); input.scrollIntoView?.({ block: 'center' }) }
    if (!input.disabled) { focus(); return }
    const observer = new MutationObserver(() => {
      if (!input.disabled) { observer.disconnect(); focus() }
    })
    observer.observe(input, { attributes: true, attributeFilter: ['disabled'] })
    return () => observer.disconnect()
  }, [jump, loading, tab, en, t])

  if (loading) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: 300 }}>
        <CircularProgress />
      </Box>
    )
  }

  if (!settings) {
    return (
      <Alert severity="error">
        {t('notifications.loadErrorFull')}
      </Alert>
    )
  }

  const INHERIT = '__inherit__'

  // Warned about, never blocking: a typo must not lock the user out of saving
  // the rest of the notification settings.
  const invalidEmails = recipientsFocused ? [] : invalidRecipients(settings.email?.default_recipients)
  // MOAVI: 시험 메일 주소도 받는 사람 칸과 같은 모양 검사 — 'abc' 같은 주소로 보내지 않게
  const invalidTestEmail = testEmail.trim() ? invalidRecipients([testEmail.trim()]) : []

  // Per-category severity override. `typeKey` is the singular NotificationType
  // string the backend expects (alert/migration/backup/replication/maintenance).
  // Absent key = inherit the global min_severity.
  const setCategorySeverity = (typeKey, value) => {
    setCategoryMinSeverity(prev => {
      const next = { ...prev }

      if (value === INHERIT) {
        delete next[typeKey]
      } else {
        next[typeKey] = value
      }

      return next
    })
  }

  const severityItems = [
    ['info', mt('Info'), '#eff6ff', '#3b82f6', t('notifications.allNotifications')],
    ['success', mt('Success'), '#ecfdf5', '#10b981', t('notifications.successAndMore')],
    ['warning', mt('Warning'), '#fffbeb', '#f59e0b', t('notifications.warningsAndCritical')],
    ['critical', mt('Critical'), '#fef2f2', '#ef4444', t('notifications.criticalOnly')]
  ].map(([value, chip, bgcolor, color, text]) => (
    <MenuItem key={value} value={value}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
        <Chip size='small' label={chip} sx={{ height: 20, bgcolor, color }} />
        {text}
      </Box>
    </MenuItem>
  ))

  const renderCategorySeverity = typeKey => (
    <SmallSelect
      label={t('notifications.categorySeverity')} width={210}
      value={categoryMinSeverity[typeKey] ?? INHERIT} onChange={v => setCategorySeverity(typeKey, v)}
    >
      <MenuItem value={INHERIT}>{t('notifications.inheritDefault')}</MenuItem>
      {severityItems}
    </SmallSelect>
  )

  const renderCategoryRow = ({ typeKey, enabled, onToggle, icon, iconColor, label, help, withSeverity = true }) => (
    <Box key={typeKey} sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 2, px: 3, minHeight: 46 }}>
      <FormControlLabel
        sx={{ mr: 0 }}
        control={<Switch size='small' checked={enabled} onChange={onToggle} />}
        label={
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            <i className={icon} style={{ color: moaviText(iconColor) }} />
            {label}
            <NotificationCategoryHelp text={help} />
          </Box>
        }
      />
      {enabled && withSeverity && renderCategorySeverity(typeKey)}
    </Box>
  )

  const toggle = field => e => setSettings(s => ({ ...s, [field]: e.target.checked }))
  const setEmail = patch => setSettings(s => ({ ...s, email: { ...s.email, ...patch } }))
  const mailSx = {
    opacity: settings.email?.enabled ? 1 : 0.75,
    pointerEvents: settings.email?.enabled ? 'auto' : 'none'
  }
  const numberSx = { '&&': { m: 0 }, width: 84, '& input': { py: 0.5, px: 1, textAlign: 'right' } }

  return (
    <Box ref={root} sx={{
      display: 'flex', flexDirection: 'column', gap: '16px', '--settings-title-height': '62px',
      '--settings-row-height': '52px', '--settings-title-size': '16px',
      '& [role=tabpanel]': { gap: '16px' },
      '& h3': { fontWeight: 700 },
      '& input:focus': { outlineOffset: 2 },
      '& .MuiInputBase-root.Mui-focused': { bgcolor: 'action.hover' },
      '& > :last-child:not([role=tabpanel])': { bottom: 0, p: 2.5, bgcolor: 'background.paper', borderRadius: '12px', border: 1, borderColor: 'divider' }
    }} data-testid='notification-settings'>
      {message && (
        <Alert severity={message.type} onClose={() => setMessage(null)}>
          {message.text}
        </Alert>
      )}

      <SettingTabs
        value={tab} onChange={setTab}
        tabs={[
          { icon: 'ri-mail-send-line', label: mail('mail') },
          { icon: 'ri-notification-3-line', label: t('settingsHub.types') },
          { icon: 'ri-server-line', label: mail('hardware'), hidden: noBmc },
          { icon: 'ri-webhook-line', label: t('settingsHub.channels') }
        ]}
      />

      {/* 1. 메일 */}
      <SettingTabPanel active={tab === 0}>
        {settings.email?.enabled && !settings.email?.default_recipients?.length && (
          <Alert severity='warning'>{mail('warning')}</Alert>
        )}
        <SettingColumns>
          <SettingSection
            icon='ri-mail-send-line' title={t('notifications.smtpConfig')}
            action={
              <FormControlLabel
                sx={{ mr: 0 }}
                control={<Switch size='small' checked={settings.email?.enabled || false} onChange={e => setEmail({ enabled: e.target.checked })} />}
                label={settings.email?.enabled ? t('notifications.enabled') : t('notifications.disabled')}
              />
            }
          >
            <Box sx={mailSx}>
              <TextRow label={t('notifications.smtp.server')} placeholder='smtp.example.com'
                value={settings.email?.smtp_host || ''} onChange={v => setEmail({ smtp_host: v })} />
              {/* ?? and not ||: with || a committed 0 is laundered back to 587 on
                  the way in, and the field snaps to 587 under the cursor. */}
              <SettingRow label={t('notifications.smtp.port')} hint='587 / 465'>
                <NumericTextField
                  type='number' size='small' value={settings.email?.smtp_port ?? 587} onChange={port => setEmail({ smtp_port: port })}
                  fallback={587} inputProps={{ 'aria-label': t('notifications.smtp.port') }} sx={numberSx}
                />
              </SettingRow>
              <TextRow label={t('notifications.smtp.username')} placeholder='user@example.com'
                value={settings.email?.smtp_user || ''} onChange={v => setEmail({ smtp_user: v })} />
              <TextRow label={t('notifications.smtp.password')} placeholder='••••••••' secret autoComplete='new-password'
                value={settings.email?.smtp_password || ''} onChange={v => setEmail({ smtp_password: v })} />
              <Typography variant='subtitle2' sx={{ mx: 3, mt: 2, pt: 2, borderTop: 1, borderColor: 'divider' }}>{mail('security')}</Typography>
              <SwitchRow label={mail('upgrade')} checked={settings.email?.use_starttls ?? true}
                onChange={v => setEmail({ use_starttls: v, use_tls: false })} />
              <SwitchRow label={mail('direct')} checked={settings.email?.use_tls || false}
                onChange={v => setEmail({ use_tls: v, use_starttls: false })} />
              <SwitchRow label={t('notifications.smtp.skipCertErrors')} help={t('notifications.smtp.skipCertWarning')}
                checked={settings.email?.skip_verify || false} onChange={v => setEmail({ skip_verify: v })} />
              <Box sx={{ display: 'flex', justifyContent: 'flex-end', p: 3 }}>
                <Button
                  variant='outlined'
                  onClick={testConnection}
                  disabled={testingConnection || !settings.email?.smtp_host}
                  startIcon={testingConnection ? <CircularProgress size={16} /> : <i className='ri-link' />}
                >
                  {t('notifications.smtp.testConnection')}
                </Button>
              </Box>
            </Box>
          </SettingSection>

          <SettingStack>
            <SettingSection icon='ri-group-line' title={mail('sender')}>
              <Box sx={mailSx}>
                <TextRow label={t('notifications.smtp.senderEmail')} placeholder='noreply@example.go.kr'
                  value={settings.email?.smtp_from || ''} onChange={v => setEmail({ smtp_from: v })} />
                <TextRow label={t('notifications.smtp.senderName')} placeholder='MOAVI'
                  value={settings.email?.smtp_from_name || ''} onChange={v => setEmail({ smtp_from_name: v })} />
              </Box>
              <TextRow
                label={en ? t('notifications.emailAddresses') : t('notifications.defaultRecipients')}
                help={t('notifications.separateByComma')}
                placeholder='admin@example.com, ops@example.com'
                value={recipientsText}
                onChange={raw => {
                  setRecipientsText(raw)
                  setEmail({ default_recipients: parseRecipients(raw) })
                }}
                onFocus={() => setRecipientsFocused(true)}
                onBlur={() => setRecipientsFocused(false)}
                error={invalidEmails.length > 0}
                errorText={
                  invalidEmails.length > 0
                    ? t('notifications.invalidRecipients', { emails: invalidEmails.join(', ') })
                    : undefined
                }
              />
              {settings.email?.default_recipients?.length > 0 && (
                <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, px: 3, pb: 1 }}>
                  {settings.email.default_recipients.map((email, idx) => (
                    <Chip
                      key={idx}
                      label={email}
                      size='small'
                      color={recipientsFocused || isValidRecipient(email) ? 'default' : 'warning'}
                      onDelete={() => {
                        const newRecipients = [...settings.email.default_recipients]

                        newRecipients.splice(idx, 1)
                        setRecipientsText(formatRecipients(newRecipients))
                        setEmail({ default_recipients: newRecipients })
                      }}
                    />
                  ))}
                </Box>
              )}
              {/* ?? and not ||: see the SMTP port field — || would launder a
                  committed 0 back to 100 while the user is still typing. */}
              <SettingRow label={t('notifications.rateLimit')} hint={t('notifications.rateLimitHelper')}>
                <NumericTextField
                  type='number' size='small' value={settings.rate_limit_per_hour ?? 100}
                  onChange={limit => setSettings(s => ({ ...s, rate_limit_per_hour: limit }))}
                  fallback={100} inputProps={{ 'aria-label': t('notifications.rateLimit') }} sx={numberSx}
                />
                <Typography variant='caption' color='text.secondary'>{mail('unit')}</Typography>
              </SettingRow>
            </SettingSection>

            <SettingSection icon='ri-send-plane-line' title={mail('test')}>
              <Box sx={{ ...mailSx, display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 1.5, px: 3, py: 1 }}>
                <TextField
                  size='small'
                  placeholder='test@example.com'
                  value={testEmail}
                  onChange={e => setTestEmail(e.target.value)}
                  error={invalidTestEmail.length > 0}
                  helperText={invalidTestEmail.length > 0 ? t('notifications.invalidRecipients', { emails: invalidTestEmail.join(', ') }) : undefined}
                  slotProps={{ htmlInput: { 'aria-label': t('notifications.smtp.testEmail') } }}
                  sx={{ '&&': { m: 0 }, flex: 1, minWidth: 180, '& input': { py: 1.25, px: 2 } }}
                />
                <Button
                  variant='outlined'
                  onClick={sendTestEmail}
                  disabled={testing || !testEmail.trim() || invalidTestEmail.length > 0 || !settings.email?.smtp_host}
                  startIcon={testing ? <CircularProgress size={16} /> : <i className='ri-send-plane-line' />}
                >
                  {t('notifications.smtp.sendTest')}
                </Button>
              </Box>{/* MOAVI: 메일 발송 시험 */}
            </SettingSection>
          </SettingStack>
        </SettingColumns>
      </SettingTabPanel>

      {/* 2. 받을 알림 */}
      <SettingTabPanel active={tab === 1}>
        <SettingSection icon='ri-filter-3-line' title={mail('default')}>
          <SettingRow
            label={mail('severity')}
            hint={t('notifications.categorySeverityHelper')}
          >
            <SmallSelect
              label={mail('severity')} width={210}
              value={settings.min_severity || 'warning'} onChange={v => setSettings(s => ({ ...s, min_severity: v }))}
            >
              {severityItems}
            </SmallSelect>
          </SettingRow>
        </SettingSection>

        <SettingSection icon='ri-notification-3-line' title={mail('kinds')}>
          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'repeat(2, minmax(0, 1fr))' }, columnGap: 2.5 }}>
            {renderCategoryRow({
              typeKey: 'alert',
              enabled: settings.enable_alerts ?? true,
              onToggle: toggle('enable_alerts'),
              icon: 'ri-alarm-warning-line',
              iconColor: '#ef4444',
              label: t('notifications.alerts'),
              help: t('notifications.help.alert')
            })}
            {renderCategoryRow({
              typeKey: 'migration',
              enabled: settings.enable_migrations ?? true,
              onToggle: toggle('enable_migrations'),
              icon: 'ri-swap-line',
              iconColor: '#3b82f6',
              label: t('notifications.migrations'),
              help: t('notifications.help.migration')
            })}
            {renderCategoryRow({
              typeKey: 'backup',
              enabled: settings.enable_backups ?? true,
              onToggle: toggle('enable_backups'),
              icon: 'ri-hard-drive-2-line',
              iconColor: '#10b981',
              label: t('notifications.backups'),
              help: t('notifications.help.backup')
            })}
            {renderCategoryRow({
              typeKey: 'replication',
              enabled: settings.enable_replication ?? true,
              onToggle: toggle('enable_replication'),
              icon: 'ri-refresh-line',
              iconColor: '#1668E3',
              label: t('notifications.replication'),
              help: t('notifications.help.replication')
            })}
            {renderCategoryRow({
              typeKey: 'maintenance',
              enabled: settings.enable_maintenance ?? true,
              onToggle: toggle('enable_maintenance'),
              icon: 'ri-tools-line',
              iconColor: '#8b5cf6',
              label: t('notifications.maintenance'),
              help: t('notifications.help.maintenance')
            })}
            {renderCategoryRow({
              typeKey: 'updates',
              enabled: settings.enable_updates ?? false,
              onToggle: toggle('enable_updates'),
              icon: 'ri-download-cloud-2-line',
              iconColor: '#0ea5e9',
              label: t('notifications.updates'),
              help: t('notifications.help.updates'),
              withSeverity: false
            })}
            {renderCategoryRow({
              typeKey: 'microseg',
              enabled: settings.enable_microseg ?? false,
              onToggle: toggle('enable_microseg'),
              icon: 'ri-shield-keyhole-line',
              iconColor: '#8b5cf6',
              label: t('notifications.microseg'),
              help: t('notifications.help.microseg'),
              withSeverity: false
            })}
            {renderCategoryRow({
              typeKey: 'report',
              enabled: settings.enable_reports ?? true,
              onToggle: toggle('enable_reports'),
              icon: 'ri-file-chart-line',
              iconColor: '#06b6d4',
              label: t('notifications.reports'),
              help: t('notifications.help.report'),
              withSeverity: false
            })}
          </Box>
          {hasFeature(Features.SLA_MONITORING) && (
            <NotificationSlaRow
              settings={settings}
              onChange={patch => setSettings(s => ({ ...s, ...patch }))}
              severity={renderCategorySeverity('sla')}
            />
          )}
        </SettingSection>
      </SettingTabPanel>

      {/* 3. MOAVI: 하드웨어(BMC) 알림 메일 — 메일 탭의 SMTP·기본 수신자를 사용, 바꾸면 바로 저장 */}
      <SettingTabPanel active={tab === 2}>
        <MoaviBmcMailSettings onHidden={() => { setNoBmc(true); setTab(v => (v === 2 ? 0 : v)) }} />
      </SettingTabPanel>

      {/* 4. 채널(Slack, Teams, ntfy, Discord, webhook)과 기록 — 채널·보존 기간은 각자 저장 */}
      <SettingTabPanel active={tab === 3}>
        <NotificationChannelsCard />
        <SettingColumns>
          {/* Address the channel messages link back to; empty = no link. */}
          <SettingSection icon='ri-global-line' title={mail('link')}>
            <TextRow label={t('notifications.publicUrl')} help={t('notifications.publicUrlHelper')} placeholder='https://moavi.example.com'
              value={settings.public_url || ''} onChange={v => setSettings(s => ({ ...s, public_url: v }))} />
          </SettingSection>
          <NotificationRetentionCard />
        </SettingColumns>
      </SettingTabPanel>

      {tab !== 2 && (
        <SettingActionBar note={mail('save')}>
          <Button variant='outlined' color='secondary' onClick={loadSettings} disabled={saving} startIcon={<i className='ri-refresh-line' />}>
            {t('common.reset')}
          </Button>
          <Button
            variant='contained'
            onClick={saveSettings}
            disabled={saving}
            startIcon={saving ? <CircularProgress size={16} /> : <i className='ri-save-line' />}
          >
            {saving ? t('common.saving') : t('common.save')}
          </Button>
        </SettingActionBar>
      )}
    </Box>
  )
}
