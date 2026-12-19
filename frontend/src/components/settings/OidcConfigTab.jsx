'use client'

import { useEffect, useState } from 'react'

import { useLocale, useTranslations } from 'next-intl'

import MappingOrderButtons from './MappingOrderButtons'
import { moveMappingRow } from '@/lib/settings/mappingOrder'
import { ALL_PUBLISHED_TENANTS } from '@/lib/auth/groupMapping'
import { isRoleAvailableInTenant } from '@/lib/rbac/rolePublication'
import { toPublishable } from '@/components/rbac/catalogueClient'

import { copyToClipboard } from '@/lib/clipboard'
import {
  SelectRow,
  SettingActionBar,
  SettingColumns,
  SettingRow,
  SettingSection,
  SettingStack,
  SettingTabPanel,
  SettingTabs,
  SettingToggleBar,
  SwitchRow,
  TextRow,
} from '@/components/moavi/SettingLayout' // MOAVI: 탭 세 개 · 두 칸 배치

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
  Tooltip,
  Typography,
} from '@mui/material'

// Mapping rows are a grid, not three content-sized boxes: without a fixed width
// each Select sizes itself on its own value ("Tenant Operator" vs "Viewer") and
// the columns stop lining up from one row to the next.
const SCOPE_FIELD_WIDTH = 170

// System roles that never go to a customer tenant (lib/rbac PROTECTED_ROLE_IDS
// + PROVIDER_ONLY_ROLE_IDS; the server refuses them in a tenant mapping).
const PROVIDER_ONLY_ROLES = new Set(['role_super_admin', 'role_provider_admin', 'role_operator', 'role_vm_admin', 'role_viewer', 'role_vm_user'])

/** Whether a role can be the target of a mapping row in `tenantId` (ui#1336). */
export function roleStandsInMappingTenant(role, tenantId) {
  if (tenantId === ALL_PUBLISHED_TENANTS) return role.audience === 'service_desk' || role.audience === 'tenant'
  if (tenantId !== 'default' && PROVIDER_ONLY_ROLES.has(role.id)) return false
  return isRoleAvailableInTenant(toPublishable(role), tenantId)
}

/** A URL to register at the provider, with a copy button. */
function UrlRow({ label, help, url, en }) {
  const [copied, setCopied] = useState(false)
  const text = copied ? (en ? 'Copied' : '복사됨') : (en ? 'Copy' : '복사')

  return (
    <SettingRow label={label} help={help} labelWidth={150}>
      <Typography variant='body2' sx={{ flex: 1, minWidth: 0, fontFamily: 'monospace', fontSize: '0.8125rem', wordBreak: 'break-all' }}>{url}</Typography>
      <Tooltip title={text}>
        <IconButton
          size='small'
          aria-label={`${text}: ${label}`}
          onClick={async () => {
            if (!(await copyToClipboard(url))) return
            setCopied(true)
            setTimeout(() => setCopied(false), 2000)
          }}
        >
          <i className={copied ? 'ri-check-line' : 'ri-file-copy-line'} style={{ fontSize: 18 }} />
        </IconButton>
      </Tooltip>
    </SettingRow>
  )
}

/**
 * OIDC connection form. `provider` mode edits the provider IdP (the historical
 * single configuration); `tenant` mode edits one tenant's own IdP (issue #1289):
 * mapping locked to that tenant, tenant roles only, allowed domains instead of
 * the e-mail linking switches, which a tenant IdP never uses.
 *
 * @param {{
 *   mode?: 'provider' | 'tenant',
 *   apiBase?: string,
 *   testUrl?: string,
 *   showProxy?: boolean,
 *   title?: string | null,
 *   onBack?: (() => void) | null,
 *   onDeleted?: (() => void) | null,
 *   canDelegate?: boolean,
 *   domainsLocked?: boolean,
 * }} props
 */
