'use client'

// 알림 메뉴가 있으면 같은 확인 대기 집계를 쓰고 자체 점검 결과는 구분한다.
// 알림 메뉴가 없는 경우 기존 관제 화면과 같은 집계를 유지한다.
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/noc/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useMemo } from 'react'

import { useLocale } from 'next-intl'

import { useRBAC } from '@/contexts/RBACContext'
import { Features, useLicense } from '@/contexts/LicenseContext'
import { useTenant } from '@/contexts/TenantContext'
import { useOrchestratorAlerts } from '@/hooks/useAlerts'
import { useInboxSummary } from '../enterprise/alerts/useInboxSummary'
import { uniqueAlerts } from '../enterprise/alerts/alertsModel'
import { rowAlert, withoutCritical, type NocAlert } from '@/lib/moavi/noc/model'

import { useNocAlerts } from './useNocAlerts'

const SEV = { critical: 'crit', warning: 'warn', info: 'info' } as const

/** 경보 하나 → 대시보드 위젯이 쓰는 모양 */
function toDashboard({ alert, row, dash }: { alert: NocAlert; row: any; dash?: any }, names: Map<string, string>) {
  if (dash) return dash
  // Proxmox 가 아닌 곳의 경보는 인벤토리 노드 링크가 없음
  const external = Boolean(row._moaviVmware)

  return {
    severity: SEV[alert.severity], message: alert.what, source: names.get(alert.siteId) || row.resource_name || alert.who,
    sourceType: external ? row._moaviKind : row._moaviBmc ? 'bmc' : 'pve',
    entityType: external ? '' : row.resource_type || '', entityId: String(row.resource ?? ''), entityName: row.resource,
    connId: alert.siteId, metric: row.type, currentValue: row.unit ? row.current_value : undefined, threshold: row.unit ? row.threshold : undefined, unit: row.unit,
    time: alert.last ? new Date(alert.last).toISOString() : undefined,
  }
}

export function useDashboardAlerts<T extends Record<string, any> | null>(data: T): T {
  const ko = useLocale() !== 'en'
  const { hasPermission } = useRBAC()
  // 경보 API 와 같은 권한 — 없으면 대시보드 API 가 준 값만
  const enabled = hasPermission('connection.view')
  const { isEnterprise, hasFeature } = useLicense()
  const { currentTenant } = useTenant()
  const inbox = enabled && (isEnterprise || hasFeature(Features.ALERTS))
  const { counts, extraRows, moaviVmw, extraError, extraLoading, summaryError } = useInboxSummary(inbox, currentTenant?.id === 'default')
  const list = useOrchestratorAlerts(inbox, 'active')
  const noc = useNocAlerts(ko, enabled && !inbox)

  return useMemo(() => {
    if (!data || !enabled || (!inbox && (noc.loading || noc.failed))) return data
    const rows = uniqueAlerts([...(Array.isArray(list.data?.data) ? list.data.data : []), ...extraRows])
    const active = inbox
      ? rows.filter(r => r.status === 'active').map(row => ({ row, alert: rowAlert(row, false) }))
      : noc.items.filter(i => i.alert.state === 'open')
    const conns = inbox ? moaviVmw.conns : noc.conns
    const pve: Array<{ id: string; name: string }> = data.downConnections ?? []
    const down = withoutCritical([...pve, ...conns.filter(c => !c.ok || !c.monitor).map(c => ({ id: c.id, name: c.name, external: c.type }))], active.map(i => i.alert))
    const names = new Map<string, string>([...(data.clusters ?? []), ...pve, ...conns].map((c: any) => [c.id, c.name]))
    const checks = [
      ...down.map((c: any) => ({
        severity: 'crit', message: ko ? `${c.name}: 연결 끊김` : `${c.name}: disconnected`, source: c.name, sourceType: c.external || 'pve',
        entityType: c.external ? '' : 'cluster', entityId: c.id, entityName: c.name, connId: c.id, metric: 'status',
      })),
      ...(inbox ? (data.alertRows ?? []).filter((a: any) => a.localOnly) : []),
    ]
    const alerts = active.sort((a, b) => b.alert.last - a.alert.last).map(i => toDashboard(i, names))
    if (inbox) return {
      ...data, alerts, alertsTotal: counts?.total_active, dashboardChecks: checks,
      inbox: true, partialAlerts: !!(summaryError || extraError || list.error || list.data?.error),
      readingAlerts: !!(extraLoading || list.isLoading),
      alertsSummary: { crit: counts?.critical, warn: counts?.warning, info: counts?.info, complete: true },
    }
    const count = (s: NocAlert['severity']) => active.filter(i => i.alert.severity === s).length
    return {
      ...data, alerts: [...checks, ...alerts], alertsTotal: checks.length + alerts.length,
      alertsSummary: { crit: count('critical') + down.length, warn: count('warning'), info: count('info'), complete: true },
    }
  }, [data, enabled, inbox, noc, counts, extraRows, moaviVmw.conns, list.data, list.isLoading, list.error, extraError, extraLoading, summaryError, ko])
}
