'use client'

import { useEffect, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { Alert, Button, Chip, CircularProgress } from '@mui/material'
import {
  Action,
  Columns,
  Grid,
  Header,
  Panel,
  Pick,
  Popup,
  Review,
  Search,
  Summary,
  Tag,
  Tool,
  stamp,
  useCards
} from '@/components/moavi/security/Glance'
import AuditRecord, { preview } from '@/components/moavi/security/AuditRecord'
import { auditSummary } from './summary'
import { getDateLocale } from '@/lib/i18n/date'
import { usePageTitle } from '@/contexts/PageTitleContext'
import AuditActorCell, { auditActorText } from '@/components/security/AuditActorCell'

import { toCsv } from './csv'
import { dateStamp, downloadCsv } from '@/lib/export/download'
import MoaviAuditFilters, {
  MOAVI_AUDIT_EMPTY,
  validAuditTime,
  moaviActionCodes,
  moaviAuditParams
} from '@/components/moavi/MoaviAuditFilters' // MOAVI: 국가용 7.2.2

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
  api_tokens: { labelKey: 'audit.categories.apiTokens', icon: 'ri-key-2-line', color: 'warning' }
}

const ACTION_KEYS = {
  // MOAVI: 기록에는 있는데 화면 이름이 없어 영어 코드(rbac_role_created 등)로 보이던 작업
  sessions_revoked: 'audit.actions.mvSessionsRevoked',
  session_revoked_single: 'audit.actions.mvSessionRevokedSingle',
  sessions_revoked_all: 'audit.actions.mvSessionsRevokedAll',
  rbac_role_created: 'audit.actions.mvRbacRoleCreated',
  rbac_role_updated: 'audit.actions.mvRbacRoleUpdated',
  rbac_role_publication_changed: 'audit.actions.mvRbacRolePublication',
  rbac_role_ceiling_refused: 'audit.actions.mvRbacRoleCeilingRefused',
  rbac_service_desk_assigned: 'audit.actions.mvRbacServiceDeskAssigned',
  rbac_service_desk_updated: 'audit.actions.mvRbacServiceDeskUpdated',
  rbac_service_desk_revoked: 'audit.actions.mvRbacServiceDeskRevoked',
  rbac_role_deleted: 'audit.actions.mvRbacRoleDeleted',
  rbac_role_assigned: 'audit.actions.mvRbacRoleAssigned',
  rbac_role_revoked: 'audit.actions.mvRbacRoleRevoked',
  rbac_assignment_updated: 'audit.actions.mvRbacAssignmentUpdated',
  '2fa_enrolled': 'audit.actions.mv2faEnrolled',
  '2fa_disabled': 'audit.actions.mv2faDisabled',
  '2fa_login_failed': 'audit.actions.mv2faLoginFailed',
  '2fa_recovery_used': 'audit.actions.mv2faRecoveryUsed',
  '2fa_recovery_low': 'audit.actions.mv2faRecoveryLow',
  '2fa_recovery_regenerated': 'audit.actions.mv2faRecoveryRegenerated',
  '2fa_required_for_user': 'audit.actions.mv2faRequiredForUser',
  '2fa_requirement_cleared': 'audit.actions.mv2faRequirementCleared',
  ceph_noout: 'audit.actions.mvCephNoout',
  ceph_service: 'audit.actions.mvCephService',
  ceph_osd: 'audit.actions.mvCephOsd',
  ceph_create: 'audit.actions.mvCephCreate',
  ceph_pool_create: 'audit.actions.mvCephPoolCreate',
  ceph_pool_update: 'audit.actions.mvCephPoolUpdate',
  ceph_pool_delete: 'audit.actions.mvCephPoolDelete',
  ceph_osd_create: 'audit.actions.mvCephOsdCreate',
  ceph_osd_destroy: 'audit.actions.mvCephOsdDestroy',
  ceph_install: 'audit.actions.mvCephInstall',
  ceph_init: 'audit.actions.mvCephInit',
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
  'ai.action': 'audit.actions.aiAction'
}

/* --------------------------------
   Helpers
-------------------------------- */

