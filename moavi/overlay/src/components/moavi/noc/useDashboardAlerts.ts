'use client'

// MOAVI 대시보드의 경보 — 관제 화면과 같은 목록(useNocAlerts)으로 세서 두 화면의 숫자가 같게
//  home/page.jsx 가 위젯에 넘기기 전에 alerts · alertsSummary 를 이 값으로 바꿈 → 경보 위젯이 모두 같은 숫자
//  아직 읽는 중이거나 읽지 못하면 원래 값 그대로
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/noc/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useMemo } from 'react'

import { useLocale } from 'next-intl'

import { useRBAC } from '@/contexts/RBACContext'
import { sortAlerts, withoutCritical, type NocAlert } from '@/lib/moavi/noc/model'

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
    time: new Date(alert.last || Date.now()).toISOString(),
  }
}

export function useDashboardAlerts<T extends Record<string, any> | null>(data: T): T {
  const ko = useLocale() !== 'en'
  const { hasPermission } = useRBAC()
  // 경보 API 와 같은 권한 — 없으면 대시보드 API 가 준 값만
  const enabled = hasPermission('connection.view')
  const { items, alerts, conns, loading, failed } = useNocAlerts(ko, enabled)

  return useMemo(() => {
    if (!data || !enabled || loading || failed) return data
    const pve: Array<{ id: string; name: string }> = data.downConnections ?? []
    const down = withoutCritical([...pve, ...conns.filter((c: any) => !c.ok || !c.monitor).map((c: any) => ({ id: c.id, name: c.name, external: c.type }))], alerts)
    const names = new Map<string, string>([...(data.clusters ?? []), ...pve, ...conns].map((c: any) => [c.id, c.name]))
    const open = items.filter(i => i.alert.state === 'open')
    const byId = new Map(open.map(i => [i.alert, i]))
    const count = (s: NocAlert['severity']) => open.filter(i => i.alert.severity === s).length

    return {
      ...data,
      alerts: [
        ...down.map((c: any) => ({
          severity: 'crit', message: ko ? `${c.name}: 연결 끊김` : `${c.name}: disconnected`, source: c.name, sourceType: c.external || 'pve',
          entityType: c.external ? '' : 'cluster', entityId: c.id, entityName: c.name, connId: c.id, metric: 'status', time: new Date().toISOString(),
        })),
        ...sortAlerts(open.map(i => i.alert)).map(a => toDashboard(byId.get(a)!, names)),
      ],
      // complete: 하이퍼바이저 경보까지 이미 더한 수 (KpiAlertsWidget 이 또 더하지 않게)
      alertsSummary: { crit: count('critical') + down.length, warn: count('warning'), info: count('info'), complete: true },
    }
  }, [data, enabled, loading, failed, items, alerts, conns, ko])
}
