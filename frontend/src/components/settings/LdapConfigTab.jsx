'use client'

import { useEffect, useState } from 'react'

import { useNationalMode } from '@/components/moavi/useNationalMode'

import { useLocale, useTranslations } from 'next-intl'

import MappingOrderButtons from './MappingOrderButtons'
import { LdapTestChecks, LdapUserLookupDiagnostic } from './LdapDiagnostics'
import { moveMappingRow } from '@/lib/settings/mappingOrder'

import {
  SelectRow,
  SettingActionBar,
  SettingColumns,
  SettingSection,
  SettingToggleBar,
  SwitchRow,
  TextRow,
} from '@/components/moavi/SettingLayout' // MOAVI: 두 칸 배치

import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControl,
  IconButton,
  InputLabel,
  MenuItem,
  Select,
  TextField,
  Typography,
} from '@mui/material'

/**
 * LdapConfigTab - Configuration LDAP/Active Directory
 * 
 * L'authentification LDAP est gérée par l'orchestrator Go pour des raisons de sécurité :
 * - Les credentials LDAP ne transitent jamais par le navigateur
 * - Le binding et la recherche sont effectués côté serveur
 * - Le mot de passe bind est chiffré en base de données
 */
export default function LdapConfigTab() {
  const national = useNationalMode() // MOAVI: 국가용 모드
  const t = useTranslations()
  const en = useLocale() === 'en'
  const [config, setConfig] = useState({
    enabled: false,
    url: '',
    bind_dn: '',
    bind_password: '',
    base_dn: '',
    user_filter: '(uid={{username}})',
    email_attribute: 'mail',
    name_attribute: 'cn',
    tls_insecure: false,
    ca_cert: '',
    group_attribute: 'memberOf',
    default_role: 'role_viewer',
  })

  const [groupMappings, setGroupMappings] = useState([])
  const [availableRoles, setAvailableRoles] = useState([])

  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [testResult, setTestResult] = useState(null)
  const [dialog, setDialog] = useState('') // '' | 'lookup' | 'ad'
  const [hasBindPassword, setHasBindPassword] = useState(false)

  useEffect(() => {
    loadConfig()
  }, [])

  const loadConfig = async () => {
    try {
      setLoading(true)
      setError('')
      const res = await fetch('/api/v1/auth/ldap')

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}))
        setError(errData.error || t('ldap.loadError'))
        return
      }

      const data = await res.json()

      if (data.data) {
        // The route answers the ordered entry list, but a flat { group: role }
        // object is still accepted so a stale cached payload cannot wipe the
        // mapping on the next save.
        let mappings = []
        try {
          const parsed = typeof data.data.group_role_mapping === 'string'
            ? JSON.parse(data.data.group_role_mapping || '[]')
            : (data.data.group_role_mapping || [])
          mappings = Array.isArray(parsed)
            ? parsed.map(m => ({ group: m.group || '', role: m.role || '' }))
            : Object.entries(parsed).map(([group, role]) => ({ group, role }))
        } catch {}
        setGroupMappings(mappings)

        setConfig(prev => ({
          ...prev,
          ...data.data,
          bind_password: '' // Ne jamais pré-remplir le mot de passe
        }))
        setHasBindPassword(data.data.hasBindPassword || false)
      }

      // Fetch available RBAC roles
      try {
        const rolesRes = await fetch('/api/v1/rbac/roles')
        if (rolesRes.ok) {
          const rolesData = await rolesRes.json()
          setAvailableRoles(rolesData.data || [])
        }
      } catch {}
    } catch (e) {
      console.error('Error loading LDAP config:', e)
      setError(t('ldap.loadError'))
    } finally {
      setLoading(false)
    }
  }

  const handleSave = async () => {
    setSaving(true)
    setError('')
    setSuccess('')
    setTestResult(null)

    try {
      // Build the ordered group_role_mapping list. Trim group names so a
      // copy-paste from AD with a stray leading space doesn't silently
      // break the mapping at login time. The order is meaningful: the login
      // path reads the rows from the top down (issue #992).
      const mappingEntries = []
      for (const m of groupMappings) {
        const key = (m.group || '').trim()
        if (key && m.role) mappingEntries.push({ group: key, role: m.role })
      }

      const res = await fetch('/api/v1/auth/ldap', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...config,
          group_role_mapping: JSON.stringify(mappingEntries),
        }),
      })

      const data = await res.json()

      if (!res.ok) {
        setError(data.error || t('ldap.saveError'))
        return
      }

      setSuccess(t('ldap.saveSuccess'))
      
      // Mettre à jour l'indicateur de mot de passe
      if (config.bind_password) {
        setHasBindPassword(true)
        setConfig(prev => ({ ...prev, bind_password: '' }))
      }
    } catch (e) {
      setError(t('ldap.connectionError'))
    } finally {
      setSaving(false)
    }
  }

  const handleTest = async () => {
    setTesting(true)
    setError('')
    setSuccess('')
    setTestResult(null)

    try {
      const res = await fetch('/api/v1/auth/ldap/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(config),
      })

      const data = await res.json()

      // With `checks` (orchestrator >= roadmap#38) the list says what was and
      // was not verified; the summary line then stays short and localized.
      const checks = Array.isArray(data.checks) ? data.checks : []
      if (res.ok && data.success) {
        setTestResult({ success: true, message: checks.length ? t('ldap.checks.successSummary') : (data.message || t('ldap.testSuccess')), checks })
      } else {
        setTestResult({ success: false, message: data.error || data.message || t('ldap.testFailed'), checks })
      }
    } catch (e) {
      setTestResult({ success: false, message: t('ldap.connectionError') })
    } finally {
      setTesting(false)
    }
  }

  if (loading) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', py: 4 }}>
        <CircularProgress />
      </Box>
    )
  }

  const off = !config.enabled
  const set = field => value => setConfig({ ...config, [field]: value })

  const roleLabel = roleId => {
    const role = availableRoles.find(r => r.id === roleId)
    if (!role) return roleId
    return role.is_system ? t(`rbac.roles.${role.id}`) : role.name
  }

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2.5 }} data-testid='ldap-settings'>
      {/* Messages */}
      {error && <Alert severity='error' onClose={() => setError('')}>{error}</Alert>}
      {success && <Alert severity='success' onClose={() => setSuccess('')}>{success}</Alert>}
      {testResult && (
        <Alert
          severity={testResult.success ? 'success' : 'error'}
          onClose={() => setTestResult(null)}
          icon={testResult.success ? <i className='ri-check-line' /> : <i className='ri-error-warning-line' />}
          data-testid='ldap-test-result'
        >
          {testResult.message}
          <LdapTestChecks checks={testResult.checks} />
        </Alert>
      )}

      <SettingToggleBar
        label={t('ldap.enableLdap')} desc={t('ldap.enableLdapDesc')} help={t('ldap.description')}
        checked={config.enabled} onChange={set('enabled')}
      >
        <Button size='small' variant='outlined' disabled={off} onClick={() => setDialog('lookup')} startIcon={<i className='ri-user-search-line' />}>
          {t('ldap.diag.title')}
        </Button>
        <Button size='small' variant='outlined' onClick={() => setDialog('ad')} startIcon={<i className='ri-windows-line' />}>
          {en ? 'AD example' : 'AD 설정 예시'}
        </Button>
      </SettingToggleBar>

      <SettingColumns>
        <SettingSection icon='ri-server-line' title={t('ldap.serverSection')}>
          <TextRow label={t('ldap.serverUrl')} help={t('ldap.serverUrlHelper')} placeholder={t('ldap.serverUrlPlaceholder')}
            value={config.url} onChange={set('url')} disabled={off} />
          <TextRow label='Bind DN' help={t('ldap.bindDnHelper')} placeholder={t('ldap.bindDnPlaceholder')}
            value={config.bind_dn} onChange={set('bind_dn')} disabled={off} />
          <TextRow label={t('ldap.bindPassword')} help={hasBindPassword ? t('ldap.bindPasswordKeep') : undefined} secret
            placeholder={hasBindPassword ? (en ? 'Saved. Leave blank to keep it' : '저장됨, 비우면 그대로') : t('ldap.bindPasswordPlaceholder')}
            value={config.bind_password} onChange={set('bind_password')} disabled={off} autoComplete='new-password' />
          <TextRow label={t('ldap.baseDn')} help={t('ldap.baseDnHelper')} placeholder={t('ldap.baseDnPlaceholder')}
            value={config.base_dn} onChange={set('base_dn')} disabled={off} />
          {!national && <SwitchRow label={t('ldap.tlsInsecure')} checked={config.tls_insecure} onChange={set('tls_insecure')} disabled={off} />}
          {/* CA privée (#981) : sans elle, un LDAPS signé en interne n'était
              joignable qu'en désactivant la vérification du certificat. Le champ
              disparaît quand cette vérification est coupée, puisque la CA ne
              servirait alors à rien. La valeur saisie reste en mémoire et est
              réaffichée dès que l'interrupteur repasse à off. */}
          {(national || !config.tls_insecure) && (
            <TextRow label={t('ldap.caCert')} help={t('ldap.caCertHelper')} placeholder={t('ldap.caCertPlaceholder')} multiline mono
              value={config.ca_cert || ''} onChange={set('ca_cert')} disabled={off} />
          )}
        </SettingSection>

        <SettingSection icon='ri-user-search-line' title={en ? 'User search and roles' : '사용자 검색과 역할'}>
          <TextRow label={t('ldap.userFilter')} help={t('ldap.userFilterHelper')} placeholder={t('ldap.userFilterPlaceholder')} mono
            value={config.user_filter} onChange={set('user_filter')} disabled={off} />
          <TextRow label={t('ldap.emailAttribute')} help={t('ldap.emailAttributeHelper')} placeholder='mail'
            value={config.email_attribute} onChange={set('email_attribute')} disabled={off} />
          <TextRow label={t('ldap.nameAttribute')} help={t('ldap.nameAttributeHelper')} placeholder={`cn ${t('common.or')} displayName`}
            value={config.name_attribute} onChange={set('name_attribute')} disabled={off} />
          <TextRow label={t('ldap.groupAttribute')} help={t('ldap.groupAttributeHelper')} placeholder='memberOf'
            value={config.group_attribute} onChange={set('group_attribute')} disabled={off} />
          <SelectRow label={t('ldap.defaultRole')} help={t('ldap.defaultRoleHelper')}
            value={config.default_role} onChange={set('default_role')} disabled={off}>
            {availableRoles.map(role => <MenuItem key={role.id} value={role.id}>{roleLabel(role.id)}</MenuItem>)}
          </SelectRow>
          <SwitchRow label={en ? 'Only members of an allowed group can sign in' : '허용 그룹 소속만 로그인'} help={t('ldap.accessRestrictionDesc')}
            checked={config.require_group || false} onChange={set('require_group')} disabled={off} />
          {config.require_group && (
            <Box sx={{ px: 3, pb: 1 }}>
              {(config.allowed_groups || []).map((group, index) => (
                <Box key={index} sx={{ display: 'flex', gap: 1.5, mb: 1, alignItems: 'center' }}>
                  <TextField
                    size='small'
                    fullWidth
                    label={t('ldap.allowedGroup')}
                    value={group}
                    onChange={e => {
                      const updated = [...(config.allowed_groups || [])]
                      updated[index] = e.target.value
                      setConfig({ ...config, allowed_groups: updated })
                    }}
                    disabled={!config.enabled}
                    placeholder='CN=MOAVI-Users,OU=Groups,DC=...'
                  />
                  <IconButton
                    size='small'
                    color='error'
                    disabled={!config.enabled}
                    onClick={() => {
                      const updated = (config.allowed_groups || []).filter((_, i) => i !== index)
                      setConfig({ ...config, allowed_groups: updated })
                    }}
                  >
                    <i className='ri-delete-bin-line' />
                  </IconButton>
                </Box>
              ))}
              <Button
                size='small'
                startIcon={<i className='ri-add-line' />}
                disabled={off}
                onClick={() => setConfig({ ...config, allowed_groups: [...(config.allowed_groups || []), ''] })}
              >
                {t('ldap.addAllowedGroup')}
              </Button>
            </Box>
          )}
        </SettingSection>
      </SettingColumns>

      <SettingSection
        icon='ri-team-line' title={t('ldap.groupMapping')}
        desc={<span title={t('ldap.groupMappingDesc')}>{t('ldap.groupMappingOrderDesc')}</span>}
        action={
          <Button
            size='small'
            startIcon={<i className='ri-add-line' />}
            disabled={off}
            onClick={() => setGroupMappings([...groupMappings, { group: '', role: 'role_viewer' }])}
          >
            {t('ldap.addMapping')}
          </Button>
        }
      >
        <Box sx={{ px: 3, py: 1 }}>
          {groupMappings.length === 0 && (
            <Typography variant='body2' color='text.secondary'>
              {en ? 'No mapping: everyone gets the default role.' : '매핑 없음: 모두 기본 역할을 받습니다.'}
            </Typography>
          )}
          {groupMappings.map((mapping, index) => (
            <Box key={index} sx={{ display: 'flex', gap: 1.5, mb: 1.5, alignItems: 'center' }}>
              <MappingOrderButtons
                index={index}
                count={groupMappings.length}
                disabled={!config.enabled}
                onMove={(i, delta) => setGroupMappings(rows => moveMappingRow(rows, i, delta))}
                upLabel={t('common.moveUp')}
                downLabel={t('common.moveDown')}
              />
              <TextField
                size='small'
                label={t('ldap.groupName')}
                value={mapping.group}
                onChange={e => {
                  const updated = [...groupMappings]
                  updated[index] = { ...updated[index], group: e.target.value }
                  setGroupMappings(updated)
                }}
                disabled={!config.enabled}
                placeholder='CN=Admins,OU=Groups,DC=...'
                sx={{ flex: 2 }}
              />
              <FormControl size='small' sx={{ flex: 1 }} disabled={!config.enabled}>
                <InputLabel>{t('ldap.role')}</InputLabel>
                <Select
                  value={mapping.role}
                  onChange={e => {
                    const updated = [...groupMappings]
                    updated[index] = { ...updated[index], role: e.target.value }
                    setGroupMappings(updated)
                  }}
                  label={t('ldap.role')}
                >
                  {availableRoles.map(role => (
                    <MenuItem key={role.id} value={role.id}>{role.is_system ? t(`rbac.roles.${role.id}`) : role.name}</MenuItem>
                  ))}
                </Select>
              </FormControl>
              <IconButton
                size='small'
                color='error'
                disabled={!config.enabled}
                onClick={() => setGroupMappings(groupMappings.filter((_, i) => i !== index))}
              >
                <i className='ri-delete-bin-line' />
              </IconButton>
            </Box>
          ))}
        </Box>
      </SettingSection>

      <SettingActionBar note={<><i className='ri-shield-check-line' /> {t('ldap.securityInfo')}</>}>
        <Button variant='outlined' color='secondary' onClick={loadConfig} disabled={saving || testing} startIcon={<i className='ri-refresh-line' />}>
          {t('ldap.reset')}
        </Button>
        <Button
          variant='outlined'
          onClick={handleTest}
          disabled={testing || off || !config.url}
          startIcon={testing ? <CircularProgress size={16} /> : <i className='ri-link' />}
        >
          {testing ? t('ldap.testing') : t('ldap.testConnection')}
        </Button>
        <Button
          variant='contained'
          onClick={handleSave}
          disabled={saving}
          startIcon={saving ? <CircularProgress size={16} /> : <i className='ri-save-line' />}
        >
          {saving ? t('ldap.saving') : t('ldap.save')}
        </Button>
      </SettingActionBar>

      {/* Diagnostic de recherche d'utilisateur (roadmap#38), en lecture seule.
          MOAVI: 창을 닫아도 결과가 남게 keepMounted */}
      <Dialog open={dialog === 'lookup'} onClose={() => setDialog('')} maxWidth='md' fullWidth keepMounted>
        <DialogContent sx={{ '& .MuiCard-root': { border: 0, boxShadow: 'none' }, '& .MuiCardContent-root': { p: 0 } }}>
          <LdapUserLookupDiagnostic config={config} groupMappings={groupMappings} disabled={off} roleLabel={roleLabel} />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDialog('')}>{t('common.close')}</Button>
        </DialogActions>
      </Dialog>

      {/* Aide Active Directory */}
      <Dialog open={dialog === 'ad'} onClose={() => setDialog('')} maxWidth='md' fullWidth>
        <DialogTitle>{t('ldap.adConfigSection')}</DialogTitle>
        <DialogContent>
          <Typography variant='body2' sx={{ mb: 1 }}>
            {t('ldap.adConfigDesc')}
          </Typography>

          <Box component='ul' sx={{ pl: 2, '& li': { mb: 0.5 } }}>
            <li>
              <Typography variant='body2'>
                <strong>{t('ldap.serverUrl')}:</strong> <code>ldaps://dc.example.com:636</code>
              </Typography>
            </li>
            <li>
              <Typography variant='body2'>
                <strong>{t('ldap.bindDn')}:</strong> <code>CN=Service MOAVI,OU=Services,DC=example,DC=com</code>
              </Typography>
            </li>
            <li>
              <Typography variant='body2'>
                <strong>{t('ldap.baseDn')}:</strong> <code>OU=Users,DC=example,DC=com</code>
              </Typography>
            </li>
            <li>
              <Typography variant='body2'>
                <strong>{t('ldap.userFilter')}:</strong> <code>(sAMAccountName={'{{username}}'})</code> {t('common.or')} <code>(userPrincipalName={'{{username}}'}@example.com)</code>
              </Typography>
            </li>
            <li>
              <Typography variant='body2'>
                <strong>{t('ldap.emailAttribute')}:</strong> <code>mail</code> {t('common.or')} <code>userPrincipalName</code>
              </Typography>
            </li>
            <li>
              <Typography variant='body2'>
                <strong>{t('ldap.nameAttribute')}:</strong> <code>displayName</code>
              </Typography>
            </li>
            <li>
              <Typography variant='body2'>
                <strong>{t('ldap.groupAttribute')}:</strong> <code>memberOf</code>
              </Typography>
            </li>
            <li>
              <Typography variant='body2'>
                {t('ldap.adUsernameHelp')}
              </Typography>
            </li>
            <li>
              <Typography variant='body2'>
                {t('ldap.adNestedHelp')} <code>(memberOf:1.2.840.113556.1.4.1941:=CN=MOAVI-Users,OU=Groups,DC=example,DC=com)</code>
              </Typography>
            </li>
          </Box>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDialog('')}>{t('common.close')}</Button>
        </DialogActions>
      </Dialog>
    </Box>
  )
}