// MOAVI: CSV 내보내기 — 지금 조건에 맞는 기록 전체를 쪽(500줄)씩 읽음. 너무 많으면 앞 50,000줄까지
const EXPORT_PAGE = 500
const EXPORT_MAX = 50_000

const STATUS_KEYS = { success: 'common.success', failure: 'common.error', warning: 'common.warning' }

function Daily({ days }) {
  const g = useTranslations('securityGlance')
  const locale = useLocale()
  if (!days || days.some(d => d.total == null)) return <div className='sg-empty'>{g('missing')}</div>
  // MOAVI: 눈금은 1·2·5 단위 (677·1354 같은 어중간한 값 대신)
  const peak = Math.max(0, ...days.map(d => d.total)) / 4
  const mag = 10 ** Math.floor(Math.log10(Math.max(1, peak)))
  const max = 4 * Math.max(1, [1, 2, 5, 10].map(m => m * mag).find(v => v >= peak) ?? 10 * mag)
  const x = i => 64 + i * 70
  const y = n => 134 - (112 * n) / max
  const points = k => days.map((d, i) => x(i) + ',' + y(d[k])).join(' ')
  return (
    <svg
      viewBox='0 0 528 166'
      style={{ width: '100%', maxHeight: 174, margin: 'auto', fontSize: 12 }}
      role='img'
      aria-label={g('daily')}
    >
      <defs>
        <linearGradient id='sgArea' x2='0' y2='1'>
          <stop stopColor='#227aff' stopOpacity='.32' />
          <stop offset='1' stopColor='#227aff' stopOpacity='.02' />
        </linearGradient>
      </defs>
      {[0, 1, 2, 3, 4].map(i => (
        <g key={i}>
          <text textAnchor='end' x='51' y={y((i * max) / 4) + 4} fill='var(--sg-grey)'>
            {(i * max) / 4}
          </text>
          <line
            x1='60'
            x2='491'
            y1={y((i * max) / 4)}
            y2={y((i * max) / 4)}
            stroke='var(--line)'
            strokeDasharray='4 3'
          />
        </g>
      ))}
      <polygon points={'64,134 ' + points('total') + ' 484,134'} fill='url(#sgArea)' />
      {['total', 'failure'].map(
        k =>
          days.every(d => d[k] != null) && (
            <g key={k} stroke={k === 'total' ? 'var(--sg-blue)' : 'var(--sg-red)'} strokeWidth='2'>
              <polyline points={points(k)} fill='none' />
              {days.map((d, i) => (
                <circle key={i} cx={x(i)} cy={y(d[k])} r='3.5' fill='var(--paper)'>
                  <title>
                    {stamp(d.start, locale, 'date')} · {g(k)} {d[k]}
                  </title>
                </circle>
              ))}
            </g>
          )
      )}
      {days.map((d, i) => (
        <text key={i} x={x(i)} y='157' textAnchor='middle' fill='var(--sg-grey)'>
          {stamp(d.start, locale, 'day')}
        </text>
      ))}
    </svg>
  )
}

