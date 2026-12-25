'use client'

import { useState, useCallback, useEffect } from 'react'
import { useRouter } from 'next/navigation'

import { Box, Card } from '@mui/material'
import { useTranslations } from 'next-intl'
import { ReactFlowProvider } from '@xyflow/react'

import { usePageTitle } from '@/contexts/PageTitleContext'
import { useTenant } from '@/contexts/TenantContext'
import { useRBAC } from '@/contexts/RBACContext'
import { hasInfraScope } from '@/lib/rbac/scopeKinds'

import type { TopologyFilters, SelectedNodeInfo } from './types'
import { useTopologyData } from './hooks/useTopologyData'
import { useTopologyNetworks } from './hooks/useTopologyNetworks'
import TopologyCanvas from './components/TopologyCanvas'
import TopologyToolbar from './components/TopologyToolbar'
import TopologyDetailsSidebar from './components/TopologyDetailsSidebar'
import TopologyGeoView from './components/TopologyGeoView'
import { Suspense } from 'react' // MOAVI
import MoaviTopologyTabs, { type MoaviTopoView } from '@/components/moavi/ipmac/MoaviTopologyTabs' // MOAVI: 글자 탭
import MoaviIpMacTab from '@/components/moavi/ipmac/MoaviIpMacTab' // MOAVI: IP·MAC 관리
import { useMemo } from 'react' // MOAVI
import { useLocale } from 'next-intl' // MOAVI
import { moaviCompactTopology } from '@/lib/moavi/ipmac/compactTopo' // MOAVI: 한 화면에 들어오게 배치
import { MOAVI_TOPO_SELECT } from '@/components/moavi/ipmac/MoaviHvTopoNodes' // MOAVI
import { HV_NODE_TYPES, withHvTopology } from '@/lib/moavi/ipmac/topoHv' // MOAVI: 다른 하이퍼바이저
import { useMoaviHvTopo, useMoaviPbsLinks } from '@/components/moavi/ipmac/useMoaviHvTopo' // MOAVI
import MoaviHvTopoSidebar from '@/components/moavi/ipmac/MoaviHvTopoSidebar' // MOAVI

