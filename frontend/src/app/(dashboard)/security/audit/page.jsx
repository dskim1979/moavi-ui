'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'

import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  FormControl,
  InputAdornment,
  InputLabel,
  MenuItem,
  Select,
  Stack,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material'
import { DataGrid } from '@mui/x-data-grid'
import { PieChart, Pie, Cell } from 'recharts'
import ChartContainer from '@/components/ChartContainer'

import { getDateLocale } from '@/lib/i18n/date'
import { usePageTitle } from '@/contexts/PageTitleContext'
import AuditActorCell, { auditActorText, auditActorValueGetter } from '@/components/security/AuditActorCell'

import { toCsv } from './csv'
import { dateStamp, downloadCsv } from '@/lib/export/download'
import MoaviAuditFilters, { MOAVI_AUDIT_EMPTY, moaviActionCodes, moaviAuditParams } from '@/components/moavi/MoaviAuditFilters' // MOAVI: 국가용 7.2.2

/* --------------------------------
   Constants
-------------------------------- */

const CATEGORIES = {
  auth: { labelKey: 'audit.categories.authentication', icon: 'ri-lock-line', color: 'primary' },
  users: { labelKey: 'audit.categories.users', icon: 'ri-user-line', color: 'secondary' },
  connections: { labelKey: 'audit.categories.connections', icon: 'ri-server-line', color: 'info' },
  vms: { labelKey: 'audit.categories.vms', icon: 'ri-computer-line', color: 'success' },
  containers: { labelKey: 'audit.categories.containers', icon: 'ri-instance-line', color: 'warning' },
  nodes: { labelKey: 'audit.categories.nodes', icon: 'ri-database-2-line', color: 'error' },
  storage: { labelKey: 'audit.categories.storage', icon: 'ri-hard-drive-2-line', color: 'default' },
  backups: { labelKey: 'audit.categories.backups', icon: 'ri-shield-check-line', color: 'success' },
  settings: { labelKey: 'audit.categories.settings', icon: 'ri-settings-3-line', color: 'default' },
  system: { labelKey: 'audit.categories.system', icon: 'ri-terminal-box-line', color: 'error' },
  firewall: { labelKey: 'audit.categories.firewall', icon: 'ri-shield-flash-line', color: 'warning' },
  ha: { labelKey: 'audit.categories.ha', icon: 'ri-heart-pulse-line', color: 'info' },
  cluster: { labelKey: 'audit.categories.cluster', icon: 'ri-stack-line', color: 'primary' },
  automation: { labelKey: 'audit.categories.automation', icon: 'ri-robot-line', color: 'secondary' },
  replication: { labelKey: 'audit.categories.replication', icon: 'ri-file-copy-2-line', color: 'info' },
  alerts: { labelKey: 'audit.categories.alerts', icon: 'ri-alarm-warning-line', color: 'warning' },
  // MOAVI: 기록에는 있는데 화면 이름이 없어 영어 코드(security 등)로 보이던 분류
  security: { labelKey: 'audit.categories.security', icon: 'ri-shield-keyhole-line', color: 'error' },
  templates: { labelKey: 'audit.categories.templates', icon: 'ri-file-copy-line', color: 'secondary' },
  migration: { labelKey: 'audit.categories.migration', icon: 'ri-swap-box-line', color: 'info' },
  admin: { labelKey: 'audit.categories.admin', icon: 'ri-admin-line', color: 'primary' },
  sdn: { labelKey: 'audit.categories.sdn', icon: 'ri-node-tree', color: 'info' },
  api_tokens: { labelKey: 'audit.categories.apiTokens', icon: 'ri-key-2-line', color: 'warning' },
}

