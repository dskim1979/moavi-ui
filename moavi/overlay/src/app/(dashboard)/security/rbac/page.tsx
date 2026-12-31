'use client'

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { useSession } from 'next-auth/react'

import { useLocale, useTranslations } from 'next-intl'
import {
  Alert, alpha, Autocomplete, Box, Button, Checkbox, Chip,
  Collapse, Dialog, DialogActions, DialogContent, DialogTitle, Divider,
  FormControl, IconButton, InputLabel, List, ListItem, ListItemIcon,
  ListItemSecondaryAction, ListItemText, MenuItem, Paper, Select, Table,
  TableBody, TableCell, TableHead, TablePagination, TableRow,
  TextField, Tooltip, Typography
} from '@mui/material'

import { getDateLocale } from '@/lib/i18n/date'
import { Action, Bars, Header, Panel, Person, Pick, Popup, Review, Search, Summary, Tag, Tool, stamp, useCards } from '@/components/moavi/security/Glance'
import { pageOf } from '@/lib/paging'
import { PAGE_SIZES } from '@/components/ui/PagedRows'
import { usePageTitle } from "@/contexts/PageTitleContext"
import EnterpriseGuard from '@/components/guards/EnterpriseGuard'
import { Features, useLicense } from '@/contexts/LicenseContext'
import { useRBAC } from '@/contexts/RBACContext'
import { CardsSkeleton, TableSkeleton } from '@/components/skeletons'
import { WIDGET_REGISTRY, WIDGET_CATEGORIES } from '@/components/dashboard/widgetRegistry'
import RoleDefaultScopeEditor from './RoleDefaultScopeEditor'
import { formatScopeTarget, buildScopeOptions, buildVdcScopeOptions, buildVdcNameByPool } from './scope-options'
import { toggleWidget as toggleHiddenWidget, toggleWidgetCategory, widgetCategoryState } from './widget-visibility'
import { ceilingViolations, PUBLISHED_AUDIENCES, type RoleAudience } from '@/lib/rbac/rolePublication'
import {
  AUDIENCE_ICONS,
  AUDIENCE_LABEL_KEYS,
  ceilingFromRoles,
  isAssignableFromDialog,
  isServiceDeskRole,
  publishedTenantOptions,
  type TenantOption,
} from '@/components/rbac/catalogueClient'
import RolePublicationEditor from '@/components/rbac/RolePublicationEditor'
import RevokeAssignmentsDialog, { type RevokedTenant } from '@/components/rbac/RevokeAssignmentsDialog'
import ServiceDeskTargetEditor from '@/components/rbac/ServiceDeskTargetEditor'
import ServiceDeskEditDialog, { type ServiceDeskAssignmentWire } from '@/components/rbac/ServiceDeskEditDialog'
import { readFailure, revokeErrorText, roleDeleteErrorText, roleSaveErrorText } from './rbacErrors'
import { moaviText } from '@/lib/moavi/theme/readableColor'
import { useAdminReauth, fetchWithTicket } from '@/components/moavi/security/useAdminReauth' // MOAVI: 관리 작업 본인 확인

/**
 * A permission's description in the screen language. "vm.config" is a sentence in the
 * message files, so "vm.config.boot" can't sit under it — those deeper ids live in
 * rbac.permDescFlat with "_" for ".". Anything not translated shows the catalogue's English.
 */
function permDescText(t: any, p: { id: string; description?: string }): string {
  const nested = `rbac.permDesc.${p.id}`
  const flat = `rbac.permDescFlat.${p.id.replace(/\./g, '_')}`
  try {
    if (t.has?.(nested) && typeof t.raw?.(nested) === 'string') return t(nested)
    if (t.has?.(flat)) return t(flat)
  } catch { /* fall through */ }
  return p.description || p.id
}



// Types
interface Permission { id: string; name: string; category: string; description: string; is_dangerous: boolean }
interface PermissionCategory { id: string; label: string; permissions: Permission[] }
interface Role { id: string; name: string; description: string | null; is_system: boolean; color: string; permissions: Permission[]; user_count: number; default_scopes?: { scopeType: string; scopeTarget: string }[] | null }
interface User { id: string; email: string; name: string | null }
interface Assignment { id: string; user: User; role: { id: string; name: string; color: string }; scope_type: string; scope_target: string | null; granted_at: string; granted_by_email: string | null }

// Constants
const scopeIcons = { global: 'ri-global-line', connection: 'ri-server-line', node: 'ri-computer-line', vm: 'ri-instance-line', tag: 'ri-price-tag-3-line', pool: 'ri-folder-shared-line', storage: 'ri-hard-drive-3-line', inherit: 'ri-links-line' }
const catIcons = { vm: 'ri-instance-line', storage: 'ri-hard-drive-3-line', node: 'ri-computer-line', connection: 'ri-server-line', backup: 'ri-archive-line', admin: 'ri-shield-user-line' }

// Roles that must NEVER be assigned in a non-default tenant. Two reasons
// stack here:
//  - Protected wildcard roles (super_admin / provider_admin) only make sense
//    on the provider tenant: super_admin is cross-tenant by design so binding
//    it under tenant-1 is misleading, and provider_admin's wildcard would let
//    a tenant operator escalate inside their own tenant.
//  - Legacy "global" roles (operator / vm_admin / viewer / vm_user) grant
//    automation.view which unlocks DRS / Site Recovery / Network Security /
//    Resources — pages Tenant Admin explicitly excludes.
//
// Kept in sync with PROTECTED_ROLE_IDS + PROVIDER_ONLY_ROLE_IDS in
// src/lib/rbac/index.ts (backend mirror).
const TENANT_FORBIDDEN_ROLE_IDS = new Set([
  'role_super_admin',
  'role_provider_admin',
  'role_operator',
  'role_vm_admin',
  'role_viewer',
  'role_vm_user',
])

const isAssignableToTenant = (role: any, tenantId: string) =>
  tenantId === 'default' || !TENANT_FORBIDDEN_ROLE_IDS.has(role?.id)

// Scope labels function
const getScopeLabels = (t: any) => ({
  global: t('rbac.scopes.global'),
  connection: t('rbac.scopes.connection'),
  node: t('rbac.scopes.node'),
  vm: t('rbac.scopes.vmct'),
  tag: t('rbac.scopes.tag'),
  pool: t('rbac.scopes.pool'),
  storage: t('rbac.scopes.storage'),
  inherit: t('rbac.scopes.inherit')
})

/** Leading icon of a permission row: reserved to the provider (ui#1336), dangerous, or plain. */
function permissionIcon(perm: { is_dangerous?: boolean }, reserved: boolean, t: (key: string) => string) {
  if (reserved) {
    return <Tooltip title={t('rbacPage.catalogue.ceilingHint')} arrow><i className='ri-building-2-line' style={{ fontSize: '1.1rem' }} /></Tooltip>
  }
  if (perm.is_dangerous) {
    return <Tooltip title={t('rbac.dangerousPermission')} arrow><i className='ri-shield-flash-line' style={{ color: 'var(--mui-palette-warning-main)', fontSize: '1.1rem' }} /></Tooltip>
  }

  return <i className='ri-checkbox-blank-circle-line' style={{ opacity: 0.2 }} />
}

