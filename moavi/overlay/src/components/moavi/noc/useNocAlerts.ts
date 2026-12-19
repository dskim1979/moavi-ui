'use client'

// MOAVI 관제 화면의 경보 — 알림 화면(operations/alerts)과 같은 자료를 모으고, '확인'도 같은 API 로
//  Enterprise 가 아니면 엔진 경보가 없으므로 대시보드가 계산한 경보를 씀 (하드웨어 경보는 그 안에 들어 있음)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/noc/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useMemo } from 'react'

import { useSession } from 'next-auth/react'
import { useTranslations } from 'next-intl'

import { ackNetAnomalyAlerts, isNetAnomalyAlertId, useNetAnomalyAlertRows } from '@/components/moavi/enterprise/network/traffic/netAnomalyAlertRows'
import { ackBmcAlerts, isBmcAlertId, useMoaviBmcAlertRows } from '@/components/moavi/moaviBmcAlertRows'
import { isReplicaAlertId, useReplicaAlertRows } from '@/components/moavi/vmware/replicaAlerts'
import { hvAlarmItems, isVmwareAlertId as isHvAlertId, postHvAlarmAction, useVmwareAll, vmwareAlertRows } from '@/components/moavi/vmware/vmwareModel'
import { useLicense } from '@/contexts/LicenseContext'
import { useRBAC } from '@/contexts/RBACContext'
import { useOrchestratorAlerts } from '@/hooks/useAlerts'
import { useRefreshInterval } from '@/hooks/useRefreshInterval'
import { useSWRFetch } from '@/hooks/useSWRFetch'
import { jsonInit, requireOk } from '@/lib/api/fetchJsonSafe'
import { rowAlert, type NocAlert } from '@/lib/moavi/noc/model'

export function useNocAlerts(ko: boolean, enabled = true) {
  const t = useTranslations()
  const { data: session } = useSession()
  const { hasPermission } = useRBAC()
  const { isEnterprise, loading: licenseLoading } = useLicense()
  const canManage = hasPermission('alerts.manage')
  const refreshInterval = useRefreshInterval(30000)

  const engine = useOrchestratorAlerts(enabled && isEnterprise)
  const basic = useSWRFetch<any>(enabled && !licenseLoading && !isEnterprise ? '/api/v1/dashboard' : null, { refreshInterval })
  const bmc = useMoaviBmcAlertRows()
  const hv = useVmwareAll(enabled)
  const replicas = useReplicaAlertRows(ko)
  const net = useNetAnomalyAlertRows(ko)

  const hvRows = useMemo(() => vmwareAlertRows(hv.conns), [hv.conns])
  const alerts = useMemo<NocAlert[]>(() => {
    const basicRows = (basic.data?.data?.alerts ?? []).map((a: any) => rowAlert({
      id: `basic:${a.entityType}:${a.connId ?? ''}:${a.entityId}:${a.metric}`, connection_id: a.connId, severity: a.severity, status: 'active',
      resource: a.entityName || a.source, message: a.i18nKey && t.has(a.i18nKey) ? t(a.i18nKey, a.i18nParams ?? {}) : a.message,
      // i18nKey 가 있는 것은 읽을 때마다 새로 계산한 경보라 시작한 때를 모름
      first_seen_at: a.i18nKey ? 0 : a.time, last_seen_at: a.time,
    }, false))

    return [
      ...(isEnterprise ? [...(engine.data?.data ?? []).map((r: any) => rowAlert(r, canManage)), ...bmc.rows.map((r: any) => rowAlert(r, canManage))] : basicRows),
      ...hvRows.map(r => rowAlert(r, canManage)), ...replicas.map((r: any) => rowAlert(r, false)), ...net.rows.map((r: any) => rowAlert(r, canManage)),
    ]
  }, [isEnterprise, engine.data, basic.data, bmc.rows, hvRows, replicas, net.rows, canManage, t])

  const ack = async ({ id }: NocAlert) => {
    if (isBmcAlertId(id)) { await ackBmcAlerts([id]); await bmc.mutate(); return }
    if (isNetAnomalyAlertId(id)) { await ackNetAnomalyAlerts([id]); await net.mutate(); return }
    if (isReplicaAlertId(id)) return
    if (isHvAlertId(id)) { await postHvAlarmAction('ack', hvAlarmItems(hvRows, [id])); await hv.reload(); return }
    await requireOk(`/api/v1/orchestrator/alerts/${id}/acknowledge`, jsonInit('POST', { acknowledged_by: session?.user?.name || 'unknown' }))
    await engine.mutate()
  }

  return { alerts, ack, conns: hv.conns, loading: licenseLoading || (isEnterprise ? engine.isLoading : basic.isLoading), failed: Boolean(isEnterprise ? engine.error : basic.error) }
}