const ACTION_KEYS = {
  // MOAVI: 기록에는 있는데 화면 이름이 없어 영어 코드(rbac_role_created 등)로 보이던 작업
  'sessions_revoked': 'audit.actions.mvSessionsRevoked',
  'session_revoked_single': 'audit.actions.mvSessionRevokedSingle',
  'sessions_revoked_all': 'audit.actions.mvSessionsRevokedAll',
  'rbac_role_created': 'audit.actions.mvRbacRoleCreated',
  'rbac_role_updated': 'audit.actions.mvRbacRoleUpdated',
  'rbac_role_publication_changed': 'audit.actions.mvRbacRolePublication',
  'rbac_role_ceiling_refused': 'audit.actions.mvRbacRoleCeilingRefused',
  'rbac_service_desk_assigned': 'audit.actions.mvRbacServiceDeskAssigned',
  'rbac_service_desk_updated': 'audit.actions.mvRbacServiceDeskUpdated',
  'rbac_service_desk_revoked': 'audit.actions.mvRbacServiceDeskRevoked',
  'rbac_role_deleted': 'audit.actions.mvRbacRoleDeleted',
  'rbac_role_assigned': 'audit.actions.mvRbacRoleAssigned',
  'rbac_role_revoked': 'audit.actions.mvRbacRoleRevoked',
  'rbac_assignment_updated': 'audit.actions.mvRbacAssignmentUpdated',
  '2fa_enrolled': 'audit.actions.mv2faEnrolled',
  '2fa_disabled': 'audit.actions.mv2faDisabled',
  '2fa_login_failed': 'audit.actions.mv2faLoginFailed',
  '2fa_recovery_used': 'audit.actions.mv2faRecoveryUsed',
  '2fa_recovery_low': 'audit.actions.mv2faRecoveryLow',
  '2fa_recovery_regenerated': 'audit.actions.mv2faRecoveryRegenerated',
  '2fa_required_for_user': 'audit.actions.mv2faRequiredForUser',
  '2fa_requirement_cleared': 'audit.actions.mv2faRequirementCleared',
  'ceph_noout': 'audit.actions.mvCephNoout',
  'ceph_service': 'audit.actions.mvCephService',
  'ceph_osd': 'audit.actions.mvCephOsd',
  'ceph_create': 'audit.actions.mvCephCreate',
  'ceph_pool_create': 'audit.actions.mvCephPoolCreate',
  'ceph_pool_update': 'audit.actions.mvCephPoolUpdate',
  'ceph_pool_delete': 'audit.actions.mvCephPoolDelete',
  'ceph_osd_create': 'audit.actions.mvCephOsdCreate',
  'ceph_osd_destroy': 'audit.actions.mvCephOsdDestroy',
  'ceph_install': 'audit.actions.mvCephInstall',
  'ceph_init': 'audit.actions.mvCephInit',
  'microseg.suggestions.resolve': 'audit.actions.mvMicrosegSuggestionsResolve',
  'microseg.zone.create': 'audit.actions.mvMicrosegZoneCreate',
  'microseg.zone.delete': 'audit.actions.mvMicrosegZoneDelete',
  'microseg.check': 'audit.actions.mvMicrosegCheck',
  'microseg.flow.create': 'audit.actions.mvMicrosegFlowCreate',
  'microseg.members.set': 'audit.actions.mvMicrosegMembersSet',
  // MOAVI: 국가용 보안 사건
  national_mode_changed: 'audit.actions.moaviNationalModeChanged',
  reauth_failed: 'audit.actions.moaviReauthFailed', // MOAVI: 관리 작업 재인증 실패
  user_invited: 'audit.actions.moaviUserInvited', // MOAVI: 사용자 초대 (3차 결함 2)
  invite_accepted: 'audit.actions.moaviInviteAccepted',
  password_reset_link_sent: 'audit.actions.moaviResetLinkSent', // MOAVI: 재설정 링크 (3차 결함 11)
  password_reset_by_link: 'audit.actions.moaviResetByLink',
  crypto_failure: 'audit.actions.moaviCryptoFailure',
  key_generation_failure: 'audit.actions.moaviKeyGenerationFailure',
  forwarder_check: 'audit.actions.moaviForwarderCheck',
  tls_peer_rejected: 'audit.actions.moaviTlsPeerRejected',
  tls_pin_auto: 'audit.actions.moaviTlsPinAuto',
  tls_pin_confirm: 'audit.actions.moaviTlsPinConfirm',
  tls_pin_remove: 'audit.actions.moaviTlsPinRemove',
  tls_ca_add: 'audit.actions.moaviTlsCaAdd',
  tls_ca_remove: 'audit.actions.moaviTlsCaRemove',
  update_verify: 'audit.actions.moaviUpdateVerify',
  update_install: 'audit.actions.moaviUpdateInstall',
  update_rollback: 'audit.actions.moaviUpdateRollback',
  key_reencrypted: 'audit.actions.moaviKeyReencrypted',
  password_reset: 'audit.actions.passwordReset',
  session_timeout: 'audit.actions.moaviSessionTimeout',
  session_duplicate: 'audit.actions.moaviSessionDuplicate',
  session_reuse_denied: 'audit.actions.moaviSessionReuseDenied',
  access_denied: 'audit.actions.moaviAccessDenied',
  access_ip_registered: 'audit.actions.moaviAccessIpRegistered',
  lock_notification: 'audit.actions.moaviLockNotification',
  security_policy_migrated: 'audit.actions.moaviPolicyMigrated',
  storage_threshold: 'audit.actions.moaviStorageThreshold',
  storage_recovered: 'audit.actions.moaviStorageRecovered',
  audit_rotated: 'audit.actions.moaviAuditRotated',
  audit_write_retry: 'audit.actions.moaviAuditWriteRetry',
  // Auth
  login: 'audit.actions.login',
  logout: 'audit.actions.logout',
  login_failed: 'audit.actions.loginFailed',
  login_locked: 'audit.actions.loginLocked',
  login_unlocked: 'audit.actions.loginUnlocked',
  password_changed: 'audit.actions.passwordChange', // NOSONAR: action key, not a credential

  // CRUD
  create: 'audit.actions.create',
  read: 'audit.actions.read',
  update: 'audit.actions.update',
  delete: 'audit.actions.delete',

  // VM actions
  start: 'audit.actions.start',
  stop: 'audit.actions.stop',
  restart: 'audit.actions.restart',
  suspend: 'audit.actions.suspend',
  resume: 'audit.actions.resume',
  migrate: 'audit.actions.migrate',
  clone: 'audit.actions.clone',
  snapshot: 'audit.actions.snapshot',
  backup: 'audit.actions.backup',
  restore: 'audit.actions.restore',
  'console.open': 'audit.actions.consoleOpen',

  // Other
  export: 'audit.actions.export',
  import: 'audit.actions.import',
  test: 'audit.actions.test',
  enable: 'audit.actions.enable',
  disable: 'audit.actions.disable',
  audit_purge: 'audit.actions.auditPurge',

  // Route wrapper verbs (#1105)
  upgrade: 'audit.actions.upgrade',
  reboot: 'audit.actions.reboot',
  shutdown: 'audit.actions.shutdown',
  maintenance: 'audit.actions.maintenance',
  execute: 'audit.actions.execute',
  apply: 'audit.actions.apply',
  sync: 'audit.actions.sync',
  run: 'audit.actions.run',
  acknowledge: 'audit.actions.acknowledge',
  resolve: 'audit.actions.resolve',
  failover: 'audit.actions.failover',
  failback: 'audit.actions.failback',
  cancel: 'audit.actions.cancel',

  // Orchestrator rows (#1105)
  'drs.migrate': 'audit.actions.drsMigrate',
  'rolling.start': 'audit.actions.rollingStart',
  'rolling.step': 'audit.actions.rollingStep',
  'rolling.finish': 'audit.actions.rollingFinish',
  'drain.start': 'audit.actions.drainStart',
  'drain.step': 'audit.actions.drainStep',
  'drain.finish': 'audit.actions.drainFinish',
  'replication.sync': 'audit.actions.replicationSync',
  'replication.fix': 'audit.actions.replicationFix',
  'drill.run': 'audit.actions.drillRun',

  // Approved assistant actions (roadmap#188)
  'ai.action': 'audit.actions.aiAction',
}

