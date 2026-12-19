'use client'

// MOAVI: 토폴로지 지도의 기본 화면과 대시보드 '데이터센터 지도' 위젯 — MOAVI 자체 지도에 클러스터와 DR 복제 방향을 올림
import { useMemo } from 'react'

import { useLocale } from 'next-intl'

import MoaviGeoMap, { type MapSite, type MapTone } from '@/components/moavi/map/MoaviGeoMap'
import { useLicense } from '@/contexts/LicenseContext'
import { useBasemapSettings } from '@/hooks/useBasemapSettings'
import { useReplicationJobs } from '@/hooks/useSiteRecovery'
import { networkLinks, replicationLinks } from '@/lib/moavi/map/links'

import type { InventoryCluster } from '../types'
import { computeClusterStats } from './clusterStats'

/** 끊김 = 모든 서버가 꺼짐, 주의 = 일부만 꺼졌거나 사용률 80% 이상 */
function toneOf(status: string, cpu: number, ram: number): MapTone {
  if (status === 'offline') return 'off'

  return status !== 'online' || cpu >= 80 || ram >= 80 ? 'warn' : 'ok'
}

interface Props {
  connections: InventoryCluster[]
  onSelectCluster: (cluster: InventoryCluster | null) => void
  selectedId?: string | null
  wheelZoom?: boolean
  minHeight?: number
}

export default function TopologyMoaviMap({ connections, onSelectCluster, selectedId, wheelZoom, minHeight }: Props) {
  const ko = useLocale() !== 'en'
  const { isEnterprise } = useLicense()
  const { hubId } = useBasemapSettings().settings
  // 볼 권한이 없으면(403) 선만 빠짐
  const { data: jobs } = useReplicationJobs(isEnterprise)
  const sites = useMemo<MapSite[]>(() => connections
    .filter(c => c.latitude != null && c.longitude != null)
    .map(c => {
      const s = computeClusterStats(c)

      return {
        id: c.id, name: c.name, lat: c.latitude!, lng: c.longitude!, vms: s.totalVms, main: c.id === hubId,
        tone: toneOf(c.status, s.cpuPct, s.ramPct),
        note: `VM ${s.totalVms}`,
        sub: [ko ? `서버 ${s.totalNodes}대` : `${s.totalNodes} PVE`, c.locationLabel].filter(Boolean).join(' · '),
        metrics: c.status === 'offline' ? undefined : [{ label: 'CPU', pct: s.cpuPct }, { label: ko ? '메모리' : 'RAM', pct: s.ramPct }],
      }
    }), [connections, ko, hubId])
  const links = useMemo(() => {
    const dr = replicationLinks(jobs)

    return [...dr, ...networkLinks(sites.map(s => ({ id: s.id, vms: s.vms, off: s.tone === 'off' })), dr, hubId)]
  }, [jobs, sites, hubId])

  return (
    <MoaviGeoMap sites={sites} links={links} selectedId={selectedId} wheelZoom={wheelZoom} minHeight={minHeight}
      onSelect={id => onSelectCluster(connections.find(c => c.id === id) ?? null)} />
  )
}