// Role Dialog
function RoleDialog({ open, onClose, role, categories, onSave, t, roles = [] as any[], tenants = [] as TenantOption[], enableTenantMgmt = false }: any) {
  const [name, setName] = useState('')
  // Provider role catalogue (ui#1336): audience and publication.
  const [audience, setAudience] = useState<RoleAudience | null>(null)
  const [publishAll, setPublishAll] = useState(false)
  const [publishedTenants, setPublishedTenants] = useState<string[]>([])
  const [revoked, setRevoked] = useState<RevokedTenant[] | null>(null)
  const [description, setDescription] = useState('')
  const [color, setColor] = useState('#6366f1')
  const [selectedPerms, setSelectedPerms] = useState(new Set())
  const [hiddenWidgets, setHiddenWidgets] = useState<Set<string>>(new Set())
  const [defaultScopes, setDefaultScopes] = useState<{ scopeType: string; scopeTarget: string }[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [expanded, setExpanded] = useState(new Set())
  const [widgetExpanded, setWidgetExpanded] = useState(new Set())
  const isEdit = !!role

  useEffect(() => {
    if (role) {
      setName(role.name)
      setDescription(role.description || '')
      setColor(role.color || '#6366f1')
      setSelectedPerms(new Set(role.permissions.map(p => p.id)))
      setHiddenWidgets(new Set(role.widget_overrides?.hidden || []))
      setDefaultScopes(Array.isArray(role.default_scopes) ? role.default_scopes : [])
      setAudience(role.audience ?? null)
      setPublishAll(!!role.publish_all)
      setPublishedTenants(role.published_tenants ?? [])
    } else {
      setName(''); setDescription(''); setColor('#6366f1'); setSelectedPerms(new Set()); setHiddenWidgets(new Set()); setDefaultScopes([])
      setAudience(enableTenantMgmt ? 'provider' : null)
      setPublishAll(false)
      setPublishedTenants([])
    }
    setRevoked(null)

    setExpanded(new Set(categories.map(c => c.id)))
    setWidgetExpanded(new Set())
    setError('')
  }, [role, open, categories, enableTenantMgmt])

  // The catalogue applies to the custom roles of the provider tenant, edited
  // from the provider view.
  const showPublication = enableTenantMgmt && !role?.is_system && (!role || role.tenant_id === 'default')
  const isPublished = audience !== null && PUBLISHED_AUDIENCES.includes(audience)
  const ceiling = useMemo(() => ceilingFromRoles(roles), [roles])
  const overCeiling = useCallback(
    (permId: string) => isPublished && !!ceiling && ceilingViolations([permId], ceiling).length > 0,
    [isPublished, ceiling],
  )

  // A role published to tenants cannot carry provider-only permissions: they
  // are dropped as soon as the audience says so (the server refuses them too).
  const changeAudience = (next: RoleAudience) => {
    setAudience(next)
    if (PUBLISHED_AUDIENCES.includes(next) && ceiling) {
      setSelectedPerms((prev: Set<any>) => new Set([...prev].filter((id: any) => ceilingViolations([id], ceiling).length === 0)))
    }
  }

  const toggleWidget = (widgetType) => setHiddenWidgets(p => toggleHiddenWidget(p, widgetType))

  const toggleWidgetCat = (catId) => {
    const cats = WIDGET_REGISTRY ? Object.values(WIDGET_REGISTRY).filter(w => w.category === catId && !w.isSection) : []

    if (cats.length === 0) return
    const types = cats.map(w => w.type)

    setHiddenWidgets(p => toggleWidgetCategory(p, types))
  }

  const togglePerm = (id) => setSelectedPerms(p => { const n = new Set(p);

 n.has(id) ? n.delete(id) : n.add(id);

return n })

  const toggleCat = (catId) => {
    const cat = categories.find(c => c.id === catId)

    if (!cat) return
    const ids = cat.permissions.map(p => p.id).filter(id => !overCeiling(id))
    const all = ids.every(id => selectedPerms.has(id))

    setSelectedPerms(p => { const n = new Set(p);

 ids.forEach(id => all ? n.delete(id) : n.add(id));

return n })
  }

  const handleSave = async (confirmRevoke = false) => {
    if (!role?.is_system && !name.trim()) { setError(t('rbacPage.roleNameRequired'));

return }
    if (showPublication && isPublished && !publishAll && publishedTenants.length === 0) {
      setError(t('rbacPage.catalogue.noTenantSelected'))

      return
    }

    setLoading(true); setError('')

    // System roles only accept widget_overrides edits — the backend rejects
    // any other field change. For custom roles we send the full payload.
    const widgetOverrides = hiddenWidgets.size > 0 ? { hidden: Array.from(hiddenWidgets) } : null
    // A legacy role keeps its grandfathered publication until an audience is chosen.
    const publication = showPublication && audience !== null
      ? { audience, publish_all: isPublished && publishAll, published_tenants: isPublished && !publishAll ? publishedTenants : [] }
      : {}
    const payload = role?.is_system
      ? { widget_overrides: widgetOverrides }
      : {
          name: name.trim(), description: description.trim() || null, color, permissions: Array.from(selectedPerms), widget_overrides: widgetOverrides, default_scopes: defaultScopes,
          ...publication,
          ...(confirmRevoke ? { confirm_revoke: true } : {}),
        }

    try {
      const res = await fetch(isEdit ? `/api/v1/rbac/roles/${role.id}` : '/api/v1/rbac/roles', {
        method: isEdit ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      })

      const data = await res.json()

      if (res.status === 409 && data.code === 'REVOKE_CONFIRMATION_REQUIRED') {
        setRevoked(data.revoked || [])

        return
      }
      if (!res.ok) { setError(roleSaveErrorText(data, t));

return }

      setRevoked(null)
      onSave(); onClose()
    } catch { setError(t('errors.connectionError')) } finally { setLoading(false) }
  }

  return (
    <Dialog scroll="body" open={open} onClose={onClose} maxWidth='md' fullWidth>
      <DialogTitle><i className={isEdit ? 'ri-edit-line' : 'ri-add-line'} style={{marginRight:8}}/>{isEdit ? t('rbacPage.editRole') : t('rbacPage.newRole')}</DialogTitle>
      {/* DialogTitle zeroes the content's top padding: the first fields' floating labels were clipped. */}
      <DialogContent sx={{ pt: '20px !important' }}>
        {error && <Alert severity='error' sx={{ mb: 2 }}>{error}</Alert>}
        <Box sx={{ display: 'flex', gap: 2, mb: 2 }}>
          <TextField fullWidth label={t('common.name')} value={name} onChange={e => setName(e.target.value)} disabled={role?.is_system} required />
          <TextField label={t('common.color')} type='color' value={color} onChange={e => setColor(e.target.value)} sx={{ width: 100 }} disabled={role?.is_system} />
        </Box>
        <TextField fullWidth label={t('common.description')} value={description} onChange={e => setDescription(e.target.value)} multiline rows={2} sx={{ mb: 2 }} disabled={role?.is_system} />
        {showPublication && (
          <Box sx={{ mb: 2 }}>
            <RolePublicationEditor
              audience={audience}
              onAudienceChange={changeAudience}
              publishAll={publishAll}
              onPublishAllChange={setPublishAll}
              tenantIds={publishedTenants}
              onTenantIdsChange={setPublishedTenants}
              tenants={tenants}
              legacy={!!role && !role.audience}
              disabled={loading}
              t={t}
            />
          </Box>
        )}
        <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 1, mb: 1, minWidth: 0 }}>
          <Typography variant='subtitle2' sx={{ fontWeight: 600, flexShrink: 0 }}>{t('rbacPage.permissionsCount', { count: selectedPerms.size })}</Typography>
          {isPublished && (
            <Typography variant='caption' noWrap title={t('rbacPage.catalogue.ceilingNotice')} sx={{ color: 'text.secondary', minWidth: 0 }}>
              · {t('rbacPage.catalogue.ceilingNotice')}
            </Typography>
          )}
        </Box>
        {role?.is_system && <Alert severity='info' sx={{ mb: 1 }}>{t('rbac.cannotModifySystem')}</Alert>}
        <Paper variant='outlined'>
          {categories.map(cat => {
            const ids = cat.permissions.map(p => p.id)
            const sel = ids.filter(id => selectedPerms.has(id)).length
            const isExp = expanded.has(cat.id)


return (
              <Box key={cat.id}>
                <Box sx={{ display: 'flex', alignItems: 'center', px: 2, py: 1, bgcolor: 'action.hover', cursor: 'pointer' }} onClick={() => setExpanded(p => { const n = new Set(p);

 n.has(cat.id) ? n.delete(cat.id) : n.add(cat.id);

return n })}>
                  <IconButton size='small'><i className={isExp ? 'ri-arrow-down-s-line' : 'ri-arrow-right-s-line'} /></IconButton>
                  <i className={catIcons[cat.id] || 'ri-folder-line'} style={{ margin: '0 8px' }} />
                  <Typography variant='subtitle2' sx={{ flex: 1 }}>{t(`rbac.categories.${cat.id}`, { defaultValue: cat.label })}</Typography>
                  <Chip size='small' label={`${sel}/${cat.permissions.length}`} color={sel === cat.permissions.length ? 'primary' : 'default'} variant='outlined' sx={{ mr: 1 }} />
                  <Checkbox checked={sel === cat.permissions.length} indeterminate={sel > 0 && sel < cat.permissions.length} onChange={() => toggleCat(cat.id)} onClick={e => e.stopPropagation()} size='small' disabled={role?.is_system} />
                </Box>
                <Collapse in={isExp}>
                  <List dense disablePadding>
                    {cat.permissions.map((perm: any) => {
                      const reserved = overCeiling(perm.id)

                      return (
                        <ListItem key={perm.id} sx={{ pl: 6, borderBottom: '1px solid', borderColor: 'divider', opacity: reserved ? 0.5 : 1 }}>
                          <ListItemIcon sx={{ minWidth: 32 }}>{permissionIcon(perm, reserved, t)}</ListItemIcon>
                          <ListItemText primary={<code style={{ fontSize: '0.85rem' }}>{perm.name}</code>} secondary={permDescText(t, perm)} />
                          <ListItemSecondaryAction><Checkbox checked={selectedPerms.has(perm.id)} onChange={() => togglePerm(perm.id)} size='small' disabled={role?.is_system || reserved} /></ListItemSecondaryAction>
                        </ListItem>
                      )
                    })}
                  </List>
                </Collapse>
              </Box>
            )
          })}
        </Paper>

        {/* Role default scope (issue #383). Custom roles only — system roles
            bypass scope resolution via their super-admin/protected shortcuts. */}
        {!role?.is_system && (
          <Box sx={{ mt: 3 }}>
            <Typography variant='subtitle2' sx={{ mb: 0.5, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 1 }}>
              <i className='ri-links-line' style={{ fontSize: '1.1rem' }} />
              {t('rbacPage.defaultScope.title')}
              {defaultScopes.length > 0 && (
                <Chip size='small' label={defaultScopes.length} color='primary' variant='outlined' />
              )}
            </Typography>
            <RoleDefaultScopeEditor value={defaultScopes} onChange={setDefaultScopes} t={t} />
          </Box>
        )}

        {/* Widget visibility. Stored as a denylist, shown as an allowlist: a ticked
            box is a visible widget, like the permission boxes above. Always
            editable, including on system roles. */}
        <Box sx={{ mt: 3 }}>
          <Typography variant='subtitle2' sx={{ mb: 0.5, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 1 }}>
            <i className='ri-layout-grid-line' style={{ fontSize: '1.1rem' }} />
            {t('rbacPage.widgetVisibility.title')}
            {hiddenWidgets.size > 0 && (
              <Chip size='small' label={t('rbacPage.widgetVisibility.hiddenCount', { count: hiddenWidgets.size })} color='warning' variant='outlined' />
            )}
          </Typography>
          <Typography variant='caption' sx={{ display: 'block', mb: 1, color: 'text.secondary' }}>
            {t('rbacPage.widgetVisibility.desc')}
          </Typography>
          <Paper variant='outlined'>
            {WIDGET_CATEGORIES.map(wcat => {
              const widgets = Object.values(WIDGET_REGISTRY).filter(w => w.category === wcat.id && !w.isSection)

              if (widgets.length === 0) return null
              const catState = widgetCategoryState(hiddenWidgets, widgets.map(w => w.type))
              const isExp = widgetExpanded.has(wcat.id)

              return (
                <Box key={wcat.id}>
                  <Box sx={{ display: 'flex', alignItems: 'center', px: 2, py: 1, bgcolor: 'action.hover', cursor: 'pointer' }} onClick={() => setWidgetExpanded(p => { const n = new Set(p);

 n.has(wcat.id) ? n.delete(wcat.id) : n.add(wcat.id);

return n })}>
                    <IconButton size='small'><i className={isExp ? 'ri-arrow-down-s-line' : 'ri-arrow-right-s-line'} /></IconButton>
                    <i className={wcat.icon} style={{ margin: '0 8px' }} />
                    <Typography variant='subtitle2' sx={{ flex: 1 }}>{t(`dashboard.categories.${wcat.id}`, { defaultValue: wcat.name })}</Typography>
                    <Chip size='small' label={`${catState.visible}/${catState.total}`} color={catState.checked ? 'primary' : 'warning'} variant='outlined' sx={{ mr: 1 }} />
                    <Checkbox checked={catState.checked} indeterminate={catState.indeterminate} onChange={() => toggleWidgetCat(wcat.id)} onClick={e => e.stopPropagation()} size='small' />
                  </Box>
                  <Collapse in={isExp}>
                    <List dense disablePadding>
                      {widgets.map(w => {
                        const widgetNameKey = w.type.replace(/-([a-z])/g, (m, c) => c.toUpperCase())
                        const widgetName = t(`dashboard.widgetNames.${widgetNameKey}`, { defaultValue: w.name })
                        const widgetDesc = t(`dashboard.widgetDescs.${widgetNameKey}`, { defaultValue: w.description })

                        return (
                          <ListItem key={w.type} sx={{ pl: 6, borderBottom: '1px solid', borderColor: 'divider' }}>
                            <ListItemIcon sx={{ minWidth: 32 }}><i className={w.icon} style={{ fontSize: '1.1rem', opacity: 0.7 }} /></ListItemIcon>
                            <ListItemText primary={widgetName} secondary={widgetDesc} />
                            <ListItemSecondaryAction><Checkbox checked={!hiddenWidgets.has(w.type)} onChange={() => toggleWidget(w.type)} size='small' /></ListItemSecondaryAction>
                          </ListItem>
                        )
                      })}
                    </List>
                  </Collapse>
                </Box>
              )
            })}
          </Paper>
        </Box>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>{t('common.cancel')}</Button>
        <Button variant='contained' onClick={() => void handleSave()} disabled={loading}>{loading ? t('common.saving') : isEdit ? t('common.update') : t('common.create')}</Button>
      </DialogActions>
      <RevokeAssignmentsDialog
        open={revoked !== null}
        roleName={name}
        revoked={revoked ?? []}
        loading={loading}
        onCancel={() => setRevoked(null)}
        onConfirm={() => void handleSave(true)}
        t={t}
      />
    </Dialog>
  )
}

// Storage targets for the "storage" scope (issue #921). The inventory payload
// carries clusters, nodes and guests only, so the dialogs attach the rows of
// /api/v1/storage to it as `storages` for buildScopeOptions. Loaded once per
// dialog opening, in parallel with the inventory, and never blocks it.
function useInventoryWithStorages(open: boolean, inventory: any) {
  const [storages, setStorages] = useState<any[] | null>(null)

  useEffect(() => {
    if (!open || storages) return
    let active = true
    fetch('/api/v1/storage')
      .then(res => (res.ok ? res.json() : { data: [] }))
      .then(json => { if (active) setStorages(Array.isArray(json?.data) ? json.data : []) })
      .catch(() => { if (active) setStorages([]) })

    return () => { active = false }
  }, [open, storages])

  return useMemo(() => (inventory ? { ...inventory, storages: storages ?? [] } : inventory), [inventory, storages])
}

