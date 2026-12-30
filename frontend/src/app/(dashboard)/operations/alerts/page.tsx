'use client'

import { useEffect, useMemo, useState, useCallback } from 'react'

import { useRouter, useSearchParams } from 'next/navigation'

import { useSession } from 'next-auth/react'
import useSWR, { useSWRConfig } from 'swr'

import { useLocale, useTranslations } from 'next-intl'

import {
  Alert,
  Autocomplete,
  Box,
  Button,
  Card,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControl,
  FormControlLabel,
  InputLabel,
  Menu,
  MenuItem,
  Select,
  Stack,
  Switch,
  TextField,
  Tooltip,
  Typography
} from '@mui/material'
import { DataGrid, GridColDef, GridRowSelectionModel, gridFilteredSortedRowIdsSelector, gridPaginatedVisibleSortedGridRowIdsSelector, useGridApiRef } from '@mui/x-data-grid'

import IncidentDialog from '@/components/incidents/IncidentDialog'
import { useIncidentsEnabled } from '@/components/incidents/useIncidentsEnabled'
import { useRBAC } from '@/contexts/RBACContext'
import { usePageTitle } from '@/contexts/PageTitleContext'
import { useTenant } from '@/contexts/TenantContext'
import EnterpriseGuard from '@/components/guards/EnterpriseGuard'
import { Features, useLicense } from '@/contexts/LicenseContext'
import { useToast } from '@/contexts/ToastContext'
import { useOrchestratorAlerts, useAlertRules } from '@/hooks/useAlerts'
import { useConnections } from '@/hooks/useConnections'
import { ackBmcAlerts, deleteBmcAlerts, isBmcAlertId, MoaviStatusCell, refreshBmcAlerts, useMoaviBmcAlertRows } from '@/components/moavi/moaviBmcAlertRows' // MOAVI: BMC 경보
import { resolveSelectedRowIds } from '@/utils/gridSelection'
import { CardsSkeleton, TableSkeleton } from '@/components/skeletons'
import { errorMessage, jsonInit, requireOk, settleCounts } from '@/lib/api/fetchJsonSafe'

import { hvAlarmItems, isVmwareAlertId as isVcenterAlertId, postHvAlarmAction, useVmwareAll, vmwareAlertRows } from '@/components/moavi/vmware/vmwareModel' // MOAVI: vCenter·Hyper-V·Nutanix·Citrix XenServer 경보도 같은 표에 (확인·삭제는 MOAVI 안에서만)
import { isReplicaAlertId, useReplicaAlertRows } from '@/components/moavi/vmware/replicaAlerts' // MOAVI: Proxmox 복제 실패·지연
import { ackNetAnomalyAlerts, deleteNetAnomalyAlerts, isNetAnomalyAlertId, useNetAnomalyAlertRows } from '@/components/moavi/enterprise/network/traffic/netAnomalyAlertRows' // MOAVI: 이상 트래픽 (네트워크 보안)
import { useTheme } from '@mui/material/styles'
import { useAlertDisplay } from '@/components/moavi/enterprise/alerts/useAlertDisplay'
import AlertIncidentLink from '@/components/moavi/enterprise/alerts/AlertIncidentLink'
import '@/components/moavi/enterprise/alerts/alerts.css'
import MoaviAlertsSummary from '@/components/moavi/enterprise/alerts/MoaviAlertsSummary'
import MoaviAlertInbox from '@/components/moavi/enterprise/alerts/MoaviAlertInbox'
import MoaviAlertRuleCards from '@/components/moavi/enterprise/alerts/MoaviAlertRuleCards'
import { ruleHits, inventoryLink, kindOf, sourceOf, uniqueAlerts, type Kind } from '@/components/moavi/enterprise/alerts/alertsModel'
import { useMoaviView } from '@/components/moavi/enterprise/network/rules/MoaviViewSwitch'
import MoaviAlertFeatureHelp from '@/components/moavi/alerts/MoaviAlertFeatureHelp' // MOAVI: 기능 설명 (TTA-26-03298 3차 결함 10)
import { AlertMessageCell, IncidentButtons, IncidentCell, summarizeDeletes } from './AlertIncidentParts'
import IncidentsTab from './IncidentsTab'
import { useAlertIncidents } from './useAlertIncidents'

/* --------------------------------
   Types
-------------------------------- */

interface AlertData {
  id: string
  connection_id: string
  type: string
  severity: 'info' | 'warning' | 'critical'
  status: 'active' | 'acknowledged' | 'resolved' | 'silenced'
  resource: string
  resource_type: string
  resource_name?: string
  message: string
  current_value: number
  threshold: number
  unit: string
  occurrences: number
  first_seen_at: string
  last_seen_at: string
  silenced_until?: string | null
  silenced_by?: string
  _original_status?: string
  _fingerprint?: string
  rule_id?: string
}

interface EventRule {
  id: string
  name: string
  description: string
  enabled: boolean
  category: 'task' | 'log' | 'all'
  level: 'error' | 'warning' | 'info' | 'all'
  task_types: string
  pattern: string
  exclude_pattern: string
  connection_id: string
  node_pattern: string
  severity: 'info' | 'warning' | 'critical'
  notify_email: boolean
  created_at: string
  updated_at: string
}

/* --------------------------------
   Proxmox task types
-------------------------------- */

const TASK_TYPES = [
  // VM (QEMU)
  { id: 'qmstart', label: 'VM Start', group: 'VM' },
  { id: 'qmstop', label: 'VM Stop', group: 'VM' },
  { id: 'qmshutdown', label: 'VM Shutdown', group: 'VM' },
  { id: 'qmreboot', label: 'VM Reboot', group: 'VM' },
  { id: 'qmsuspend', label: 'VM Suspend', group: 'VM' },
  { id: 'qmresume', label: 'VM Resume', group: 'VM' },
  { id: 'qmclone', label: 'VM Clone', group: 'VM' },
  { id: 'qmcreate', label: 'VM Create', group: 'VM' },
  { id: 'qmdestroy', label: 'VM Delete', group: 'VM' },
  { id: 'qmmigrate', label: 'VM Migrate', group: 'VM' },
  { id: 'qmrollback', label: 'VM Rollback', group: 'VM' },
  { id: 'qmsnapshot', label: 'VM Snapshot', group: 'VM' },
  { id: 'qmdelsnapshot', label: 'VM Delete Snapshot', group: 'VM' },
  // Container (LXC)
  { id: 'vzstart', label: 'CT Start', group: 'Container' },
  { id: 'vzstop', label: 'CT Stop', group: 'Container' },
  { id: 'vzshutdown', label: 'CT Shutdown', group: 'Container' },
  { id: 'vzreboot', label: 'CT Reboot', group: 'Container' },
  { id: 'vzsuspend', label: 'CT Suspend', group: 'Container' },
  { id: 'vzresume', label: 'CT Resume', group: 'Container' },
  { id: 'vzcreate', label: 'CT Create', group: 'Container' },
  { id: 'vzdestroy', label: 'CT Delete', group: 'Container' },
  { id: 'vzmigrate', label: 'CT Migrate', group: 'Container' },
  // Backup
  { id: 'vzdump', label: 'Backup (vzdump)', group: 'Backup' },
  { id: 'imgcopy', label: 'Image Copy', group: 'Backup' },
  { id: 'download', label: 'Download', group: 'Backup' },
  // System
  { id: 'vncproxy', label: 'VNC Console', group: 'System' },
  { id: 'vncshell', label: 'Shell Console', group: 'System' },
  { id: 'spiceproxy', label: 'SPICE Console', group: 'System' },
  { id: 'aptupdate', label: 'APT Update', group: 'System' },
  { id: 'startall', label: 'Start All', group: 'System' },
  { id: 'stopall', label: 'Stop All', group: 'System' },
  { id: 'migrateall', label: 'Migrate All', group: 'System' },
  { id: 'srvreload', label: 'Service Reload', group: 'System' },
  { id: 'srvrestart', label: 'Service Restart', group: 'System' },
  // Ceph
  { id: 'cephcreateosd', label: 'Ceph Create OSD', group: 'Ceph' },
  { id: 'cephdestroyosd', label: 'Ceph Destroy OSD', group: 'Ceph' },
]

/* --------------------------------
   Helpers
-------------------------------- */