export default function AuditPage() {
  const t = useTranslations()
  const dateLocale = getDateLocale(useLocale())
  const [logs, setLogs] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [total, setTotal] = useState(null)
  const [updated, mark] = useState(null)
  const [revision, refresh] = useState(0)
  const cards = useCards('logs,daily')
  const g = useTranslations('securityGlance')
  const [hidden, setHidden] = useState([])
  const [group, setGroup] = useState('')
  const [draft, setDraft] = useState(null)
  const [record, selectRecord] = useState(null)
  const [confirm, setConfirm] = useState(false)
  const [input, setInput] = useState('')
  const [loginOnly, setLoginOnly] = useState(false)
  const [retention, setRetention] = useState(null)

  const { setPageInfo } = usePageTitle()

  useEffect(() => {
    setPageInfo(t('securityGlance.audit'), t('navigation.securityAccess'), 'ri-file-search-line')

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
        if (!cancelled) setRetention(json?.data?.autoCleanup ? json.data : null)
      })
      .catch(() => {})

    return () => {
      cancelled = true
    }
  }, [revision])

  // Filters
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('all')
  const [status, setStatus] = useState('all')
  const [paginationModel, setPaginationModel] = useState({ page: 0, pageSize: 25 })
  const [moaviF, setMoaviF] = useState(MOAVI_AUDIT_EMPTY) // MOAVI: 기간·사용자·IP·작업·대상, AND/OR
  const [sortModel, setSortModel] = useState([{ field: 'timestamp', sort: 'desc' }]) // MOAVI: 서버 정렬

  const [exporting, setExporting] = useState(false)
  const [notice, setNotice] = useState('')

  const actionCodesOf = term => moaviActionCodes(term, t, ACTION_KEYS)

  // 지금 화면의 조건 그대로 (표와 CSV 내보내기가 같이 씀)
  const buildParams = (limit, offset) => {
    const params = new URLSearchParams({ limit: String(limit), offset: String(offset) })

    if (search) {
      params.set('search', search)
      // MOAVI: 검색어가 화면에 보이는 작업 이름(한국어 등)에 맞으면 그 작업 코드도 찾음
      const codes = actionCodesOf(search)
      if (codes.length) params.set('searchActions', codes.join(','))
    }
    if (loginOnly) params.set('action', 'login_failed')
    if (category !== 'all') params.set('category', category)
    if (status !== 'all') params.set('status', status)
    moaviAuditParams(params, moaviF, sortModel, actionCodesOf)

    return params
  }

  // MOAVI: 알려진 오류는 화면 말로
  const errorText = data => (data?.code === 'E_AUDIT_DATE' ? t('audit.invalidDate') : data?.error || t('common.error'))

  const [summary, setSummary] = useState(null)
  const first = () => setPaginationModel(prev => ({ ...prev, page: 0 }))
  useEffect(() => {
    if (input === search) return
    const timer = setTimeout(() => {
      setSearch(input)
      first()
    }, 300)
    return () => clearTimeout(timer)
  }, [input, search])
  const filters = buildParams(1, 0)
  filters.delete('order')
  filters.delete('sort')
  const key = filters.toString()
  // A new page or sort with the same filters and total reuses the same summary.
  const [source, setSource] = useState(null)
  const request = buildParams(paginationModel.pageSize, paginationModel.page * paginationModel.pageSize).toString()
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    async function read() {
      setLoading(true)
      setError('')

      try {
        const res = await fetch('/api/v1/audit?' + request, { signal })
        const data = await res.json()
        if (signal.aborted) return
        if (!res.ok) {
          setError(errorText(data))
          setTotal(null)
          setLogs([])
          return
        }
        if (!Number.isFinite(data.meta?.total) || !Array.isArray(data.data)) throw Error()
        setSource(prev =>
          prev && prev.key === key && prev.total === data.meta.total && prev.revision === revision
            ? prev
            : { key, total: data.meta.total, rows: data.data, revision }
        )
        setTotal(data.meta.total)
        setLogs(data.data)
        mark(Date.now())
      } catch {
        if (!signal.aborted) {
          setTotal(null)
          setLogs([])
          setError(t('errors.loadingError'))
        }
      } finally {
        if (!signal.aborted) setLoading(false)
      }
    }
    read()
    return () => controller.abort()
  }, [request, revision])
  useEffect(() => {
    if (!source) return
    const controller = new AbortController()
    auditSummary(source.key, source.rows, source.total, controller.signal).then(stats => {
      if (!controller.signal.aborted) setSummary({ source, stats })
    })
    return () => controller.abort()
  }, [source])
  const counts = summary?.source === source && source?.key === key ? summary?.stats : null
  function reset() {
    setInput('')
    setSearch('')
    setStatus('all')
    setCategory('all')
    setHidden([])
    setGroup('')
    setLoginOnly(false)
    setMoaviF(MOAVI_AUDIT_EMPTY)
    setSortModel([{ field: 'timestamp', sort: 'desc' }])
    setPaginationModel({ page: 0, pageSize: 25 })
  }
  function narrow(status, login = false) {
    setStatus(status)
    if (login && moaviF.match === 'any') setMoaviF(prev => ({ ...prev, match: 'all' }))
    setLoginOnly(login)
    first()
    cards.go('logs')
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
        body: JSON.stringify({ rows: all.length, total: matched, filters })
      })

      if (!rec.ok) {
        setError(t('audit.exportAuditFailed'))

        return
      }

      const headers = [
        t('audit.csvDate'),
        t('audit.csvUser'),
        t('audit.csvAction'),
        t('audit.csvCategory'),
        t('audit.csvResource'),
        t('audit.csvStatus'),
        t('audit.csvIp')
      ]

      const rows = all.map(l => [
        stamp(l.timestamp, dateLocale),
        auditActorText(l, { deletedToken: t('settings.apiTokens.deletedToken'), system: '—' }),
        ACTION_KEYS[l.action] ? t(ACTION_KEYS[l.action]) : l.action,
        CATEGORIES[l.category]?.labelKey ? t(CATEGORIES[l.category].labelKey) : l.category,
        l.resource_name || l.resource_id || '—',
        STATUS_KEYS[l.status] ? t(STATUS_KEYS[l.status]) : l.status,
        l.ip_address || '—'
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

  const actor = row =>
    auditActorText(row, { deletedToken: t('settings.apiTokens.deletedToken'), system: t('audit.categories.system') })
  const labels = { success: t('common.success'), failure: g('failure'), warning: g('warning') }
  const categories = Object.fromEntries(Object.entries(CATEGORIES).map(([k, c]) => [k, t(c.labelKey)]))
  const categoryLabel = row => categories[row.category] || row.category
  const statusLabel = row => labels[row.status] || row.status
  const action = row => (ACTION_KEYS[row.action] ? t(ACTION_KEYS[row.action]) : row.action)
  const columns = [
    {
      field: 'timestamp',
      width: '12%',
      headerName: g('time'),
      renderCell: ({ row }) => (
        <span title={stamp(row.timestamp, dateLocale)}>{stamp(row.timestamp, dateLocale, 'short')}</span>
      )
    },
    {
      field: 'user_email',
      width: '18%',
      headerName: g('user'),
      renderCell: ({ row }) => (
        <span title={actor(row)}>
          <AuditActorCell row={row} />
        </span>
      )
    },
    {
      field: 'action',
      headerName: g('action'),
      renderCell: ({ row }) => <strong title={row.action}>{action(row)}</strong>
    },
    {
      field: 'category',
      width: '11%',
      headerName: g('category'),
      renderCell: ({ row }) => (
        <Tag tone={row.category === 'auth' ? 'purple' : row.category === 'security' ? 'amber' : 'blue'}>
          {categoryLabel(row)}
        </Tag>
      )
    },
    {
      field: 'resource',
      width: '14%',
      headerName: g('target'),
      renderCell: ({ row }) => (
        <span title={[row.resource_type, row.resource_id].filter(Boolean).join(' · ')}>
          {row.resource_name || row.resource_id || row.resource_type || '—'}
        </span>
      )
    },
    {
      field: 'status',
      width: '8%',
      headerName: g('result'),
      renderCell: ({ row }) => (
        <Tag tone={{ failure: 'red', warning: 'amber', success: 'green' }[row.status]}>{statusLabel(row)}</Tag>
      )
    },
    {
      field: 'details',
      width: '16%',
      headerName: g('details'),
      sortable: false,
      renderCell: ({ row }) => {
        const text = preview(row)
        return (
          <button
            className='sg-link'
            title={text}
            style={{ maxWidth: '100%', whiteSpace: 'nowrap', textOverflow: 'ellipsis', overflow: 'hidden' }}
            onClick={() => selectRecord(row)}
          >
            {text ? text.slice(0, row.error_message ? 50 : 40) : g('details')} ›
          </button>
        )
      }
    },
    { field: 'ip_address', headerName: 'IP' }
  ]
  const groups = { actor, category: categoryLabel, status: statusLabel }
  const failure = counts?.failure,
    warning = counts?.warning,
    login = counts?.login
  const split =
    failure != null && warning != null && failure + warning <= total
      ? [
          [total - failure - warning, 'green'],
          [warning, 'amber'],
          [failure, 'red']
        ]
      : []
  const ratio = n => (n != null && total ? g('percent', { n: Math.round((n * 100) / total) }) : '')
  const active = Object.entries(moaviF).filter(([k, v]) => v && v !== MOAVI_AUDIT_EMPTY[k])
  const condition = ([k, v]) =>
    g(k) + ' · ' + (['from', 'to'].includes(k) ? stamp(v, dateLocale) : k === 'match' ? 'OR' : v)
  const headers = columns.filter(c => c.field !== 'details').map(c => c.headerName)
  return (
    <div className='sg'>
      <Header
        title={g('audit')}
        updated={updated}
        badge={total == null ? null : g('eventCount', { n: total })}
        onRefresh={() => refresh(n => n + 1)}
      >
        {retention && <small>{t('audit.retentionNotice', { days: retention.retentionDays })}</small>}
        <Action
          icon='download'
          label={g('exportCsv')}
          disabled={!total || loading || exporting || input !== search}
          primary
          onClick={() => setConfirm(true)}
        />
      </Header>
      {error && <Alert severity='error'>{error}</Alert>}
      {notice && (
        <Alert severity='info' onClose={() => setNotice('')}>
          {notice}
        </Alert>
      )}
      {total != null && (
        <>
          <Summary
            segments={split}
            items={[
              {
                icon: 'file-list-3',
                title: g('total'),
                value: total,
                unit: 'events',
                hint: g('based'),
                onClick: () => cards.go('logs')
              },
              {
                icon: 'calendar',
                title: g('today'),
                tone: 'teal',
                value: counts?.today,
                unit: 'events',
                hint: g('midnight'),
                onClick: () => {
                  const d = new Date()
                  d.setHours(0, 0, 0, 0)
                  const local = new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
                  setMoaviF({ ...moaviF, from: moaviF.from > local ? moaviF.from : local })
                  first()
                  cards.go('logs')
                }
              },
              {
                icon: 'error-warning',
                title: g('failure'),
                tone: 'red',
                value: failure,
                unit: 'events',
                hint: login != null ? g('loginCount', { n: login }) : '',
                onClick: () => narrow('failure')
              },
              {
                icon: 'alert',
                title: g('warning'),
                tone: 'amber',
                value: warning,
                unit: 'events',
                hint: ratio(warning),
                onClick: () => narrow('warning')
              },
              {
                icon: 'shield-keyhole',
                title: g('auth'),
                tone: 'purple',
                value: counts?.auth,
                unit: 'events',
                hint: ratio(counts?.auth),
                onClick: () => {
                  setCategory('auth')
                  first()
                  cards.go('logs')
                }
              }
            ]}
          />
          <Review
            tasks={[
              {
                icon: 'lock',
                tone: 'red',
                title: g('loginCount', { n: login ?? 0 }),
                value: login,
                hint: g('loginHint'),
                action: g('showLogin'),
                onClick: () => narrow('failure', true)
              },
              {
                icon: 'alert',
                tone: 'amber',
                title: g('warnCount', { n: warning ?? 0 }),
                value: warning,
                hint: g('warnHint'),
                action: g('showWarnings'),
                onClick: () => narrow('warning')
              },
              {
                icon: 'file-search',
                tone: 'purple',
                title: g('failureCount', { n: failure ?? 0 }),
                value: failure,
                hint: g('failureHint'),
                action: g('showFailures'),
                onClick: () => narrow('failure')
              }
            ]}
          >
            <Panel
              icon='line-chart'
              title={g('daily')}
              tools={
                <small>
                  {g('lastWeek')} <span style={{ color: 'var(--sg-blue)' }}>● {g('total')}</span>{' '}
                  <span style={{ color: 'var(--sg-red)' }}>● {g('failure')}</span>
                </small>
              }
            >
              {counts ? <Daily days={counts.days} /> : <CircularProgress size={22} sx={{ m: 'auto' }} />}
            </Panel>
          </Review>
        </>
      )}
      <Panel
        title={g('logs')}
        id='logs'
        icon='file-search'
        count={total}
        tools={
          <>
            <Search label={g('findAudit')} value={input} set={setInput} />
            <Pick
              label={g('group')}
              value={group}
              set={setGroup}
              options={{ '': g('none'), actor: g('user'), category: g('category'), status: g('result') }}
            />
            <Pick
              label={g('category')}
              value={category}
              set={v => {
                setCategory(v)
                first()
              }}
              options={{ all: g('allCategories'), ...categories }}
            />
            <Pick
              label={g('result')}
              value={status}
              set={v => {
                setStatus(v)
                setLoginOnly(false)
                first()
              }}
              options={{ all: g('allResults'), ...labels }}
            />
            <Action icon='filter' label={g('advanced')} onClick={() => setDraft(moaviF)} />
            <Columns columns={columns} hidden={hidden} set={setHidden} />
            <Tool icon='arrow-go-back' label={g('reset')} onClick={reset} />
          </>
        }
      >
        {(loginOnly || !!active.length) && (
          <div style={{ padding: 10 }}>
            {loginOnly && (
              <Chip
                label={g('failedLogin')}
                onDelete={() => {
                  setLoginOnly(false)
                  first()
                }}
              />
            )}
            {active.map(([k, v]) => (
              <Chip
                key={k}
                label={condition([k, v])}
                onDelete={() => {
                  setMoaviF({ ...moaviF, [k]: MOAVI_AUDIT_EMPTY[k] })
                  first()
                }}
              />
            ))}
          </div>
        )}
        {loading ? (
          <CircularProgress size={22} sx={{ m: 4 }} />
        ) : (
          total != null && (
            <Grid
              compact
              columns={columns}
              rows={logs}
              hidden={hidden}
              group={groups[group]}
              sizes={[25, 50, 100]}
              server={{
                paging: paginationModel,
                setPaging: setPaginationModel,
                sort: sortModel[0],
                setSort: v => {
                  setSortModel([v])
                  first()
                },
                total
              }}
            />
          )
        )}
      </Panel>
      <Panel {...cards.fold('daily')} icon='calendar' title={g('dailyTable')}>
        <table className='sg-table sg-compact'>
          <thead>
            <tr>
              <th>{t('common.date')}</th>
              <th>{g('total')}</th>
              <th>{g('failure')}</th>
            </tr>
          </thead>
          <tbody>
            {counts?.days.map(d => (
              <tr key={d.start.toISOString()}>
                <td>{stamp(d.start, dateLocale, 'date')}</td>
                <td>{d.total ?? g('missing')}</td>
                <td>{d.failure ?? g('missing')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Panel>
      {draft && (
        <Popup
          title={g('advanced')}
          onClose={() => setDraft(null)}
          actions={
            <>
              <Button onClick={() => setDraft(MOAVI_AUDIT_EMPTY)}>{g('reset')}</Button>
              <Button
                disabled={!validAuditTime(draft.from) || !validAuditTime(draft.to)}
                variant='contained'
                onClick={() => {
                  setMoaviF(draft)
                  setDraft(null)
                  first()
                }}
              >
                {g('apply')}
              </Button>
            </>
          }
        >
          <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', paddingBlock: 10 }}>
            <MoaviAuditFilters value={draft} onChange={setDraft} />
          </div>
        </Popup>
      )}
      {record && (
        <Popup title={action(record)} onClose={() => selectRecord(null)}>
          <AuditRecord row={record} />
        </Popup>
      )}
      {confirm && (
        <Popup
          title={g('exportCsv')}
          onClose={() => setConfirm(false)}
          actions={
            <Button
              variant='contained'
              onClick={() => {
                setConfirm(false)
                handleExport()
              }}
            >
              {g('download')}
            </Button>
          }
        >
          <p>{g('exportInfo', { n: total, max: EXPORT_MAX })}</p>
          <p>
            {[search, categories[category], labels[status], loginOnly && g('failedLogin'), ...active.map(condition)]
              .filter(Boolean)
              .join(' · ') || g('allResults')}
          </p>
          <p>{headers.join(' · ')}</p>
        </Popup>
      )}
    </div>
  )
}