// Assignment Dialog avec sélection dynamique des ressources
function AssignmentDialog({ open, onClose, roles, users, assignments = [], tenants = [], enableTenantMgmt = false, currentTenantId = 'default', vdcs = [], onSave, t }) {
  const reauth = useAdminReauth() // MOAVI: 역할 할당을 바꿀 때마다 본인 비밀번호 재확인 (TTA-26-03298 3차 결함 6)
  const [user, setUser] = useState(null)
  const [roleId, setRoleId] = useState('')
  // Provider view: tenant defaults to the session tenant ('default'), but the
  // operator can pick any enabled tenant — the POST body's tenant_id field is
  // honored only when the session is in the provider tenant (server check).
  const [tenantId, setTenantId] = useState<string>(currentTenantId)
  // Default to "inherit" so a new assignment follows the role's default scope
  // (issue #383). The admin can still pick an explicit override.
  const [scopeType, setScopeType] = useState('inherit')
  const [selectedTargets, setSelectedTargets] = useState<string[]>([])
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [searchFilter, setSearchFilter] = useState('')
  // Service-desk role (ui#1336): one assignment across the tenants it is published to.
  const [sdAllTenants, setSdAllTenants] = useState(true)
  const [sdTenantIds, setSdTenantIds] = useState<string[]>([])
  const selectedRole = roles.find((r: any) => r.id === roleId) || null
  const serviceDeskMode = enableTenantMgmt && isServiceDeskRole(selectedRole)

  // Inventory data
  const [inventory, setInventory] = useState<any>(null)
  const [loadingInventory, setLoadingInventory] = useState(false)

  // Charger l'inventaire quand le dialog s'ouvre
  useEffect(() => {
    if (open && !inventory) {
      setLoadingInventory(true)
      fetch('/api/v1/inventory')
        .then(res => res.json())
        .then(data => setInventory(data.data))
        .catch(() => setError(t('errors.loadingError')))
        .finally(() => setLoadingInventory(false))
    }
  }, [open, inventory])

  // Reset quand le dialog s'ouvre
  useEffect(() => {
    if (open) {
      setUser(null)
      setRoleId('')
      setTenantId(currentTenantId)
      setScopeType('inherit')
      setSelectedTargets([])
      setSearchFilter('')
      setError('')
      setSdAllTenants(true)
      setSdTenantIds([])
    }
  }, [open, currentTenantId])

  // Clear the role when switching to a tenant that forbids it. The Select
  // already hides the option visually, but its state value would still ride
  // along on submit — the backend refuses with a 400, but the UX is
  // confusing because the operator no longer sees the role they "have"
  // selected. Resetting forces a re-pick from the filtered list.
  useEffect(() => {
    if (!roleId) return
    if (tenantId !== 'default' && TENANT_FORBIDDEN_ROLE_IDS.has(roleId)) {
      setRoleId('')
    }
  }, [tenantId, roleId])

  // Provider view: a catalogue role is offered only where it is published
  // (ui#1336); a service-desk role is offered whatever the tenant, it carries
  // its own tenant list.
  const offeredRoles = roles.filter((r: any) =>
    isAssignableToTenant(r, tenantId) &&
    (!enableTenantMgmt || isServiceDeskRole(r) || isAssignableFromDialog(r, tenantId)))

  // vdc options are tenant-scoped — a tenant switch invalidates them, so a
  // 'vdc' selection must not survive a tenant change (it would otherwise
  // leave a blank Select value plus stale targets from the old tenant).
  // Keyed on tenantId only (not scopeType) so picking 'vdc' itself doesn't
  // immediately re-trigger this reset.
  useEffect(() => {
    setScopeType(prev => {
      if (prev !== 'vdc') return prev
      setSelectedTargets([])

      return 'inherit'
    })
  }, [tenantId])

  const inventoryWithStorages = useInventoryWithStorages(open, inventory)

  // Construire les options selon le scope type
  const scopeOptions = useMemo(() => {
    // vDC = sugar over pool; options come from the vDC list, NOT from the
    // inventory guests (an empty vDC must be assignable), so this case must
    // run before the inventory guard inside buildScopeOptions can starve it.
    if (scopeType === 'vdc') {
      return buildVdcScopeOptions(vdcs, tenantId)
    }

    return buildScopeOptions(inventoryWithStorages, scopeType, t)
  }, [inventoryWithStorages, scopeType, vdcs, tenantId, t])

  // Conflict detection: the backend already rejects duplicate grants, but
  // surfacing them client-side lets the operator fix the selection in one pass
  // instead of clicking through error toasts. A different role for the same
  // user is not a conflict (issue #1188). Two shapes to detect:
  //  - `globalAlreadyExists`: same (user, tenant, role) global row exists.
  //  - `duplicateTargets`: per-target list of (scope_type, scope_target) that
  //    are already granted, so we can grey them out in the multi-select.
  const conflict = useMemo(() => {
    if (!user?.id || !roleId || !tenantId) {
      return { globalAlreadyExists: false, duplicateTargets: new Set<string>() }
    }
    const sameRole = assignments.filter((a: any) =>
      a.user.id === user.id && (a.tenant_id || 'default') === tenantId && a.role.id === roleId)
    const dupTargets = new Set<string>()
    let globalDup = false
    for (const a of sameRole) {
      if (a.scope_type === 'global') {
        if (scopeType === 'global') globalDup = true
      } else if (a.scope_type === scopeType && a.scope_target) {
        dupTargets.add(a.scope_target)
      }
    }
    return { globalAlreadyExists: globalDup, duplicateTargets: dupTargets }
  }, [assignments, user, roleId, tenantId, scopeType])

  // Toggle sélection d'un élément (les cibles déjà assignées sont neutralisées
  // pour ne pas re-soumettre une combinaison que le backend refuserait).
  const toggleTarget = (id: string) => {
    if (conflict.duplicateTargets.has(id)) return
    setSelectedTargets(prev =>
      prev.includes(id) ? prev.filter(t => t !== id) : [...prev, id]
    )
  }

  // Sélectionner/Désélectionner tout (ignore les cibles déjà assignées).
  const toggleAll = () => {
    const selectable = scopeOptions.filter((o: any) => !conflict.duplicateTargets.has(o.id))
    if (selectedTargets.length === selectable.length) {
      setSelectedTargets([])
    } else {
      setSelectedTargets(selectable.map((o: any) => o.id))
    }
  }

  // Filtrer les options selon la recherche
  const filteredOptions = useMemo(() => {
    if (!searchFilter.trim()) return scopeOptions
    const search = searchFilter.toLowerCase()


return scopeOptions.filter((o: any) =>
      o.label.toLowerCase().includes(search) ||
      o.sublabel?.toLowerCase().includes(search) ||
      o.id.toLowerCase().includes(search)
    )
  }, [scopeOptions, searchFilter])

  // Sauvegarder (créer une assignation par cible sélectionnée)
  const saveServiceDesk = async () => {
    if (!user) return
    if (!sdAllTenants && sdTenantIds.length === 0) {
      setError(t('rbacPage.catalogue.noTenantSelected'))

      return
    }
    setSaving(true)
    setError('')
    try {
      const res = await fetch('/api/v1/rbac/service-desk-assignments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_id: user.id, role_id: roleId, all_tenants: sdAllTenants, tenant_ids: sdAllTenants ? [] : sdTenantIds }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(data.error || t('common.error'))

        return
      }
      onSave()
      onClose()
    } catch {
      setError(t('errors.connectionError'))
    } finally {
      setSaving(false)
    }
  }

  const handleSave = async () => {
    if (!user || !roleId) {
      setError(t('rbacPage.assignPickUserRole'))

return
    }
    if (serviceDeskMode) {
      await saveServiceDesk()

      return
    }

    // global and inherit carry no target — a single assignment is created.
    const scopeHasNoTarget = scopeType === 'global' || scopeType === 'inherit'

    if (!scopeHasNoTarget && selectedTargets.length === 0) {
      setError(t('rbacPage.assignPickTarget'))

return
    }

    // MOAVI: 저장할 때마다 본인 확인 — 이 저장의 요청들은 확인표 하나로 보냄
    const ticket = await reauth.ticket(t('common.add'))
    if (!ticket) return
    const rfetch = fetchWithTicket(ticket)

    setSaving(true)
    setError('')

    try {
      const targets = scopeHasNoTarget ? [null] : selectedTargets
      let successCount = 0
      let errors: string[] = []

      for (const target of targets) {
        const res = await rfetch('/api/v1/rbac/assignments', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            user_id: user.id,
            role_id: roleId,
            // 'vdc' is UI sugar (design §3.8b): it stores as scope_type='pool'
            // + the vDC's pvePoolName as target — the wire format and DB never
            // learn about vDCs, only about the pool they're backed by.
            scope_type: scopeType === 'vdc' ? 'pool' : scopeType,
            scope_target: target,
            // tenant_id is honored server-side only when the caller is in the
            // provider tenant. Sending it from any other context is harmless
            // — the route ignores it and falls back to the session tenant.
            ...(enableTenantMgmt ? { tenant_id: tenantId } : {}),
          })
        })

        const data = await res.json()

        if (res.ok) {
          successCount++
        } else {
          errors.push(data.error || t('common.error'))
        }
      }

      if (successCount > 0) {
        onSave()

        if (errors.length === 0) {
          onClose()
        } else {
          setError(`${successCount} / ${errors.length} ${t('common.error')}`)
        }
      } else {
        setError(errors[0] || t('common.error'))
      }
    } catch {
      setError(t('errors.connectionError'))
    } finally {
      setSaving(false)
    }
  }

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'online': case 'running': return 'success'
      case 'offline': case 'stopped': return 'error'
      case 'degraded': case 'paused': return 'warning'
      default: return 'default'
    }
  }

  return (
    <Dialog scroll="body" open={open} onClose={onClose} maxWidth='sm' fullWidth>
      <DialogTitle sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
        <i className='ri-user-add-line' />
        {t('common.add')}
      </DialogTitle>
      <DialogContent>
        {error && <Alert severity='error' sx={{ mb: 2 }}>{error}</Alert>}

        {/* Sélection utilisateur */}
        <Autocomplete
          options={users}
          getOptionLabel={(u: any) => `${u.email}${u.name ? ` (${u.name})` : ''}`}
          value={user}
          onChange={(_, v) => setUser(v)}
          renderInput={p => <TextField {...p} label={t('navigation.users')} required sx={{ mt: 2 }} />}
          renderOption={(props, option: any) => (
            <li {...props} key={option.id}>
              <Box>
                <Typography variant='body2'>{option.email}</Typography>
                {option.name && <Typography variant='caption' sx={{ color: 'text.secondary' }}>{option.name}</Typography>}
              </Box>
            </li>
          )}
        />

        {/* Tenant (provider view only) — scopes the assignment to a specific
            membership. Required because a user with memberships in multiple
            tenants can hold a different role in each, and the backend stores
            them as separate RbacUserRole rows keyed on tenantId. */}
        {enableTenantMgmt && !serviceDeskMode && (
          <FormControl fullWidth sx={{ mt: 2 }}>
            <InputLabel>{t('vdc.tenant')}</InputLabel>
            <Select value={tenantId} label={t('vdc.tenant')} onChange={e => setTenantId(e.target.value)}>
              {tenants.map((tn: any) => (
                <MenuItem key={tn.id} value={tn.id}>
                  <Typography variant='body2'>{tn.name}</Typography>
                </MenuItem>
              ))}
            </Select>
          </FormControl>
        )}

        {/* Sélection rôle (filtré par tenant cible : les rôles "global"
            legacy (operator, vm_admin, viewer, vm_user) ne sortent que sur
            le tenant provider pour éviter d'exposer DRS / Site Recovery /
            Network / Resources à un opérateur tenant). */}
        <FormControl fullWidth sx={{ mt: 2 }}>
          <InputLabel>{t('rbac.title')}</InputLabel>
          <Select value={roleId} label={t('rbac.title')} onChange={e => setRoleId(e.target.value)}>
            {offeredRoles.map((r: any) => (
                <MenuItem key={r.id} value={r.id}>
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                    <Box sx={{ width: 12, height: 12, borderRadius: '50%', bgcolor: r.color }} />
                    {r.name}
                    {r.is_system && <Chip label={t('rbacPage.systemRole')} size='small' sx={{ height: 18, fontSize: '0.7rem' }} />}
                    {r.audience && r.audience !== 'provider' && (
                      <Chip
                        size='small'
                        variant='outlined'
                        color='primary'
                        icon={<i className={AUDIENCE_ICONS[r.audience as RoleAudience]} style={{ fontSize: 12 }} />}
                        label={t(AUDIENCE_LABEL_KEYS[r.audience as RoleAudience])}
                        sx={{ height: 18, fontSize: '0.7rem' }}
                      />
                    )}
                  </Box>
                </MenuItem>
              ))}
          </Select>
        </FormControl>

        {serviceDeskMode && (
          <Box sx={{ mt: 2 }}>
            <ServiceDeskTargetEditor
              allTenants={sdAllTenants}
              onAllTenantsChange={setSdAllTenants}
              tenantIds={sdTenantIds}
              onTenantIdsChange={setSdTenantIds}
              publishedTenants={publishedTenantOptions(selectedRole, tenants)}
              disabled={saving}
              t={t}
            />
          </Box>
        )}

        {/* Scope: a service-desk assignment always follows the role's default scope. */}
        {!serviceDeskMode && (<>
        {/* Sélection scope type */}
        <FormControl fullWidth sx={{ mt: 2 }}>
          <InputLabel>{t('rbacPage.scope')}</InputLabel>
          <Select
            value={scopeType}
            label={t('rbacPage.scope')}
            onChange={e => { setScopeType(e.target.value); setSelectedTargets([]) }}
          >
            <MenuItem value='inherit'>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                <i className='ri-links-line' style={{ color: 'var(--mui-palette-success-main)' }} />
                <Box>
                  <Typography variant='body2'>{t('rbac.scopes.inherit')}</Typography>
                  <Typography variant='caption' sx={{ color: 'text.secondary' }}>{t('rbacPage.defaultScope.desc')}</Typography>
                </Box>
              </Box>
            </MenuItem>
            <MenuItem value='global'>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                <i className='ri-global-line' style={{ color: 'color-mix(in srgb, #6366f1 85%, var(--mui-palette-text-primary))' }} />
                <Box>
                  <Typography variant='body2'>{t('rbacPage.globalScope')}</Typography>
                  <Typography variant='caption' sx={{ color: 'text.secondary' }}>{t('rbacPage.accessAllResources')}</Typography>
                </Box>
              </Box>
            </MenuItem>
            <MenuItem value='connection'>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                <i className='ri-server-line' style={{ color: 'color-mix(in srgb, #8b5cf6 80%, var(--mui-palette-text-primary))' }} />
                <Box>
                  <Typography variant='body2'>{t('rbacPage.clusterConnection')}</Typography>
                  <Typography variant='caption' sx={{ color: 'text.secondary' }}>{t('rbacPage.limitedToClusters')}</Typography>
                </Box>
              </Box>
            </MenuItem>
            <MenuItem value='node'>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                <i className='ri-computer-line' style={{ color: 'var(--mui-palette-warning-main)' }} />
                <Box>
                  <Typography variant='body2'>{t('rbacPage.nodeScope')}</Typography>
                  <Typography variant='caption' sx={{ color: 'text.secondary' }}>{t('rbacPage.limitedToNodes')}</Typography>
                </Box>
              </Box>
            </MenuItem>
            <MenuItem value='vm'>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                <i className='ri-instance-line' style={{ color: 'var(--mui-palette-success-main)' }} />
                <Box>
                  <Typography variant='body2'>{t('rbacPage.vmContainer')}</Typography>
                  <Typography variant='caption' sx={{ color: 'text.secondary' }}>{t('rbacPage.limitedToVmsCts')}</Typography>
                </Box>
              </Box>
            </MenuItem>
            <MenuItem value='tag'>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                <i className='ri-price-tag-3-line' style={{ color: 'color-mix(in srgb, #ec4899 75%, var(--mui-palette-text-primary))' }} />
                <Box>
                  <Typography variant='body2'>{t('rbacPage.tagScope')}</Typography>
                  <Typography variant='caption' sx={{ color: 'text.secondary' }}>{t('rbacPage.limitedToTag')}</Typography>
                </Box>
              </Box>
            </MenuItem>
            <MenuItem value='pool'>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                <i className='ri-folder-shared-line' style={{ color: 'var(--mui-palette-info-main)' }} />
                <Box>
                  <Typography variant='body2'>{t('rbacPage.poolScope')}</Typography>
                  <Typography variant='caption' sx={{ color: 'text.secondary' }}>{t('rbacPage.limitedToPool')}</Typography>
                </Box>
              </Box>
            </MenuItem>
            <MenuItem value='storage'>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                <i className='ri-hard-drive-3-line' style={{ color: 'var(--mui-palette-warning-main)' }} />
                <Box>
                  <Typography variant='body2'>{t('rbacPage.storageScope')}</Typography>
                  <Typography variant='caption' sx={{ color: 'text.secondary' }}>{t('rbacPage.limitedToStorage')}</Typography>
                </Box>
              </Box>
            </MenuItem>
            {buildVdcScopeOptions(vdcs, tenantId).length > 0 && (
              <MenuItem value='vdc'>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                  <i className='ri-cloud-line' style={{ color: 'var(--mui-palette-info-main)' }} />
                  <Box>
                    <Typography variant='body2'>{t('rbacPage.vdcScope')}</Typography>
                    <Typography variant='caption' sx={{ color: 'text.secondary' }}>{t('rbacPage.limitedToVdc')}</Typography>
                  </Box>
                </Box>
              </MenuItem>
            )}
          </Select>
        </FormControl>

        {/* Conflict notices — surface what the backend would refuse before
            the operator clicks Save, so they can fix the selection in one go
            instead of round-tripping through error toasts. */}
        {user && conflict.globalAlreadyExists && (
          <Alert severity='warning' sx={{ mt: 2 }} icon={<i className='ri-error-warning-line' />}>
            {t('rbacPage.duplicateGlobalAssignment', {
              defaultValue: 'This user already has this role on every resource (global) for this tenant.',
            })}
          </Alert>
        )}

        {/* Sélection des ressources */}
        {scopeType !== 'global' && scopeType !== 'inherit' && (
          <Box sx={{ mt: 2 }}>
            <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1 }}>
              <Typography variant='subtitle2'>
                {t('rbacPage.selectResources')} ({selectedTargets.length}/{scopeOptions.length})
              </Typography>
              <Button size='small' onClick={toggleAll}>
                {selectedTargets.length === scopeOptions.length ? (t('rbacPage.deselectAll')) : (t('rbacPage.selectAll'))}
              </Button>
            </Box>

            {/* Champ de recherche */}
            <TextField
              fullWidth
              size='small'
              placeholder={t('rbacPage.searchResource')}
              value={searchFilter}
              onChange={e => setSearchFilter(e.target.value)}
              sx={{ mb: 1 }}
              InputProps={{
                startAdornment: <i className='ri-search-line' style={{ marginRight: 8, opacity: 0.5 }} />
              }}
            />

            {loadingInventory ? (
              <Box sx={{ display: 'flex', justifyContent: 'center', py: 4 }}>
                <Typography variant='body2' sx={{ color: 'text.secondary' }}>{t('rbacPage.loadingInventory')}</Typography>
              </Box>
            ) : scopeOptions.length === 0 ? (
              <Alert severity='warning'>{t('rbacPage.noResourceAvailable')}</Alert>
            ) : filteredOptions.length === 0 ? (
              <Alert severity='info'>{t('rbacPage.noResultsFor', { query: searchFilter })}</Alert>
            ) : (
              <Paper variant='outlined'>
                <List dense disablePadding>
                  {filteredOptions.map((option: any) => {
                    const alreadyAssigned = conflict.duplicateTargets.has(option.id)
                    return (
                    <ListItem
                      key={option.id}
                      sx={{
                        borderBottom: '1px solid',
                        borderColor: 'divider',
                        cursor: alreadyAssigned ? 'not-allowed' : 'pointer',
                        opacity: alreadyAssigned ? 0.45 : 1,
                        '&:hover': { bgcolor: alreadyAssigned ? undefined : 'action.hover' }
                      }}
                      onClick={() => toggleTarget(option.id)}
                    >
                      <ListItemIcon sx={{ minWidth: 36 }}>
                        <Checkbox
                          checked={selectedTargets.includes(option.id)}
                          size='small'
                          disabled={alreadyAssigned}
                          onClick={e => e.stopPropagation()}
                          onChange={() => toggleTarget(option.id)}
                        />
                      </ListItemIcon>
                      <ListItemIcon sx={{ minWidth: 32 }}>
                        <i className={option.icon} style={{ fontSize: 18, opacity: 0.7 }} />
                      </ListItemIcon>
                      <ListItemText
                        primary={
                          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                            <Typography variant='body2' sx={{ fontWeight: 500 }}>{option.label}</Typography>
                            {option.status && (
                              <Chip
                                label={option.status}
                                size='small'
                                color={getStatusColor(option.status) as any}
                                sx={{ height: 18, fontSize: '0.7rem' }}
                              />
                            )}
                            {alreadyAssigned && (
                              <Chip
                                label={t('rbacPage.alreadyAssigned', { defaultValue: 'Already assigned' })}
                                size='small'
                                variant='outlined'
                                sx={{ height: 18, fontSize: '0.7rem' }}
                              />
                            )}
                          </Box>
                        }
                        secondary={option.sublabel}
                      />
                    </ListItem>
                  )})}
                </List>
              </Paper>
            )}
          </Box>
        )}

        {scopeType === 'inherit' && (
          <Alert severity='info' sx={{ mt: 2 }} icon={<i className='ri-links-line' />}>
            {t('rbacPage.defaultScope.desc')}
          </Alert>
        )}

        {scopeType === 'global' && (
          <Alert severity='info' sx={{ mt: 2 }}>
            {/* Translation contains <strong>…</strong> as inline rich text.
                next-intl's `t.rich` substitutes the tag with the React node we
                provide — keeps formatting intent without resorting to HTML
                injection. Tenant context: "all resources" really means "every
                resource the tenant's vDC exposes", because the vDC gate denies
                out-of-scope infra downstream of RBAC. */}
            {t.rich(tenantId === 'default' ? 'rbacPage.userHasRoleOnAll' : 'rbacPage.userHasRoleOnAllVdc', {
              strong: (chunks: any) => <strong>{chunks}</strong>,
            })}
          </Alert>
        )}
        </>)}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>{t('common.cancel')}</Button>
        <Button
          variant='contained'
          onClick={handleSave}
          disabled={
            saving ||
            !user ||
            !roleId ||
            (!serviceDeskMode && scopeType === 'global' && conflict.globalAlreadyExists) ||
            (!serviceDeskMode && scopeType !== 'global' && scopeType !== 'inherit' && selectedTargets.length === 0)
          }
        >
          {saving ? t('common.saving') : selectedTargets.length > 1 ? `${t('common.save')} (${selectedTargets.length})` : t('common.save')}
        </Button>
      </DialogActions>
      {reauth.dialog}
    </Dialog>
  )
}

