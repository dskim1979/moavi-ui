'use client'

import { useEffect, useMemo, useState, useCallback } from 'react'

import { useRouter, useSearchParams } from 'next/navigation'

import { useSession } from 'next-auth/react'
import { useSWRConfig } from 'swr'

import { useLocale, useTranslations } from 'next-intl'

import {
  Alert,
  Autocomplete,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControl,
  FormControlLabel,
  InputAdornment,
  InputLabel,
  Menu,
  MenuItem,
  Select,
  Slider,
  Stack,
  Switch,
  TextField,
  Tooltip,
  Typography
} from '@mui/material'
import { DataGrid, GridColDef, GridRowSelectionModel, gridPaginatedVisibleSortedGridRowIdsSelector, useGridApiRef } from '@mui/x-data-grid'

import IncidentDialog from '@/components/incidents/IncidentDialog'
import { useIncidentsEnabled } from '@/components/incidents/useIncidentsEnabled'
import { useRBAC } from '@/contexts/RBACContext'
import { usePageTitle } from '@/contexts/PageTitleContext'
import { useTenant } from '@/contexts/TenantContext'
import EnterpriseGuard from '@/components/guards/EnterpriseGuard'
import { Features, useLicense } from '@/contexts/LicenseContext'
import { useToast } from '@/contexts/ToastContext'
import { useOrchestratorAlerts, useAlertsSummary, useAlertRules } from '@/hooks/useAlerts'
import { useConnections } from '@/hooks/useConnections'
import { ackBmcAlerts, deleteBmcAlerts, isBmcAlertId, MoaviStatusCell, moaviBmcSummary, refreshBmcAlerts, useMoaviBmcAlertRows } from '@/components/moavi/moaviBmcAlertRows' // MOAVI: BMC 경보
import { resolveSelectedRowIds } from '@/utils/gridSelection'
import EmptyState from '@/components/EmptyState'
import { CardsSkeleton, TableSkeleton } from '@/components/skeletons'
import { formatAlertValue } from '@/lib/alerts/formatAlertValue'
import { errorMessage, jsonInit, requireOk, settleCounts } from '@/lib/api/fetchJsonSafe'

import { hvAlarmItems, isVmwareAlertId as isVcenterAlertId, postHvAlarmAction, useVmwareAll, vmwareAlertRows } from '@/components/moavi/vmware/vmwareModel' // MOAVI: vCenter·Hyper-V·Nutanix·Citrix XenServer 경보도 같은 표에 (확인·삭제는 MOAVI 안에서만)
import { isReplicaAlertId, useReplicaAlertRows } from '@/components/moavi/vmware/replicaAlerts' // MOAVI: Proxmox 복제 실패·지연
import { ackNetAnomalyAlerts, deleteNetAnomalyAlerts, isNetAnomalyAlertId, useNetAnomalyAlertRows } from '@/components/moavi/enterprise/network/traffic/netAnomalyAlertRows' // MOAVI: 이상 트래픽 (네트워크 보안)
import MoaviEnterpriseModule, { type MoaviModuleGroup } from '@/components/moavi/enterprise/MoaviEnterpriseModule' // MOAVI: 알림 화면 새 모양
import MoaviAlertsSummary from '@/components/moavi/enterprise/alerts/MoaviAlertsSummary'
import MoaviAlertInbox, { MoaviAlertStatusPills } from '@/components/moavi/enterprise/alerts/MoaviAlertInbox'
import MoaviAlertRuleCards from '@/components/moavi/enterprise/alerts/MoaviAlertRuleCards'
import { ruleHits } from '@/components/moavi/enterprise/alerts/alertsModel'
import { MoaviViewSwitch, useMoaviView } from '@/components/moavi/enterprise/network/rules/MoaviViewSwitch'
import MoaviAlertFeatureHelp, { alertFeatureText } from '@/components/moavi/alerts/MoaviAlertFeatureHelp' // MOAVI: 기능 설명 (TTA-26-03298 3차 결함 10)
import { AlertMessageCell, IncidentButtons, IncidentCell, summarizeDeletes } from './AlertIncidentParts'
import IncidentsTab from './IncidentsTab'
import { useAlertIncidents } from './useAlertIncidents'
import { useIncidentList } from './useIncidentList'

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