function useTimeAgo(t: ReturnType<typeof useTranslations>) {
  return (date: string) => {
    if (!date || !Number.isFinite(Date.parse(date))) return '—'
    const now = new Date()
    const past = new Date(date)
    const diff = Math.floor((now.getTime() - past.getTime()) / 1000)

    if (diff < 60) return t('time.justNow')
    if (diff < 3600) return t('time.minutesAgo', { count: Math.floor(diff / 60) })
    if (diff < 86400) return t('time.hoursAgo', { count: Math.floor(diff / 3600) })
    return t('time.daysAgo', { count: Math.floor(diff / 86400) })
  }
}

/* --------------------------------
   Components
-------------------------------- */

function SeverityChip({ severity, t }: { severity: string; t: ReturnType<typeof useTranslations> }) {
  const config: Record<string, { labelKey: string; color: 'error' | 'warning' | 'info' }> = {
    critical: { labelKey: 'alerts.inboxA.critical', color: 'error' },
    warning: { labelKey: 'alerts.inboxA.warning', color: 'warning' },
    info: { labelKey: 'alerts.inboxA.info', color: 'info' }
  }

  const cfg = config[severity] || config.info


return <Chip size="small" label={t(cfg.labelKey)} color={cfg.color} />
}

function StatusChip({ status, t }: { status: string; t: ReturnType<typeof useTranslations> }) {
  const config: Record<string, { labelKey: string; color: 'error' | 'warning' | 'success' | 'default'; variant: 'filled' | 'outlined' }> = {
    active: { labelKey: 'alerts.inboxA.active', color: 'error', variant: 'filled' },
    acknowledged: { labelKey: 'alerts.inboxA.acknowledged', color: 'warning', variant: 'outlined' },
    resolved: { labelKey: 'alerts.inboxA.resolved', color: 'success', variant: 'outlined' },
    silenced: { labelKey: 'alerts.inboxA.silenced', color: 'default', variant: 'outlined' }
  }

  const cfg = config[status] || { labelKey: '', color: 'default' as const, variant: 'outlined' as const }


return <Chip size="small" label={cfg.labelKey ? t(cfg.labelKey) : status} color={cfg.color} variant={cfg.variant} />
}

/* --------------------------------
   Page
-------------------------------- */

// MOAVI: 정규식으로 읽히지 않는 패턴인지 (엔진 safeRegex 와 같은 기준 — 대소문자 무시)
function moaviRegexBroken(v?: string): boolean {
  if (!v) return false
  try { new RegExp(v, 'i'); return false } catch { return true }
}