export default function OidcConnectionForm({
  mode = 'provider',
  apiBase = '/api/v1/auth/oidc',
  testUrl = '/api/v1/auth/oidc/test',
  showProxy = true,
  title = null,
  onBack = null,
  onDeleted = null,
  canDelegate = false,
  domainsLocked = false,
}) {
  const t = useTranslations()
  const en = useLocale() === 'en'
  const isTenant = mode === 'tenant'
  const defaultRoleId = isTenant ? 'role_tenant_viewer' : 'role_viewer'

  const [config, setConfig] = useState({
    enabled: false,
    provider_name: 'SSO',
    issuer_url: '',
    client_id: '',
    client_secret: '',
    scopes: 'openid profile email',
    authorization_url: '',
    token_url: '',
    userinfo_url: '',
    claim_email: 'email',
    claim_name: 'name',
    claim_groups: 'groups',
    auto_provision: true,
    default_role: defaultRoleId,
    show_local_login: true,
    force_sso_redirect: false,
    require_verified_email: true,
    idp_verifies_email: false,
    require_group: false,
    group_role_mapping: '[]',
    group_mapping_strategy: 'first_match',
    proxy_url: '',
    proxy_username: '',
    proxy_password: '',
    proxy_bypass: '',
  })

  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [testResult, setTestResult] = useState(null)
  const [hasClientSecret, setHasClientSecret] = useState(false)
  const [tab, setTab] = useState(0)
  const [showPresets, setShowPresets] = useState(false)
  const [hasProxyPassword, setHasProxyPassword] = useState(false)
  // HTTPS_PROXY of the server, used when the proxy field is left empty.
  const [envProxy, setEnvProxy] = useState(null)
  const [groupMappings, setGroupMappings] = useState([])
  const [availableRoles, setAvailableRoles] = useState([])
  // Tenant / vDC pickers are served by the OIDC config route itself: it gates on
  // ADMIN_SETTINGS like this tab, while /api/v1/tenants needs ADMIN_TENANTS.
  const [tenants, setTenants] = useState([])
  const [vdcs, setVdcs] = useState([])
  // Served by the route: it is the origin the server itself uses towards the
  // IdP, which is what the admin has to register.
  const [appOrigin, setAppOrigin] = useState('')
  // Tenant mode: the URLs served by the route (callback of oidc-<tenant>, /login/<slug>).
  const [tenantUrls, setTenantUrls] = useState({ callback: '', login: '' })
  const [allowedDomains, setAllowedDomains] = useState('')
  const [configured, setConfigured] = useState(true)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleting, setDeleting] = useState(false)

  useEffect(() => {
    loadConfig()
  }, [])

  const loadConfig = async () => {
    try {
      setLoading(true)
      setError('')
      const res = await fetch(apiBase)

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}))
        setError(errData.error || t('oidc.loadError'))
        return
      }

      const data = await res.json()

      if (data.data) {
        // Normalize legacy role values (e.g. "viewer" -> "role_viewer")
        const normalizeRole = r => (r && !r.startsWith('role_') ? `role_${r}` : r)

        setConfig(prev => ({
          ...prev,
          ...data.data,
          client_secret: '',
          proxy_password: '',
          default_role: normalizeRole(data.data.default_role) || defaultRoleId,
        }))
        setTenantUrls({ callback: data.data.callback_url || '', login: data.data.login_url || '' })
        setAllowedDomains((data.data.allowed_domains || []).join(', '))
        setConfigured(data.data.configured !== false)
        setHasClientSecret(data.data.hasClientSecret || false)
        setHasProxyPassword(data.data.hasProxyPassword || false)
        setEnvProxy(data.data.env_proxy || null)

        setTenants(data.data.tenants || [])
        setVdcs(data.data.vdcs || [])
        setAppOrigin(data.data.app_origin || '')

        // Parse the group mapping. The route always answers the entry-list
        // shape, but a flat { group: role } object is still accepted so a stale
        // cached payload cannot wipe the mapping on the next save.
        try {
          const mapping = JSON.parse(data.data.group_role_mapping || '[]')
          const entries = Array.isArray(mapping)
            ? mapping.map(m => ({
                group: m.group || '',
                tenant: m.tenant || m.tenantId || 'default',
                vdc: m.vdc || m.vdcId || '',
                role: normalizeRole(m.role),
              }))
            : Object.entries(mapping).map(([group, role]) => ({
                group,
                tenant: 'default',
                vdc: '',
                role: normalizeRole(role),
              }))
          setGroupMappings(entries)
        } catch {
          setGroupMappings([])
        }
      }
      // A tenant connection serves its own role list: tenant roles only.
      if (Array.isArray(data.data?.roles)) {
        setAvailableRoles(data.data.roles)
        return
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
      console.error('Error loading OIDC config:', e)
      setError(t('oidc.loadError'))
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
      // Build the group mapping entry list. Trim group names so a stray
      // leading/trailing space pasted from the IdP doesn't silently break
      // the mapping at login time. A half-filled row is dropped rather than
      // saved as a grant nobody asked for.
      const mapping = []
      groupMappings.forEach(({ group, tenant, vdc, role }) => {
        const key = (group || '').trim()
        if (!key || !role) return
        mapping.push({ group: key, tenant: tenant || 'default', vdc: vdc || '', role })
      })

      // With no mapping row, requiring a mapped group would refuse everyone.
      if (config.require_group && mapping.length === 0) {
        setError(t('oidc.requireGroupNeedsMapping'))
        return
      }

      const res = await fetch(apiBase, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...config,
          group_role_mapping: JSON.stringify(mapping),
          group_mapping_strategy: config.group_mapping_strategy || 'first_match',
          ...(isTenant ? { allowed_domains: allowedDomains } : {}),
        }),
      })

      const data = await res.json()

      if (!res.ok) {
        setError(data.error || t('oidc.saveError'))
        return
      }

      setSuccess(t('oidc.saveSuccess'))
      setConfigured(true)

      if (config.client_secret) {
        setHasClientSecret(true)
        setConfig(prev => ({ ...prev, client_secret: '' }))
      }

      // The route drops the proxy password with its username or URL.
      if (!config.proxy_url?.trim() || !config.proxy_username?.trim()) {
        setHasProxyPassword(false)
      } else if (config.proxy_password) {
        setHasProxyPassword(true)
      }
      setConfig(prev => ({ ...prev, proxy_password: '' }))
    } catch (e) {
      setError(t('oidc.saveError'))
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
      const res = await fetch(testUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // The proxy as typed, so it can be tried before it is saved.
        body: JSON.stringify({
          issuer_url: config.issuer_url,
          proxy_url: config.proxy_url,
          proxy_username: config.proxy_username,
          proxy_password: config.proxy_password,
          proxy_bypass: config.proxy_bypass,
        }),
      })

      const data = await res.json()
      const route = testRouteMessage(data)

      if (res.ok && data.success) {
        setTestResult({
          success: true,
          message: data.message || t('oidc.testSuccess'),
          endpoints: data.endpoints,
          route,
        })
      } else {
        setTestResult({
          success: false,
          message: testErrorMessage(data) || data.error || data.message || t('oidc.testFailed'),
          endpoints: data.endpoints || null,
          route,
        })
      }
    } catch (e) {
      setTestResult({ success: false, message: t('oidc.saveError') })
    } finally {
      setTesting(false)
    }
  }

  const testRouteMessage = data => {
    if (data.via === 'proxy') return t('oidc.testViaProxy', { proxy: data.proxy })
    if (data.via === 'direct') return t('oidc.testViaDirect')

    return null
  }

  // The route sends a code and the values; the sentence is built here.
  const testErrorMessage = data => {
    const code = data.error_code === 'dns' && data.via === 'direct' ? 'dnsDirect' : data.error_code

    if (!code || code === 'other') return null

    return t(`oidc.testError.${code}`, { host: data.error_host || '', status: data.error_status ?? '' })
  }

  const addGroupMapping = () => {
    const tenant = isTenant ? tenants[0]?.id || '' : 'default'
    setGroupMappings([...groupMappings, { group: '', tenant, vdc: '', role: defaultRoleId }])
  }

  const removeGroupMapping = (index) => {
    setGroupMappings(groupMappings.filter((_, i) => i !== index))
  }

  // The rows are read from the top down at login time, so their order is part
  // of the configuration and has to be editable (issue #992).
  const moveGroupMapping = (index, delta) => {
    setGroupMappings(rows => moveMappingRow(rows, index, delta))
  }

  const updateGroupMapping = (index, field, value) => {
    setGroupMappings(
      groupMappings.map((m, i) => {
        if (i !== index) return m
        // A vDC belongs to one tenant, so moving the row to another tenant
        // invalidates the current selection instead of silently keeping a vDC
        // the backend would then reject.
        if (field === 'tenant') return { ...m, tenant: value, vdc: '' }
        return { ...m, [field]: value }
      })
    )
  }

  // Nothing to choose on a single-tenant install with no vDC: keep the mapping
  // rows at their historical two fields rather than showing two inert pickers.
  // A tenant connection maps into its own tenant only: no tenant picker, the
  // vDC picker when the tenant has vDCs.
  const showScopePickers = tenants.length > 1 || vdcs.length > 0
  const showTenantPicker = showScopePickers && !isTenant
  const showVdcPicker = isTenant ? vdcs.length > 0 : showScopePickers

  const handleDelete = async () => {
    setDeleting(true)
    setError('')
    try {
      const res = await fetch(apiBase, { method: 'DELETE' })
      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        setError(data.error || t('oidc.tenantConnections.deleteError'))
        return
      }
      setConfirmDelete(false)
      onDeleted?.()
    } catch {
      setError(t('oidc.tenantConnections.deleteError'))
    } finally {
      setDeleting(false)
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
  const roleItem = role => <MenuItem key={role.id} value={role.id}>{role.is_system ? t(`rbac.roles.${role.id}`) : role.name}</MenuItem>
  const savedHint = en ? 'Saved. Leave blank to keep it' : '저장됨, 비우면 그대로'

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2.5 }} data-testid='oidc-settings'>
      {(onBack || title) && (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          {onBack && (
            <IconButton size='small' onClick={onBack} aria-label={t('oidc.tenantConnections.back')}>
              <i className='ri-arrow-left-line' />
            </IconButton>
          )}
          {title && <Typography variant='subtitle1' fontWeight={700}>{title}</Typography>}
        </Box>
      )}

      {/* Messages */}
      {error && <Alert severity='error' onClose={() => setError('')}>{error}</Alert>}
      {success && <Alert severity='success' onClose={() => setSuccess('')}>{success}</Alert>}
      {testResult && (
        <Alert
          severity={testResult.success ? 'success' : 'error'}
          onClose={() => setTestResult(null)}
          icon={testResult.success ? <i className='ri-check-line' /> : <i className='ri-error-warning-line' />}
        >
          <Typography variant='body2'>{testResult.message}</Typography>
          {testResult.endpoints && (
            <Box sx={{ mt: 1, '& code': { fontSize: '0.8rem', bgcolor: 'action.hover', px: 0.5, borderRadius: 0.5 } }}>
              {testResult.endpoints.authorization_endpoint && (
                <Typography variant='caption' display='block'>Authorization: <code>{testResult.endpoints.authorization_endpoint}</code></Typography>
              )}
              {testResult.endpoints.token_endpoint && (
                <Typography variant='caption' display='block'>Token: <code>{testResult.endpoints.token_endpoint}</code></Typography>
              )}
              {testResult.endpoints.userinfo_endpoint && (
                <Typography variant='caption' display='block'>Userinfo: <code>{testResult.endpoints.userinfo_endpoint}</code></Typography>
              )}
            </Box>
          )}
          {testResult.route && (
            <Typography variant='caption' display='block' sx={{ mt: 1, color: 'text.secondary' }}>
              {testResult.route}
            </Typography>
          )}
        </Alert>
      )}

      <SettingToggleBar
        label={t('oidc.enableOidc')} desc={t('oidc.enableOidcDesc')}
        help={isTenant ? t('oidc.tenantConnections.formDescription') : t('oidc.description')}
        checked={config.enabled} onChange={set('enabled')}
      >
        <Button size='small' variant='outlined' onClick={() => setShowPresets(true)} startIcon={<i className='ri-lightbulb-line' />}>
          {en ? 'Issuer URLs by provider' : '공급자별 URL 예시'}
        </Button>
      </SettingToggleBar>

      {canDelegate && (
        <SettingSection icon='ri-user-shared-line' title={t('oidc.tenantConnections.selfServiceShort')}>
          {/* Provider only: let this tenant's admins manage the connection
              themselves (issue #1289). Off by default. */}
          <SwitchRow label={t('oidc.tenantConnections.selfService')} help={t('oidc.tenantConnections.selfServiceDesc')}
            checked={!!config.self_service} onChange={set('self_service')} />
          {/* Provider only: vouch for the addresses of an IdP it hosts itself.
              Off, they are checked at every sign-in; always checked while the
              tenant manages its IdP. */}
          <SwitchRow label={t('oidc.tenantConnections.trustedEndpoints')} help={t('oidc.tenantConnections.trustedEndpointsDesc')}
            checked={!config.self_service && !!config.trusted_endpoints} disabled={!!config.self_service} onChange={set('trusted_endpoints')} />
        </SettingSection>
      )}

      <SettingTabs
        value={tab} onChange={setTab}
        tabs={[
          { icon: 'ri-shield-keyhole-line', label: en ? 'Provider connection' : '공급자 연결' },
          { icon: 'ri-team-line', label: en ? 'Users and roles' : '사용자와 역할' },
          { icon: 'ri-login-box-line', label: en ? 'Sign-in page and advanced' : '로그인 화면과 고급' },
        ]}
      />

      {/* 1. 공급자 연결 */}
      <SettingTabPanel active={tab === 0}>
        <SettingColumns>
          <SettingSection icon='ri-shield-keyhole-line' title={t('oidc.providerSection')}>
            <TextRow label={t('oidc.providerName')} help={t('oidc.providerNameHelper')} placeholder='Keycloak, Azure AD, Okta...'
              value={config.provider_name} onChange={set('provider_name')} disabled={off} />
            <TextRow label={t('oidc.issuerUrl')} help={t('oidc.issuerUrlHelper')} placeholder='https://idp.example.com/realms/myrealm'
              value={config.issuer_url} onChange={set('issuer_url')} disabled={off} />
            <TextRow label={t('oidc.clientId')} help={t('oidc.clientIdHelper')} placeholder='moavi'
              value={config.client_id} onChange={set('client_id')} disabled={off} />
            <TextRow label={t('oidc.clientSecret')} help={hasClientSecret ? t('oidc.clientSecretKeep') : t('oidc.clientSecretHelper')} secret
              placeholder={hasClientSecret ? savedHint : ''} autoComplete='new-password'
              value={config.client_secret} onChange={set('client_secret')} disabled={off} />
            <TextRow label={t('oidc.scopes')} help={t('oidc.scopesHelper')} placeholder='openid profile email'
              value={config.scopes} onChange={set('scopes')} disabled={off} />
          </SettingSection>

          <SettingStack>
            {/* The two URLs the admin has to declare on the IdP side. The callback
                one was always implicit; the post-logout one is a hard requirement
                since MOAVI ends the IdP session on sign-out, and a provider
                rejects an unregistered one outright. */}
            <SettingSection icon='ri-links-line' title={t('oidc.registerUrlsTitle')}>
              <UrlRow en={en} label={t('oidc.registerCallbackUrl')}
                url={isTenant ? tenantUrls.callback : `${appOrigin}/api/auth/callback/oidc`} />
              <UrlRow en={en} label={t('oidc.registerPostLogoutUrl')} help={t('oidc.registerPostLogoutHelp')}
                url={isTenant ? tenantUrls.login : `${appOrigin}/login`} />
              {isTenant && <UrlRow en={en} label={t('oidc.tenantConnections.loginUrl')} url={tenantUrls.login} />}
            </SettingSection>

            <SettingSection icon='ri-exchange-line' title={t('oidc.claimSection')}>
              <TextRow label={t('oidc.claimEmail')} help={t('oidc.claimEmailHelper')} placeholder='email'
                value={config.claim_email} onChange={set('claim_email')} disabled={off} />
              <TextRow label={t('oidc.claimName')} help={t('oidc.claimNameHelper')} placeholder='name'
                value={config.claim_name} onChange={set('claim_name')} disabled={off} />
              <TextRow label={t('oidc.claimGroups')} help={t('oidc.claimGroupsHelper')} placeholder='groups'
                value={config.claim_groups} onChange={set('claim_groups')} disabled={off} />
            </SettingSection>
          </SettingStack>
        </SettingColumns>
      </SettingTabPanel>

      {/* 2. 사용자와 역할 */}
      <SettingTabPanel active={tab === 1}>
        <SettingColumns>
          <SettingSection icon='ri-user-add-line' title={en ? 'Accounts' : '계정 만들기와 연결'}>
            <SwitchRow label={t('oidc.autoProvision')} help={t('oidc.autoProvisionDesc')}
              checked={config.auto_provision} onChange={set('auto_provision')} disabled={off} />
            {/* A tenant IdP never links an existing account by e-mail, so the
                linking switches have no meaning there: it filters by domain. */}
            {isTenant ? (
              <TextRow label={t('oidc.tenantConnections.allowedDomains')} placeholder='acme.example, acme.fr'
                help={domainsLocked ? t('oidc.tenantConnections.allowedDomainsLocked') : t('oidc.tenantConnections.allowedDomainsHelper')}
                value={allowedDomains} onChange={setAllowedDomains} disabled={off || domainsLocked} />
            ) : (
              <>
                <SwitchRow label={t('oidc.requireVerifiedEmail')} help={t('oidc.requireVerifiedEmailDesc')}
                  checked={config.require_verified_email} onChange={set('require_verified_email')} disabled={off} />
                <SwitchRow label={t('oidc.idpVerifiesEmail')} help={t('oidc.idpVerifiesEmailDesc')}
                  checked={config.idp_verifies_email} onChange={set('idp_verifies_email')} disabled={off} />
              </>
            )}
          </SettingSection>

          <SettingSection icon='ri-user-settings-line' title={en ? 'Role' : '역할 정하기'}>
            <SwitchRow label={t('oidc.requireGroup')} help={t('oidc.requireGroupDesc')}
              checked={!!config.require_group} onChange={set('require_group')} disabled={off} />
            <SelectRow label={t('oidc.defaultRole')} help={config.require_group ? t('oidc.defaultRoleUnused') : t('oidc.defaultRoleHelper')}
              value={config.default_role} onChange={set('default_role')} disabled={off || !!config.require_group}>
              {availableRoles.map(roleItem)}
            </SelectRow>
            <SelectRow label={en ? 'Several groups' : '여러 그룹이면'}
              help={config.group_mapping_strategy === 'cumulative' ? t('oidc.mappingStrategyCumulativeHelper') : t('oidc.mappingStrategyFirstMatchHelper')}
              value={config.group_mapping_strategy || 'first_match'} onChange={set('group_mapping_strategy')} disabled={off}>
              <MenuItem value='first_match'>{t('oidc.mappingStrategyFirstMatch')}</MenuItem>
              <MenuItem value='cumulative'>{t('oidc.mappingStrategyCumulative')}</MenuItem>
            </SelectRow>
          </SettingSection>
        </SettingColumns>

        {/* Group-to-role mapping */}
        <SettingSection
          icon='ri-team-line' title={t('oidc.groupMapping')}
          desc={showScopePickers ? t('oidc.groupMappingScopedDesc') : t('oidc.groupMappingDesc')}
          action={
            <Button size='small' onClick={addGroupMapping} disabled={off} startIcon={<i className='ri-add-line' />} sx={{ flexShrink: 0 }}>
              {t('oidc.addMapping')}
            </Button>
          }
        >
          <Box sx={{ px: 3, py: 1 }}>
            {groupMappings.length === 0 && (
              <Typography variant='body2' color='text.secondary'>
                {en ? 'No mapping: everyone gets the default role.' : '매핑 없음: 모두 기본 역할을 받습니다.'}
              </Typography>
            )}
          {groupMappings.map((mapping, index) => {
            const rowTenant = mapping.tenant || (isTenant ? tenants[0]?.id : 'default')
            const tenantVdcs = vdcs.filter(v => v.tenantId === rowTenant)
            // A mapping written before a tenant or vDC was deleted keeps its id
            // as an option, so the Select stays controlled and the stale value
            // is visible instead of silently blanking on load.
            const allPublished = rowTenant === ALL_PUBLISHED_TENANTS
            const tenantMissing = rowTenant && !allPublished && !tenants.some(x => x.id === rowTenant)
            // Only the roles that stand in the row's tenant (ui#1336): the
            // server refuses the others. The current value stays listed so the
            // Select remains controlled.
            const rowRoles = availableRoles.filter(role => role.id === mapping.role || roleStandsInMappingTenant(role, rowTenant))
            const vdcMissing = mapping.vdc && !tenantVdcs.some(v => v.id === mapping.vdc)

            return (
              <Box key={index} sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, mb: 1, alignItems: 'center' }}>
                <MappingOrderButtons
                  index={index}
                  count={groupMappings.length}
                  disabled={!config.enabled}
                  onMove={moveGroupMapping}
                  upLabel={t('common.moveUp')}
                  downLabel={t('common.moveDown')}
                />
                <TextField
                  size='small'
                  label={t('oidc.groupName')}
                  value={mapping.group}
                  onChange={e => updateGroupMapping(index, 'group', e.target.value)}
                  disabled={!config.enabled}
                  sx={{ flex: '1 1 200px', minWidth: 200 }}
                  placeholder='admins, devops, viewers...'
                />
                {showTenantPicker && (
                    <FormControl size='small' sx={{ width: SCOPE_FIELD_WIDTH }} disabled={!config.enabled}>
                      <InputLabel>{t('oidc.tenant')}</InputLabel>
                      <Select
                        value={rowTenant}
                        label={t('oidc.tenant')}
                        onChange={e => updateGroupMapping(index, 'tenant', e.target.value)}
                      >
                        {tenantMissing && <MenuItem value={rowTenant}>{rowTenant}</MenuItem>}
                        <MenuItem value={ALL_PUBLISHED_TENANTS}>{t('oidc.allPublishedTenants')}</MenuItem>
                        {tenants.map(tenant => (
                          <MenuItem key={tenant.id} value={tenant.id}>{tenant.name}</MenuItem>
                        ))}
                      </Select>
                    </FormControl>
                )}
                {showVdcPicker && (
                    <FormControl size='small' sx={{ width: SCOPE_FIELD_WIDTH }} disabled={!config.enabled || allPublished}>
                      <InputLabel shrink>{t('oidc.vdc')}</InputLabel>
                      <Select
                        value={mapping.vdc || ''}
                        label={t('oidc.vdc')}
                        displayEmpty
                        notched
                        onChange={e => updateGroupMapping(index, 'vdc', e.target.value)}
                      >
                        <MenuItem value=''>{t('oidc.vdcWholeTenant')}</MenuItem>
                        {vdcMissing && <MenuItem value={mapping.vdc}>{mapping.vdc}</MenuItem>}
                        {tenantVdcs.map(vdc => (
                          <MenuItem key={vdc.id} value={vdc.id}>{vdc.name}</MenuItem>
                        ))}
                      </Select>
                    </FormControl>
                )}
                <FormControl size='small' sx={{ width: SCOPE_FIELD_WIDTH }} disabled={!config.enabled}>
                  <InputLabel>{t('oidc.role')}</InputLabel>
                  <Select
                    value={mapping.role}
                    label={t('oidc.role')}
                    onChange={e => updateGroupMapping(index, 'role', e.target.value)}
                  >
                    {rowRoles.map(role => (
                      <MenuItem key={role.id} value={role.id}>{role.is_system ? t(`rbac.roles.${role.id}`) : role.name}</MenuItem>
                    ))}
                  </Select>
                </FormControl>
                <IconButton size='small' onClick={() => removeGroupMapping(index)} disabled={!config.enabled}>
                  <i className='ri-delete-bin-line' />
                </IconButton>
              </Box>
            )
          })}
          </Box>
        </SettingSection>
      </SettingTabPanel>

      {/* 3. 로그인 화면과 고급 */}
      <SettingTabPanel active={tab === 2}>
        <SettingColumns>
          <SettingStack>
            <SettingSection icon='ri-login-box-line' title={t('oidc.loginBehaviorSection')}>
              <SwitchRow label={t('oidc.showLocalLogin')} help={t('oidc.showLocalLoginDesc')}
                checked={config.show_local_login} onChange={set('show_local_login')} disabled={off} />
              <SwitchRow label={t('oidc.forceSsoRedirect')} help={t('oidc.forceSsoRedirectDesc')}
                checked={config.force_sso_redirect} onChange={set('force_sso_redirect')} disabled={off} />
              <Typography variant='caption' color='text.secondary' component='div' sx={{ px: 3, py: 1 }}>
                <i className='ri-key-2-line' /> {t('oidc.escapeHatchInfo')}
              </Typography>
            </SettingSection>

            <SettingSection icon='ri-settings-3-line' title={t('oidc.advancedSection')} desc={t('oidc.advancedDesc')}>
              <TextRow label={t('oidc.authorizationUrl')} placeholder='https://idp.example.com/authorize'
                value={config.authorization_url} onChange={set('authorization_url')} disabled={off} />
              <TextRow label={t('oidc.tokenUrl')} placeholder='https://idp.example.com/token'
                value={config.token_url} onChange={set('token_url')} disabled={off} />
              <TextRow label={t('oidc.userinfoUrl')} placeholder='https://idp.example.com/userinfo'
                value={config.userinfo_url} onChange={set('userinfo_url')} disabled={off} />
            </SettingSection>
          </SettingStack>

          {/* Outbound proxy towards the IdP */}
          {showProxy && (
            <SettingSection icon='ri-route-line' title={t('oidc.proxySection')}>
              <TextRow label={t('oidc.proxyUrl')} placeholder='http://proxy.example.com:3128'
                help={envProxy ? t('oidc.proxyUrlHelperEnv', { proxy: envProxy }) : t('oidc.proxyUrlHelper')}
                value={config.proxy_url} onChange={set('proxy_url')} disabled={off} />
              <TextRow label={t('oidc.proxyUsername')} help={t('oidc.proxyUsernameHelper')} autoComplete='off'
                value={config.proxy_username} onChange={set('proxy_username')} disabled={off || !config.proxy_url} />
              <TextRow label={t('oidc.proxyPassword')} help={hasProxyPassword ? t('oidc.proxyPasswordKeep') : undefined} secret
                placeholder={hasProxyPassword ? savedHint : ''} autoComplete='new-password'
                value={config.proxy_password} onChange={set('proxy_password')} disabled={off || !config.proxy_url || !config.proxy_username} />
              <TextRow label={t('oidc.proxyBypass')} help={t('oidc.proxyBypassHelper')} placeholder='idp.corp.example.com, .corp.example.com'
                value={config.proxy_bypass} onChange={set('proxy_bypass')} disabled={off} />
              <Typography variant='caption' color='text.secondary' component='div' sx={{ px: 3, py: 1 }}>
                {envProxy && <>{t('oidc.proxyUrlHelperEnv', { proxy: envProxy })}<br /></>}
                {t('oidc.proxyDesc')}
              </Typography>
            </SettingSection>
          )}
        </SettingColumns>
      </SettingTabPanel>

      <SettingActionBar note={<><i className='ri-shield-keyhole-line' /> {t('oidc.securityInfo')}</>}>
        {isTenant && onDeleted && configured && (
          <Button
            color='error'
            onClick={() => setConfirmDelete(true)}
            disabled={saving || testing || deleting}
            startIcon={<i className='ri-delete-bin-line' />}
          >
            {t('oidc.tenantConnections.delete')}
          </Button>
        )}
        <Button variant='outlined' color='secondary' onClick={loadConfig} disabled={saving || testing} startIcon={<i className='ri-refresh-line' />}>
          {t('oidc.reset')}
        </Button>
        <Button
          variant='outlined'
          onClick={handleTest}
          disabled={testing || off || !config.issuer_url}
          startIcon={testing ? <CircularProgress size={16} /> : <i className='ri-search-eye-line' />}
        >
          {testing ? t('oidc.testing') : t('oidc.testDiscovery')}
        </Button>
        <Button
          variant='contained'
          onClick={handleSave}
          disabled={saving}
          startIcon={saving ? <CircularProgress size={16} /> : <i className='ri-save-line' />}
        >
          {saving ? t('oidc.saving') : t('oidc.save')}
        </Button>
      </SettingActionBar>

      {/* Provider Presets */}
      <Dialog open={showPresets} onClose={() => setShowPresets(false)} maxWidth='sm' fullWidth>
        <DialogTitle>{en ? 'Issuer URLs by provider' : '공급자별 URL 예시'}</DialogTitle>
        <DialogContent>
          <Typography variant='body2' sx={{ mb: 1 }}>
            {t('oidc.presetsDesc')}
          </Typography>

          <Box component='ul' sx={{ pl: 2, '& li': { mb: 0.5 } }}>
            <li>
              <Typography variant='body2'>
                <strong>Keycloak:</strong> <code>https://keycloak.example.com/realms/{'<realm>'}</code>
              </Typography>
            </li>
            <li>
              <Typography variant='body2'>
                <strong>Azure AD / Entra:</strong> <code>{'https://login.microsoftonline.com/<tenant-id>/v2.0'}</code>
              </Typography>
            </li>
            <li>
              <Typography variant='body2'>
                <strong>Okta:</strong> <code>{'https://<org>.okta.com'}</code>
              </Typography>
            </li>
            <li>
              <Typography variant='body2'>
                <strong>Google Workspace:</strong> <code>https://accounts.google.com</code>
              </Typography>
            </li>
            <li>
              <Typography variant='body2'>
                <strong>Auth0:</strong> <code>{'https://<tenant>.auth0.com'}</code>
              </Typography>
            </li>
          </Box>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setShowPresets(false)}>{t('common.close')}</Button>
        </DialogActions>
      </Dialog>

      <Dialog open={confirmDelete} onClose={() => !deleting && setConfirmDelete(false)} maxWidth='xs' fullWidth>
        <DialogTitle>{t('oidc.tenantConnections.deleteTitle')}</DialogTitle>
        <DialogContent>
          <Typography variant='body2'>{t('oidc.tenantConnections.deleteConfirm')}</Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setConfirmDelete(false)} disabled={deleting}>{t('common.cancel')}</Button>
          <Button color='error' variant='contained' onClick={handleDelete} disabled={deleting}>
            {deleting ? <CircularProgress size={16} /> : t('oidc.tenantConnections.delete')}
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  )
}