interface AlertSummary {
  total_active: number
  critical: number
  warning: number
  info: number
  acknowledged: number
  resolved_today: number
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
    if (!date) return ''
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
    critical: { labelKey: 'alerts.criticalSeverity', color: 'error' },
    warning: { labelKey: 'alerts.warningLevel', color: 'warning' },
    info: { labelKey: 'alerts.infoLevel', color: 'info' }
  }

  const cfg = config[severity] || config.info


return <Chip size="small" label={t(cfg.labelKey)} color={cfg.color} />
}

function StatusChip({ status, t }: { status: string; t: ReturnType<typeof useTranslations> }) {
  const config: Record<string, { labelKey: string; color: 'error' | 'warning' | 'success' | 'default'; variant: 'filled' | 'outlined' }> = {
    active: { labelKey: 'alerts.activeStatus', color: 'error', variant: 'filled' },
    acknowledged: { labelKey: 'alerts.acknowledgedStatus', color: 'warning', variant: 'outlined' },
    resolved: { labelKey: 'alerts.resolvedStatus', color: 'success', variant: 'outlined' },
    silenced: { labelKey: 'alerts.silencedStatus', color: 'default', variant: 'outlined' }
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
  const visibleTaskTypes = useMemo(
    () => isVdcTenant ? TASK_TYPES.filter(tt => tt.group === 'VM') : TASK_TYPES,
    [isVdcTenant],
  )
  const [mounted, setMounted] = useState(false)
  const [tab, setTab] = useState(0)
  const moaviLocale = useLocale()
  const [alertView, setAlertView] = useMoaviView('alerts.inbox.view') // MOAVI: 묶어서(그림) / 표로
  const [ruleView, setRuleView] = useMoaviView('alerts.rules.view')
  const router = useRouter()
  const searchParams = useSearchParams()
  const { hasPermission } = useRBAC()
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
    onConfirm: () => void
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

  const {
    data: summaryData,
    mutate: mutateSummary
  } = useAlertsSummary(isEnterprise)

  const {
    data: rulesData,
    mutate: mutateRules
  } = useAlertRules(isEnterprise)

  // Resolve connection names for the alert "resource" column. The VM/guest name
  // now comes from the alert itself (resource_name, stamped by the orchestrator);
  // we only join the connection (cluster/host) name from the SWR-cached
  // connections list shared with other pages.
  const { data: connectionsResp } = useConnections()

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
  const moaviRepRows = useReplicaAlertRows(moaviLocale !== 'en') // MOAVI: Proxmox 복제
  const moaviNet = useNetAnomalyAlertRows(moaviLocale !== 'en') // MOAVI: 이상 트래픽
  const alerts: AlertData[] = [...(alertsData?.data || []), ...(moaviBmc.rows as any[]), ...(moaviVmwRows as any[]), ...(moaviRepRows as any[]), ...(moaviNet.rows as any[])]
  const orchestratorAvailable = !alertsError
  const loading = alertsLoading

  const summary: AlertSummary = moaviBmcSummary({ rows: [...moaviBmc.rows, ...moaviVmwRows, ...moaviRepRows, ...moaviNet.rows] }, summaryData) || { // MOAVI: vCenter 경보 수도 // MOAVI: BMC 수 포함
    total_active: 0, critical: 0, warning: 0, info: 0, acknowledged: 0, resolved_today: 0
  }

  const rules: EventRule[] = useMemo(() => {
    if (!rulesData) return []
    return Array.isArray(rulesData) ? rulesData : []
  }, [rulesData])

  // Revalidate all SWR caches after mutations
  const revalidateAll = useCallback(() => {
    void refreshBmcAlerts() // MOAVI: BMC 목록도
    void mutateAlerts()
    void mutateSummary()
    void mutateRules()
  }, [mutateAlerts, mutateSummary, mutateRules])

  // The grid's page decides which alerts are asked about; sorting changes it, so it is read from the grid.
  const gridApiRef = useGridApiRef()
  const [paginationModel, setPaginationModel] = useState({ page: 0, pageSize: 25 })
  const [visibleAlertIds, setVisibleAlertIds] = useState<string[]>([])

  // The grid reports its state changes while it renders: the page reads the
  // rows it shows once that render is over, never during it.
  const syncVisibleAlertIds = useCallback(() => {
    queueMicrotask(() => {
      if (!gridApiRef.current?.state) return

      const ids = gridPaginatedVisibleSortedGridRowIdsSelector(gridApiRef).map(String)

      setVisibleAlertIds(prev => (prev.length === ids.length && prev.every((id, i) => id === ids[i]) ? prev : ids))
    })
  }, [gridApiRef])

  const { data: incidentTotal } = useIncidentList('all', 1, incidentsEnabled)
  const incidentCount = incidentTotal?.total ?? 0

  const refreshIncidents = useCallback(() => {
    void globalMutate(key => typeof key === 'string' && key.startsWith('/api/v1/incidents'))
  }, [globalMutate])

  const filteredAlerts = useMemo(() => {
    return alerts.filter(alert => {
      if (search) {
        const s = search.toLowerCase()

        if (!alert.message?.toLowerCase().includes(s) && !alert.resource?.toLowerCase().includes(s)) return false
      }

      if (severityFilter !== 'all' && alert.severity !== severityFilter) return false

      if (statusFilter !== 'all' && alert.status !== statusFilter) return false

return true
    })
  }, [alerts, search, severityFilter, statusFilter])

  // The header "select all" checkbox emits an "exclude" model instead of the
  // selected rows, so the id list has to be resolved against the grid's rows (#568).
  const selectedAlertIds = useMemo(
    () => resolveSelectedRowIds(selectionModel, filteredAlerts),
    [selectionModel, filteredAlerts]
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
      message: t('alerts.resolveConfirm', { count: ids.length }),
      onConfirm: async () => {
        const hv = ids.filter(isVcenterAlertId)
        const net = ids.filter(isNetAnomalyAlertId)
        const rest = ids.filter(id => !isVcenterAlertId(id) && !isNetAnomalyAlertId(id))
        let failed = 0
        let firstError = ''
        if (hv.length) await moaviHv('delete', hv, true)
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
  const isVmwareAlertId = (id: unknown) => isReplicaAlertId(id)
  const moaviVmwNote = (_id?: unknown) => showToast(moaviLocale === 'en' ? 'Replica alerts clear by themselves on the next successful sync (VM > Proxmox replica tab).' : '복제 경보는 다음 복제가 성공하면 저절로 풀립니다 (VM 화면 > Proxmox 복제 탭).', 'info')
  const moaviHv = async (action: 'ack' | 'unack' | 'delete' | 'restore', ids: unknown[], quiet = false) => {
    try {
      await postHvAlarmAction(action, hvAlarmItems(moaviVmwAll, ids))
      await moaviVmw.reload()
      if (!quiet) showToast(t('common.success'), 'success')
    } catch (e) { showToast(errorText(e), 'error') }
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
    if (isVmwareAlertId(id)) { moaviVmwNote(id); return }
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
    if (isVmwareAlertId(id)) { moaviVmwNote(id); return }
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
  const resolvableIds = filteredAlerts
    .filter(a => a.status === 'active' || a.status === 'acknowledged')
    .map(a => a.id)
    .filter(id => !isBmcAlertId(id) && !isVmwareAlertId(id) && (isVcenterAlertId(id) || isNetAnomalyAlertId(id) || isEnterprise))

  const handleDeleteAlerts = async (ids: string[]) => {
    if (ids.some(isVcenterAlertId)) { await moaviHv('delete', ids.filter(isVcenterAlertId), ids.some(i => !isVcenterAlertId(i))); ids = ids.filter(i => !isVcenterAlertId(i)); if (!ids.length) { setSelectionModel({ type: 'include', ids: new Set() }); return } } // MOAVI: 하이퍼바이저 경보 삭제 (MOAVI 목록에서만)
    if (ids.some(isVmwareAlertId)) { ids = ids.filter(i => !isVmwareAlertId(i)); if (!ids.length) { moaviVmwNote(); return } } // MOAVI: 복제 경보는 빼고
    if (ids.some(isBmcAlertId)) { const ok = await deleteBmcAlerts(ids.filter(isBmcAlertId)); if (!ok) showToast(t('alerts.errors.bmcActionFailed'), 'error'); ids = ids.filter(i => !isBmcAlertId(i)); if (!ids.length) { if (ok) setSelectionModel({ type: 'include', ids: new Set() }); return } } // MOAVI: BMC 삭제 (이번 발생을 목록에서 지움, 실패하면 알림)
    if (ids.some(isNetAnomalyAlertId)) { const ok = await netAction(deleteNetAnomalyAlerts, ids); ids = ids.filter(i => !isNetAnomalyAlertId(i)); if (!ids.length) { if (ok) setSelectionModel({ type: 'include', ids: new Set() }); return } } // MOAVI: 이상 트래픽 삭제 (실패하면 알림)
    if (!isEnterprise || ids.length === 0) return

    try {
      const responses = await Promise.all(ids.map(id => fetch(`/api/v1/orchestrator/alerts/${id}`, jsonInit('DELETE'))))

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
      reportBatch({ succeeded: deleted, failed, firstError }, ids.length, false)
    } catch (e) {
      showToast(errorText(e), 'error')
    }
  }

  const handleAcknowledgeSelected = async (ids: string[]) => {
    if (ids.some(isVcenterAlertId)) { await moaviHv('ack', ids.filter(isVcenterAlertId), ids.some(i => !isVcenterAlertId(i))); ids = ids.filter(i => !isVcenterAlertId(i)); if (!ids.length) { setSelectionModel({ type: 'include', ids: new Set() }); return } } // MOAVI: 하이퍼바이저 경보 확인
    if (ids.some(isVmwareAlertId)) { ids = ids.filter(i => !isVmwareAlertId(i)); if (!ids.length) { moaviVmwNote(); return } } // MOAVI: 복제 경보는 빼고
    if (ids.some(isBmcAlertId)) { const ok = await ackBmcAlerts(ids.filter(isBmcAlertId)); void moaviBmc.mutate(); if (!ok) showToast(t('alerts.errors.bmcActionFailed'), 'error'); ids = ids.filter(i => !isBmcAlertId(i)); if (!ids.length) { if (ok) { setSelectionModel({ type: 'include', ids: new Set() }); showToast(t('common.success'), 'success') } return } } // MOAVI: BMC 확인 (실패하면 알림)
    if (ids.some(isNetAnomalyAlertId)) { const ok = await netAction(ackNetAnomalyAlerts, ids); ids = ids.filter(i => !isNetAnomalyAlertId(i)); if (!ids.length) { if (ok) { setSelectionModel({ type: 'include', ids: new Set() }); showToast(t('common.success'), 'success') } return } } // MOAVI: 이상 트래픽 확인 (실패하면 알림)
    if (!isEnterprise || ids.length === 0) return

    const userId = session?.user?.name || 'unknown'
    const counts = await settleCounts(
      ids.map(id => () => requireOk(`/api/v1/orchestrator/alerts/${id}/acknowledge`, jsonInit('POST', { acknowledged_by: userId })))
    )

    if (counts.succeeded > 0) setSelectionModel({ type: 'include', ids: new Set() })
    revalidateAll()
    reportBatch(counts, ids.length, true)
  }

  // Every delete goes through the confirmation dialog, one row as a batch (TTA-26-03298: single-row delete used to skip it)
  const requestDeleteSelected = (ids: string[]) => {
    // handleDeleteAlerts checks the licence itself: the MOAVI alerts (hypervisor, BMC, traffic) are deleted without it
    if (ids.length === 0) return

    setConfirmDialog({
      open: true,
      title: t('common.delete'),
      message: t('alerts.deleteConfirm', { count: ids.length }),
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

  const handleMuteClick = (event: React.MouseEvent<HTMLElement>, fingerprint: string) => {
    setMuteAnchorEl(event.currentTarget)
    setMuteTargetFingerprint(fingerprint)
  }

  const handleMuteSelect = async (duration: string) => {
    setMuteAnchorEl(null)
    if (!muteTargetFingerprint || !isEnterprise) return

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
        const vmName = p.row.resource_name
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
    { field: 'current_value', headerName: t('alerts.value'), width: 80, renderCell: (p) => p.value ? formatAlertValue(p.value, p.row.unit) : '—' },
    { field: 'last_seen_at', headerName: t('alerts.lastSeen'), width: 120, renderCell: (p) => <Tooltip title={new Date(p.value).toLocaleString()}><span>{timeAgo(p.value)}</span></Tooltip> },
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
                  <Button size="small" onClick={(e) => handleMuteClick(e, _fingerprint)}>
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
                  <Button size="small" onClick={(e) => handleMuteClick(e, _fingerprint)}>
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
            ? t('alerts.silencedUntil', { date: new Date(silencedUntil).toLocaleString() })
            : t('alerts.silencedIndefinite')

          return (
            <Box sx={{ display: 'flex', gap: 0.5, alignItems: 'center' }}>
              <Tooltip title={tooltipText}>
                <Chip size="small" icon={<i className="ri-volume-mute-line" />} label={silencedUntil ? timeAgo(silencedUntil) : '∞'} variant="outlined" sx={{ fontSize: '0.7rem' }} />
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
      const labels: Record<string, string> = { task: t('alerts.tasksOnly'), log: 'Log', all: t('common.all') }


return <Chip size="small" label={labels[p.value] || p.value} variant="outlined" />
    }},
    { field: 'level', headerName: t('alerts.eventLevel'), width: 100, renderCell: (p) => {
      const labels: Record<string, string> = { error: t('alerts.errorLevel'), warning: t('alerts.warningLevel'), info: t('alerts.infoLevel'), all: t('common.all') }
      const colors: Record<string, 'error' | 'warning' | 'info' | 'default'> = { error: 'error', warning: 'warning', info: 'info', all: 'default' }


return <Chip size="small" label={labels[p.value] || p.value} color={colors[p.value] || 'default'} />
    }},
    { field: 'severity', headerName: t('alerts.alertSeverity'), width: 120, renderCell: (p) => <SeverityChip severity={p.value} t={t} /> },
    { field: 'notify_email', headerName: 'Email', width: 80, renderCell: (p) => p.value ? <i className="ri-mail-check-line" style={{ color: 'var(--mui-palette-success-main)' }} /> : <i className="ri-mail-close-line" style={{ opacity: 0.3 }} /> },
    ...(canManageRules ? [{ field: 'actions', headerName: t('common.actions'), width: 120, sortable: false, renderCell: (p) => (
      <Box sx={{ display: 'flex', gap: 0.5 }}>
        <Tooltip title={t('common.edit')}><Button size="small" onClick={() => openEditRuleDialog(p.row)}><i className="ri-edit-line" /></Button></Tooltip>
        <Tooltip title={t('common.delete')}><Button size="small" color="error" onClick={() => handleDeleteRule(p.row.id)}><i className="ri-delete-bin-line" /></Button></Tooltip>
      </Box>
    ) } as GridColDef] : []),
  ]

  // MOAVI: 묶음·상태·규칙별 울린 수
  const ko = moaviLocale !== 'en'
  const moaviGroups: MoaviModuleGroup[] = [
    { key: 'inbox', label: ko ? '받은 알림' : 'Inbox', icon: 'ri-inbox-line', tabs: [{ value: 0, label: t('alerts.alertsTab', { count: summary.total_active }) }] },
    ...(incidentsEnabled ? [{ key: 'incidents', label: ko ? '사건' : 'Incidents', icon: 'ri-alarm-warning-line', tabs: [{ value: 2, label: t('incidents.tab', { count: incidentCount }) }] }] : []),
    { key: 'rules', label: ko ? '규칙' : 'Rules', icon: 'ri-list-settings-line', tabs: [{ value: 1, label: t('alerts.eventRules', { count: rules.length }) }] },
  ]
  const moaviStatus = summary.critical > 0
    ? { label: ko ? `긴급 ${summary.critical}` : `${summary.critical} critical`, tone: 'error' as const }
    : summary.warning > 0
      ? { label: ko ? `주의 ${summary.warning}` : `${summary.warning} warning`, tone: 'warn' as const }
      : { label: ko ? '조용함' : 'All quiet', tone: 'ok' as const }
  const moaviRuleHits = ruleHits(alerts as any)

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
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, height: '100%' }}>
      {!orchestratorAvailable && (
        <Alert severity="warning" sx={{ flexShrink: 0 }}>
          {t('alerts.orchestratorUnavailable')}
        </Alert>
      )}

      {/* MOAVI: 받은 알림 · 사건 · 규칙 묶음 (도넛 카드 대신 한 줄 요약) */}
      <MoaviEnterpriseModule
        title={t('alerts.title')}
        status={moaviStatus}
        groups={moaviGroups}
        value={tab}
        onChange={setTab}
      >
      {tab === 0 && <MoaviAlertsSummary summary={summary} alerts={alerts as any} loading={loading && !alertsData} />}

      <Card variant="outlined" sx={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: tab === 2 || (tab === 0 ? alertView : ruleView) === 'table' ? 560 : 0, borderRadius: 3 }}>
        {tab === 0 && (
          <Box sx={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0, p: 2 }}>
            <Stack direction="row" spacing={1.5} sx={{ mb: 2, flexWrap: 'wrap', alignItems: 'center' }}>
              <TextField size="small" placeholder={t('common.search')} value={search} onChange={(e) => setSearch(e.target.value)} sx={{ minWidth: 200 }}
                InputProps={{ startAdornment: <InputAdornment position="start"><i className="ri-search-line" /></InputAdornment> }} />
              <MoaviAlertStatusPills value={statusFilter} onChange={setStatusFilter} />
              <FormControl size="small" sx={{ minWidth: 140 }}>
                <Select value={severityFilter} onChange={(e) => setSeverityFilter(e.target.value)}>
                  <MenuItem value="all">{t('alerts.allSeverities')}</MenuItem>
                  <MenuItem value="critical">{t('alerts.criticalSeverity')}</MenuItem>
                  <MenuItem value="warning">{t('alerts.warningLevel')}</MenuItem>
                  <MenuItem value="info">{t('alerts.infoLevel')}</MenuItem>
                </Select>
              </FormControl>
              <Box sx={{ flex: 1 }} />
              {canManageAlerts && resolvableIds.length > 0 && ( // MOAVI: 모두 해결 (TTA-26-03298 3차 결함 1)
                <Button size="small" variant="outlined" color="success" data-testid="resolve-all" onClick={handleClearAll}>
                  <i className="ri-checkbox-multiple-line" style={{ marginRight: 4 }} /> {t('alerts.resolveAll')} ({resolvableIds.length})
                </Button>
              )}
              {canManageAlerts && moaviVmwDeleted.length > 0 && ( // MOAVI: MOAVI 에서 지운 하이퍼바이저 경보 되돌리기 (짝 기능)
                <Tooltip title={alertFeatureText(moaviLocale === 'en').restore}>
                <Button size="small" variant="text" data-testid="hv-restore" onClick={() => void moaviHv('restore', moaviVmwDeleted.map(r => r.id))}>
                  <i className="ri-arrow-go-back-line" style={{ marginRight: 4 }} /> {moaviLocale === 'en' ? `Restore removed hypervisor alarms (${moaviVmwDeleted.length})` : `지운 하이퍼바이저 경보 되돌리기 (${moaviVmwDeleted.length})`}
                </Button>
                </Tooltip>
              )}
              {canManageAlerts && selectedAlertIds.length > 0 && (
                <Stack direction="row" spacing={1}>
                  {(() => { // MOAVI: 하이퍼바이저 경보 확인 취소 (MOAVI 에서 확인한 것만)
                    const un = moaviVmwRows.filter(r => r.acknowledged_at && selectedAlertIds.includes(r.id)).map(r => r.id)
                    return un.length > 0 ? (
                      <Button size="small" variant="outlined" data-testid="hv-unack" onClick={() => { void moaviHv('unack', un); setSelectionModel({ type: 'include', ids: new Set() }) }}>
                        <i className="ri-close-line" style={{ marginRight: 4 }} /> {moaviLocale === 'en' ? 'Unacknowledge' : '확인 취소'} ({un.length})
                      </Button>
                    ) : null
                  })()}
                  <Button size="small" variant="outlined" color="warning" onClick={() => handleAcknowledgeSelected(selectedAlertIds)}>
                    <i className="ri-check-line" style={{ marginRight: 4 }} /> {t('alerts.acknowledgeSelected')} ({selectedAlertIds.length})
                  </Button>
                  <Button size="small" variant="outlined" color="error" onClick={() => requestDeleteSelected(selectedAlertIds)}>
                    <i className="ri-delete-bin-line" style={{ marginRight: 4 }} /> {t('alerts.deleteSelected')} ({selectedAlertIds.length})
                  </Button>
                </Stack>
              )}
              <MoaviAlertFeatureHelp showIncidents={incidentsEnabled} showRestore={canManageAlerts} />
              <Box sx={{ mb: -1.25 }}><MoaviViewSwitch value={alertView} onChange={setAlertView} /></Box>
            </Stack>
            <Box sx={{ flex: 1, minHeight: 0 }}>
              {alertView === 'cards' ? (
                <MoaviAlertInbox
                  alerts={filteredAlerts as any}
                  loading={loading}
                  connName={id => connNameById.get(id)}
                  timeAgo={timeAgo}
                  onAck={id => void handleAcknowledgeSingle(id)}
                  onResolve={id => void handleResolveSingle(id)}
                  onMute={(e, fp) => handleMuteClick(e as any, fp)}
                  onUnmute={fp => void handleUnmute(fp)}
                  onDelete={id => requestDeleteSelected([id])}
                  canManage={canManageAlerts}
                  extra={incidentsEnabled ? (a => alertIncidents[a.id] ? (
                    <IncidentCell summary={alertIncidents[a.id]} onOpen={incidentId => setIncidentDialog({ incidentId })} />
                  ) : (
                    <IncidentButtons
                      alert={a as any}
                      summary={alertIncidents[a.id]}
                      canManage={hasPermission('alerts.manage')}
                      onOpen={(incidentId, seedAlertId) => setIncidentDialog({ incidentId, seedAlertId })}
                      onAvailability={href => router.push(href)}
                    />
                  )) : undefined}
                />
              ) : !loading && filteredAlerts.length === 0 ? (
                <EmptyState
                  icon="ri-checkbox-circle-line"
                  title={t('emptyState.noAlerts')}
                  description={t('emptyState.noAlertsDesc')}
                  size="large"
                />
              ) : (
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
              )}
            </Box>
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
                {alertFeatureText(moaviLocale === 'en').muteMenu}
              </Typography>
              {MUTE_DURATIONS.map(({ key, labelKey }) => (
                <MenuItem key={key} onClick={() => handleMuteSelect(key)} dense>
                  <i className={key === 'indefinite' ? 'ri-infinity-line' : 'ri-time-line'} style={{ marginRight: 8, opacity: 0.6 }} />
                  {t(labelKey)}
                </MenuItem>
              ))}
            </Menu>
          </Box>
        )}

        {tab === 1 && (
          <Box sx={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0, p: 2 }}>
            <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 2 }}>
              <Typography variant="body2" sx={{ color: 'text.secondary' }}>{t('alerts.rulesDescription')}</Typography>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
                {canManageRules && ruleView === 'table' && <Button variant="contained" size="small" onClick={openNewRuleDialog} startIcon={<i className="ri-add-line" />}>{t('common.add')}</Button>}
                <Box sx={{ mb: -1.25 }}><MoaviViewSwitch value={ruleView} onChange={setRuleView} /></Box>
              </Box>
            </Box>
            {ruleView === 'cards' ? (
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
                loading={loading}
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
      </Card>
      </MoaviEnterpriseModule>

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
          <Button variant="contained" color="error" onClick={confirmDialog.onConfirm}>
            {t('common.confirm')}
          </Button>
        </DialogActions>
      </Dialog>

    </Box>
    </EnterpriseGuard>
  )
}
