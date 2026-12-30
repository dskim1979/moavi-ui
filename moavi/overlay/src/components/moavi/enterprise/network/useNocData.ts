import { useEffect, useEffectEvent, useMemo, useState } from 'react'
import type { MicrosegPolicy } from '@/lib/microseg/types'
import { useCachedMicrosegStatus } from '@/lib/microseg/useMicrosegStatus'
import { Features, useLicense } from '@/contexts/LicenseContext'
import { usePolicyEvents, usePolicyHistory } from '@/app/(dashboard)/automation/network/components/usePolicyReads'
import { usePendingChanges } from '@/app/(dashboard)/automation/network/components/microseg/usePendingChanges'
import { mergeClusterEvents, mergeHistories } from '@/app/(dashboard)/automation/network/components/dashboardAggregate'
import { loggedEnds, postureHistory } from '@/app/(dashboard)/automation/network/components/postureTimeline'
import { useAnomalies } from './traffic/MoaviAnomalyTab'
import { SUGGESTIONS_REFRESH_MS } from '@/lib/microseg/useMicrosegLists'

export type NocContext = {
  name?: string
  connectionId: string
  readIds: readonly string[]
  policy: MicrosegPolicy
  filtered: boolean
  partial: boolean
  mapError: boolean
  loading: boolean
  pending: number | null
}

// 과거 이력이 없는 지표는 화면을 연 뒤 실제 관측한 값만 남긴다.
function useSamples(value: number | null) {
  const [samples, setSamples] = useState<number[]>([])
  const available = value !== null
  const sample = useEffectEvent(() => {
    if (value !== null) setSamples(prev => [...prev.slice(-23), value])
  })
  useEffect(() => {
    if (!available) { setSamples([]); return }
    sample()
    const timer = setInterval(sample, SUGGESTIONS_REFRESH_MS)
    return () => clearInterval(timer)
  }, [available])
  return samples
}

export function useNocData(context: NocContext) {
  const { connectionId, readIds, policy, pending } = context
  const licensed = useLicense().hasFeature(Features.SFLOW_MONITORING)
  const status = useCachedMicrosegStatus(connectionId)
  const changes = usePendingChanges(connectionId, policy)
  const historyRead = usePolicyHistory(readIds, '1h')
  const eventRead = usePolicyEvents(readIds)
  const detected = useAnomalies(connectionId, 3600, licensed)
  const alerts = licensed && !detected.error ? detected.data?.anomalies ?? [] : []
  const firewall = status.error ? 'unknown' : status.data?.emergency_stop ? 'stopped' : status.data?.engine.cluster_firewall ?? 'unknown'
  const trend = useMemo(() => {
    const history = mergeHistories(readIds.map(id => historyRead.byCluster[id]))
    if (!history?.buckets.length) return null
    return postureHistory({ history, range: '1h', verdict: 'blocked', zones: policy.zones, slices: [] })
  }, [historyRead, readIds, policy.zones])
  const events = useMemo(() => {
    const all = mergeClusterEvents(readIds.map(cluster => ({ cluster, events: eventRead.byCluster[cluster] })), true)
    return (all ?? []).filter(e => e.verdict === 'blocked' && Number.isFinite(Date.parse(e.ts)))
      .sort((a, b) => Date.parse(b.ts) - Date.parse(a.ts) || b.seq - a.seq).slice(0, 10).map(e => {
        const { emitter: src, receiver: dst } = loggedEnds(e)
        return { id: e.cluster + '/' + e.seq, ts: e.ts, route: (src || e.src_ip) + ' → ' + (dst || e.dst_ip),
          address: e.src_ip + ' → ' + e.dst_ip, service: [e.proto?.toUpperCase(), e.dport].filter(Boolean).join(' ') }
      })
  }, [readIds, eventRead])
  const state = (r: typeof eventRead | typeof historyRead) => Object.keys(r.errors).length ? 'error' : r.loading ? 'loading' : 'empty'
  const historyState = state(historyRead)
  const eventsState = state(eventRead)
  const failed = !!(status.error || context.mapError || historyState === 'error' || eventsState === 'error' || (licensed && detected.error))
  const anomalyState = !licensed ? 'unavailable' : detected.error ? 'error' : detected.loading ? 'loading' : 'empty'
  const history = trend?.buckets.map(b => b.total) ?? []
  const count = licensed && !detected.error && detected.data ? alerts.length : null
  const metrics = [
    { label: 'blocked', value: trend?.total ?? null, series: history, state: historyState },
    { label: 'pending', value: pending, series: useSamples(pending), state: context.loading ? 'loading' : 'error' },
    { label: 'anomaly', value: count, series: useSamples(count), state: anomalyState },
    { label: 'apply', value: changes.count, series: useSamples(changes.count), state: 'unavailable' },
  ] as const
  return { trend, history, events, alerts, eventsState, historyState, anomalyState, failed, metrics, firewall }
}