export default function TopologyPage() {
  const t = useTranslations()
  const { setPageInfo } = usePageTitle()
  // Topology view is provider-only and infra-scope-only. It is also gated in
  // the menu via requires.isProviderTenant + requires.infraScope. Redirect
  // anyone who hits the URL directly (bookmark, copy-paste) without those
  // rights, instead of letting them load a graph that would re-leak node
  // names hidden everywhere else: tenants, and VM / tag / pool scoped roles
  // (which legitimately keep vm.view to see and start/stop their own guests).
  const { currentTenant, loading: tenantLoading } = useTenant()
  const { scopeTypes, isAdmin, loading: rbacLoading } = useRBAC()
  const isProvider = !currentTenant || currentTenant.id === 'default'
  const allowed = isProvider && hasInfraScope(scopeTypes, isAdmin)
  const router = useRouter()
  useEffect(() => {
    if (!tenantLoading && !rbacLoading && !allowed) {
      router.replace('/')
    }
  }, [tenantLoading, rbacLoading, allowed, router])

  const [filters, setFilters] = useState<TopologyFilters>({
    vmThreshold: 8,
    vmStatus: 'all',
  })

  const [selectedNode, setSelectedNode] = useState<SelectedNodeInfo | null>(null)

  // MOAVI: 위쪽 글자 탭 — 구성도·네트워크는 원래 보기(viewMode), IP·MAC 관리는 MOAVI 화면
  const [moaviView, setMoaviView] = useState<MoaviTopoView>('infra')
  const onMoaviView = useCallback((v: MoaviTopoView) => {
    setMoaviView(v)
    setSelectedNode(null) // 탭을 바꾸면 상세 창 닫기
    if (v !== 'ipam') setFilters(f => (f.viewMode === v ? f : { ...f, viewMode: v, groupByVlan: false, groupByTag: false }))
  }, [])

  // First pass: get connections (without networkMap)
  const { connections, isLoading } = useTopologyData(filters)

  // Fetch network/VLAN data when groupByVlan is enabled or in network view
  const needsNetworkData = !!filters.groupByVlan || filters.viewMode === 'network'
  const { networkMap } = useTopologyNetworks(connections, needsNetworkData)

  // Second pass: build graph with networkMap when available
  const { nodes: pveNodes, edges: pveEdges } = useTopologyData(
    filters,
    needsNetworkData ? networkMap : undefined
  )

  // MOAVI: 다른 하이퍼바이저(VMware · Hyper-V · Nutanix · Citrix XenServer)를 같은 그림에 더하고 전체를 다시 배치
  const moaviEn = useLocale() === 'en'
  const moaviHv = useMoaviHvTopo(moaviView !== 'ipam')
  const moaviPbs = useMoaviPbsLinks(moaviView !== 'ipam') // PBS 는 그 PBS 를 쓰는 Proxmox 클러스터 아래로
  const { nodes, edges } = useMemo(() => {
    const r = withHvTopology({ nodes: pveNodes, edges: pveEdges }, moaviHv, filters, moaviEn ? 'No network info' : '네트워크 확인 안 됨')
    const g = r.added ? r : { nodes: pveNodes, edges: pveEdges }
    // 연결마다 한 덩어리, 하이퍼바이저별 줄에 여러 줄로 (VM 은 호스트 상자 안 목록) → 한 화면 · PNG 한 장
    return g.nodes.length ? moaviCompactTopology(g.nodes, g.edges, filters, moaviPbs, { pbs: moaviEn ? 'PBS not used by any Proxmox cluster' : 'Proxmox 클러스터가 쓰지 않는 PBS' }) : g
  }, [pveNodes, pveEdges, moaviHv, moaviPbs, filters, moaviEn])

  // MOAVI: 호스트 상자 안 VM 줄을 누르면 그 VM 의 상세 창
  useEffect(() => {
    const on = (e: Event) => setSelectedNode((e as CustomEvent).detail as SelectedNodeInfo)
    window.addEventListener(MOAVI_TOPO_SELECT, on)
    return () => window.removeEventListener(MOAVI_TOPO_SELECT, on)
  }, [])

  // Page title
  useEffect(() => {
    setPageInfo(t('navigation.topology'), t('topology.title'), 'ri-mind-map')

    return () => setPageInfo('', '', '')
  }, [setPageInfo, t])

  const handleNodeSelect = useCallback((node: SelectedNodeInfo | null) => {
    setSelectedNode(node)
  }, [])

  // Hold the render until the tenant + RBAC contexts have loaded and the
  // redirect above has had a chance to fire. Avoids a one-frame flash of the
  // graph for users who landed via direct URL without infra rights.
  if (tenantLoading || rbacLoading || !allowed) {
    return null
  }

  return (
    <Box sx={{ height: 'calc(100vh - 130px)', display: 'flex', flexDirection: 'column', gap: 2 }}>
      <Suspense fallback={null}><MoaviTopologyTabs view={moaviView} onChange={onMoaviView} /></Suspense>
      {moaviView === 'ipam' ? <MoaviIpMacTab /> : (
      <ReactFlowProvider>
        <TopologyToolbar filters={filters} onChange={setFilters} connections={connections} moaviExtra={moaviHv ?? undefined} />

        {filters.viewMode === 'geo' ? (
          <TopologyGeoView connections={connections} isLoading={isLoading} />
        ) : (
          <Card sx={{ flex: 1, position: 'relative', overflow: 'hidden' }}>
            <TopologyCanvas
              nodes={nodes}
              edges={edges}
              isLoading={isLoading}
              onNodeSelect={handleNodeSelect}
            />

            {selectedNode && (HV_NODE_TYPES as readonly string[]).includes(selectedNode.type) ? ( // MOAVI: 다른 하이퍼바이저 상자
              <MoaviHvTopoSidebar type={selectedNode.type} data={selectedNode.data} onClose={() => setSelectedNode(null)} />
            ) : selectedNode && (
              <TopologyDetailsSidebar node={selectedNode} onClose={() => setSelectedNode(null)} connections={connections} />
            )}
          </Card>
        )}
      </ReactFlowProvider>
      )}
    </Box>
  )
}