// Delete Dialog
function DeleteDialog({ open, onClose, title, message, onConfirm, loading, t, errors = [] as string[] }) {
  return (
    <Dialog scroll="body" open={open} onClose={onClose}>
      <DialogTitle>{title}</DialogTitle>
      <DialogContent>
        <Typography>{message}</Typography>
        {/* 실패 사유는 창 뒤가 아니라 창 안에 */}
        {errors.length > 0 && (
          <Alert severity='error' sx={{ mt: 2 }} data-testid='rbac-delete-errors'>
            {errors.length === 1 ? errors[0] : <Box component='ul' sx={{ m: 0, pl: 2 }}>{errors.map((e, i) => <li key={i}>{e}</li>)}</Box>}
          </Alert>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>{t('common.cancel')}</Button>
        <Button variant='contained' color='error' onClick={onConfirm} disabled={loading}>{loading ? (t('common.deleting')) : (t('common.delete'))}</Button>
      </DialogActions>
    </Dialog>
  )
}

// Roles Tab
function RolesTab({
  fold,
  kind,
  setKind,
  roles,
  categories,
  onRefresh,
  t,
  tenants = [] as TenantOption[],
  enableTenantMgmt = false,
  currentTenantId = 'default'
}: any) {
  // Only super admins may author or mutate roles — the backend enforces the
  // same rule (POST/PATCH/DELETE /api/v1/rbac/roles). Tenant admins get a
  // read-only surface.
  const { isAdmin: isSuperAdmin } = useRBAC()
  const [dialogOpen, setDialogOpen] = useState(false)
  const [selected, setSelected] = useState(null)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [toDelete, setToDelete] = useState(null)
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState('')
  const [error, setError] = useState('')
  const [connNames, setConnNames] = useState({})

  // Connection id -> name so the default-scope chips show the connection name
  // instead of its opaque id (issue #383). Lighter than the full inventory the
  // dialogs load: the card only needs to resolve connection scopes.
  useEffect(() => {
    let active = true
    fetch('/api/v1/connections?type=pve')
      .then(r => r.json())
      .then(d => {
        if (!active) return
        const map = {}
        for (const c of d?.data ?? []) if (c?.id) map[c.id] = c.name || c.id
        setConnNames(map)
      })
      .catch(() => {})

    return () => {
      active = false
    }
  }, [])

  // Map permission id -> its category, so a role's permissions can be
  // summarised by area (e.g. "VM 13") instead of listing individual names.
  const permCat = useMemo(() => {
    const m = {}
    for (const cat of categories || []) for (const p of cat.permissions || []) m[p.id] = cat

    return m
  }, [categories])

  const catCounts = useCallback(
    role => {
      const counts = new Map()
      for (const p of role.permissions) {
        const cat = permCat[p.id]
        const id = cat?.id ?? p.name.split('.')[0]
        const entry = counts.get(id) || {
          id,
          label: cat ? t(`rbac.categories.${cat.id}`, { defaultValue: cat.label }) : id,
          count: 0
        }
        entry.count++
        counts.set(id, entry)
      }

      return Array.from(counts.values()).sort((a, b) => b.count - a.count)
    },
    [permCat, t]
  )

  const handleDelete = async () => {
    if (!toDelete) return
    setDeleting(true)
    setDeleteError('')

    try {
      const res = await fetch(`/api/v1/rbac/roles/${toDelete.id}`, { method: 'DELETE' })
      const failure = await readFailure(res, roleDeleteErrorText, t)

      // 거절되면 창을 열어 둔 채 창 안에 사유를 보여 줌
      if (failure) {
        setDeleteError(failure)
        return
      }

      setDeleteOpen(false)
      onRefresh()
    } catch {
      setDeleteError(t('errors.connectionError'))
    } finally {
      setDeleting(false)
    }
  }

  const g = useTranslations('securityGlance')
  const [query, setQuery] = useState('')
  const [inspect, setInspect] = useState<any>(null)
  const name = r => (r.is_system ? t('rbac.roles.' + r.id, { defaultValue: r.name }) : r.name)
  const description = r =>
    r.is_system ? t('rbac.roleDesc.' + r.id, { defaultValue: r.description || '' }) : r.description
  const audience = r =>
    r.audience
      ? currentTenantId === 'default'
        ? t(AUDIENCE_LABEL_KEYS[r.audience as RoleAudience])
        : t('rbacPage.catalogue.catalogueChip')
      : r.is_system
        ? t('rbacPage.systemRole')
        : g('custom')
  const visible = roles.filter(
    r =>
      (!kind || (kind === 'unused' ? r.user_count === 0 : kind === 'system' ? r.is_system : !r.is_system)) &&
      [name(r), description(r), audience(r)].join(' ').toLowerCase().includes(query.trim().toLowerCase())
  )
  return (
    <Panel
      {...fold}
      icon='shield-user'
      title={g('roleList')}
      count={visible.length}
      tools={
        <>
          <Search label={g('findRole')} value={query} set={setQuery} />
          <Pick
            label={g('category')}
            value={kind}
            set={setKind}
            options={{ '': g('allRoles'), system: t('rbacPage.systemRole'), custom: g('custom'), unused: g('unused') }}
          />
          <Tool
            label={g('reset')}
            icon='arrow-go-back'
            onClick={() => {
              setQuery('')
              setKind('')
            }}
          />
          {isSuperAdmin && (
            <Action
              label={g('newRole')}
              icon='add'
              onClick={() => {
                setSelected(null)
                setDialogOpen(true)
              }}
            />
          )}
        </>
      }
    >
      {error && (
        <Alert severity='error' onClose={() => setError('')}>
          {error}
        </Alert>
      )}
      <table className='sg-table'>
        <thead>
          <tr>
            <th style={{ width: '19%' }}>{g('role')}</th>
            <th style={{ width: '25%' }}>{g('description')}</th>
            <th>{g('category')}</th>
            <th>{g('user')}</th>
            <th>{g('permissions')}</th>
            <th>{t('rbacPage.defaultScope.title')}</th>
            <th>{g('manage')}</th>
          </tr>
        </thead>
        <tbody>
          {visible.map(role => (
            <tr key={role.id}>
              <td data-label={g('role')}>
                <Chip
                  size='small'
                  label={name(role)}
                  sx={{ color: moaviText(role.color), bgcolor: alpha(role.color, 0.13) }}
                />
              </td>
              <td data-label={g('description')}>{description(role)}</td>
              <td data-label={g('category')}>
                {audience(role)}
                {enableTenantMgmt && (role.audience === 'service_desk' || role.audience === 'tenant') && (
                  <Tooltip
                    title={
                      role.publish_all
                        ? ''
                        : (role.published_tenants || [])
                            .map((id: string) => tenants.find((tn: TenantOption) => tn.id === id)?.name || id)
                            .join(', ')
                    }
                  >
                    <span>
                      &nbsp;·&nbsp;
                      {role.publish_all
                        ? t('rbacPage.catalogue.publishedToAll')
                        : t('rbacPage.catalogue.publishedTo', { count: (role.published_tenants || []).length })}
                    </span>
                  </Tooltip>
                )}
                {enableTenantMgmt && !role.audience && (role.published_tenants || []).length > 0 && (
                  <Tooltip title={t('rbacPage.catalogue.legacyPublishedHint')}>
                    <span>
                      &nbsp;·&nbsp;{t('rbacPage.catalogue.legacyPublished', { count: role.published_tenants.length })}
                    </span>
                  </Tooltip>
                )}
              </td>
              <td data-label={g('user')}>{role.user_count ?? g('missing')}</td>
              <td data-label={g('permissions')}>
                <button className='sg-link' onClick={() => setInspect(role)}>
                  {role.permissions.length} ›
                </button>
              </td>
              <td data-label={t('rbacPage.defaultScope.title')}>
                {role.default_scopes?.map(s => formatScopeTarget(connNames, s.scopeType, s.scopeTarget)).join(', ') ||
                  t('rbac.scopes.global')}
              </td>
              <td data-label={g('manage')}>
                {isSuperAdmin && (role.is_system || role.tenant_id === currentTenantId) && (
                  <>
                    <Tool
                      icon={role.is_system ? 'eye' : 'edit'}
                      label={role.is_system ? t('common.view') : t('common.edit')}
                      onClick={() => {
                        setSelected(role)
                        setDialogOpen(true)
                      }}
                    />
                    {!role.is_system && (
                      <Tool
                        icon='delete-bin'
                        label={t('common.delete')}
                        onClick={() => {
                          setToDelete(role)
                          setDeleteError('')
                          setDeleteOpen(true)
                        }}
                      />
                    )}
                  </>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {!visible.length && <div className='sg-empty'>{g('empty')}</div>}
      {inspect && (
        <Popup title={name(inspect)} onClose={() => setInspect(null)}>
          {catCounts(inspect).map(c => (
            <div key={c.id}>
              <b>
                {c.label} · {c.count}
              </b>
              <p>
                {inspect.permissions
                  .filter(p => (permCat[p.id]?.id ?? p.name.split('.')[0]) === c.id)
                  .map(p => p.name)
                  .join(', ')}
              </p>
            </div>
          ))}
        </Popup>
      )}
      <RoleDialog
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        role={selected}
        categories={categories}
        onSave={onRefresh}
        t={t}
        roles={roles}
        tenants={tenants}
        enableTenantMgmt={enableTenantMgmt}
      />
      <DeleteDialog
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        title={t('rbacPage.deleteRole')}
        message={t('rbacPage.deleteRoleConfirm', { name: toDelete?.name })}
        onConfirm={handleDelete}
        loading={deleting}
        t={t}
        errors={deleteError ? [deleteError] : []}
      />
    </Panel>
  )
}

// Assignments Tab avec regroupement par utilisateur/rôle/tenant/scope_type
function Permissions({ fold, categories, t }: any) {
  const g = useTranslations('securityGlance')
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('')
  const [risk, setRisk] = useState('')
  const label = c => t('rbac.categories.' + c.id, { defaultValue: c.label })
  const visible = categories
    .filter(c => !category || category === c.id)
    .map(c => ({
      ...c,
      permissions: c.permissions.filter(
        p =>
          (!risk || p.is_dangerous) &&
          [p.id, p.name, permDescText(t, p)].join(' ').toLowerCase().includes(query.trim().toLowerCase())
      )
    }))
    .filter(c => c.permissions.length)
  return (
    <Panel
      {...fold}
      title={g('permList')}
      icon='key'
      count={visible.reduce((n, c) => n + c.permissions.length, 0)}
      tools={
        <>
          <Search label={g('findPerm')} value={query} set={setQuery} />
          <Pick
            label={g('category')}
            value={category}
            set={setCategory}
            options={{ '': g('allCategories'), ...Object.fromEntries(categories.map(c => [c.id, label(c)])) }}
          />
          <Pick
            label={g('permissions')}
            value={risk}
            set={setRisk}
            options={{ '': g('permissions'), danger: g('risky') }}
          />
          <Tool
            icon='arrow-go-back'
            label={g('reset')}
            onClick={() => {
              setQuery('')
              setCategory('')
              setRisk('')
            }}
          />
        </>
      }
    >
      {visible.map(c => (
        <div key={c.id}>
          <Box sx={{ px: 4, py: 2, bgcolor: 'action.hover' }}>
            <strong>
              {label(c)} · {c.permissions.length}
            </strong>
          </Box>
          <table className='sg-table sg-compact'>
            <tbody>
              {c.permissions.map(p => (
                <tr key={p.id}>
                  <td style={{ width: '35%' }}>
                    {p.name}
                    {p.name !== p.id && <small> · {p.id}</small>}
                  </td>
                  <td>{permDescText(t, p)}</td>
                  <td style={{ width: '17%' }}>{p.is_dangerous && <Tag tone='amber'>{g('risky')}</Tag>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
      {!visible.length && <div className='sg-empty'>{g('empty')}</div>}
    </Panel>
  )
}
function AssignmentsTab({
  updated,
  complete,
  categories,
  permissions,
  assignments,
  roles,
  users,
  tenants = [] as TenantOption[],
  enableTenantMgmt = false,
  currentTenantId = 'default',
  vdcs = [] as any[],
  serviceDeskAssignments = [] as ServiceDeskAssignmentWire[],
  onRefresh,
  t
}: any) {
  const reauth = useAdminReauth() // MOAVI: 역할 할당을 바꿀 때마다 본인 비밀번호 재확인 (TTA-26-03298 3차 결함 6)
  const dateLocale = getDateLocale(useLocale())
  const { data: session } = useSession()
  const currentUserId = session?.user?.id
  // pvePoolName -> vDC name, so pool-scoped assignments that are really a
  // vDC (the RBAC UI sugar) render "vDC: <name>" instead of the raw pool.
  const vdcNameByPool = useMemo(() => buildVdcNameByPool(vdcs), [vdcs])
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editDialogOpen, setEditDialogOpen] = useState(false)
  const [toEdit, setToEdit] = useState<any>(null)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [toDelete, setToDelete] = useState<any>(null)
  const [deleting, setDeleting] = useState(false)
  const [revokeErrors, setRevokeErrors] = useState<string[]>([])
  const [filter, setFilter] = useState('')
  const [page, setPage] = useState(0)
  const [perPage, setPerPage] = useState(PAGE_SIZES[0])
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [sdEdit, setSdEdit] = useState<ServiceDeskAssignmentWire | null>(null)

  const toggleUser = (userId: string) =>
    setExpanded(prev => {
      const next = new Set(prev)
      if (next.has(userId)) next.delete(userId)
      else next.add(userId)
      return next
    })

  // Regrouper les assignations par user_id + role_id + tenant_id + scope_type.
  // Including tenant_id in the key keeps per-tenant rows separate in provider
  // view — a user holding tenant_admin on tenant-1 AND tenant_viewer on
  // tenant-2 must show as two rows, not one collapsed entry with mixed targets.
  const groupedAssignments = useMemo(() => {
    const groups = new Map<string, any>()

    assignments.forEach((a: any) => {
      // Provider view: the per-tenant rows of a service-desk assignment are
      // shown once, as the assignment itself (below).
      if (enableTenantMgmt && a.managed_by === 'service_desk') return
      const tenantId = a.tenant_id || 'default'
      const key = `${a.user.id}:${a.role.id}:${tenantId}:${a.scope_type}:${a.managed_by || ''}`

      if (!groups.has(key)) {
        groups.set(key, {
          id: key,
          user: a.user,
          role: a.role,
          tenant_id: tenantId,
          tenant_name: a.tenant_name || null,
          scope_type: a.scope_type,
          scope_targets: [],
          assignments: [],
          granted_at: a.granted_at,
          granted_by_email: a.granted_by_email,
          managed_by: a.managed_by || null
        })
      }

      const group = groups.get(key)

      if (a.scope_target) {
        group.scope_targets.push(a.scope_target)
      }

      group.assignments.push(a)

      // Garder la date la plus récente
      if (new Date(a.granted_at) > new Date(group.granted_at)) {
        group.granted_at = a.granted_at
        group.granted_by_email = a.granted_by_email
      }
    })

    // One group per service-desk assignment (ui#1336), whatever the number of tenants it reaches.
    const sdGroups = enableTenantMgmt
      ? serviceDeskAssignments.map(sd => ({
          id: `sd:${sd.id}`,
          user: sd.user,
          role: { ...sd.role, is_system: false },
          tenant_id: '__service_desk__',
          tenant_name: sd.tenants.map(tn => tn.name).join(', '),
          scope_type: 'inherit',
          scope_targets: [],
          assignments: [],
          granted_at: sd.granted_at,
          granted_by_email: sd.granted_by_email,
          sd
        }))
      : []

    return [...Array.from(groups.values()), ...sdGroups]
  }, [assignments, serviceDeskAssignments, enableTenantMgmt])

  // One table row per user (issue #1188): a user holding several roles
  // unfolds into one sub-row per group instead of repeating the user.
  const userRows = useMemo(() => {
    const byUser = new Map<string, { id: string; user: any; groups: any[] }>()
    for (const group of groupedAssignments) {
      const row = byUser.get(group.user.id)
      if (row) row.groups.push(group)
      else byUser.set(group.user.id, { id: group.user.id, user: group.user, groups: [group] })
    }
    return Array.from(byUser.values())
  }, [groupedAssignments])

  const g = useTranslations('securityGlance')
  const { isAdmin } = useRBAC()
  const { status } = useLicense()
  const cards = useCards('assignments,roles,permissions')
  const [createRole, setCreateRole] = useState(false)
  const [kind, setKind] = useState('')
  const [by, setBy] = useState('user')
  const [role, setRole] = useState('')
  const [scope, setScope] = useState('')
  const name = r => (r.is_system ? t('rbac.roles.' + r.id, { defaultValue: r.name }) : r.name)
  const multi = userRows.filter(r => new Set(r.groups.map(x => x.role.id)).size > 1)
  const unused = roles.filter(r => r.user_count === 0).length
  const raw = groupedAssignments.reduce((n, r) => n + (r.sd ? 1 : r.assignments.length), 0)
  const groups = groupedAssignments.length
  const scopeCount = (...types: string[]) => groupedAssignments.filter(r => types.includes(r.scope_type)).length
  const globalCount = scopeCount('global')
  const filteredGroups = groupedAssignments.filter(
    r =>
      (!role || role === r.role.id) &&
      (!scope || scope === r.scope_type) &&
      (by !== 'multiple' || multi.some(m => m.id === r.user.id)) &&
      [
        r.user.email,
        r.user.name,
        enableTenantMgmt ? r.tenant_name : '',
        name(r.role),
        ...r.scope_targets,
        ...r.scope_targets.map(k => vdcNameByPool.get(k))
      ]
        .join(' ')
        .toLowerCase()
        .includes(filter.trim().toLowerCase())
  )
  const buckets = new Map<string, any>()
  for (const r of filteredGroups) {
    const id = by === 'role' ? r.role.id : by === 'tenant' ? r.tenant_id : r.user.id
    if (!buckets.has(id)) buckets.set(id, { id, user: r.user, groups: [] })
    buckets.get(id).groups.push(r)
  }
  const filtered = Array.from(buckets.values())
  const isUser = by === 'user' || by === 'multiple'
  function reset(next = 'user', scopeType = '') {
    setFilter('')
    setScope(scopeType)
    setRole('')
    setPage(0)
    setBy(next)
    setExpanded(new Set())
  }
  function jump(next = 'user', scopeType = '') {
    reset(next, scopeType)
    cards.go('assignments')
  }
  const openRoles = (unusedOnly = false) => {
    setKind(unusedOnly ? 'unused' : '')
    cards.go('roles')
  }
  // All users are available for assignment (a user can have multiple roles)
  const availableUsers = users

  // Supprimer un groupe entier (toutes les assignations du groupe)
  const handleDeleteGroup = async () => {
    if (!toDelete) return
    // MOAVI: 회수할 때마다 본인 확인 — 이 회수의 요청들은 확인표 하나로 보냄
    const ticket = await reauth.ticket(t('common.delete'))
    if (!ticket) return
    const rfetch = fetchWithTicket(ticket)
    setDeleting(true)
    setRevokeErrors([])
    const failures: string[] = []
    // 여러 건이면 어느 리소스에서 실패했는지 앞에 붙임
    const label = (a: any) => (toDelete.assignments.length > 1 && a.scope_target ? `${a.scope_target}: ` : '')

    try {
      if (toDelete.sd) {
        // The service-desk assignment, and every row it owns, in one call.
        const res = await fetch(`/api/v1/rbac/service-desk-assignments/${toDelete.sd.id}`, { method: 'DELETE' })
        const failure = await readFailure(res, revokeErrorText, t)

        if (failure) failures.push(failure)
      }
      // Supprimer toutes les assignations du groupe
      for (const assignment of toDelete.assignments) {
        try {
          const res = await rfetch(`/api/v1/rbac/assignments/${assignment.id}`, { method: 'DELETE' })
          const failure = await readFailure(res, revokeErrorText, t)

          if (failure) failures.push(label(assignment) + failure)
        } catch {
          failures.push(label(assignment) + t('errors.connectionError'))
        }
      }
    } catch {
      failures.push(t('errors.connectionError'))
    } finally {
      setDeleting(false)
    }

    onRefresh()
    // 하나라도 실패하면 창을 열어 둔 채 실패 목록을 보여 줌
    if (failures.length) setRevokeErrors(failures)
    else setDeleteOpen(false)
  }

  const scopeLabels = getScopeLabels(t)

  // Formater l'affichage des ressources
  const formatScopeTargets = (row: any) => {
    if (row.scope_type === 'inherit') return g('defaultScope')
    if (row.scope_type === 'global') {
      return g('allResources')
    }

    const count = row.scope_targets.length

    if (count === 0) return null

    // Tag/pool: display as colored chips
    if (row.scope_type === 'tag' || row.scope_type === 'pool') {
      const color = row.scope_type === 'tag' ? '#ec4899' : '#14b8a6'
      const icon = row.scope_type === 'tag' ? 'ri-price-tag-3-line' : 'ri-folder-shared-line'

      if (count === 1) {
        const target = row.scope_targets[0]
        const vdcName = row.scope_type === 'pool' ? vdcNameByPool.get(target) : undefined

        return (
          <Chip
            icon={
              <i
                className={vdcName ? 'ri-cloud-line' : icon}
                style={{ fontSize: 14, color: moaviText(vdcName ? 'var(--mui-palette-info-main)' : color) }}
              />
            }
            label={vdcName ? `vDC: ${vdcName}` : target}
            size='small'
            variant='outlined'
            sx={{
              height: 22,
              fontSize: '0.75rem',
              borderColor: vdcName ? '#0ea5e9' : color,
              color: moaviText(vdcName ? 'var(--mui-palette-info-main)' : color)
            }}
          />
        )
      }

      return (
        <Tooltip
          title={row.scope_targets
            .map((tgt: string) =>
              row.scope_type === 'pool' && vdcNameByPool.get(tgt) ? `vDC: ${vdcNameByPool.get(tgt)}` : tgt
            )
            .join(', ')}
        >
          <Chip
            icon={<i className={icon} style={{ fontSize: 14, color: moaviText(color) }} />}
            label={`${count} ${row.scope_type === 'tag' ? t('rbacPage.tags') : t('rbacPage.pools')}`}
            size='small'
            variant='outlined'
            sx={{ height: 22, fontSize: '0.75rem', borderColor: color, color: moaviText(color) }}
          />
        </Tooltip>
      )
    }

    if (count === 1) {
      const target = row.scope_targets[0]

      // Extraire un nom lisible du target
      const parts = target.split(':')
      let displayName = target

      if (row.scope_type === 'vm' && parts.length >= 4) {
        displayName = `${parts[2]}/${parts[3]}`
      } else if ((row.scope_type === 'node' || row.scope_type === 'storage') && parts.length >= 2) {
        displayName = parts[1]
      }

      return (
        <Tooltip title={target}>
          <Typography variant='body2' sx={{ fontFamily: 'monospace', fontSize: '0.8rem' }}>
            {displayName.length > 20 ? displayName.slice(0, 20) + '...' : displayName}
          </Typography>
        </Tooltip>
      )
    }

    // Plusieurs ressources
    const countLabelKey: Record<string, string> = {
      vm: 'rbacPage.vmsCts',
      node: 'rbac.scopes.node',
      storage: 'rbacPage.storages'
    }

    return (
      <Tooltip title={row.scope_targets.join('\n')}>
        <Chip
          label={`${count} ${t(countLabelKey[row.scope_type] ?? 'rbac.scopes.connection')}`}
          size='small'
          variant='outlined'
          sx={{ height: 22, fontSize: '0.75rem' }}
        />
      </Tooltip>
    )
  }

  const roleChip = (role: any) => (
    <Chip
      label={role.is_system ? t(`rbac.roles.${role.id}`, { defaultValue: role.name }) : role.name}
      size='small'
      sx={{
        bgcolor: alpha(role.color, 0.15),
        color: moaviText(role.color),
        fontWeight: 600,
        height: 24,
        maxWidth: '100%'
      }}
    />
  )

  const tenantChip = (group: any) => {
    if (group.sd) {
      return (
        <Tooltip title={group.tenant_name || t('rbacPage.catalogue.noTenants')}>
          <Chip
            size='small'
            color='primary'
            variant='outlined'
            icon={<i className='ri-customer-service-2-line' style={{ fontSize: 13 }} />}
            label={
              group.sd.all_tenants
                ? t('rbacPage.catalogue.serviceDeskAllTenantsShort', { count: group.sd.tenants.length })
                : t('rbacPage.catalogue.serviceDeskTenants', { count: group.sd.tenants.length })
            }
            sx={{ height: 22, fontSize: '0.75rem', maxWidth: '100%' }}
          />
        </Tooltip>
      )
    }
    const isProviderTenant = group.tenant_id === 'default'
    return (
      <Chip
        size='small'
        label={group.tenant_name || group.tenant_id}
        color={isProviderTenant ? 'primary' : 'default'}
        variant={isProviderTenant ? 'filled' : 'outlined'}
        sx={{ height: 22, fontSize: '0.75rem', maxWidth: '100%' }}
      />
    )
  }

  const scopeCell = (scopeType: string) => (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, minWidth: 0 }}>
      <i className={scopeIcons[scopeType]} style={{ opacity: 0.6, fontSize: 14 }} />
      <Typography variant='body2' noWrap>
        {scopeLabels[scopeType]}
      </Typography>
    </Box>
  )

  const dateCell = (group: any) => (
    <Typography variant='body2' noWrap sx={{ color: 'text.secondary' }}>
      <span title={stamp(group.granted_at, dateLocale)}>{stamp(group.granted_at, dateLocale, 'short')}</span>
      {group.granted_by_email && (
        <span title={group.granted_by_email}>{' · ' + group.granted_by_email.split('@')[0]}</span>
      )}
    </Typography>
  )

  // Hide edit/delete for your own assignment — the backend refuses
  // self-modification (see /rbac/assignments routes).
  const actionsCell = (group: any) => {
    if (group.user.id === currentUserId) return g('me')
    // Tenant view: a provider service-desk grant is shown, never changed here.
    if (group.managed_by === 'service_desk') {
      return (
        <Box sx={{ display: 'flex', justifyContent: 'flex-end' }}>
          <Tooltip title={t('rbacPage.catalogue.serviceDeskManaged')}>
            <Box
              component='span'
              aria-label={t('rbacPage.catalogue.serviceDeskChip')}
              sx={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                width: 30,
                height: 30,
                color: 'primary.main'
              }}
            >
              <i className='ri-customer-service-2-line' style={{ fontSize: 17 }} />
            </Box>
          </Tooltip>
        </Box>
      )
    }
    return (
      <Box sx={{ display: 'flex', gap: 0, justifyContent: 'flex-end' }}>
        <Tooltip title={t('common.edit')}>
          <IconButton
            size='small'
            onClick={() => {
              if (group.sd) setSdEdit(group.sd)
              else {
                setToEdit(group)
                setEditDialogOpen(true)
              }
            }}
          >
            <i className='ri-edit-line' style={{ fontSize: 16 }} />
          </IconButton>
        </Tooltip>
        <Tooltip title={t('common.delete')}>
          <IconButton
            size='small'
            color='error'
            onClick={() => {
              setToDelete(group)
              setRevokeErrors([])
              setDeleteOpen(true)
            }}
          >
            <i className='ri-delete-bin-line' style={{ fontSize: 16 }} />
          </IconButton>
        </Tooltip>
      </Box>
    )
  }

  // The cells of one grant group, shared by a single-role user row and by
  // each unfolded sub-row of a multi-role user.
  const groupCells = (group: any) => (
    <>
      <TableCell>{roleChip(group.role)}</TableCell>
      {enableTenantMgmt && <TableCell>{tenantChip(group)}</TableCell>}
      <TableCell>{scopeCell(group.scope_type)}</TableCell>
      <TableCell sx={{ overflow: 'hidden' }}>{formatScopeTargets(group)}</TableCell>
      <TableCell>{dateCell(group)}</TableCell>
      <TableCell align='right'>{actionsCell(group)}</TableCell>
    </>
  )

  // Summary cells of a multi-role user row: what the groups share, the
  // per-group detail lives in the sub-rows.
  const summaryCells = (row: any) => {
    const tenantIds = new Set(row.groups.map((g: any) => g.tenant_id))
    const scopeTypes = new Set(row.groups.map((g: any) => g.scope_type))
    const latest = row.groups.reduce((a: any, b: any) => (new Date(b.granted_at) > new Date(a.granted_at) ? b : a))
    const roleCount = new Set(row.groups.map((g: any) => g.role.id)).size
    return (
      <>
        <TableCell>
          <Chip
            label={t('rbacPage.rolesCount', { count: roleCount })}
            size='small'
            variant='outlined'
            sx={{ height: 24, fontWeight: 500 }}
          />
        </TableCell>
        {enableTenantMgmt && (
          <TableCell>
            {tenantIds.size === 1 ? (
              tenantChip(row.groups[0])
            ) : (
              <Chip
                size='small'
                variant='outlined'
                label={t('rbacPage.tenantsCount', { count: tenantIds.size })}
                sx={{ height: 22, fontSize: '0.75rem' }}
              />
            )}
          </TableCell>
        )}
        <TableCell>
          {scopeTypes.size === 1 ? scopeCell(row.groups[0].scope_type) : g('scopeCount', { n: scopeTypes.size })}
        </TableCell>
        <TableCell>
          <button className='sg-link' aria-expanded={expanded.has(row.id)}>
            {g('inspect')}
          </button>
        </TableCell>
        <TableCell>{dateCell(latest)}</TableCell>
        <TableCell />
      </>
    )
  }

  const { rows: pageRows, page: currentPage } = pageOf(filtered, page, perPage)
  const colCount = enableTenantMgmt ? 8 : 7
  const userCell = user => <Person user={user} self={user.id === currentUserId} />
  const scopes = [
    [scopeLabels.inherit, scopeCount('inherit'), 'blue'],
    [scopeLabels.global, globalCount, 'amber'],
    [g('infra'), scopeCount('node', 'connection', 'vm', 'storage'), 'teal'],
    [g('tags'), scopeCount('tag', 'pool', 'vdc'), 'purple']
  ]
  return (
    <Box className='sg'>
      <Header title={g('rbac')} badge={status?.edition} updated={updated} onRefresh={onRefresh}>
        <Action icon='key' label={g('permList')} onClick={() => cards.go('permissions')} />
        <Action icon='shield-user' label={g('roleList')} onClick={() => openRoles()} />
        {isAdmin && <Action icon='add' label={g('newRole')} onClick={() => setCreateRole(true)} />}
        <Action
          icon='user-add'
          label={g('assign')}
          primary
          onClick={() => setDialogOpen(true)}
          disabled={!users.length}
        />
      </Header>
      <Summary
        items={[
          {
            title: g('assign'),
            icon: 'user-settings',
            value: complete ? raw : null,
            unit: 'events',
            hint: complete ? g('groups', { n: groups }) : '',
            onClick: () => jump()
          },
          {
            title: g('assignedUsers'),
            icon: 'group',
            value: complete ? userRows.length : null,
            unit: 'people',
            tone: 'teal',
            hint: complete ? g('multiple', { n: multi.length }) : '',
            onClick: () => jump()
          },
          {
            title: g('global'),
            icon: 'global',
            tone: 'amber',
            value: complete ? globalCount : null,
            unit: 'events',
            hint: g('accessAll'),
            onClick: () => jump('user', 'global')
          },
          {
            title: g('role'),
            icon: 'shield-user',
            tone: 'purple',
            value: roles.length,
            hint: g('roleCounts', {
              n: roles.filter(r => r.is_system).length,
              m: roles.filter(r => !r.is_system).length
            }),
            onClick: () => openRoles()
          },
          {
            title: g('permissions'),
            icon: 'key',
            value: permissions.length,
            hint: g('riskCount', { n: permissions.filter(p => p.is_dangerous).length }),
            onClick: () => cards.go('permissions')
          }
        ]}
      />
      <Review
        tasks={[
          {
            icon: 'global',
            tone: 'amber',
            value: complete ? globalCount : null,
            title: g('globalCount', { n: globalCount }),
            hint: g('globalHint'),
            action: g('checkScope'),
            onClick: () => jump('user', 'global')
          },
          {
            icon: 'group',
            tone: 'purple',
            value: complete ? multi.length : null,
            title: g('multiple', { n: multi.length }),
            hint: g('multiHint'),
            action: g('compare'),
            onClick: () => jump('multiple')
          },
          {
            icon: 'shield',
            tone: 'blue',
            value: unused,
            title: g('unusedCount', { n: unused }),
            hint: g('unusedHint'),
            action: g('checkRole'),
            onClick: () => openRoles(true)
          }
        ]}
      >
        <Panel
          title={g('scopes')}
          icon='bar-chart-horizontal'
          tools={complete && <small>{g('groupCount', { n: groups })}</small>}
        >
          {complete ? <Bars rows={scopes} /> : <p className='sg-empty'>{g('missing')}</p>}
        </Panel>
      </Review>
      <Panel
        title={g('byUser')}
        icon='group'
        id='assignments'
        count={new Set(filteredGroups.map(r => r.user.id)).size}
        tools={
          <>
            <Search
              label={g('findGrant')}
              value={filter}
              set={q => {
                setFilter(q)
                setPage(0)
              }}
            />
            <Pick
              label={g('group')}
              value={by}
              set={v => {
                setBy(v)
                setPage(0)
                setExpanded(new Set())
              }}
              options={{
                user: g('user'),
                role: g('role'),
                ...(enableTenantMgmt ? { tenant: g('tenant') } : {}),
                multiple: g('multiRoles')
              }}
            />
            <Pick
              label={g('role')}
              value={role}
              set={v => {
                setRole(v)
                setPage(0)
              }}
              options={{
                '': g('allRoles'),
                ...Object.fromEntries(groupedAssignments.map(r => [r.role.id, name(r.role)]))
              }}
            />
            <Pick
              label={g('scopes')}
              value={scope}
              set={v => {
                setScope(v)
                setPage(0)
              }}
              options={{ '': g('allScopes'), ...scopeLabels }}
            />
            <Tool icon='arrow-go-back' label={g('reset')} onClick={() => reset()} />
          </>
        }
      >
        <Table size='small' className='sg-table sg-assignments'>
          <TableHead>
            <TableRow>
              <TableCell sx={{ width: 32 }} />
              <TableCell sx={{ width: '23%' }}>{g('user')}</TableCell>
              <TableCell>{g('role')}</TableCell>
              {enableTenantMgmt && <TableCell>{g('tenant')}</TableCell>}
              <TableCell>{t('rbacPage.scope')}</TableCell>
              <TableCell sx={{ width: '18%' }}>{t('navigation.resources')}</TableCell>
              <TableCell sx={{ width: '16%' }}>{g('latestGrant')}</TableCell>
              <TableCell sx={{ width: 94 }}>{g('manage')}</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {!pageRows.length && (
              <TableRow>
                <TableCell colSpan={colCount}>{g('empty')}</TableCell>
              </TableRow>
            )}
            {pageRows.map(row => {
              const many = row.groups.length > 1
              const open = expanded.has(row.id)
              return (
                <Fragment key={row.id}>
                  {isUser ? (
                    <TableRow
                      onClick={many ? () => toggleUser(row.id) : undefined}
                      sx={{ cursor: many ? 'pointer' : undefined }}
                    >
                      <TableCell>
                        {many && <i className={open ? 'ri-arrow-down-s-line' : 'ri-arrow-right-s-line'} />}
                      </TableCell>
                      <TableCell>{userCell(row.user)}</TableCell>
                      {many ? summaryCells(row) : groupCells(row.groups[0])}
                    </TableRow>
                  ) : (
                    <TableRow>
                      <TableCell colSpan={colCount}>
                        <b>
                          {by === 'role' ? name(row.groups[0].role) : row.groups[0].tenant_name || row.id} ·{' '}
                          {row.groups.length}
                        </b>
                      </TableCell>
                    </TableRow>
                  )}
                  {(!isUser || (many && open)) &&
                    row.groups.map(group => (
                      <TableRow key={group.id}>
                        <TableCell />
                        <TableCell>{userCell(group.user)}</TableCell>
                        {groupCells(group)}
                      </TableRow>
                    ))}
                </Fragment>
              )
            })}
          </TableBody>
        </Table>
        {filtered.length > PAGE_SIZES[0] && (
          <TablePagination
            component='div'
            count={filtered.length}
            page={currentPage}
            onPageChange={(_e, p) => setPage(p)}
            rowsPerPage={perPage}
            onRowsPerPageChange={e => {
              setPerPage(Number(e.target.value))
              setPage(0)
            }}
            rowsPerPageOptions={PAGE_SIZES}
            labelRowsPerPage={t('common.rowsPerPage')}
            sx={{ overflow: 'visible', '& .MuiToolbar-root': { flexWrap: 'wrap' } }}
          />
        )}
      </Panel>
      <RolesTab
        fold={cards.fold('roles')}
        roles={roles}
        categories={categories}
        onRefresh={onRefresh}
        t={t}
        tenants={tenants}
        enableTenantMgmt={enableTenantMgmt}
        currentTenantId={currentTenantId}
        kind={kind}
        setKind={setKind}
      />
      <Permissions fold={cards.fold('permissions')} categories={categories} t={t} />
      {isAdmin && createRole && (
        <RoleDialog
          open
          onClose={() => setCreateRole(false)}
          role={null}
          categories={categories}
          onSave={onRefresh}
          t={t}
          roles={roles}
          tenants={tenants}
          enableTenantMgmt={enableTenantMgmt}
        />
      )}
      <AssignmentDialog
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        roles={roles}
        users={availableUsers}
        assignments={assignments}
        tenants={tenants}
        enableTenantMgmt={enableTenantMgmt}
        currentTenantId={currentTenantId}
        vdcs={vdcs}
        onSave={onRefresh}
        t={t}
      />
      <ServiceDeskEditDialog
        open={sdEdit !== null}
        assignment={sdEdit}
        publishedTenants={publishedTenantOptions(
          roles.find((r: any) => r.id === sdEdit?.role.id),
          tenants
        )}
        onClose={() => setSdEdit(null)}
        onSaved={onRefresh}
        t={t}
      />
      <EditAssignmentDialog
        open={editDialogOpen}
        onClose={() => setEditDialogOpen(false)}
        assignmentGroup={toEdit}
        roles={roles}
        enableTenantMgmt={enableTenantMgmt}
        vdcs={vdcs}
        onSave={onRefresh}
        t={t}
      />
      <DeleteDialog
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        title={t('rbacPage.revokeAssignments')}
        message={
          t('rbacPage.revokeRoleFrom', { role: toDelete?.role?.name, user: toDelete?.user?.email }) +
          (toDelete?.scope_targets?.length > 1
            ? ` (${t('rbacPage.resourcesCount', { count: toDelete.scope_targets.length })})`
            : '')
        }
        onConfirm={handleDeleteGroup}
        loading={deleting}
        t={t}
        errors={revokeErrors}
      />
      {reauth.dialog}
    </Box>
  )
}

// Edit Assignment Dialog avec multi-sélection (travaille sur un groupe d'assignations)
function EditAssignmentDialog({
  open,
  onClose,
  assignmentGroup,
  roles,
  enableTenantMgmt = false,
  vdcs = [],
  onSave,
  t
}) {
  const reauth = useAdminReauth() // MOAVI: 역할 할당을 바꿀 때마다 본인 비밀번호 재확인 (TTA-26-03298 3차 결함 6)
  const [roleId, setRoleId] = useState('')
  const [scopeType, setScopeType] = useState('global')
  const [selectedTargets, setSelectedTargets] = useState<string[]>([])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [searchFilter, setSearchFilter] = useState('')

  // pvePoolName -> vDC name, used both to reopen a vDC-backed pool assignment
  // as the 'vdc' pseudo-scope below and to gate the 'vdc' MenuItem.
  const vdcNameByPool = useMemo(() => buildVdcNameByPool(vdcs), [vdcs])
  // Read the LATEST map from the init effect without depending on it — the
  // vdcs fetch is async and can resolve after the operator has already
  // opened the dialog and started editing; depending on vdcNameByPool would
  // re-fire the init effect and wipe their in-progress role/target changes.
  const vdcNameByPoolRef = useRef(vdcNameByPool)
  vdcNameByPoolRef.current = vdcNameByPool

  // Inventory data
  const [inventory, setInventory] = useState<any>(null)
  const [loadingInventory, setLoadingInventory] = useState(false)

  // Charger l'inventaire quand le dialog s'ouvre
  useEffect(() => {
    if (open && !inventory) {
      setLoadingInventory(true)
      fetch('/api/v1/inventory')
        .then(res => res.json())
        .then(data => setInventory(data.data))
        .catch(() => setError(t('errors.loadingError')))
        .finally(() => setLoadingInventory(false))
    }
  }, [open, inventory])

  // Initialiser les valeurs quand le groupe change
  useEffect(() => {
    if (assignmentGroup && open) {
      setRoleId(assignmentGroup.role.id)
      // Existing pool assignments whose every target is a vDC pool reopen as
      // the "vDC" pseudo-scope (pure display — the wire type stays 'pool').
      // Accepted tradeoff: if the dialog opens before the vdcs fetch
      // resolves, an all-vDC pool assignment initially shows as 'pool' —
      // pure display sugar, degrades gracefully, and avoids a re-init here
      // (via a vdcNameByPool dependency) that could clobber in-progress edits.
      const initialScopeType =
        assignmentGroup.scope_type === 'pool' &&
        assignmentGroup.scope_targets.length > 0 &&
        assignmentGroup.scope_targets.every((tgt: string) => vdcNameByPoolRef.current.has(tgt))
          ? 'vdc'
          : assignmentGroup.scope_type
      setScopeType(initialScopeType)
      setSelectedTargets(assignmentGroup.scope_targets || [])
      setSearchFilter('')
      setError('')
    }
  }, [assignmentGroup, open])

  const inventoryWithStorages = useInventoryWithStorages(open, inventory)

  // Construire les options selon le scope type
  const scopeOptions = useMemo(() => {
    // vDC = sugar over pool; options come from the vDC list, NOT from the
    // inventory guests (an empty vDC must be assignable), so this case must
    // run before the inventory guard inside buildScopeOptions can starve it.
    if (scopeType === 'vdc') {
      return buildVdcScopeOptions(vdcs, assignmentGroup?.tenant_id || 'default')
    }

    return buildScopeOptions(inventoryWithStorages, scopeType, t)
  }, [inventoryWithStorages, scopeType, vdcs, assignmentGroup, t])

  // Toggle sélection d'un élément
  const toggleTarget = (id: string) => {
    setSelectedTargets(prev => (prev.includes(id) ? prev.filter(t => t !== id) : [...prev, id]))
  }

  // Sélectionner/Désélectionner tout
  const toggleAll = () => {
    if (selectedTargets.length === scopeOptions.length) {
      setSelectedTargets([])
    } else {
      setSelectedTargets(scopeOptions.map((o: any) => o.id))
    }
  }

  // Filtrer les options selon la recherche
  const filteredOptions = useMemo(() => {
    if (!searchFilter.trim()) return scopeOptions
    const search = searchFilter.toLowerCase()

    return scopeOptions.filter(
      (o: any) =>
        o.label.toLowerCase().includes(search) ||
        o.sublabel?.toLowerCase().includes(search) ||
        o.id.toLowerCase().includes(search)
    )
  }, [scopeOptions, searchFilter])

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'online':
      case 'running':
        return 'success'
      case 'offline':
      case 'stopped':
        return 'error'
      case 'degraded':
      case 'paused':
        return 'warning'
      default:
        return 'default'
    }
  }

  const handleSave = async () => {
    if (!roleId) {
      setError(t('common.error'))

      return
    }

    // global and inherit carry no target (issue #383); only truly scoped types
    // require a selection.
    const noTarget = scopeType === 'global' || scopeType === 'inherit'
    const wasNoTarget = assignmentGroup.scope_type === 'global' || assignmentGroup.scope_type === 'inherit'

    if (!noTarget && selectedTargets.length === 0) {
      setError(t('common.error'))

      return
    }

    // MOAVI: 저장할 때마다 본인 확인 — 이 저장의 요청들은 확인표 하나로 보냄
    const ticket = await reauth.ticket(t('common.edit'))
    if (!ticket) return
    const rfetch = fetchWithTicket(ticket)

    setSaving(true)
    setError('')

    try {
      const originalTargets = new Set<string>(assignmentGroup.scope_targets || [])
      const newTargets = noTarget ? new Set<string>() : new Set(selectedTargets)

      // Calculer les différences
      const toAdd = [...newTargets].filter(t => !originalTargets.has(t))
      const toRemove = [...originalTargets].filter(t => !newTargets.has(t))
      const toKeep = [...originalTargets].filter(t => newTargets.has(t))

      let errors: string[] = []

      // Supprimer les assignations qui ne sont plus sélectionnées
      for (const target of toRemove) {
        const assignment = assignmentGroup.assignments.find((a: any) => a.scope_target === target)

        if (assignment) {
          const res = await rfetch(`/api/v1/rbac/assignments/${assignment.id}`, { method: 'DELETE' })

          if (!res.ok) {
            errors.push(`${t('errors.deleteError')} ${target}`)
          }
        }
      }

      // Mettre à jour le rôle des assignations conservées si changé
      if (roleId !== assignmentGroup.role.id) {
        // No-target scope (global/inherit), unchanged type: update the single
        // assignment directly (no targets to iterate).
        if (noTarget && assignmentGroup.scope_type === scopeType) {
          for (const assignment of assignmentGroup.assignments) {
            const res = await rfetch(`/api/v1/rbac/assignments/${assignment.id}`, {
              method: 'PATCH',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ role_id: roleId })
            })

            if (!res.ok) {
              errors.push(t('errors.updateError'))
            }
          }
        }

        // Scoped: update assignments whose targets are kept
        for (const target of toKeep) {
          const assignment = assignmentGroup.assignments.find((a: any) => a.scope_target === target)

          if (assignment) {
            const res = await rfetch(`/api/v1/rbac/assignments/${assignment.id}`, {
              method: 'PATCH',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ role_id: roleId })
            })

            if (!res.ok) {
              errors.push(`${t('errors.updateError')} ${target}`)
            }
          }
        }
      }

      // Créer les nouvelles assignations. tenant_id is forwarded in provider
      // view so the re-created rows land in the same tenant as the assignment
      // group being edited — without it the POST defaults to the session
      // tenant and the operator would silently move a tenant-1 assignment to
      // `default` while editing it.
      const tenantPayload =
        enableTenantMgmt && assignmentGroup?.tenant_id ? { tenant_id: assignmentGroup.tenant_id } : {}

      for (const target of toAdd) {
        const res = await rfetch('/api/v1/rbac/assignments', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            user_id: assignmentGroup.user.id,
            role_id: roleId,
            // 'vdc' is UI sugar (design §3.8b): stored as scope_type='pool' +
            // the vDC's pvePoolName target.
            scope_type: scopeType === 'vdc' ? 'pool' : scopeType,
            scope_target: target,
            ...tenantPayload
          })
        })

        if (!res.ok) {
          const data = await res.json()

          errors.push(data.error || `${t('errors.addError')} ${target}`)
        }
      }

      // Cas spécial: passage vers un scope sans cible (global ou inherit) depuis
      // un scope différent. Supprime tout et crée une seule assignation.
      if (noTarget && assignmentGroup.scope_type !== scopeType) {
        for (const assignment of assignmentGroup.assignments) {
          const res = await rfetch(`/api/v1/rbac/assignments/${assignment.id}`, { method: 'DELETE' })
          const failure = await readFailure(res, revokeErrorText, t)

          if (failure) errors.push(failure)
        }

        const res = await rfetch('/api/v1/rbac/assignments', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            user_id: assignmentGroup.user.id,
            role_id: roleId,
            scope_type: scopeType,
            scope_target: null,
            ...tenantPayload
          })
        })

        if (!res.ok) {
          const data = await res.json()

          errors.push(data.error || t('errors.addError'))
        }
      }

      // Cas spécial: passage d'un scope sans cible vers un scope spécifique
      if (!noTarget && wasNoTarget) {
        // Supprimer l'assignation sans cible
        for (const assignment of assignmentGroup.assignments) {
          const res = await rfetch(`/api/v1/rbac/assignments/${assignment.id}`, { method: 'DELETE' })
          const failure = await readFailure(res, revokeErrorText, t)

          if (failure) errors.push(failure)
        }

        // Les nouvelles ont déjà été créées dans toAdd
      }

      onSave()

      if (errors.length === 0) {
        onClose()
      } else {
        setError(`${errors.length} ${t('common.error')}`)
      }
    } catch {
      setError(t('errors.connectionError'))
    } finally {
      setSaving(false)
    }
  }

  if (!assignmentGroup) return null

  return (
    <Dialog scroll='body' open={open} onClose={onClose} maxWidth='sm' fullWidth>
      <DialogTitle sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
        <i className='ri-edit-line' />
        {t('common.edit')}
      </DialogTitle>
      <DialogContent>
        {error && (
          <Alert severity='error' sx={{ mb: 2 }}>
            {error}
          </Alert>
        )}

        <TextField
          fullWidth
          label={t('navigation.users')}
          value={assignmentGroup?.user?.email || ''}
          disabled
          sx={{ mt: 2 }}
        />

        {/* Tenant context (read-only). Showing it explicitly avoids the silent
            mistake of editing the "wrong" row when a user holds the same role
            in multiple tenants. The assignment's tenant cannot change in
            place — moving requires a delete + recreate. */}
        {enableTenantMgmt && assignmentGroup?.tenant_id && (
          <TextField
            fullWidth
            label={t('vdc.tenant')}
            value={assignmentGroup.tenant_name || assignmentGroup.tenant_id}
            disabled
            sx={{ mt: 2 }}
          />
        )}

        <FormControl fullWidth sx={{ mt: 2 }}>
          <InputLabel>{t('rbac.title')}</InputLabel>
          <Select value={roleId} label={t('rbac.title')} onChange={e => setRoleId(e.target.value)}>
            {roles
              .filter((r: any) => isAssignableToTenant(r, assignmentGroup?.tenant_id || 'default'))
              .map((r: any) => (
                <MenuItem key={r.id} value={r.id}>
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                    <Box sx={{ width: 12, height: 12, borderRadius: '50%', bgcolor: r.color }} />
                    {r.name}
                    {r.is_system && (
                      <Chip label={t('rbacPage.systemRole')} size='small' sx={{ height: 18, fontSize: '0.7rem' }} />
                    )}
                  </Box>
                </MenuItem>
              ))}
          </Select>
        </FormControl>

        <FormControl fullWidth sx={{ mt: 2 }}>
          <InputLabel>{t('rbacPage.scope')}</InputLabel>
          <Select
            value={scopeType}
            label={t('rbacPage.scope')}
            onChange={e => {
              setScopeType(e.target.value)
              setSelectedTargets([])
            }}
          >
            <MenuItem value='inherit'>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                <i className='ri-links-line' style={{ color: 'var(--mui-palette-success-main)' }} />
                <Box>
                  <Typography variant='body2'>{t('rbac.scopes.inherit')}</Typography>
                  <Typography variant='caption' sx={{ color: 'text.secondary' }}>
                    {t('rbacPage.defaultScope.desc')}
                  </Typography>
                </Box>
              </Box>
            </MenuItem>
            <MenuItem value='global'>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                <i
                  className='ri-global-line'
                  style={{ color: 'color-mix(in srgb, #6366f1 85%, var(--mui-palette-text-primary))' }}
                />
                <Box>
                  <Typography variant='body2'>{t('rbacPage.globalScope')}</Typography>
                  <Typography variant='caption' sx={{ color: 'text.secondary' }}>
                    {t('rbacPage.accessAllResources')}
                  </Typography>
                </Box>
              </Box>
            </MenuItem>
            <MenuItem value='connection'>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                <i
                  className='ri-server-line'
                  style={{ color: 'color-mix(in srgb, #8b5cf6 80%, var(--mui-palette-text-primary))' }}
                />
                <Box>
                  <Typography variant='body2'>{t('rbacPage.clusterConnection')}</Typography>
                  <Typography variant='caption' sx={{ color: 'text.secondary' }}>
                    {t('rbacPage.limitedToClusters')}
                  </Typography>
                </Box>
              </Box>
            </MenuItem>
            <MenuItem value='node'>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                <i className='ri-computer-line' style={{ color: 'var(--mui-palette-warning-main)' }} />
                <Box>
                  <Typography variant='body2'>{t('rbacPage.nodeScope')}</Typography>
                  <Typography variant='caption' sx={{ color: 'text.secondary' }}>
                    {t('rbacPage.limitedToNodes')}
                  </Typography>
                </Box>
              </Box>
            </MenuItem>
            <MenuItem value='vm'>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                <i className='ri-instance-line' style={{ color: 'var(--mui-palette-success-main)' }} />
                <Box>
                  <Typography variant='body2'>{t('rbacPage.vmContainer')}</Typography>
                  <Typography variant='caption' sx={{ color: 'text.secondary' }}>
                    {t('rbacPage.limitedToVmsCts')}
                  </Typography>
                </Box>
              </Box>
            </MenuItem>
            <MenuItem value='tag'>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                <i
                  className='ri-price-tag-3-line'
                  style={{ color: 'color-mix(in srgb, #ec4899 75%, var(--mui-palette-text-primary))' }}
                />
                <Box>
                  <Typography variant='body2'>{t('rbacPage.tagScope')}</Typography>
                  <Typography variant='caption' sx={{ color: 'text.secondary' }}>
                    {t('rbacPage.limitedToTag')}
                  </Typography>
                </Box>
              </Box>
            </MenuItem>
            <MenuItem value='pool'>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                <i className='ri-folder-shared-line' style={{ color: 'var(--mui-palette-info-main)' }} />
                <Box>
                  <Typography variant='body2'>{t('rbacPage.poolScope')}</Typography>
                  <Typography variant='caption' sx={{ color: 'text.secondary' }}>
                    {t('rbacPage.limitedToPool')}
                  </Typography>
                </Box>
              </Box>
            </MenuItem>
            <MenuItem value='storage'>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                <i className='ri-hard-drive-3-line' style={{ color: 'var(--mui-palette-warning-main)' }} />
                <Box>
                  <Typography variant='body2'>{t('rbacPage.storageScope')}</Typography>
                  <Typography variant='caption' sx={{ color: 'text.secondary' }}>
                    {t('rbacPage.limitedToStorage')}
                  </Typography>
                </Box>
              </Box>
            </MenuItem>
            {buildVdcScopeOptions(vdcs, assignmentGroup?.tenant_id || 'default').length > 0 && (
              <MenuItem value='vdc'>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                  <i className='ri-cloud-line' style={{ color: 'var(--mui-palette-info-main)' }} />
                  <Box>
                    <Typography variant='body2'>{t('rbacPage.vdcScope')}</Typography>
                    <Typography variant='caption' sx={{ color: 'text.secondary' }}>
                      {t('rbacPage.limitedToVdc')}
                    </Typography>
                  </Box>
                </Box>
              </MenuItem>
            )}
          </Select>
        </FormControl>

        {/* Sélection des ressources (multi-sélection) */}
        {scopeType !== 'global' && scopeType !== 'inherit' && (
          <Box sx={{ mt: 2 }}>
            <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1 }}>
              <Typography variant='subtitle2'>
                {t('rbacPage.selectResources')} ({selectedTargets.length}/{scopeOptions.length})
              </Typography>
              <Button size='small' onClick={toggleAll}>
                {selectedTargets.length === scopeOptions.length ? t('rbacPage.deselectAll') : t('rbacPage.selectAll')}
              </Button>
            </Box>

            {/* Champ de recherche */}
            <TextField
              fullWidth
              size='small'
              placeholder={t('rbacPage.searchResource')}
              value={searchFilter}
              onChange={e => setSearchFilter(e.target.value)}
              sx={{ mb: 1 }}
              InputProps={{
                startAdornment: <i className='ri-search-line' style={{ marginRight: 8, opacity: 0.5 }} />
              }}
            />

            {loadingInventory ? (
              <Box sx={{ display: 'flex', justifyContent: 'center', py: 4 }}>
                <Typography variant='body2' sx={{ color: 'text.secondary' }}>
                  {t('rbacPage.loadingInventory')}
                </Typography>
              </Box>
            ) : scopeOptions.length === 0 ? (
              <Alert severity='warning'>{t('rbacPage.noResourceAvailable')}</Alert>
            ) : filteredOptions.length === 0 ? (
              <Alert severity='info'>{t('rbacPage.noResultsFor', { query: searchFilter })}</Alert>
            ) : (
              <Paper variant='outlined'>
                <List dense disablePadding>
                  {filteredOptions.map((option: any) => (
                    <ListItem
                      key={option.id}
                      sx={{
                        borderBottom: '1px solid',
                        borderColor: 'divider',
                        cursor: 'pointer',
                        '&:hover': { bgcolor: 'action.hover' }
                      }}
                      onClick={() => toggleTarget(option.id)}
                    >
                      <ListItemIcon sx={{ minWidth: 36 }}>
                        <Checkbox
                          checked={selectedTargets.includes(option.id)}
                          size='small'
                          onClick={e => e.stopPropagation()}
                          onChange={() => toggleTarget(option.id)}
                        />
                      </ListItemIcon>
                      <ListItemIcon sx={{ minWidth: 32 }}>
                        <i className={option.icon} style={{ fontSize: 18, opacity: 0.7 }} />
                      </ListItemIcon>
                      <ListItemText
                        primary={
                          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                            <Typography variant='body2' sx={{ fontWeight: 500 }}>
                              {option.label}
                            </Typography>
                            {option.status && (
                              <Chip
                                label={option.status}
                                size='small'
                                color={getStatusColor(option.status) as any}
                                sx={{ height: 18, fontSize: '0.7rem' }}
                              />
                            )}
                          </Box>
                        }
                        secondary={option.sublabel}
                      />
                    </ListItem>
                  ))}
                </List>
              </Paper>
            )}
          </Box>
        )}

        {scopeType === 'global' && (
          <Alert severity='info' sx={{ mt: 2 }}>
            {t.rich(
              (assignmentGroup?.tenant_id || 'default') === 'default'
                ? 'rbacPage.userHasRoleOnAll'
                : 'rbacPage.userHasRoleOnAllVdc',
              { strong: (chunks: any) => <strong>{chunks}</strong> }
            )}
          </Alert>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>{t('common.cancel')}</Button>
        <Button
          variant='contained'
          onClick={handleSave}
          disabled={
            saving || !roleId || (scopeType !== 'global' && scopeType !== 'inherit' && selectedTargets.length === 0)
          }
        >
          {saving ? t('common.saving') : t('common.save')}
        </Button>
      </DialogActions>
      {reauth.dialog}
    </Dialog>
  )
}