export default function AlertsPage() {
  const t = useTranslations()
  const { setPageInfo } = usePageTitle()
  const { data: session } = useSession()
  const { isEnterprise: licensedEnterprise, hasFeature } = useLicense()
  const isEnterprise = licensedEnterprise === true || hasFeature?.(Features.ALERTS) === true // MOAVI: Enterprise 판이 아니어도 라이선스가 그 기능을 주면 (스탠다드 판)
  // Tenant-aware narrowing: vDC tenants only manage VM-scope rules, so the
  // Task Type catalogue hides Container/Backup/System/Ceph entries.
  const { currentTenant } = useTenant()
  const isVdcTenant = !!currentTenant && currentTenant.id !== 'default'
  const visibleTaskTypes = useMemo(() => {
    const groups: Record<string, string> = { Container: 'drsPage.container', Backup: 'reports.types.backup', System: 'settings.system' }
    const types = isVdcTenant ? TASK_TYPES.filter(tt => tt.group === 'VM') : TASK_TYPES
    return types.map(tt => {
      const key = ['events.taskTypes.', 'tasks.types.'].map(prefix => prefix + tt.id).find(k => t.has(k))
      return { ...tt, label: key ? t(key) : tt.id, group: groups[tt.group] && t.has(groups[tt.group]) ? t(groups[tt.group]) : tt.group }
    })
  }, [isVdcTenant, t])
  const [mounted, setMounted] = useState(false)
  const [tab, setTab] = useState(0)
  const moaviLocale = useLocale()
  const [alertView, setAlertView] = useMoaviView('alerts.inbox.view') // MOAVI: 묶어서(그림) / 표로
  const [ruleView, setRuleView] = useMoaviView('alerts.rules.view')
  const router = useRouter()
  const searchParams = useSearchParams()
  const { hasPermission, hasPermissionOn } = useRBAC()
  const display = useAlertDisplay()
  const tx = display.t
  const theme = useTheme()
  const [kind, setKind] = useState<Kind | null>(null)
  const [selected, setSelected] = useState<string>()
  const [muteId, setMuteId] = useState<string>()
  const [confirming, setConfirming] = useState(false)
  const { mutate: globalMutate } = useSWRConfig()
  const incidentsEnabled = useIncidentsEnabled()
  const [incidentDialog, setIncidentDialog] = useState<{ incidentId: string | null; seedAlertId?: string } | null>(null)

  const { showToast } = useToast()

  // Dialog pour créer/éditer une règle
  const [ruleDialog, setRuleDialog] = useState(false)
  const [editingRule, setEditingRule] = useState<EventRule | null>(null)

  const [ruleForm, setRuleForm] = useState<Partial<EventRule>>({
    name: '', description: '', enabled: true,
    category: 'all', level: 'error', task_types: '',
    pattern: '', exclude_pattern: '', connection_id: '', node_pattern: '',
    severity: 'warning', notify_email: true
  })

  const [savingRule, setSavingRule] = useState(false)

  // Dialogs de confirmation
  const [confirmDialog, setConfirmDialog] = useState<{
    open: boolean
    title: string
    message: string
    targets?: string[]
    resolving?: boolean
    onConfirm: () => void | Promise<void>
  }>({ open: false, title: '', message: '', onConfirm: () => {} })

  // Filtres
  const [search, setSearch] = useState('')
  const [severityFilter, setSeverityFilter] = useState('all')
  const [statusFilter, setStatusFilter] = useState('active')

  // Selection for bulk actions. The concrete id list is derived below, once
  // filteredAlerts (the grid's row set) exists.
  const [selectionModel, setSelectionModel] = useState<GridRowSelectionModel>({ type: 'include', ids: new Set() })

  // Mute popover
  const [muteAnchorEl, setMuteAnchorEl] = useState<null | HTMLElement>(null)
  const [muteTargetFingerprint, setMuteTargetFingerprint] = useState<string | null>(null)

  // Montage côté client
  useEffect(() => {
    setMounted(true)
  }, [])

  // ?tab=incidents opens the Incidents tab once the register is on offer
  const wantsIncidentsTab = searchParams?.get('tab') === 'incidents'

  useEffect(() => {
    if (incidentsEnabled && wantsIncidentsTab) setTab(2)
  }, [incidentsEnabled, wantsIncidentsTab])

  useEffect(() => {
    if (!incidentsEnabled) {
      setTab(current => current === 2 ? 0 : current)
      setIncidentDialog(null)
    }
  }, [incidentsEnabled])

  useEffect(() => {
    setPageInfo(t('alerts.title'), t('alerts.title'), 'ri-notification-3-line')

return () => setPageInfo('', '', '')
  }, [setPageInfo, t])

  // SWR data fetching - only fetch when Enterprise mode is active
  const {
    data: alertsData,
    error: alertsError,
    isLoading: alertsLoading,
    mutate: mutateAlerts
  } = useOrchestratorAlerts(isEnterprise, statusFilter)

  // 상태별 서버 조회를 유지하면서 상단 집계에는 항상 확인 대기 원본을 쓴다.
  const pendingQuery = useOrchestratorAlerts(isEnterprise && statusFilter !== 'active', 'active')
  const pendingData = statusFilter === 'active' ? alertsData : pendingQuery.data

  const {
    data: rulesData,
    isLoading: rulesLoading,
    error: rulesError,
    mutate: mutateRules
  } = useAlertRules(isEnterprise)

  // Resolve connection names for the alert "resource" column. The VM/guest name
  // now comes from the alert itself (resource_name, stamped by the orchestrator);
  // we only join the connection (cluster/host) name from the SWR-cached
  // connections list shared with other pages.
  const { data: connectionsResp } = useConnections()
  const ruleConnections = (connectionsResp?.data ?? []).filter((c: { type?: string }) => c.type === 'pve')

  const connNameById = useMemo(() => {
    const m = new Map<string, string>()
    for (const c of (connectionsResp?.data || [])) m.set(c.id, c.name)
    return m
  }, [connectionsResp])

  // Derive state from SWR data
  const moaviBmc = useMoaviBmcAlertRows() // MOAVI: 하드웨어(BMC) 경보도 같은 표에
  const moaviVmw = useVmwareAll() // MOAVI: VMware 연결의 vCenter 경보
  const moaviVmwAll = useMemo(() => vmwareAlertRows(moaviVmw.conns, true), [moaviVmw.conns])
  const moaviVmwRows = useMemo(() => moaviVmwAll.filter(r => !r._moaviDeleted), [moaviVmwAll])
  const moaviVmwDeleted = useMemo(() => moaviVmwAll.filter(r => r._moaviDeleted), [moaviVmwAll])
  const moaviRepRows = useReplicaAlertRows(moaviLocale === 'ko') // MOAVI: Proxmox 복제
  const moaviNet = useNetAnomalyAlertRows(moaviLocale === 'ko') // MOAVI: 이상 트래픽
  // 두 어댑터는 행만 반환하므로 같은 SWR 캐시에서 로딩과 오류만 구독한다.
  const replicaFeed = useSWR('/api/v1/moavi/replicas', null)
  const trafficFeed = useSWR('/api/v1/moavi/net-anomaly', null)
  const extraRows = [...moaviBmc.rows, ...moaviVmwRows, ...moaviRepRows, ...moaviNet.rows]
  const mergeRows = (data: { data?: AlertData[] } | undefined): AlertData[] =>
    uniqueAlerts([...(Array.isArray(data?.data) ? data.data : []), ...extraRows])
  const alerts = mergeRows(alertsData)
  const pending = (statusFilter === 'active' ? alerts : mergeRows(pendingData)).filter(a => a.status === 'active')
  const extraError = !!(moaviBmc.error || moaviVmw.error || moaviVmw.conns.some(c => c.error || c.ok === false) ||
    replicaFeed.error || trafficFeed.error)
  const extraLoading = !!(moaviBmc.isLoading || moaviVmw.loading || replicaFeed.isLoading || trafficFeed.isLoading)
  const loading = alertsLoading || extraLoading
  const pendingLoading = (statusFilter === 'active' ? alertsLoading : pendingQuery.isLoading) || extraLoading
  const unavailable = extraError || !!(alertsError || alertsData?.error) || (!loading && !Array.isArray(alertsData?.data))
  const pendingError = statusFilter === 'active' ? unavailable :
    extraError || !!(pendingQuery.error || pendingData?.error) || (!pendingLoading && !Array.isArray(pendingData?.data))

  const rules: EventRule[] = useMemo(() => {
    if (!rulesData) return []
    return Array.isArray(rulesData) ? rulesData : []
  }, [rulesData])

  // Revalidate all SWR caches after mutations
  const revalidateAll = useCallback(() => {
    void refreshBmcAlerts() // MOAVI: BMC 목록도
    void mutateAlerts()
    if (statusFilter !== 'active') void pendingQuery.mutate()
    void mutateRules()
  }, [mutateAlerts, pendingQuery.mutate, statusFilter, mutateRules])

  // The grid's page decides which alerts are asked about; sorting changes it, so it is read from the grid.
  const gridApiRef = useGridApiRef()
  const [paginationModel, setPaginationModel] = useState({ page: 0, pageSize: 25 })
  const [columnFilterIds, setColumnFilterIds] = useState<string[] | null>(null)
  const [visibleAlertIds, setVisibleAlertIds] = useState<string[]>([])

  // The grid reports its state changes while it renders: the page reads the
  // rows it shows once that render is over, never during it.
  const syncVisibleAlertIds = useCallback(() => {
    queueMicrotask(() => {
      if (!gridApiRef.current?.state) return

      const ids = gridPaginatedVisibleSortedGridRowIdsSelector(gridApiRef).map(String)

      // 사건 열은 현재 쪽만, 일괄 처리는 표의 열 필터까지 적용한 모든 쪽을 본다.
      const matching = gridApiRef.current.state.filter?.filterModel?.items.length
        ? gridFilteredSortedRowIdsSelector(gridApiRef).map(String) : null
      setColumnFilterIds(prev => prev && matching && prev.length === matching.length &&
        prev.every((id, i) => id === matching[i]) ? prev : matching)
      setVisibleAlertIds(prev => (prev.length === ids.length && prev.every((id, i) => id === ids[i]) ? prev : ids))
    })
  }, [gridApiRef])

  const refreshIncidents = useCallback(() => {
    void globalMutate(key => typeof key === 'string' && key.startsWith('/api/v1/incidents'))
  }, [globalMutate])

  const filteredAlerts = useMemo(() => {
    return alerts.filter(alert => {
      if (kind && kindOf(alert) !== kind) return false
      if (search) {
        const s = search.trim().toLowerCase()

        if (![alert.message, alert.resource, alert.resource_name, display.reason(alert), connNameById.get(alert.connection_id)]
          .some(value => String(value ?? '').toLowerCase().includes(s))) return false
      }

      if (severityFilter !== 'all' && alert.severity !== severityFilter) return false

      if (statusFilter !== 'all' && alert.status !== statusFilter) return false

return true
    })
  }, [alerts, search, severityFilter, statusFilter, kind, display, connNameById])

  useEffect(() => {
    if (tab !== 0 || !filteredAlerts.length) setColumnFilterIds(null)
  }, [tab, filteredAlerts.length])

  const batchRows = useMemo(() => {
    if (alertView !== 'table' || !columnFilterIds) return filteredAlerts
    const ids = new Set(columnFilterIds)
    return filteredAlerts.filter(a => ids.has(a.id))
  }, [alertView, columnFilterIds, filteredAlerts])

  // The header "select all" checkbox emits an "exclude" model instead of the
  // selected rows, so the id list has to be resolved against the grid's rows (#568).
  const selectedAlertIds = useMemo(
    () => {
      const ids = new Set(resolveSelectedRowIds(selectionModel, batchRows))
      return batchRows.filter(a => ids.has(a.id) && !isReplicaAlertId(a.id)).map(a => a.id)
    },
    [selectionModel, batchRows]
  )

  // Acknowledge, resolve, mute and delete need alerts.manage: without it the alerts are read-only (the server refuses them anyway).
  const canManageAlerts = hasPermission('alerts.manage')

  // A rejected mutation shows the server's reason, never a success toast.
  const errorText = (e: unknown) => `${t('common.error')}: ${errorMessage(e)}`

  // Batch actions run every call and say how many the server refused.
  const reportBatch = (counts: { succeeded: number; failed: number; firstError?: string }, total: number, toastSuccess: boolean) => {
    if (counts.failed === 0) {
      if (toastSuccess) showToast(t('common.success'), 'success')
      return
    }
    showToast(t('alerts.batchFailed', { failed: counts.failed, total, error: counts.firstError || '' }), 'error')
  }

  // MOAVI: 모두 해결 (TTA-26-03298 3차 결함 1) — 지금 목록(필터 적용)에서 아직 해결되지 않은 알림을 한꺼번에 해결.
  //  관리 서버 알림은 하나씩 해결 API, 하이퍼바이저 경보는 MOAVI 목록에서 지움, 이상 트래픽은 해결 처리 (하나씩 해결과 같은 길).
  //  BMC 는 확인만 있고, 복제 경보는 다음 복제가 성공하면 저절로 풀려 넣지 않음.
  const handleClearAll = () => {
    const ids = resolvableIds
    if (ids.length === 0) return

    setConfirmDialog({
      open: true,
      title: t('alerts.resolveAll'),
      message: t('alerts.resolveConfirm', { count: ids.length }) + ' ' + tx('bulk'),
      targets: ids, resolving: true,
      onConfirm: async () => {
        const hv = ids.filter(isVcenterAlertId)
        const net = ids.filter(isNetAnomalyAlertId)
        const rest = ids.filter(id => !isVcenterAlertId(id) && !isNetAnomalyAlertId(id))
        let failed = 0
        let firstError = ''
        if (hv.length && !(await moaviHv('delete', hv, true))) failed += hv.length
        if (net.length && !(await netAction(deleteNetAnomalyAlerts, net))) failed += net.length
        if (rest.length) {
          const res = await Promise.all(rest.map(id => fetch(`/api/v1/orchestrator/alerts/${id}/resolve`, jsonInit('POST')).catch(() => null)))
          res.forEach(r => { if (!r || !r.ok) { failed++; if (!firstError) firstError = r ? `HTTP ${r.status}` : 'network' } })
          revalidateAll()
        }
        reportBatch({ succeeded: ids.length - failed, failed, firstError }, ids.length, true)
        setSelectionModel({ type: 'include', ids: new Set() })
        setConfirmDialog(d => ({ ...d, open: false }))
      }
    })
  }

  const openNewRuleDialog = () => {
    setEditingRule(null)
    setRuleForm({
      name: '', description: '', enabled: true,
      category: 'all', level: 'error', task_types: '',
      pattern: '', exclude_pattern: '', connection_id: '', node_pattern: '',
      severity: 'warning', notify_email: true
    })
    setRuleDialog(true)
  }

  const openEditRuleDialog = (rule: EventRule) => {
    setEditingRule(rule)
    setRuleForm({ ...rule })
    setRuleDialog(true)
  }

  const handleSaveRule = async () => {
    if (!isEnterprise) return

    try {
      setSavingRule(true)

      const url = editingRule
        ? `/api/v1/orchestrator/alerts/rules/${editingRule.id}`
        : '/api/v1/orchestrator/alerts/rules'

      await requireOk(url, jsonInit(editingRule ? 'PUT' : 'POST', ruleForm))
      showToast(t('common.success'), 'success')
      setRuleDialog(false)
      revalidateAll()
    } catch (e) {
      showToast(errorText(e), 'error')
    } finally {
      setSavingRule(false)
    }
  }

  const handleDeleteRule = (id: string) => {
    if (!isEnterprise) return

    const ruleName = rules.find(r => r.id === id)?.name

    setConfirmDialog({
      open: true,
      title: t('common.confirmDelete'),
      message: ruleName ? t('alerts.deleteRuleConfirm', { name: ruleName }) : t('common.deleteConfirmation'),
      onConfirm: async () => {
        try {
          await requireOk(`/api/v1/orchestrator/alerts/rules/${id}`, jsonInit('DELETE'))
          showToast(t('common.success'), 'success')
          revalidateAll()
        } catch (e) {
          showToast(errorText(e), 'error')
        }

        setConfirmDialog(d => ({ ...d, open: false }))
      }
    })
  }

  const handleToggleRule = async (id: string) => {
    if (!isEnterprise) return

    try {
      await requireOk(`/api/v1/orchestrator/alerts/rules/${id}/toggle`, jsonInit('POST'))
      revalidateAll()
    } catch (e) {
      showToast(errorText(e), 'error')
    }
  }

  // MOAVI: vCenter·Hyper-V·Nutanix·XCP-ng 경보 — 확인·삭제는 MOAVI 안에서만 기록 (관리 서버의 경보는 그대로)
  // MOAVI: 복제 경보는 다음 복제가 성공하면 저절로 풀림
  const moaviVmwNote = (_id?: unknown) => showToast(tx('replica'), 'info')
  const moaviHv = async (action: 'ack' | 'unack' | 'delete' | 'restore', ids: unknown[], quiet = false) => {
    try {
      await postHvAlarmAction(action, hvAlarmItems(moaviVmwAll, ids))
      await moaviVmw.reload()
      if (!quiet) showToast(t('common.success'), 'success')
      return true
    } catch (e) { showToast(errorText(e), 'error'); return false }
  }
  // MOAVI: 이상 트래픽 경보 확인·삭제 — 실패하면 알리고 false (성공 알림은 부르는 쪽이)
  const netAction = async (run: (ids: string[]) => Promise<void>, ids: string[]) => {
    try {
      await run(ids)
      return true
    } catch {
      showToast(t('alerts.errors.netActionFailed'), 'error')
      return false
    } finally {
      void moaviNet.mutate()
    }
  }
  const handleAcknowledgeSingle = async (id: string) => {
    if (isVcenterAlertId(id)) { await moaviHv('ack', [id]); return } // MOAVI: 하이퍼바이저 경보 확인 (MOAVI 안에서)
    if (isReplicaAlertId(id)) { moaviVmwNote(id); return }
    if (isBmcAlertId(id)) { const ok = await ackBmcAlerts([id]); void moaviBmc.mutate(); showToast(ok ? t('common.success') : t('alerts.errors.bmcActionFailed'), ok ? 'success' : 'error'); return } // MOAVI: BMC 확인 (실패하면 false)
    if (isNetAnomalyAlertId(id)) { const ok = await netAction(ackNetAnomalyAlerts, [id]); if (ok) showToast(t('common.success'), 'success'); return } // MOAVI: 이상 트래픽 확인 = 7일 정상으로 표시
    if (!isEnterprise) return

    try {
      const userId = session?.user?.name || 'unknown'

      await requireOk(`/api/v1/orchestrator/alerts/${id}/acknowledge`, jsonInit('POST', { acknowledged_by: userId }))
      showToast(t('common.success'), 'success')
      revalidateAll()
    } catch (e) {
      showToast(errorText(e), 'error')
    }
  }

  const handleResolveSingle = async (id: string) => {
    if (isVcenterAlertId(id)) { await moaviHv('delete', [id]); return } // MOAVI: 하이퍼바이저 경보 해결 = MOAVI 목록에서 지움 (다시 생기면 새 경보)
    if (isReplicaAlertId(id)) { moaviVmwNote(id); return }
    if (isNetAnomalyAlertId(id)) { const ok = await netAction(deleteNetAnomalyAlerts, [id]); if (ok) showToast(t('common.success'), 'success'); return } // MOAVI: 이상 트래픽 해결 처리
    if (!isEnterprise) return

    try {
      await requireOk(`/api/v1/orchestrator/alerts/${id}/resolve`, jsonInit('POST'))
      showToast(t('common.success'), 'success')
      revalidateAll()
    } catch (e) {
      showToast(errorText(e), 'error')
    }
  }

  // (하이퍼바이저 · 복제 · 이상 트래픽 판별 함수가 위에서 정의된 뒤에 셈)
  const resolvableIds = batchRows
    .filter(a => a.status === 'active' || a.status === 'acknowledged')
    .map(a => a.id)
    .filter(id => !isBmcAlertId(id) && !isReplicaAlertId(id) && (isVcenterAlertId(id) || isNetAnomalyAlertId(id) || isEnterprise))

  // 출처마다 다른 기존 처리 경로를 쓰되, 일부 거절을 뒤의 성공 안내로 덮지 않는다.
  const handleExternal = async (action: 'ack' | 'delete', ids: string[]) => {
    const hv = ids.filter(isVcenterAlertId)
    const bmc = ids.filter(isBmcAlertId)
    const net = ids.filter(isNetAnomalyAlertId)
    const rest = ids.filter(id => !isVcenterAlertId(id) && !isBmcAlertId(id) && !isNetAnomalyAlertId(id) && !isReplicaAlertId(id))
    let failed = 0
    if (hv.length && !(await moaviHv(action, hv, true))) failed += hv.length
    if (bmc.length) {
      const ok = await (action === 'ack' ? ackBmcAlerts : deleteBmcAlerts)(bmc)
      void moaviBmc.mutate()
      if (!ok) {
        failed += bmc.length
        showToast(t('alerts.errors.bmcActionFailed'), 'error')
      }
    }
    if (net.length && !(await netAction(action === 'ack' ? ackNetAnomalyAlerts : deleteNetAnomalyAlerts, net))) failed += net.length
    if (ids.length > rest.length + failed) setSelectionModel({ type: 'include', ids: new Set() })
    if (!rest.length && !failed && (action === 'ack' || hv.length)) showToast(t('common.success'), 'success')
    return { rest, failed }
  }

  const handleDeleteAlerts = async (targets: string[]) => {
    const { rest: ids, failed: externalFailures } = await handleExternal('delete', targets)
    if (!isEnterprise || ids.length === 0) return

    try {
      const responses = await Promise.all(ids.map(id => fetch(`/api/v1/orchestrator/alerts/${id}`, jsonInit('DELETE')).catch(() => Response.error())))

      // An alert attached to an incident is refused (409) with its own message; any other refusal is a failure.
      const { kept, neutral, deleted, failed, firstError } = await summarizeDeletes(responses)

      if (kept > 0) {
        // Outside the Default tenant the refusal never names the incident.
        const single = kept === 1 && ids.length === 1

        if (neutral > 0) showToast(single ? t('alerts.errors.alertLocked') : t('alerts.errors.alertsLocked', { count: kept }), 'warning')
        else showToast(single ? t('incidents.errors.alertInIncident') : t('incidents.errors.alertsKept', { count: kept }), 'warning')
      }

      if (deleted > 0) setSelectionModel({ type: 'include', ids: new Set() })
      revalidateAll()
      reportBatch({ succeeded: deleted, failed: failed + externalFailures, firstError }, targets.length, false)
    } catch (e) {
      showToast(errorText(e), 'error')
    }
  }

  const handleAcknowledgeSelected = async (targets: string[]) => {
    const { rest: ids, failed } = await handleExternal('ack', targets)
    if (!isEnterprise || ids.length === 0) return

    const userId = session?.user?.name || 'unknown'
    const counts = await settleCounts(
      ids.map(id => () => requireOk(`/api/v1/orchestrator/alerts/${id}/acknowledge`, jsonInit('POST', { acknowledged_by: userId })))
    )

    if (counts.succeeded > 0) setSelectionModel({ type: 'include', ids: new Set() })
    revalidateAll()
    reportBatch({ ...counts, failed: counts.failed + failed }, targets.length, true)
  }

  // Every delete goes through the confirmation dialog, one row as a batch (TTA-26-03298: single-row delete used to skip it)
  const requestDeleteSelected = (ids: string[]) => {
    // handleDeleteAlerts checks the licence itself: the MOAVI alerts (hypervisor, BMC, traffic) are deleted without it
    if (ids.length === 0) return

    setConfirmDialog({
      open: true,
      title: t('common.delete'),
      message: t('alerts.deleteConfirm', { count: ids.length }),
      targets: ids,
      onConfirm: () => {
        setConfirmDialog(d => ({ ...d, open: false }))
        void handleDeleteAlerts(ids)
      }
    })
  }

  const MUTE_DURATIONS = [
    { key: '1h', labelKey: 'alerts.mute1h' },
    { key: '6h', labelKey: 'alerts.mute6h' },
    { key: '24h', labelKey: 'alerts.mute24h' },
    { key: '7d', labelKey: 'alerts.mute7d' },
    { key: 'indefinite', labelKey: 'alerts.muteIndefinite' },
  ] as const

  const handleMuteClick = (event: React.MouseEvent<HTMLElement>, fingerprint: string, id: string) => {
    setMuteId(id)
    setMuteAnchorEl(event.currentTarget)
    setMuteTargetFingerprint(fingerprint)
  }

  const handleMuteSelect = async (duration: string) => {
    setMuteAnchorEl(null)
    if (!muteTargetFingerprint || !isEnterprise || !canManageAlerts) return
    if (!filteredAlerts.some(a => a.id === muteId && a._fingerprint === muteTargetFingerprint &&
      (a.status === 'active' || a.status === 'acknowledged'))) return showToast(tx('pick'), 'warning')

    try {
      await requireOk('/api/v1/alerts/silence', jsonInit('POST', { fingerprint: muteTargetFingerprint, duration }))
      showToast(t('common.success'), 'success')
      revalidateAll()
    } catch (e) {
      showToast(errorText(e), 'error')
    }

    setMuteTargetFingerprint(null)
  }

  const handleUnmute = async (fingerprint: string) => {
    if (!isEnterprise) return

    try {
      await requireOk(`/api/v1/alerts/silence?fingerprint=${encodeURIComponent(fingerprint)}`, jsonInit('DELETE'))
      showToast(t('common.success'), 'success')
      revalidateAll()
    } catch (e) {
      showToast(errorText(e), 'error')
    }
  }

  const timeAgo = useTimeAgo(t)

  // MOAVI: 묶음 보기에는 표가 없으니 보이는 알림 전부를 물음
  const inboxIds = useMemo(() => filteredAlerts.map(a => a.id), [filteredAlerts])
  const alertIncidents = useAlertIncidents(alertView === 'cards' ? inboxIds : visibleAlertIds, incidentsEnabled)

  const alertColumns: GridColDef[] = [
    { field: 'severity', headerName: t('alerts.severity'), width: 100, renderCell: (p) => <SeverityChip severity={p.value} t={t} /> },
    { field: 'status', headerName: t('common.status'), width: 150, renderCell: (p) => <MoaviStatusCell row={p.row}><StatusChip status={p.value} t={t} /></MoaviStatusCell> }, // MOAVI: 확인한 사람·시각
    {
      field: 'message',
      headerName: t('alerts.message'),
      flex: 1,
      minWidth: 300,
      renderCell: (p) => <AlertMessageCell message={p.value} occurrences={p.row.occurrences} />
    },
    ...(incidentsEnabled
      ? [{
        field: 'incident',
        headerName: t('incidents.title'),
        width: 240,
        sortable: false,
        renderCell: (p) => <IncidentCell summary={alertIncidents[p.row.id]} onOpen={incidentId => setIncidentDialog({ incidentId })} />
      } satisfies GridColDef]
      : []),
    {
      field: 'resource',
      headerName: t('alerts.resource'),
      width: 220,
      renderCell: (p) => {
        const vmName = p.row.resource_name !== p.value && p.row.resource_name
        const connName = connNameById.get(p.row.connection_id)
        return (
          <Box sx={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', py: 0.5, minWidth: 0 }}>
            <Typography variant="body2" noWrap sx={{ lineHeight: 1.4 }}>
              {vmName ? `${vmName} (${p.value})` : p.value}
            </Typography>
            {connName && (
              <Typography variant="caption" noWrap sx={{ color: 'text.secondary', lineHeight: 1.2 }}>
                {connName}
              </Typography>
            )}
          </Box>
        )
      }
    },
    { field: 'current_value', headerName: t('alerts.value'), width: 80, renderCell: (p) => p.value || p.row.unit ? display.value(p.value, p.row.unit) : '—' },
    { field: 'last_seen_at', headerName: t('alerts.lastSeen'), width: 120, renderCell: (p) => <Tooltip title={display.date(p.value)}><span>{timeAgo(p.value)}</span></Tooltip> },
    {
      field: 'actions',
      headerName: t('common.actions'),
      width: incidentsEnabled ? 250 : 200,
      sortable: false,
      renderCell: (p) => (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
          {incidentsEnabled && (
            <IncidentButtons
              alert={p.row}
              summary={alertIncidents[p.row.id]}
              canManage={hasPermission('alerts.manage')}
              onOpen={(incidentId, seedAlertId) => setIncidentDialog({ incidentId, seedAlertId })}
              onAvailability={href => router.push(href)}
            />
          )}
          {renderStatusActions(p.row)}
        </Box>
      )
    }
  ]

  function renderStatusActions(row: AlertData) {
        const { status, id, _fingerprint } = row

        if (isReplicaAlertId(id)) return <Tooltip title={tx('replica')}><i className="ri-information-line" /></Tooltip>
        if (!canManageAlerts && status !== 'silenced') return null

        if (status === 'active') {
          return (
            <Box sx={{ display: 'flex', gap: 0.5 }}>
              <Tooltip title={t('alerts.acknowledge')}>
                <Button size="small" color="warning" onClick={() => handleAcknowledgeSingle(id)}>
                  <i className="ri-check-line" />
                </Button>
              </Tooltip>
              {_fingerprint && (
                <Tooltip title={t('alerts.muteAlert')}>
                  <Button size="small" onClick={(e) => handleMuteClick(e, _fingerprint, id)}>
                    <i className="ri-volume-mute-line" />
                  </Button>
                </Tooltip>
              )}
              <Tooltip title={t('common.delete')}>
                <Button size="small" color="error" onClick={() => requestDeleteSelected([id])}>
                  <i className="ri-delete-bin-line" />
                </Button>
              </Tooltip>
            </Box>
          )
        }

        if (status === 'acknowledged') {
          return (
            <Box sx={{ display: 'flex', gap: 0.5 }}>
              {_fingerprint && (
                <Tooltip title={t('alerts.muteAlert')}>
                  <Button size="small" onClick={(e) => handleMuteClick(e, _fingerprint, id)}>
                    <i className="ri-volume-mute-line" />
                  </Button>
                </Tooltip>
              )}
              <Tooltip title={t('common.delete')}>
                <Button size="small" color="error" onClick={() => requestDeleteSelected([id])}>
                  <i className="ri-delete-bin-line" />
                </Button>
              </Tooltip>
            </Box>
          )
        }

        if (status === 'silenced') {
          const silencedUntil = row.silenced_until
          const tooltipText = silencedUntil
            ? t('alerts.silencedUntil', { date: display.date(silencedUntil) })
            : t('alerts.silencedIndefinite')

          return (
            <Box sx={{ display: 'flex', gap: 0.5, alignItems: 'center' }}>
              <Tooltip title={tooltipText}>
                <Chip size="small" icon={<i className="ri-volume-mute-line" />} label={silencedUntil ? display.date(silencedUntil) : '∞'} variant="outlined" sx={{ fontSize: '0.7rem' }} />
              </Tooltip>
              {canManageAlerts && (
                <>
                  <Tooltip title={t('alerts.unmuteAlert')}>
                    <Button size="small" color="primary" onClick={() => _fingerprint && handleUnmute(_fingerprint)}>
                      <i className="ri-volume-up-line" />
                    </Button>
                  </Tooltip>
                  <Tooltip title={t('common.delete')}>
                    <Button size="small" color="error" onClick={() => requestDeleteSelected([id])}>
                      <i className="ri-delete-bin-line" />
                    </Button>
                  </Tooltip>
                </>
              )}
            </Box>
          )
        }

        if (status === 'resolved') {
          return (
            <Box sx={{ display: 'flex', gap: 0.5 }}>
              <Tooltip title={t('common.delete')}>
                <Button size="small" color="error" onClick={() => requestDeleteSelected([id])}>
                  <i className="ri-delete-bin-line" />
                </Button>
              </Tooltip>
            </Box>
          )
        }

        return null
  }

  // Rule writes need alerts.manage (roadmap#278): without it the rules are read-only.
  const canManageRules = hasPermission('alerts.manage')

  const ruleColumns: GridColDef[] = [
    { field: 'enabled', headerName: t('common.active'), width: 80, renderCell: (p) => <Switch size="small" checked={p.value} disabled={!canManageRules} onChange={() => handleToggleRule(p.row.id)} /> },
    { field: 'name', headerName: t('common.name'), width: 200, flex: 1 },
    { field: 'category', headerName: t('alerts.category'), width: 100, renderCell: (p) => {
      const labels: Record<string, string> = { task: t('alerts.tasksOnly'), log: t('alerts.logsOnly'), all: t('common.all') }


return <Chip size="small" label={labels[p.value] || p.value} variant="outlined" />
    }},
    { field: 'level', headerName: t('alerts.eventLevel'), width: 100, renderCell: (p) => {
      const labels: Record<string, string> = { error: t('alerts.errorLevel'), warning: t('alerts.warningLevel'), info: t('alerts.infoLevel'), all: t('common.all') }
      const colors: Record<string, 'error' | 'warning' | 'info' | 'default'> = { error: 'error', warning: 'warning', info: 'info', all: 'default' }


return <Chip size="small" label={labels[p.value] || p.value} color={colors[p.value] || 'default'} />
    }},
    { field: 'severity', headerName: t('alerts.alertSeverity'), width: 120, renderCell: (p) => <SeverityChip severity={p.value} t={t} /> },
    { field: 'notify_email', headerName: tx('mail'), width: 80, renderCell: (p) => p.value ? <i className="ri-mail-check-line" style={{ color: 'var(--mui-palette-success-main)' }} /> : <i className="ri-mail-close-line" style={{ opacity: 0.3 }} /> },
    ...(canManageRules ? [{ field: 'actions', headerName: t('common.actions'), width: 120, sortable: false, renderCell: (p) => (
      <Box sx={{ display: 'flex', gap: 0.5 }}>
        <Tooltip title={t('common.edit')}><Button size="small" onClick={() => openEditRuleDialog(p.row)}><i className="ri-edit-line" /></Button></Tooltip>
        <Tooltip title={t('common.delete')}><Button size="small" color="error" onClick={() => handleDeleteRule(p.row.id)}><i className="ri-delete-bin-line" /></Button></Tooltip>
      </Box>
    ) } as GridColDef] : []),
  ]

  // MOAVI: 묶음·상태·규칙별 울린 수
  const moaviRuleHits = ruleHits(pending)
  const ackIds = filteredAlerts.filter(a => a.status === 'active' && selectedAlertIds.includes(a.id)).map(a => a.id)
  const resetSelection = () => {
    setSelected(undefined)
    setSelectionModel({ type: 'include', ids: new Set() })
    setPaginationModel(prev => ({ ...prev, page: 0 }))
  }
  const showPending = (next: Kind | null, id?: string) => {
    resetSelection()
    setKind(next)
    setSearch('')
    setSeverityFilter('all')
    setStatusFilter('active')
    if (id) { setAlertView('cards'); setSelected(id) }
  }
  const confirmAction = async () => {
    const valid = new Set(confirmDialog.resolving ? resolvableIds : batchRows.map(a => a.id))
    if (!canManageAlerts || confirmDialog.targets?.some(id => !valid.has(id))) {
      setConfirmDialog(d => ({ ...d, open: false }))
      showToast(tx('pick'), 'warning')
      return
    }
    setConfirming(true)
    try { await confirmDialog.onConfirm() } finally { setConfirming(false) }
  }
  const restoreLabel = tx('restore') + ' (' + moaviVmwDeleted.length + ')'
  const restoreAll = () => void moaviHv('restore', moaviVmwDeleted.map(r => r.id))
  const switchView = (rules: boolean) => {
    const table = (rules ? ruleView : alertView) === 'table'
    return <button className="ma-btn ma-link" data-testid={table ? 'moavi-view-cards' : 'moavi-view-table'}
      onClick={() => {
        if (!rules) setColumnFilterIds(null)
        const change = rules ? setRuleView : setAlertView
        change(table ? 'cards' : 'table')
      }}>
      <i className={table ? 'ri-layout-grid-line' : 'ri-table-line'} />{tx(table ? 'cards' : 'table')}
    </button>
  }

  // Attendre le montage côté client pour éviter les erreurs d'hydratation
  if (!mounted) {
    return (
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, p: 2 }}>
        <CardsSkeleton count={4} columns={4} />
        <TableSkeleton rows={5} columns={6} />
      </Box>
    )
  }

  return (
    <EnterpriseGuard requiredFeature={Features.ALERTS} featureName={t('alerts.title')}>
    <Box className="ma-page" data-theme={theme.palette.mode}>
      <div className="ma-toolbar">
        <h1>{tab === 0 ? t('alerts.title') : tx(tab === 2 ? 'incidents' : 'rules')}</h1>
        <MoaviAlertFeatureHelp showIncidents={incidentsEnabled} showRestore={canManageAlerts} />
        <small className="ma-end"><i className="ri-time-line" /> {tx('server')} · {display.serverDate} {display.zone}</small>
        <button className="ma-btn" aria-label={t('common.refresh')} onClick={() => {
          revalidateAll()
          void moaviNet.mutate()
          void moaviVmw.reload()
          void globalMutate('/api/v1/moavi/replicas')
          if (incidentsEnabled) refreshIncidents()
        }}><i className="ri-refresh-line" /></button>
        {tab !== 0 && <button className="ma-btn ma-outline" onClick={() => {
          setTab(0)
          if (wantsIncidentsTab) router.replace('/operations/alerts')
        }}><i className="ri-arrow-left-line" />{tx('inbox')}</button>}
        {incidentsEnabled && tab !== 2 && <button className="ma-btn ma-outline" onClick={() => setTab(2)}>
          <i className="ri-folder-open-line" />{tx('incidents')}
        </button>}
        {tab !== 1 && <button className="ma-btn ma-outline" onClick={() => setTab(1)}>
          <i className="ri-settings-3-line" />{tx('rules')}
        </button>}
      </div>
      {tab === 0 && (<>
        {(unavailable || pendingError) && <Alert severity="warning">{tx('partial')}</Alert>}
        <MoaviAlertsSummary alerts={pending} display={display} kind={kind} loading={pendingLoading} unavailable={pendingError}
          onKind={k => showPending(k === kind ? null : k)} onOldest={id => showPending(null, id)} />
        <MoaviAlertInbox
          display={display} alerts={filteredAlerts} loading={loading} unavailable={unavailable}
          pending={statusFilter === 'active'} selected={selected} select={setSelected}
          connName={id => connNameById.get(id)}
          href={a => connNameById.has(a.connection_id) && hasPermissionOn ? inventoryLink(a, hasPermissionOn) : undefined}
          timeAgo={timeAgo}
          onAck={handleAcknowledgeSingle} onResolve={handleResolveSingle} onMute={handleMuteClick}
          onUnmute={handleUnmute} onDelete={id => requestDeleteSelected([id])} canManage={canManageAlerts}
          extra={incidentsEnabled ? a => alertIncidents[a.id] ? (
            <button className="ma-btn ma-link" onClick={() => setIncidentDialog({ incidentId: alertIncidents[a.id].id })}>
              <i className="ri-links-line" />{tx('linked')}
            </button>
          ) : canManageAlerts && sourceOf(a) === 'orchestrator' && (
            <AlertIncidentLink key={a.id} alertId={a.id} refresh={refreshIncidents}
              onOpen={(incidentId, seedAlertId) => setIncidentDialog({ incidentId, seedAlertId })} />
          ) : undefined}
          restore={canManageAlerts && moaviVmwDeleted.length > 0 && <MenuItem onClick={restoreAll}>{restoreLabel}</MenuItem>}
          viewButton={switchView(false)}
          filters={<div className="ma-filters">
            <label><i className="ri-search-line" />
              <input type="search" placeholder={tx('search')} aria-label={tx('search')} value={search} onChange={e => { resetSelection(); setSearch(e.target.value) }} />
            </label>
            <select aria-label={t('common.status')} value={statusFilter} onChange={e => { resetSelection(); setStatusFilter(e.target.value) }}>
              {['active', 'acknowledged', 'silenced', 'resolved', 'all'].map(k => <option value={k} key={k}>{tx(k)}</option>)}
            </select>
            <select aria-label={t('alerts.severity')} value={severityFilter} onChange={e => { resetSelection(); setSeverityFilter(e.target.value) }}>
              <option value="all">{t('alerts.allSeverities')}</option>
              {['critical', 'warning', 'info'].map(k => <option value={k} key={k}>{tx(k)}</option>)}
            </select>
          </div>}
          table={alertView === 'table' && <>
            <div className="ma-batch">
              {canManageAlerts && resolvableIds.length > 0 && ( // MOAVI: 모두 해결 (TTA-26-03298 3차 결함 1)
                <Button size="small" variant="outlined" color="success" data-testid="resolve-all" onClick={handleClearAll}>
                  <i className="ri-checkbox-multiple-line" style={{ marginRight: 4 }} /> {t('alerts.resolveAll')} ({resolvableIds.length})
                </Button>
              )}
              {canManageAlerts && moaviVmwDeleted.length > 0 && ( // MOAVI: MOAVI 에서 지운 하이퍼바이저 경보 되돌리기 (짝 기능)
                <Tooltip title={tx('hypervisor')}><Button size="small" data-testid="hv-restore" onClick={restoreAll}>{restoreLabel}</Button></Tooltip>
              )}
              {canManageAlerts && selectedAlertIds.length > 0 && (
                <Stack direction="row" spacing={1}>
                  {(() => { // MOAVI: 하이퍼바이저 경보 확인 취소 (MOAVI 에서 확인한 것만)
                    const un = moaviVmwRows.filter(r => r.acknowledged_at && selectedAlertIds.includes(r.id)).map(r => r.id)
                    return un.length > 0 ? (
                      <Button size="small" variant="outlined" data-testid="hv-unack" onClick={() => { void moaviHv('unack', un); setSelectionModel({ type: 'include', ids: new Set() }) }}>
                        <i className="ri-close-line" style={{ marginRight: 4 }} /> {tx('unack')} ({un.length})
                      </Button>
                    ) : null
                  })()}
                  <Button size="small" variant="outlined" color="warning" disabled={!ackIds.length} onClick={() => handleAcknowledgeSelected(ackIds)}>
                    <i className="ri-check-line" style={{ marginRight: 4 }} /> {t('alerts.acknowledgeSelected')} ({ackIds.length})
                  </Button>
                  <Button size="small" variant="outlined" color="error" onClick={() => requestDeleteSelected(selectedAlertIds)}>
                    <i className="ri-delete-bin-line" style={{ marginRight: 4 }} /> {t('alerts.deleteSelected')} ({selectedAlertIds.length})
                  </Button>
                </Stack>
              )}
            </div>
            {!loading && !filteredAlerts.length ? <div className="ma-empty">{tx(unavailable ? 'partial' : 'none')}</div> :
            <Box sx={{ height: 500 }}>
              <DataGrid
                apiRef={gridApiRef}
                rows={filteredAlerts}
                columns={alertColumns}
                loading={loading}
                density="compact"
                getRowHeight={() => 'auto'}
                pageSizeOptions={[25, 50, 100]}
                paginationModel={paginationModel}
                onPaginationModelChange={setPaginationModel}
                onStateChange={syncVisibleAlertIds}
                disableRowSelectionExcludeModel
                isRowSelectable={params => !isReplicaAlertId(params.id)}
                checkboxSelection={canManageAlerts}
                rowSelectionModel={selectionModel}
                onRowSelectionModelChange={(newModel) => setSelectionModel(newModel)}
                sx={{
                  border: 'none',
                  '& .MuiDataGrid-cell': {
                    display: 'flex',
                    alignItems: 'center',
                    py: 0.5,
                  },
                }}
              />

            </Box>}
          </>}
        />
        <small className="ma-caption"><i className="ri-information-line" /> {tx('scope')}</small>
            <Menu
              anchorEl={muteAnchorEl}
              open={Boolean(muteAnchorEl)}
              onClose={() => setMuteAnchorEl(null)}
            >
              <Typography variant="caption" sx={{ px: 2, py: 0.5, color: 'text.secondary', display: 'block' }}>
                {t('alerts.muteDuration')}
              </Typography>
              {/* MOAVI: 잠시 끄기가 무엇을 하는지 (TTA-26-03298 3차 결함 10) */}
              <Typography variant="caption" data-testid="mute-help" sx={{ px: 2, pb: 0.75, color: 'text.secondary', display: 'block', maxWidth: 280, lineHeight: 1.45 }}>
                {tx('silence')}
              </Typography>
              {MUTE_DURATIONS.map(({ key, labelKey }) => (
                <MenuItem key={key} onClick={() => handleMuteSelect(key)} dense>
                  <i className={key === 'indefinite' ? 'ri-infinity-line' : 'ri-time-line'} style={{ marginRight: 8, opacity: 0.6 }} />
                  {t(labelKey)}
                </MenuItem>
              ))}
            </Menu>
          </>
        )}

        {tab !== 0 && <Card variant="outlined" sx={{ display: 'flex', flexDirection: 'column', minHeight: 560 }}>
        {tab === 1 && (
          <Box sx={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 520, p: 2 }}>
            <Box sx={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', mb: 2 }}>
              <Typography variant="body2" sx={{ color: 'text.secondary' }}>{t('alerts.rulesDescription')}</Typography>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
                {canManageRules && ruleView === 'table' && <Button variant="contained" size="small" onClick={openNewRuleDialog} startIcon={<i className="ri-add-line" />}>{t('common.add')}</Button>}
                {switchView(true)}
              </Box>
            </Box>
            {rulesError ? <Alert severity="warning">{t('common.error')}</Alert> : rulesLoading ? <CircularProgress /> : ruleView === 'cards' ? (
              <MoaviAlertRuleCards
                rules={rules}
                hits={moaviRuleHits}
                canManage={canManageRules}
                onToggle={id => void handleToggleRule(id)}
                onEdit={r => openEditRuleDialog(r as EventRule)}
                onDelete={handleDeleteRule}
                onAdd={openNewRuleDialog}
              />
            ) : (
            <Box sx={{ flex: 1, minHeight: 0 }}>
              <DataGrid
                rows={rules}
                columns={ruleColumns}
                loading={rulesLoading}
                density="compact"
                getRowHeight={() => 'auto'}
                pageSizeOptions={[10, 25, 50]}
                initialState={{ pagination: { paginationModel: { pageSize: 10 } } }}
                sx={{
                  border: 'none',
                  '& .MuiDataGrid-cell': {
                    display: 'flex',
                    alignItems: 'center',
                    py: 0.5,
                  },
                }}
              />
            </Box>
            )}
          </Box>
        )}
        {tab === 2 && incidentsEnabled && (
          <IncidentsTab onOpen={incidentId => setIncidentDialog({ incidentId })} />
        )}
      </Card>}

      <IncidentDialog
        open={incidentDialog !== null}
        incidentId={incidentDialog?.incidentId ?? null}
        seedAlertId={incidentDialog?.seedAlertId}
        onClose={() => setIncidentDialog(null)}
        onChanged={() => { refreshIncidents(); void mutateAlerts() }}
      />

      <Dialog open={ruleDialog} onClose={() => setRuleDialog(false)} maxWidth="sm" fullWidth>
        <DialogTitle>{editingRule ? t('alerts.editRule') : t('alerts.newRule')}</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ mt: 1 }}>
            <TextField label={t('alerts.ruleName')} value={ruleForm.name || ''} onChange={(e) => setRuleForm({ ...ruleForm, name: e.target.value })} fullWidth required />
            <TextField label={t('common.description')} value={ruleForm.description || ''} onChange={(e) => setRuleForm({ ...ruleForm, description: e.target.value })} fullWidth multiline rows={2} />
            <Box sx={{ display: 'flex', gap: 2 }}>
              <FormControl fullWidth>
                <InputLabel>{t('alerts.category')}</InputLabel>
                <Select value={ruleForm.category || 'all'} label={t('alerts.category')} onChange={(e) => setRuleForm({ ...ruleForm, category: e.target.value as EventRule['category'] })}>
                  <MenuItem value="all">{t('alerts.allCategory')}</MenuItem>
                  <MenuItem value="task">{t('alerts.tasksOnly')}</MenuItem>
                  <MenuItem value="log">{t('alerts.logsOnly')}</MenuItem>
                </Select>
              </FormControl>
              <FormControl fullWidth>
                <InputLabel>{t('alerts.eventLevel')}</InputLabel>
                <Select value={ruleForm.level || 'error'} label={t('alerts.eventLevel')} onChange={(e) => setRuleForm({ ...ruleForm, level: e.target.value as EventRule['level'] })}>
                  <MenuItem value="all">{t('alerts.allLevels')}</MenuItem>
                  <MenuItem value="error">{t('alerts.errorLevel')}</MenuItem>
                  <MenuItem value="warning">{t('alerts.warningLevel')}</MenuItem>
                  <MenuItem value="info">{t('alerts.infoLevel')}</MenuItem>
                </Select>
              </FormControl>
            </Box>
            <details open={!!(editingRule?.task_types || editingRule?.pattern || editingRule?.exclude_pattern || editingRule?.connection_id || editingRule?.node_pattern)}>
              <summary style={{ cursor: 'pointer' }}>{tx('filters')}</summary>
              <Stack spacing={2} sx={{ mt: 2 }}>
            <Autocomplete
              multiple
              options={visibleTaskTypes}
              groupBy={(option) => option.group}
              getOptionLabel={(option) => typeof option === 'string' ? option : `${option.id} - ${option.label}`}
              value={visibleTaskTypes.filter(tt => (ruleForm.task_types || '').split(',').filter(Boolean).includes(tt.id))}
              onChange={(_, values) => setRuleForm({ ...ruleForm, task_types: values.map(v => v.id).join(',') })}
              renderTags={(value, getTagProps) => value.map((option, index) => (
                <Chip {...getTagProps({ index })} key={option.id} label={option.id} size="small" sx={{ fontSize: '0.8rem' }} />
              ))}
              renderInput={(params) => (
                <TextField {...params} label={t('alerts.taskTypes')} placeholder={ruleForm.task_types ? '' : t('alerts.leaveEmptyForAll')} helperText={t('alerts.leaveEmptyForAll')} />
              )}
              renderOption={(props, option) => (
                <li {...props} key={option.id}>
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, width: '100%' }}>
                    <Typography variant="body2" sx={{ fontWeight: 600, minWidth: 120 }}>{option.id}</Typography>
                    <Typography variant="caption" sx={{ color: 'text.secondary' }}>{option.label}</Typography>
                  </Box>
                </li>
              )}
              fullWidth
              disableCloseOnSelect
            />
            <TextField label={t('alerts.pattern')} value={ruleForm.pattern || ''} onChange={(e) => setRuleForm({ ...ruleForm, pattern: e.target.value })} fullWidth
              // MOAVI: 정규식이 틀리면 엔진이 글자 그대로 포함 여부로 찾음 — 그 사실을 칸 아래에 알림
              color={moaviRegexBroken(ruleForm.pattern) ? 'warning' : undefined} focused={moaviRegexBroken(ruleForm.pattern) || undefined}
              placeholder={t('alerts.patternPlaceholder')} helperText={moaviRegexBroken(ruleForm.pattern) ? t('alerts.regexInvalidLiteral') : t('alerts.optionalRegex')} />
            <TextField label={t('alerts.excludePattern')} value={ruleForm.exclude_pattern || ''} onChange={(e) => setRuleForm({ ...ruleForm, exclude_pattern: e.target.value })} fullWidth
              color={moaviRegexBroken(ruleForm.exclude_pattern) ? 'warning' : undefined} focused={moaviRegexBroken(ruleForm.exclude_pattern) || undefined}
              placeholder={t('alerts.excludePatternPlaceholder')} helperText={moaviRegexBroken(ruleForm.exclude_pattern) ? t('alerts.regexInvalidLiteral') : t('alerts.excludePatternHelp')} />
            {!isVdcTenant && <>
            <TextField select label={tx('connection')} value={ruleForm.connection_id || ''} onChange={e => setRuleForm({ ...ruleForm, connection_id: e.target.value })}>
              <MenuItem value="">—</MenuItem>
              {ruleConnections.map((c: { id: string; name: string }) => <MenuItem key={c.id} value={c.id}>{c.name}</MenuItem>)}
            </TextField>
            <TextField label={tx('nodePattern')} value={ruleForm.node_pattern || ''} onChange={e => setRuleForm({ ...ruleForm, node_pattern: e.target.value })} />
            </>}
              </Stack>
            </details>
            <FormControl fullWidth>
              <InputLabel>{t('alerts.alertSeverity')}</InputLabel>
              <Select value={ruleForm.severity || 'warning'} label={t('alerts.alertSeverity')} onChange={(e) => setRuleForm({ ...ruleForm, severity: e.target.value as EventRule['severity'] })}>
                <MenuItem value="info">{t('alerts.infoLevel')}</MenuItem>
                <MenuItem value="warning">{t('alerts.warningLevel')}</MenuItem>
                <MenuItem value="critical">{t('alerts.criticalSeverity')}</MenuItem>
              </Select>
            </FormControl>
            <FormControlLabel control={<Switch checked={ruleForm.notify_email ?? true} onChange={(e) => setRuleForm({ ...ruleForm, notify_email: e.target.checked })} />} label={t('alerts.sendEmailNotification')} />
            <FormControlLabel control={<Switch checked={ruleForm.enabled ?? true} onChange={(e) => setRuleForm({ ...ruleForm, enabled: e.target.checked })} />} label={t('alerts.activeRule')} />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setRuleDialog(false)}>{t('common.cancel')}</Button>
          <Button variant="contained" onClick={handleSaveRule} disabled={savingRule || !ruleForm.name}>{savingRule ? <CircularProgress size={20} /> : t('common.save')}</Button>
        </DialogActions>
      </Dialog>

      {/* Dialog de confirmation */}
      <Dialog
        open={confirmDialog.open}
        onClose={() => setConfirmDialog(d => ({ ...d, open: false }))}
        maxWidth="xs"
        fullWidth
      >
        <DialogTitle>{confirmDialog.title}</DialogTitle>
        <DialogContent>
          <Typography>{confirmDialog.message}</Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setConfirmDialog(d => ({ ...d, open: false }))}>
            {t('common.cancel')}
          </Button>
          <Button variant="contained" color="error" disabled={confirming || !canManageAlerts} onClick={confirmAction}>
            {t('common.confirm')}
          </Button>
        </DialogActions>
      </Dialog>

    </Box>
    </EnterpriseGuard>
  )
}
