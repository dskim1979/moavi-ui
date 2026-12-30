'use client'

import { useState, useCallback, useEffect } from 'react'
import { useRouter } from 'next/navigation'

import { Box, ToggleButton, ToggleButtonGroup } from '@mui/material'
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
import NetworkCards from '@/components/moavi/ipmac/NetworkCards'
import { Panel } from '@/components/moavi/glance/Glance'
import { Suspense, type ReactNode } from 'react' // MOAVI
import type { IpMacHvConn } from '@/lib/moavi/ipmac/merge'
import MoaviIpMacTab from '@/components/moavi/ipmac/MoaviIpMacTab' // MOAVI: IP·MAC 관리
import { useMemo } from 'react' // MOAVI
import { useLocale } from 'next-intl' // MOAVI
import { moaviCompactTopology } from '@/lib/moavi/ipmac/compactTopo' // MOAVI: 한 화면에 들어오게 배치
import { MOAVI_TOPO_SELECT } from '@/components/moavi/ipmac/MoaviHvTopoNodes' // MOAVI
import { HV_NODE_TYPES, withHvTopology } from '@/lib/moavi/ipmac/topoHv' // MOAVI: 다른 하이퍼바이저
import { useMoaviPbsLinks } from '@/components/moavi/ipmac/useMoaviHvTopo' // MOAVI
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

  // Page title
  useEffect(() => {
    setPageInfo(t('navigation.topology'), t('topology.title'), 'ri-mind-map')

    return () => setPageInfo('', '', '')
  }, [setPageInfo, t])

  // Hold the render until the tenant + RBAC contexts have loaded and the
  // redirect above has had a chance to fire. Avoids a one-frame flash of the
  // graph for users who landed via direct URL without infra rights.
  if (tenantLoading || rbacLoading || !allowed) {
    return null
  }

  return <Suspense fallback={null}><NetworkOverview /></Suspense>
}

function NetworkOverview() {
  const t = useTranslations('topologyGlance')
  const [filters, setFilters] = useState<TopologyFilters>({ vmThreshold: 8, vmStatus: 'all' })
  const pbs = useMoaviPbsLinks()

  return (
    <MoaviIpMacTab>
      {(connectionId, hv, open, toggle) => (
        <>
          {/* MOAVI: 구성도와 네트워크별 VM 을 한 카드에서 스위치로 전환 (2026-12-30 사용자 지시) */}
          <Diagram key={open ? 'network' : 'map'} network={open} filters={filters} connectionId={connectionId} hv={hv} pbs={pbs} onChange={setFilters}
            switcher={
              <ToggleButtonGroup size='small' exclusive value={open ? 'network' : 'map'} aria-label={t('map')}
                onChange={(_, v) => v && (v === 'network') !== open && toggle()}
                sx={{ '& .MuiToggleButton-root': { px: 1.5, py: 0.25, fontSize: 13, fontWeight: 650, whiteSpace: 'nowrap' } }}>
                <ToggleButton value='map'><i className='ri-organization-chart' style={{ marginRight: 6 }} />{t('whole')}</ToggleButton>
                <ToggleButton value='network'><i className='ri-node-tree' style={{ marginRight: 6 }} />{t('network')}</ToggleButton>
              </ToggleButtonGroup>
            } />
        </>
      )}
    </MoaviIpMacTab>
  )
}

function Diagram({ network, switcher, filters: shared, connectionId, hv: moaviHv, pbs: moaviPbs, onChange }: {
  network?: boolean
  switcher?: ReactNode
  filters: TopologyFilters
  connectionId: string
  hv: IpMacHvConn[] | null
  pbs: ReturnType<typeof useMoaviPbsLinks>
  onChange: (filters: TopologyFilters) => void
}) {
  const t = useTranslations('topologyGlance')
  const [actions, setActions] = useState<HTMLDivElement | null>(null)
  const filters = useMemo<TopologyFilters>(() => ({
    ...shared, connectionId: connectionId || undefined,
    ...(network && { viewMode: 'network', groupByVlan: false, groupByTag: false })
  }), [shared, network, connectionId])
  const [selectedNode, setSelectedNode] = useState<null | SelectedNodeInfo>(null)
  useEffect(() => { setSelectedNode(null) }, [connectionId])

  // First pass: get connections (without networkMap)
  const { connections, isLoading } = useTopologyData(filters)

  // Fetch network/VLAN data when groupByVlan is enabled or in network view
  const needsNetworkData = !!filters.groupByVlan || filters.viewMode === 'network'
  const { networkMap, loading: networkLoading } = useTopologyNetworks(connections, needsNetworkData)

  // Second pass: build graph with networkMap when available
  const { nodes: pveNodes, edges: pveEdges } = useTopologyData(
    filters,
    needsNetworkData ? networkMap : undefined
  )

  // MOAVI: 다른 하이퍼바이저(VMware · Hyper-V · Nutanix · Citrix XenServer)를 같은 그림에 더하고 전체를 다시 배치
  const moaviEn = useLocale() !== 'ko'
  const { nodes, edges } = useMemo(() => {
    const r = withHvTopology({ nodes: pveNodes, edges: pveEdges }, moaviHv, filters, moaviEn ? 'No network info' : '네트워크 확인 안 됨')
    const g = r.added ? r : { nodes: pveNodes, edges: pveEdges }
    // MOAVI 를 가운데, 연결 덩어리를 사방에 (VM 은 호스트 상자 안 목록) → 한 화면 · PNG 한 장
    return g.nodes.length ? moaviCompactTopology(g.nodes, g.edges, filters, moaviPbs, { pbs: moaviEn ? 'PBS not used by any Proxmox cluster' : 'Proxmox 클러스터가 쓰지 않는 PBS' }) : g
  }, [pveNodes, pveEdges, moaviHv, moaviPbs, filters, moaviEn])

  // MOAVI: 호스트 상자 안 VM 줄을 누르면 그 VM 의 상세 창
  useEffect(() => {
    if (network) return
    const on = (e: Event) => setSelectedNode((e as CustomEvent).detail as SelectedNodeInfo)
    window.addEventListener(MOAVI_TOPO_SELECT, on)
    return () => window.removeEventListener(MOAVI_TOPO_SELECT, on)
  }, [network])

  const handleNodeSelect = useCallback((node: SelectedNodeInfo | null) => {
    setSelectedNode(node)
  }, [])

  const drawing = (
    <Box id={network ? 'network-flow' : 'infra-flow'} sx={{ height: 'clamp(440px, 65vh, 840px)', position: 'relative', overflow: 'hidden', borderRadius: '0 0 14px 14px' }}>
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
    </Box>
  )
  return (
    <ReactFlowProvider>
      {network ? (
        <Panel id='network' icon='ri-organization-chart' title={t('map')} hint='VLAN · VNet · SDN'
          actions={<>{switcher}<Box ref={setActions} sx={{ display: 'contents' }} /></>}>
          <NetworkCards actions={actions} connections={connections} filters={filters} hv={moaviHv} networkMap={networkMap}
            busy={isLoading || networkLoading || !moaviHv}
            toolbar={<TopologyToolbar filters={filters} onChange={onChange} />}>
            {drawing}
          </NetworkCards>
        </Panel>
      ) : (
        <Panel id='infra' icon='ri-organization-chart' title={t('map')}
          actions={<>{switcher}<TopologyToolbar filters={filters} onChange={onChange} /></>}>
          {drawing}
        </Panel>
      )}
    </ReactFlowProvider>
  )
}