/* --------------------------------
   Helpers
-------------------------------- */

// MOAVI: CSV 내보내기 — 지금 조건에 맞는 기록 전체를 쪽(500줄)씩 읽음. 너무 많으면 앞 50,000줄까지
const EXPORT_PAGE = 500
const EXPORT_MAX = 50_000

const STATUS_KEYS = { success: 'common.success', failure: 'common.error', warning: 'common.warning' }

function formatDate(dateStr, locale) {
  if (!dateStr) return '—'
  const date = new Date(dateStr)


return date.toLocaleString(locale, {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
}

function timeAgo(dateStr, t, locale) {
  if (!dateStr) return '—'
  const now = new Date()
  const date = new Date(dateStr)
  const diff = Math.floor((now - date) / 1000)

  if (diff < 60) return t('time.secondsAgo')
  if (diff < 3600) return t('time.minutesAgo', { count: Math.floor(diff / 60) })
  if (diff < 86400) return t('time.hoursAgo', { count: Math.floor(diff / 3600) })
  if (diff < 604800) return t('time.daysAgo', { count: Math.floor(diff / 86400) })

return formatDate(dateStr, locale)
}

/* --------------------------------
   Components
-------------------------------- */

function CategoryChip({ category, t }) {
  const cfg = CATEGORIES[category] || { labelKey: null, icon: 'ri-question-line', color: 'default' }
  const label = cfg.labelKey ? t(cfg.labelKey) : category


return (
    <Chip
      size='small'
      label={label}
      color={cfg.color}
      variant='outlined'
      icon={<i className={cfg.icon} style={{ fontSize: 14 }} />}
    />
  )
}

function StatusChip({ status, t }) {
  const config = {
    success: { label: t('common.success'), color: 'success' },
    failure: { label: t('common.error'), color: 'error' },
    warning: { label: t('common.warning'), color: 'warning' },
  }

  const cfg = config[status] || { label: status, color: 'default' }


return <Chip size='small' label={cfg.label} color={cfg.color} />
}

function DetailsCell({ details, errorMessage }) {
  if (errorMessage) {
    return (
      <Tooltip title={errorMessage}>
        <Typography variant='body2' sx={{ color: 'error.main', cursor: 'help' }}>
          {errorMessage.substring(0, 50)}{errorMessage.length > 50 ? '...' : ''}
        </Typography>
      </Tooltip>
    )
  }
  
  if (!details) return <Typography variant='body2' sx={{ color: 'text.secondary' }}>—</Typography>
  
  try {
    const parsed = typeof details === 'string' ? JSON.parse(details) : details

    // nested values (e.g. query: {…}) as compact JSON, not "[object Object]"
    const show = v => (v !== null && typeof v === 'object' ? JSON.stringify(v) : String(v))

    const preview = Object.entries(parsed)
      .filter(([, v]) => !(v !== null && typeof v === 'object' && Object.keys(v).length === 0))
      .slice(0, 2)
      .map(([k, v]) => `${k}: ${show(v)}`)
      .join(', ')
    
    return (
      <Tooltip title={<pre style={{ margin: 0 }}>{JSON.stringify(parsed, null, 2)}</pre>}>
        <Typography variant='body2' sx={{ color: 'text.secondary', cursor: 'help' }}>
          {preview.substring(0, 40)}{preview.length > 40 ? '...' : ''}
        </Typography>
      </Tooltip>
    )
  } catch {
    return <Typography variant='body2' sx={{ color: 'text.secondary' }}>{String(details).substring(0, 40)}</Typography>
  }
}

/* --------------------------------
   Stats Cards
-------------------------------- */

// MOAVI: 요약 카드는 지금 쪽이 아니라 지금 조건에 맞는 전체 기록을 셈 (TTA-26-03298 3차 결함 3) — 서버의 건수(meta.total)로
function StatsCards({ counts, t }) {
  const stats = counts || { total: 0, today: 0, failures: 0, auth: 0 }

  const DonutCard = ({ title, value, total, color }) => {
    const remainder = Math.max(0, total - value)

    return (
      <Card variant='outlined'>
        <CardContent sx={{ py: 1.5, px: 2, display: 'flex', alignItems: 'center', gap: 1.5 }}>
          <Box sx={{ width: 52, height: 52, flexShrink: 0 }}>
            <ChartContainer>
              <PieChart>
                <Pie
                  data={[{ value: value || 0 }, { value: remainder || 1 }]}
                  dataKey='value'
                  cx='50%' cy='50%'
                  innerRadius={14} outerRadius={24}
                  strokeWidth={0}
                  startAngle={90} endAngle={-270}
                >
                  <Cell fill={color} />
                  <Cell fill='rgba(255,255,255,0.08)' />
                </Pie>
              </PieChart>
            </ChartContainer>
          </Box>
          <Box>
            <Typography variant='caption' sx={{ color: 'text.secondary' }}>{title}</Typography>
            <Typography variant='h5' sx={{ fontWeight: 700 }}>{value}</Typography>
          </Box>
        </CardContent>
      </Card>
    )
  }

  const totalSegments = [
    { value: stats.today, color: '#2196f3' },
    { value: stats.failures, color: '#f44336' },
    { value: stats.auth, color: '#7c3aed' },
    { value: Math.max(0, stats.total - stats.today - stats.failures - stats.auth), color: '#4caf50' },
  ].filter(s => s.value > 0)

  if (totalSegments.length === 0) totalSegments.push({ value: 1, color: 'rgba(255,255,255,0.08)' })

  return (
    <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 2 }}>
      <Card variant='outlined'>
        <CardContent sx={{ py: 1.5, px: 2, display: 'flex', alignItems: 'center', gap: 1.5 }}>
          <Box sx={{ width: 52, height: 52, flexShrink: 0 }}>
            <ChartContainer>
              <PieChart>
                <Pie
                  data={totalSegments}
                  dataKey='value'
                  cx='50%' cy='50%'
                  innerRadius={14} outerRadius={24}
                  strokeWidth={0}
                  startAngle={90} endAngle={-270}
                >
                  {totalSegments.map((s, i) => <Cell key={i} fill={s.color} />)}
                </Pie>
              </PieChart>
            </ChartContainer>
          </Box>
          <Box>
            <Typography variant='caption' sx={{ color: 'text.secondary' }}>{t('audit.totalEvents')}</Typography>
            <Typography variant='h5' sx={{ fontWeight: 700 }}>{stats.total}</Typography>
          </Box>
        </CardContent>
      </Card>
      <DonutCard title={t('audit.today')} value={stats.today} total={stats.total} color='#2196f3' />
      <DonutCard title={t('common.error')} value={stats.failures} total={stats.total} color='#f44336' />
      <DonutCard title={t('audit.categories.authentication')} value={stats.auth} total={stats.total} color='#7c3aed' />
    </Box>
  )
}

