'use client'

import { useCallback, useEffect, useMemo } from 'react'

import {
  ReactFlow,
  Background,
  useReactFlow,
  type Node,
  type Edge,
  type NodeMouseHandler,
} from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { Box, CircularProgress, Typography } from '@mui/material'
import { useTranslations } from 'next-intl'

import { ClusterNode } from './nodes/ClusterNode'
import { HostNode } from './nodes/HostNode'
import { VmNode } from './nodes/VmNode'
import { VmSummaryNode } from './nodes/VmSummaryNode'
import { VlanGroupNode } from './nodes/VlanGroupNode'
import { VlanContainerNode } from './nodes/VlanContainerNode'
import { TagGroupNode } from './nodes/TagGroupNode'
import { ProxCenterNode } from './nodes/ProxCenterNode'
import { PbsServerNode } from './nodes/PbsServerNode'
import type { SelectedNodeInfo } from '../types'
import { MOAVI_EDGE_TYPES, MOAVI_HV_NODE_TYPES } from '@/components/moavi/ipmac/MoaviHvTopoNodes' // MOAVI: 다른 하이퍼바이저 상자
import MoaviTopoLegend from '@/components/moavi/ipmac/MoaviTopoLegend' // MOAVI: 선 색 범례
import { useMoaviRefitOnResize } from '@/components/moavi/ipmac/useMoaviRefitOnResize' // MOAVI: 영역 크기가 바뀌면 다시 맞춤

const nodeTypes = {
  ...MOAVI_HV_NODE_TYPES, // MOAVI
  cluster: ClusterNode,
  host: HostNode,
  vm: VmNode,
  vmSummary: VmSummaryNode,
  vlanGroup: VlanGroupNode,
  vlanContainer: VlanContainerNode,
  tagGroup: TagGroupNode,
  proxcenter: ProxCenterNode,
  pbsServer: PbsServerNode,
}

interface TopologyCanvasProps {
  nodes: Node[]
  edges: Edge[]
  isLoading: boolean
  onNodeSelect: (node: SelectedNodeInfo | null) => void
}

export default function TopologyCanvas({ nodes, edges, isLoading, onNodeSelect }: TopologyCanvasProps) {
  const t = useTranslations('topology')
  const { fitView } = useReactFlow()
  const moaviMoveStart = useMoaviRefitOnResize() // MOAVI

  // Fit view when nodes change — zoom to a comfortable level for large infras
  useEffect(() => {
    if (nodes.length > 0) {
      const timer = setTimeout(() => {
        void fitView({ padding: 0.15, duration: 300, maxZoom: 1 })
      }, 100)

      return () => clearTimeout(timer)
    }
  }, [nodes, fitView])

  const onNodeClick: NodeMouseHandler = useCallback(
    (_event, node) => {
      const nodeType = node.type as string

      if (nodeType.startsWith('moavi')) { // MOAVI: MOAVI 상자 (호스트 상자는 원래 상자 정보로 상세 창)
        const sel = (node.data as any)?.moaviSel
        if (sel) onNodeSelect(sel)
        else if (nodeType.startsWith('moaviHv')) onNodeSelect({ type: nodeType, data: node.data } as any)

        return
      }

      if (nodeType === 'cluster' || nodeType === 'host' || nodeType === 'vm' || nodeType === 'vmSummary' || nodeType === 'vlanGroup' || nodeType === 'vlanContainer' || nodeType === 'tagGroup' || nodeType === 'proxcenter' || nodeType === 'pbsServer') {
        onNodeSelect({ type: nodeType, data: node.data as any })
      }
    },
    [onNodeSelect]
  )

  const onPaneClick = useCallback(() => {
    onNodeSelect(null)
  }, [onNodeSelect])

  const defaultEdgeOptions = useMemo(
    () => ({
      type: 'smoothstep',
    }),
    []
  )

  if (isLoading) {
    return (
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%' }}>
        <CircularProgress size={32} />
      </Box>
    )
  }

  if (nodes.length === 0) {
    return (
      <Box
        sx={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          height: '100%',
          gap: 1,
        }}
      >
        <i className='ri-mind-map' style={{ fontSize: 48, opacity: 0.3 }} />
        <Typography variant='h6' color='text.secondary'>
          {t('noData')}
        </Typography>
        <Typography variant='body2' color='text.secondary'>
          {t('noDataDesc')}
        </Typography>
      </Box>
    )
  }

  return (
    <ReactFlow
      nodes={nodes}
      edges={edges}
      nodeTypes={nodeTypes}
      edgeTypes={MOAVI_EDGE_TYPES}
      onNodeClick={onNodeClick}
      onPaneClick={onPaneClick}
      onMoveStart={moaviMoveStart} // MOAVI
      defaultEdgeOptions={defaultEdgeOptions}
      fitView
      fitViewOptions={{ padding: 0.15, maxZoom: 1 }}
      minZoom={0.05}
      maxZoom={2}
      zoomOnScroll={false} // MOAVI: 휠은 페이지 스크롤, 확대는 Ctrl/⌘ + 휠
      preventScrolling={false}
      proOptions={{ hideAttribution: true }}
    >
      <Background gap={20} size={0} />
      <MoaviTopoLegend nodes={nodes} edges={edges} />
    </ReactFlow>
  )
}