// Main Page
export default function RBACPage() {
  const { data: session } = useSession()
  const t = useTranslations()
  const { hasFeature } = useLicense()

  // Cross-tenant management on the Assignments tab mirrors /security/users:
  // visible only when the Enterprise multi-tenancy feature is enabled AND the
  // operator is in the provider tenant. Community editions and tenant-scoped
  // sessions stay on the single-tenant flow.
  const showTenants = hasFeature(Features.MULTI_TENANCY)
  const isInDefaultTenant = (session?.user?.tenantId || 'default') === 'default'
  const enableTenantMgmt = showTenants && isInDefaultTenant
  const currentTenantId = session?.user?.tenantId || 'default'

  const [complete, setComplete] = useState(false)
  const [updated, mark] = useState<number | null>(null)
  const [roles, setRoles] = useState([])
  const [permissions, setPermissions] = useState([])
  const [categories, setCategories] = useState([])
  const [assignments, setAssignments] = useState([])
  const [users, setUsers] = useState([])
  const [tenants, setTenants] = useState<Array<{ id: string; name: string }>>([])
  const [serviceDeskAssignments, setServiceDeskAssignments] = useState<ServiceDeskAssignmentWire[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  // vDCs for the "vDC" assignment scope (sugar over pool). Provider admins
  // get every tenant's vDCs; a tenant-scoped admin gets 403 on the admin
  // endpoint and falls back to their own tenant's list. Errors degrade to
  // [] — the vDC scope option simply doesn't show.
  const [vdcs, setVdcs] = useState<any[]>([])

  useEffect(() => {
    const url = enableTenantMgmt ? '/api/v1/admin/vdcs' : '/api/v1/vdcs'
    fetch(url)
      .then(res => (res.ok ? res.json() : { data: [] }))
      .then(data => setVdcs(Array.isArray(data?.data) ? data.data : []))
      .catch(() => setVdcs([]))
  }, [enableTenantMgmt])

  const { setPageInfo } = usePageTitle()

  useEffect(() => {
    setPageInfo(t('securityGlance.rbac'), t('navigation.securityAccess'), 'ri-lock-2-line')

    return () => setPageInfo('', '', '')
  }, [setPageInfo, t])

  const loadData = useCallback(async () => {
    setLoading(true)
    setError('')

    try {
      // Tenants are only loaded from the provider view — /api/v1/tenants
      // is gated server-side by requireProviderTenant; calling it from any
      // other context would return 403 and noise the console.
      const requests: Promise<Response>[] = [
        fetch('/api/v1/rbac/roles'),
        fetch('/api/v1/rbac/permissions'),
        fetch('/api/v1/rbac/assignments'),
        fetch('/api/v1/users')
      ]
      if (enableTenantMgmt) {
        requests.push(fetch('/api/v1/tenants'), fetch('/api/v1/rbac/service-desk-assignments'))
      }

      const responses = await Promise.all(requests)
      const [rolesRes, permsRes, assignRes, usersRes, tenantsRes, sdRes] = responses
      const payloads = await Promise.all(responses.map(r => r.json().catch(() => ({}))))
      const [rolesData, permsData, assignData, usersData, tenantsData, sdData] = payloads

      if (!rolesRes.ok || !permsRes.ok || !assignRes.ok) {
        setError(t('errors.loadingError'))
        return
      }
      setComplete(!enableTenantMgmt || !!sdRes?.ok)
      mark(Date.now())
      if (rolesRes.ok) setRoles(rolesData.data || [])
      if (permsRes.ok) {
        setPermissions(permsData.data || [])
        setCategories(permsData.categories || [])
      }
      if (assignRes.ok) setAssignments(assignData.data || [])
      setUsers(usersRes.ok ? usersData.data || [] : [])
      if (!usersRes.ok || (enableTenantMgmt && (!sdRes?.ok || !tenantsRes?.ok))) setError(t('errors.loadingError'))
      if (enableTenantMgmt && tenantsRes?.ok) setTenants(tenantsData?.data || [])
      setServiceDeskAssignments(enableTenantMgmt && sdRes?.ok ? sdData?.data || [] : [])
    } catch (e) {
      setError(t('errors.loadingError'))
    } finally {
      setLoading(false)
    }
  }, [t, enableTenantMgmt])

  useEffect(() => {
    void loadData()
  }, [loadData])

  return (
    <EnterpriseGuard requiredFeature={Features.RBAC} featureName='RBAC'>
      {error && (
        <Alert severity='error' action={<Button onClick={loadData}>{t('securityGlance.refresh')}</Button>}>
          {error}
        </Alert>
      )}
      {loading && !updated && (
        <Box>
          <CardsSkeleton count={3} columns={3} />
          <TableSkeleton rows={4} columns={5} />
        </Box>
      )}
      {updated && (
        <AssignmentsTab
          updated={updated}
          complete={complete}
          categories={categories}
          permissions={permissions}
          assignments={assignments}
          roles={roles}
          users={users}
          tenants={tenants}
          enableTenantMgmt={enableTenantMgmt}
          currentTenantId={currentTenantId}
          vdcs={vdcs}
          serviceDeskAssignments={serviceDeskAssignments}
          onRefresh={loadData}
          t={t}
        />
      )}
    </EnterpriseGuard>
  )
}