/* --------------------------------
   Main Page
-------------------------------- */

export default function AuditPage() {
  const t = useTranslations()
  const dateLocale = getDateLocale(useLocale())
  const [logs, setLogs] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [total, setTotal] = useState(0)
  const [retention, setRetention] = useState(null)

  const { setPageInfo } = usePageTitle()

  useEffect(() => {
    setPageInfo(t('audit.title'), t('navigation.auditLogs'), 'ri-file-search-line')

return () => setPageInfo('', '', '')
  }, [setPageInfo, t])

  // Whether the retention sweeper trims this journal, read from a route the
  // audit permission can see (the policy itself needs the compliance one).
  // Best-effort: without an answer the page simply shows no notice.
  useEffect(() => {
    let cancelled = false

    void fetch('/api/v1/audit/retention')
      .then(res => (res.ok ? res.json() : null))
      .then(json => {
        if (!cancelled && json?.data?.autoCleanup) setRetention(json.data)
      })
      .catch(() => {})

    return () => { cancelled = true }
  }, [])

  // Filters
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('all')
  const [status, setStatus] = useState('all')
  const [paginationModel, setPaginationModel] = useState({ page: 0, pageSize: 25 })
  const [moaviF, setMoaviF] = useState(MOAVI_AUDIT_EMPTY) // MOAVI: 기간·사용자·IP·작업·대상, AND/OR
  const [sortModel, setSortModel] = useState([{ field: 'timestamp', sort: 'desc' }]) // MOAVI: 서버 정렬

  const [exporting, setExporting] = useState(false)
  const [notice, setNotice] = useState('')

  const actionCodesOf = useCallback(term => moaviActionCodes(term, t, ACTION_KEYS), [t])

  // 지금 화면의 조건 그대로 (표와 CSV 내보내기가 같이 씀)
  const buildParams = (limit, offset) => {
    const params = new URLSearchParams({ limit: String(limit), offset: String(offset) })

    if (search) {
      params.set('search', search)
      // MOAVI: 검색어가 화면에 보이는 작업 이름(한국어 등)에 맞으면 그 작업 코드도 찾음
      const codes = actionCodesOf(search)
      if (codes.length) params.set('searchActions', codes.join(','))
    }
    if (category !== 'all') params.set('category', category)
    if (status !== 'all') params.set('status', status)
    moaviAuditParams(params, moaviF, sortModel, actionCodesOf)

    return params
  }

  // MOAVI: 알려진 오류는 화면 말로
  const errorText = data => (data?.code === 'E_AUDIT_DATE' ? t('audit.invalidDate') : data?.error || t('common.error'))

  // MOAVI: 요약 카드 — 같은 조건에 오늘 · 오류 · 인증을 더해 건수만 읽음 (limit 1, 기록 1건씩만 옴)
  const [counts, setCounts] = useState(null)
  const loadCounts = async total => {
    const countOf = async patch => {
      const params = buildParams(1, 0)
      patch(params)
      const res = await fetch(`/api/v1/audit?${params}`)
      const data = await res.json().catch(() => ({}))
      return res.ok ? data.meta?.total || 0 : 0
    }
    const midnight = new Date()
    midnight.setHours(0, 0, 0, 0)
    try {
      const [today, failures, auth] = await Promise.all([
        countOf(p => { const from = p.get('startDate'); if (!from || new Date(from) < midnight) p.set('startDate', midnight.toISOString()) }),
        // 다른 상태 · 분류로 거르고 있으면 0
        status !== 'all' && status !== 'failure' ? Promise.resolve(0) : countOf(p => p.set('status', 'failure')),
        category !== 'all' && category !== 'auth' ? Promise.resolve(0) : countOf(p => p.set('category', 'auth')),
      ])
      setCounts({ total, today, failures, auth })
    } catch {
      setCounts({ total, today: 0, failures: 0, auth: 0 })
    }
  }

  const loadLogs = async () => {
    try {
      setLoading(true)
      setError('')

      const params = buildParams(paginationModel.pageSize, paginationModel.page * paginationModel.pageSize)

      const res = await fetch(`/api/v1/audit?${params}`)
      const data = await res.json().catch(() => ({}))

      if (!res.ok) {
        setError(errorText(data))

return
      }

      setLogs(data.data || [])
      setTotal(data.meta?.total || 0)
      void loadCounts(data.meta?.total || 0)
    } catch (e) {
      setError(t('errors.loadingError'))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadLogs()
  }, [paginationModel, category, status, sortModel]) // MOAVI: 정렬 바꾸면 다시 읽음

  // MOAVI: 글자 조건은 입력이 멈추면(0.4초) 첫 쪽부터 다시 읽음
  useEffect(() => {
    const timer = setTimeout(() => {
      if (paginationModel.page === 0) loadLogs()
      else setPaginationModel(prev => ({ ...prev, page: 0 }))
    }, 400)
    return () => clearTimeout(timer)
  }, [moaviF])

  // Recherche avec debounce
  useEffect(() => {
    const timer = setTimeout(() => {
      if (paginationModel.page === 0) {
        loadLogs()
      } else {
        setPaginationModel(prev => ({ ...prev, page: 0 }))
      }
    }, 300)

    
return () => clearTimeout(timer)
  }, [search])

  const handleReset = () => {
    setSearch('')
    setCategory('all')
    setStatus('all')
    setMoaviF(MOAVI_AUDIT_EMPTY)
    setSortModel([{ field: 'timestamp', sort: 'desc' }])
    setPaginationModel({ page: 0, pageSize: 25 })
  }

  // MOAVI: 지금 조건에 맞는 기록 전체를 내보냄 (보이는 쪽만이 아니라) — 내보내기 자체도 감사 기록에 남기고, 그 뒤에 내려받음
  const handleExport = async () => {
    if (exporting) return
    setExporting(true)
    setError('')
    setNotice('')

    try {
      const all = []
      let matched = 0

      for (let offset = 0; offset < EXPORT_MAX; offset += EXPORT_PAGE) {
        const res = await fetch(`/api/v1/audit?${buildParams(EXPORT_PAGE, offset)}`)
        const data = await res.json().catch(() => ({}))

        if (!res.ok) {
          setError(errorText(data))

          return
        }

        const page = data.data || []

        matched = data.meta?.total ?? matched
        all.push(...page)
        if (page.length < EXPORT_PAGE || all.length >= matched) break
      }

      const filters = Object.fromEntries(buildParams(0, 0).entries())

      delete filters.limit
      delete filters.offset
      delete filters.actionCodes
      delete filters.searchActions

      const rec = await fetch('/api/v1/audit/export', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rows: all.length, total: matched, filters }),
      })

      if (!rec.ok) {
        setError(t('audit.exportAuditFailed'))

        return
      }

      const headers = [t('audit.csvDate'), t('audit.csvUser'), t('audit.csvAction'), t('audit.csvCategory'), t('audit.csvResource'), t('audit.csvStatus'), t('audit.csvIp')]

      const rows = all.map(l => [
        formatDate(l.timestamp, dateLocale),
        auditActorText(l, { deletedToken: t('settings.apiTokens.deletedToken'), system: '—' }),
        ACTION_KEYS[l.action] ? t(ACTION_KEYS[l.action]) : l.action,
        CATEGORIES[l.category]?.labelKey ? t(CATEGORIES[l.category].labelKey) : l.category,
        l.resource_name || l.resource_id || '—',
        STATUS_KEYS[l.status] ? t(STATUS_KEYS[l.status]) : l.status,
        l.ip_address || '—',
      ])

      // Every cell quoted and formula-safe: the actor column carries what a
      // failed login typed, which may start with "=" (see ./csv.ts).
      // MOAVI: BOM 을 붙여 엑셀에서도 한글이 깨지지 않게 (lib/export/download)
      downloadCsv(toCsv([headers, ...rows]), `audit-${dateStamp()}.csv`)
      if (matched > all.length) setNotice(t('audit.exportTruncated', { count: all.length, total: matched }))
    } catch {
      setError(t('audit.exportFailed'))
    } finally {
      setExporting(false)
    }
  }

  const columns = useMemo(
    () => [
      {
        field: 'timestamp',
        headerName: t('common.date'),
        width: 160,
        renderCell: params => (
          <Tooltip title={formatDate(params.row.timestamp, dateLocale)}>
            <Typography variant='body2' sx={{ cursor: 'help' }}>
              {timeAgo(params.row.timestamp, t, dateLocale)}
            </Typography>
          </Tooltip>
        ),
      },
      {
        field: 'user_email',
        headerName: t('navigation.users'),
        width: 250,
        // A token-written row names the token (key icon, name and prefix);
        // sorting and filtering read that same text.
        valueGetter: auditActorValueGetter({
          deletedToken: t('settings.apiTokens.deletedToken'),
          system: t('audit.categories.system'),
        }),
        renderCell: params => <AuditActorCell row={params.row} />,
      },
      {
        field: 'action',
        headerName: t('common.actions'),
        width: 140,
        renderCell: params => (
          <Typography variant='body2' sx={{ fontWeight: 500 }}>
            {ACTION_KEYS[params.row.action] ? t(ACTION_KEYS[params.row.action]) : params.row.action}
          </Typography>
        ),
      },
      {
        field: 'category',
        headerName: t('audit.category'),
        width: 150,
        renderCell: params => <CategoryChip category={params.row.category} t={t} />,
      },
      {
        field: 'resource',
        headerName: t('navigation.resources'),
        flex: 1,
        minWidth: 180,
        renderCell: params => {
          const resourceType = params.row.resource_type
          const resourceName = params.row.resource_name
          const resourceId = params.row.resource_id

          if (!resourceType && !resourceName && !resourceId) {
            return <Typography variant='body2' sx={{ color: 'text.secondary' }}>—</Typography>
          }

          return (
            <Box sx={{ display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
              <Typography variant='body2' sx={{ lineHeight: 1.2 }}>
                {resourceName || resourceId || '—'}
              </Typography>
              {resourceType && (
                <Typography variant='caption' sx={{ color: 'text.secondary', lineHeight: 1.2 }}>
                  {resourceType}
                </Typography>
              )}
            </Box>
          )
        },
      },
      {
        field: 'status',
        headerName: t('common.status'),
        width: 100,
        renderCell: params => <StatusChip status={params.row.status} t={t} />,
      },
      {
        field: 'details',
        headerName: t('common.details'),
        width: 180,
        renderCell: params => (
          <DetailsCell details={params.row.details} errorMessage={params.row.error_message} />
        ),
      },
      {
        field: 'ip_address',
        headerName: 'IP',
        width: 130,
        renderCell: params => (
          <Typography variant='body2' sx={{ color: 'text.secondary', fontFamily: 'monospace', fontSize: 12 }}>
            {params.row.ip_address || '—'}
          </Typography>
        ),
      },
    ],
    [t, dateLocale]
  )

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, flex: 1, minHeight: 0 }}>
      {/* Header Actions */}
      <Box sx={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 1, flexShrink: 0 }}>
        {retention && (
          <Typography variant='caption' sx={{ mr: 'auto', color: 'text.secondary', display: 'flex', alignItems: 'center', gap: 0.5 }}>
            <i className='ri-time-line' />
            {t('audit.retentionNotice', { days: retention.retentionDays })}
          </Typography>
        )}
        <Button
          variant='outlined'
          size='small'
          startIcon={<i className='ri-refresh-line' />}
          onClick={loadLogs}
        >
          {t('common.refresh')}
        </Button>
        <Button
          variant='outlined'
          size='small'
          startIcon={<i className='ri-download-line' />}
          onClick={handleExport}
          disabled={logs.length === 0 || exporting}
        >
          {t('common.export')} CSV
        </Button>
      </Box>

      {/* Stats */}
      <StatsCards counts={counts} t={t} />

      {/* Filters + Table */}
      <Card variant='outlined' sx={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0, overflow: 'hidden' }}>
        <CardContent sx={{ pb: 0, flexShrink: 0 }}>
          <Stack direction='row' spacing={1.5} sx={{ flexWrap: 'wrap', alignItems: 'center', mb: 2 }}>
            <TextField
              size='small'
              placeholder={t('common.search')}
              value={search}
              onChange={e => setSearch(e.target.value)}
              sx={{ minWidth: 220 }}
              InputProps={{
                startAdornment: (
                  <InputAdornment position='start'>
                    <i className='ri-search-line' />
                  </InputAdornment>
                ),
              }}
            />

            <FormControl size='small' sx={{ minWidth: 150 }}>
              <InputLabel>{t('audit.category')}</InputLabel>
              <Select
                value={category}
                label={t('audit.category')}
                onChange={e => setCategory(e.target.value)}
              >
                <MenuItem value='all'>{t('common.all')}</MenuItem>
                {Object.entries(CATEGORIES).map(([key, cfg]) => (
                  <MenuItem key={key} value={key}>{t(cfg.labelKey)}</MenuItem>
                ))}
              </Select>
            </FormControl>

            <FormControl size='small' sx={{ minWidth: 120 }}>
              <InputLabel>{t('common.status')}</InputLabel>
              <Select
                value={status}
                label={t('common.status')}
                onChange={e => setStatus(e.target.value)}
              >
                <MenuItem value='all'>{t('common.all')}</MenuItem>
                <MenuItem value='success'>{t('common.success')}</MenuItem>
                <MenuItem value='failure'>{t('common.error')}</MenuItem>
                <MenuItem value='warning'>{t('common.warning')}</MenuItem>
              </Select>
            </FormControl>

            <MoaviAuditFilters value={moaviF} onChange={setMoaviF} />


            <Button variant='outlined' size='small' onClick={handleReset}>
              {t('common.reset')}
            </Button>

            <Typography variant='body2' sx={{ ml: 'auto', color: 'text.secondary' }}>
              {total} {t('navigation.events').toLowerCase()}
            </Typography>
          </Stack>
        </CardContent>

        {error && (
          <Alert severity='error' sx={{ mx: 2, mb: 2 }}>{error}</Alert>
        )}
        {notice && (
          <Alert severity='info' sx={{ mx: 2, mb: 2 }} onClose={() => setNotice('')}>{notice}</Alert>
        )}

        <Box sx={{ flex: 1, minHeight: 0, position: 'relative' }}>
          <Box sx={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}>
            <DataGrid
              rows={logs}
              columns={columns}
              loading={loading}
              paginationModel={paginationModel}
              onPaginationModelChange={setPaginationModel}
              pageSizeOptions={[25, 50, 100]}
              paginationMode='server'
              sortingMode='server' // MOAVI: 서버 정렬 (국가용 7.2.2)
              sortModel={sortModel}
              onSortModelChange={m => setSortModel(m.length ? m : [{ field: 'timestamp', sort: 'desc' }])}
              rowCount={total}
              disableRowSelectionOnClick
              density='compact'
              sx={{
                border: 'none',
                '& .MuiDataGrid-row': {
                  minHeight: '36px !important',
                  maxHeight: '36px !important',
                },
                '& .MuiDataGrid-cell': {
                  display: 'flex',
                  alignItems: 'center',
                  py: 0.5,
                },
                '& .MuiDataGrid-columnHeaders': {
                  borderBottom: '1px solid',
                  borderColor: 'divider',
                },
              }}
            />
          </Box>
        </Box>
      </Card>
    </Box>
  )
}
