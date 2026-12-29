'use client'

import { NetPanel, netSplit, netCard, netHead, netDialog, useNetText } from '@/components/moavi/enterprise/network/NetPanels'

import { useState, useEffect, useMemo, useRef, useCallback } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { sankey, sankeyLinkHorizontal } from 'd3-sankey'
import {
  Box,
  Button, Pagination, Card,
  CardContent,
  Chip,
  CircularProgress,
  Dialog,
  DialogContent,
  DialogTitle,
  Divider,
  IconButton,
  InputAdornment,
  LinearProgress,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Tooltip,
  Typography,
  useTheme,
} from '@mui/material'

import { formatBytes } from '@/utils/format'
import { groupKeyOf } from '@/lib/microseg/trafficLens'
import { serviceLabel } from '@/lib/network/serviceNames'

import {
  buildEndpointIndex,
  endpointLabel,
  endpointMatches,
  mergePairs,
  normalizeQuery,
  type IPPair,
} from './flowSearch'
import type { GroupBy, TrafficLens } from './useTrafficLens'
import { moaviText } from '@/lib/moavi/theme/readableColor'

interface SankeyNodeData {
  name: string
  label: string
  category: 'source' | 'service' | 'destination'
  vmid?: number
  matched: boolean
}

interface SankeyLinkData {
  source: number
  target: number
  value: number
  protocol: string
  port: number
  packets?: number
  srcIP?: string
  dstIP?: string
  matched: boolean
  /** MOAVI: 이상 트래픽에서 잡은 연결 */
  anomaly?: boolean
  /** MOAVI: 보내는 쪽 색 */
  tint?: string
}

type SearchMode = 'highlight' | 'filter'

// Flows drawn at once, beyond which the diagram becomes unreadable
const MAX_FLOWS = 40

// Color palette for flows
const FLOW_COLORS = [
  '#10b981', '#3b82f6', '#f59e0b', '#ef4444', '#8b5cf6',
  '#06b6d4', '#ec4899', '#14b8a6', '#f97316', '#6366f1',
  '#84cc16', '#e11d48', '#0ea5e9', '#d946ef', '#22d3ee',
]

// With a query the orchestrator filters before its top-N cut, so a quiet VM
// outside the global top flows is still found.
// MOAVI: 고른 연결(클러스터)의 흐름만 — 없으면 다른 클러스터의 VM 까지 섞여 보였음
async function fetchIPPairs(query = '', connectionId?: string): Promise<IPPair[]> {
  const q = (query ? `&q=${encodeURIComponent(query)}` : '') + (connectionId ? `&connection_id=${encodeURIComponent(connectionId)}` : '')
  const res = await fetch(`/api/v1/orchestrator/sflow?endpoint=ip-pairs&n=100${q}`)
  if (!res.ok) return []
  const data = await res.json()
  return Array.isArray(data) ? data : []
}

// Detail info for the modal
interface NodeDetail {
  type: 'node'
  name: string
  label: string
  vmid?: number
  category: 'source' | 'service' | 'destination'
  totalBytes: number
  totalPackets: number
  connections: Array<{ name: string; bytes: number; packets: number; direction: 'in' | 'out'; protocol?: string; port?: number }>
}

interface LinkDetail {
  type: 'link'
  sourceName: string
  targetName: string
  srcIP: string
  service: string
  dstIP: string
  bytes: number
  packets: number
  protocol: string
  port: number
  totalBytes: number
}

type DetailData = NodeDetail | LinkDetail

type Props = {
  /** VM labels an attributed address with its guest, IP shows the address alone, Zone draws one node per zone. */
  groupBy?: GroupBy
  /** The zones to group by; set only in Zone mode. */
  lens?: TrafficLens | null
  /** MOAVI: 이상 트래픽에서 잡은 연결 (src|dst|proto|port) — 빨갛게 칠함 */
  anomalyKeys?: ReadonlySet<string> | null
  /** MOAVI: 처음부터 이상 경로만 보기 (이상 트래픽 화면에서 넘어올 때) */
  anomalyOnlyAtStart?: boolean
  /** MOAVI: 페이지에서 고른 연결 — 그 클러스터의 흐름만 그림 */
  connectionId?: string
}

// MOAVI: 보내는 쪽마다 같은 색 (띠는 보내는 쪽 색으로 물듦), 이상 경로는 빨강
const MOAVI_NODE_COLORS = ['#378ADD', '#1D9E75', '#7F77DD', '#D4537E', '#EF9F27', '#0F6E56', '#5F5E5A', '#185FA5', '#993556', '#BA7517']
const ANOMALY_RED = '#E24B4A'
const colorOfName = (name: string) => {
  let h = 0
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) | 0
  return MOAVI_NODE_COLORS[Math.abs(h) % MOAVI_NODE_COLORS.length]
}
const SHOW_LIMITS = [10, 20, MAX_FLOWS] as const

export default function SankeyChart({ groupBy = 'vm', lens = null, anomalyKeys = null, anomalyOnlyAtStart = false, connectionId }: Props = {}) {
  const t = useTranslations()
  const ko = useLocale() !== 'en'
  const tr = useNetText()
  const [picked, pick] = useState('')
  const [page, setPage] = useState(1)
  const anomalyLabel = ko ? '이상만 보기' : 'Anomalies only'
  const topLabel = ko ? '상위' : 'Top'
  const allLabel = ko ? '전체' : 'All'
  const theme = useTheme()
  const containerRef = useRef<HTMLDivElement>(null)

  const [pairs, setPairs] = useState<IPPair[]>([])
  const [loading, setLoading] = useState(true)
  const [hoveredLink, setHoveredLink] = useState<number | null>(null)
  const [hoveredNode, setHoveredNode] = useState<number | null>(null)
  const [containerWidth, setContainerWidth] = useState(typeof window !== 'undefined' ? window.innerWidth - 300 : 900)
  const [detail, setDetail] = useState<DetailData | null>(null)
  const [search, setSearch] = useState('')
  const [query, setQuery] = useState('')
  const [mode, setMode] = useState<SearchMode>('highlight')
  const [matchedPairs, setMatchedPairs] = useState<IPPair[]>([])
  const [limit, setLimit] = useState<number>(20)
  const [anomalyOnly, setAnomalyOnly] = useState(anomalyOnlyAtStart)

  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), 300)
    return () => clearTimeout(timer)
  }, [search])

  useEffect(() => {
    let cancelled = false
    const load = async () => {
      const [top, matched] = await Promise.all([fetchIPPairs('', connectionId), query ? fetchIPPairs(query, connectionId) : Promise.resolve([])])
      if (cancelled) return
      setPairs(top)
      setMatchedPairs(matched)
      setLoading(false)
    }

    void load()
    const interval = setInterval(load, 15000)

    return () => {
      cancelled = true
      clearInterval(interval)
    }
  }, [query, connectionId])

  const endpointIndex = useMemo(() => buildEndpointIndex([...pairs, ...matchedPairs]), [pairs, matchedPairs])
  const q = normalizeQuery(query)

  // The node an address is drawn in (its zone in Zone mode) and the label of a node.
  const endpointKey = useCallback(
    (ip: string, vmid?: number) => (lens ? groupKeyOf(lens.resolve(ip, vmid)) : ip),
    [lens],
  )
  const nodeLabel = useCallback((name: string) => {
    if (lens) return lens.labelOf(name)
    return groupBy === 'ip' ? name : endpointLabel(name, endpointIndex.get(name))
  }, [lens, groupBy, endpointIndex])

  // SVG dimensions (responsive): full width, height = fill remaining viewport
  const svgWidth = Math.max(400, containerWidth)
  // Viewport height - page header(64) - tabs(48) - card header(40) - paddings(48), read again on every render
  // (a width change, an orientation change, a hover)
  const svgHeight = Math.max(350, Math.min(570, typeof window === 'undefined' ? 440 : window.innerHeight * 0.48))

  // Build Sankey data
  const sankeyData = useMemo(() => {
    if (pairs.length === 0) return null

    const matches = (ip: string) => endpointMatches(ip, endpointIndex.get(ip), q)
    const pairMatches = (p: IPPair) => matches(p.src_ip) || matches(p.dst_ip)

    // The server-side matches are re-checked locally: an orchestrator that
    // predates ?q= answers with its unfiltered top pairs.
    const serverMatches = matchedPairs.filter(pairMatches)
    let searched = pairs
    if (q) searched = mode === 'filter' ? mergePairs(pairs.filter(pairMatches), serverMatches) : mergePairs(pairs, serverMatches)
    // In Zone mode the reply direction of a pair is folded into it, as in the pairs table.
    const sourcePairs = lens ? lens.rows(searched) : searched

    const nodeMap = new Map<string, number>()
    const nodes: SankeyNodeData[] = []
    const links: SankeyLinkData[] = []

    const getOrCreateNode = (name: string, category: SankeyNodeData['category']): number => {
      const key = `${category}:${name}`
      if (nodeMap.has(key)) return nodeMap.get(key)!
      const idx = nodes.length
      nodeMap.set(key, idx)
      if (category === 'service') {
        nodes.push({ name, label: name, category, matched: false })
      } else {
        const info = lens ? undefined : endpointIndex.get(name)
        nodes.push({ name, label: nodeLabel(name), category, vmid: info?.vmid, matched: matches(name) })
      }
      return idx
    }

    // Aggregate by src → service → dst
    const aggregated = new Map<string, { bytes: number; packets: number; protocol: string; port: number; srcIP: string; dstIP: string; matched: boolean; anomaly: boolean }>()
    const isAnomaly = (p: IPPair) => !!anomalyKeys?.has(`${p.src_ip}|${p.dst_ip}|${p.protocol}|${p.dst_port}`)

    for (const pair of sourcePairs) {
      const service = serviceLabel(pair.protocol, pair.dst_port || undefined)
      const srcKey = endpointKey(pair.src_ip, pair.src_vmid)
      const dstKey = endpointKey(pair.dst_ip, pair.dst_vmid)
      const key = `${srcKey}|${service}|${dstKey}`

      const existing = aggregated.get(key)
      if (existing) {
        existing.bytes += pair.bytes
        existing.packets += pair.packets
        // In Zone mode a node gathers several addresses: it matches when one of them does.
        existing.matched = existing.matched || (!!q && pairMatches(pair))
        existing.anomaly = existing.anomaly || isAnomaly(pair)
      } else {
        aggregated.set(key, {
          bytes: pair.bytes,
          packets: pair.packets,
          protocol: pair.protocol,
          port: pair.dst_port,
          srcIP: srcKey,
          dstIP: dstKey,
          matched: !!q && pairMatches(pair),
          anomaly: isAnomaly(pair),
        })
      }
    }

    // Only keep top flows to avoid visual clutter. When highlighting, every
    // matching flow is kept first and the busiest other flows give it context.
    // MOAVI: 이상만 보기 · 보여 줄 수(상위 10 / 20 / 전체) — 이상 경로는 늘 포함
    const everyFlow = Array.from(aggregated.values()).sort((a, b) => b.bytes - a.bytes)
    const allFlows = anomalyOnly ? everyFlow.filter(f => f.anomaly) : [...everyFlow.filter(f => f.anomaly), ...everyFlow.filter(f => !f.anomaly)]
    const matchedFlows = allFlows.filter(f => f.matched)
    let sortedFlows = allFlows.slice(0, Math.min(limit, MAX_FLOWS)).sort((a, b) => b.bytes - a.bytes)
    if (q && mode === 'filter') {
      sortedFlows = matchedFlows.slice(0, MAX_FLOWS)
    } else if (q) {
      const kept = matchedFlows.slice(0, MAX_FLOWS)
      const context = allFlows.filter(f => !f.matched).slice(0, Math.max(10, MAX_FLOWS - kept.length))
      sortedFlows = [...kept, ...context].sort((a, b) => b.bytes - a.bytes)
    }

    for (const flow of sortedFlows) {
      const service = serviceLabel(flow.protocol, flow.port || undefined)
      const srcIdx = getOrCreateNode(flow.srcIP, 'source')
      const svcIdx = getOrCreateNode(service, 'service')
      const dstIdx = getOrCreateNode(flow.dstIP, 'destination')

      // src → service
      links.push({ anomaly: flow.anomaly, tint: colorOfName(flow.srcIP), source: srcIdx, target: svcIdx, value: flow.bytes, protocol: flow.protocol, port: flow.port, packets: flow.packets, srcIP: flow.srcIP, dstIP: flow.dstIP, matched: flow.matched })
      // service → dst
      links.push({ anomaly: flow.anomaly, tint: colorOfName(flow.srcIP), source: svcIdx, target: dstIdx, value: flow.bytes, protocol: flow.protocol, port: flow.port, packets: flow.packets, srcIP: flow.srcIP, dstIP: flow.dstIP, matched: flow.matched })
    }

    return { nodes, links, matchCount: matchedFlows.length }
  }, [pairs, matchedPairs, endpointIndex, q, mode, endpointKey, nodeLabel, lens, anomalyKeys, anomalyOnly, limit])

  // Compute Sankey layout
  const layout = useMemo(() => {
    if (!sankeyData || sankeyData.links.length === 0) return null

    const margin = { top: 30, right: 120, bottom: 10, left: 120 }
    const width = svgWidth - margin.left - margin.right
    const height = svgHeight - margin.top - margin.bottom

    try {
      const sankeyGenerator = sankey<SankeyNodeData, SankeyLinkData>()
        .nodeWidth(20)
        .nodePadding(12)
        .extent([[0, 0], [width, height]])
        .nodeSort((a, b) => {
          const catOrder = { source: 0, service: 1, destination: 2 }
          return (catOrder[a.category] || 0) - (catOrder[b.category] || 0)
        })

      const result = sankeyGenerator({
        nodes: sankeyData.nodes.map(d => ({ ...d })),
        links: sankeyData.links.map(d => ({ ...d })),
      })

      // Nodes on a matching flow (the match itself, its services and its peers)
      const litNodes = new Set<number>()
      for (const link of result.links as any[]) {
        if (link.matched) {
          litNodes.add(link.source.index)
          litNodes.add(link.target.index)
        }
      }

      return { ...result, margin, width, height, litNodes }
    } catch {
      return null
    }
  }, [sankeyData, svgWidth, svgHeight])

  // Total bytes for percentage calculations
  const totalBytes = useMemo(() => {
    if (!layout) return 0
    // Sum only source→service links (half the links) to avoid double counting
    return layout.links.reduce((sum: number, l: any, i: number) => i % 2 === 0 ? sum + (l.value || 0) : sum, 0)
  }, [layout])

  // Build detail data for a node click
  const handleNodeClick = (node: any, nodeIdx: number) => {
    if (!layout) return
    const connections: NodeDetail['connections'] = []
    let totalNodeBytes = 0
    let totalNodePackets = 0

    for (const link of layout.links as any[]) {
      if ((link.source as any).index === nodeIdx) {
        connections.push({
          name: (link.target as any).label,
          bytes: link.value,
          packets: link.packets || 0,
          direction: 'out',
          protocol: link.protocol,
          port: link.port,
        })
        totalNodeBytes += link.value
        totalNodePackets += link.packets || 0
      }
      if ((link.target as any).index === nodeIdx) {
        connections.push({
          name: (link.source as any).label,
          bytes: link.value,
          packets: link.packets || 0,
          direction: 'in',
          protocol: link.protocol,
          port: link.port,
        })
        totalNodeBytes += link.value
        totalNodePackets += link.packets || 0
      }
    }

    connections.sort((a, b) => b.bytes - a.bytes)

    setDetail({
      type: 'node',
      name: node.name,
      label: node.label,
      vmid: node.vmid,
      category: node.category,
      totalBytes: totalNodeBytes,
      totalPackets: totalNodePackets,
      connections,
    })
  }

  // Build detail data for a link click — reconstruct full path src → service → dst
  const handleLinkClick = (link: any, linkIdx: number) => {
    const srcNode = link.source as any
    const tgtNode = link.target as any

    // Links come in pairs: even=src→service, odd=service→dst
    // Find the sibling link to reconstruct the full path
    let srcIP = link.srcIP || ''
    let service = ''
    let dstIP = link.dstIP || ''

    if (srcNode.category === 'source' && tgtNode.category === 'service') {
      // This is src→service, the next link is service→dst
      srcIP = srcNode.name
      service = tgtNode.name
      const siblingLink = (layout?.links as any[])?.[linkIdx + 1]
      if (siblingLink) dstIP = (siblingLink.target as any)?.name || dstIP
    } else if (srcNode.category === 'service' && tgtNode.category === 'destination') {
      // This is service→dst, the previous link is src→service
      service = srcNode.name
      dstIP = tgtNode.name
      const siblingLink = (layout?.links as any[])?.[linkIdx - 1]
      if (siblingLink) srcIP = (siblingLink.source as any)?.name || srcIP
    } else {
      srcIP = srcNode.name
      dstIP = tgtNode.name
    }

    setDetail({
      type: 'link',
      sourceName: srcNode.name,
      targetName: tgtNode.name,
      srcIP,
      service: service || serviceLabel(link.protocol, link.port),
      dstIP,
      bytes: link.value,
      packets: link.packets || 0,
      protocol: link.protocol,
      port: link.port,
      totalBytes,
    })
  }

  // Enter opens the details of the busiest matching endpoint
  const openTopMatch = () => {
    if (!layout) return
    let best = -1
    let bestValue = -1
    ;(layout.nodes as any[]).forEach((node, idx) => {
      if (node.matched && (node.value || 0) > bestValue) {
        best = idx
        bestValue = node.value || 0
      }
    })
    if (best >= 0) handleNodeClick(layout.nodes[best], best)
  }

  // Check if a node's links are hovered
  const isNodeHighlighted = (nodeIdx: number): boolean => {
    if (hoveredNode === nodeIdx) return true
    if (hoveredLink === null) return false
    const link = (layout?.links as any[])?.[hoveredLink]
    if (!link) return false
    return (link.source as any).index === nodeIdx || (link.target as any).index === nodeIdx
  }

  const hasLayout = !!layout
  // Track container width (the container only mounts once data is loaded)
  useEffect(() => {
    if (!containerRef.current) return
    const observer = new ResizeObserver(entries => {
      for (const entry of entries) {
        setContainerWidth(Math.max(400, Math.floor(entry.contentRect.width)))
      }
    })
    observer.observe(containerRef.current)
    return () => observer.disconnect()
  }, [hasLayout])

  if (loading) {
    return (
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: 400 }}>
        <CircularProgress size={32} />
      </Box>
    )
  }

  if (pairs.length === 0 && !anomalyOnly && !q) {
    return (
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: 400 }}>
        <Box role="status" sx={{ textAlign: 'center', color: 'text.secondary' }}>
          <i className="ri-flow-chart" style={{ fontSize: 48 }} />
          <Typography variant="body2" sx={{ mt: 1 }}>{t('networkFlows.waitingForData')}</Typography>
        </Box>
      </Box>
    )
  }

  const layoutNodes = (layout?.nodes ?? []) as any[]
  const layoutLinks = (layout?.links ?? []) as any[]
  // 한 경로의 두 띠를 한 행으로 묶고 갱신 후에도 주소와 서비스로 선택을 유지한다.
  const paths = layoutLinks.flatMap((link, i) => {
    const next = layoutLinks[i + 1]
    if (i % 2 || !next) return []
    const id = JSON.stringify([link.source.name, link.target.name, next.target.name])
    return [{ id, i, link, from: link.source, to: next.target, service: link.target.name as string }]
  }).sort((a, b) => Number(b.link.matched) - Number(a.link.matched) || b.link.value - a.link.value)
  const selected = paths.find(path => path.id === picked) ?? paths[0]
  const pages = Math.ceil(paths.length / 7)
  const shownPage = Math.min(page, pages)
  const selectPath = (index: number) => {
    const at = paths.findIndex(path => path.i === index - index % 2)
    if (at < 0) return
    pick(paths[at].id)
    setPage(Math.floor(at / 7) + 1)
  }
  const margin = layout?.margin ?? { top: 30, right: 120, bottom: 10, left: 120 }
  const linkPathGenerator = sankeyLinkHorizontal()

  // Highlight mode dims everything that is not on a matching flow; hovering keeps precedence
  const hovering = hoveredLink !== null || hoveredNode !== null
  const emphasizing = !!q && mode === 'highlight' && (sankeyData?.matchCount ?? 0) > 0
  const matchCount = sankeyData?.matchCount ?? 0

  // Category labels — aligned with the Sankey columns (inside the margin area)
  const layoutWidth = svgWidth - margin.left - margin.right
  const categories = [
    { label: t('networkFlows.source'), x: margin.left },
    { label: t('networkFlows.application'), x: margin.left + layoutWidth / 2 - 30 },
    { label: t('networkFlows.destination'), x: margin.left + layoutWidth - 60 },
  ]

  const categoryColors: Record<string, string> = {
    source: theme.palette.warning.main,
    service: theme.palette.primary.main,
    destination: theme.palette.success.main,
  }

  const categoryLabels: Record<string, string> = {
    source: t('networkFlows.source'),
    service: t('networkFlows.application'),
    destination: t('networkFlows.destination'),
  }

  return (
    <>
      <Box sx={netSplit}>
      <Card variant="outlined" sx={{ ...netCard, overflow: 'hidden', width: '100%' }}>
        <CardContent sx={{ p: 2, '&:last-child': { pb: 2 } }}>
          <Box sx={{ ...netHead, mx: -2, mt: -2, mb: 1.5 }}>
            <Typography variant="subtitle2" fontWeight={700}>
              <i className="ri-flow-chart" style={{ fontSize: 16, marginRight: 6 }} />
              {t('networkFlows.flowDiagram')}
            </Typography>
            <Box sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 1 }}>
              {/* MOAVI: 이상만 보기 · 보여 줄 수 */}
              {(anomalyOnly || !!anomalyKeys?.size) && (
                <Chip
                  size="small"
                  clickable
                  data-testid="sankey-anomaly-only"
                  aria-pressed={anomalyOnly}
                  onClick={() => setAnomalyOnly(v => !v)}
                  icon={<i className="ri-radar-line" style={{ fontSize: 14, color: moaviText(anomalyOnly ? '#fff' : ANOMALY_RED) }} />}
                  label={`${anomalyOnly ? '✓ ' : ''}${anomalyLabel}`}
                  sx={{ fontWeight: 600, color: moaviText(anomalyOnly ? '#fff' : ANOMALY_RED), bgcolor: anomalyOnly ? ANOMALY_RED : `${ANOMALY_RED}1A` }}
                />
              )}
              <ToggleButtonGroup size="small" exclusive value={limit} onChange={(_, v: number | null) => { if (v) setLimit(v) }} sx={{ '& .MuiToggleButton-root': { textTransform: 'none', fontSize: 12, py: 0.5, px: 1.1 } }}>
                {SHOW_LIMITS.map(n => <ToggleButton key={n} value={n}>{n === MAX_FLOWS ? allLabel : `${topLabel} ${n}`}</ToggleButton>)}
              </ToggleButtonGroup>
              {q && (
                <Chip
                  size="small"
                  variant="outlined"
                  color={matchCount > 0 ? 'primary' : 'default'}
                  label={t('networkFlows.searchMatches', { count: matchCount })}
                />
              )}
              <Tooltip title={t('networkFlows.searchEnterHint')} placement="top">
                <TextField
                  size="small"
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                  onKeyDown={e => { if (e.key === 'Enter') openTopMatch() }}
                  placeholder={t('networkFlows.searchPlaceholder')}
                  inputProps={{ 'aria-label': t('networkFlows.searchPlaceholder') }}
                  sx={{ width: { xs: '100%', sm: 280 } }}
                  InputProps={{
                    startAdornment: <InputAdornment position="start"><i className="ri-search-line" style={{ fontSize: 14, opacity: 0.5 }} /></InputAdornment>,
                    endAdornment: search ? (
                      <InputAdornment position="end">
                        <IconButton size="small" aria-label={ko ? '검색어 지우기' : 'Clear search'} onClick={() => setSearch('')}>
                          <i className="ri-close-line" style={{ fontSize: 14 }} />
                        </IconButton>
                      </InputAdornment>
                    ) : null,
                  }}
                />
              </Tooltip>
              <ToggleButtonGroup
                size="small"
                exclusive
                value={mode}
                onChange={(_, v: SearchMode | null) => { if (v) setMode(v) }}
                sx={{ '& .MuiToggleButton-root': { textTransform: 'none', fontSize: 12, py: 0.5, px: 1.25 } }}
              >
                <ToggleButton value="highlight">
                  <i className="ri-focus-3-line" style={{ fontSize: 14, marginRight: 4 }} />
                  {t('networkFlows.searchHighlight')}
                </ToggleButton>
                <ToggleButton value="filter">
                  <i className="ri-filter-3-line" style={{ fontSize: 14, marginRight: 4 }} />
                  {t('networkFlows.searchFilter')}
                </ToggleButton>
              </ToggleButtonGroup>
            </Box>
          </Box>

          {!layout && (
            <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: 300 }}>
              <Box role="status" sx={{ textAlign: 'center', color: 'text.secondary', overflowWrap: 'anywhere' }}>
                <i className="ri-search-line" style={{ fontSize: 40 }} />
                <Typography variant="body2" sx={{ mt: 1 }}>
                  {!pairs.length ? t('networkFlows.waitingForData')
                    : sankeyData?.links.length ? (ko ? '흐름 지도를 그리지 못했습니다.' : 'Could not draw the flow map.')
                      : q ? t('networkFlows.searchNoMatch', { query })
                        : anomalyOnly ? (ko ? '현재 표시할 이상 경로가 없습니다. 이상만 보기를 해제하면 전체 흐름을 볼 수 있습니다.' : 'No anomalous paths to display. Turn off Anomalies only to see all flows.')
                          : t('networkFlows.noSearchMatch')}
                </Typography>
              </Box>
            </Box>
          )}

          {/* MOAVI: 요약 — 가장 큰 길 · 서비스 비율 · 이상 경로 */}
          {layout && (() => {
            const firsts = (layout.links as any[]).filter((_, i) => i % 2 === 0)
            const top = [...firsts].sort((a, b) => b.value - a.value)[0]
            const bySvc = new Map<string, number>()
            for (const l of firsts) bySvc.set((l.target as any).name, (bySvc.get((l.target as any).name) || 0) + (l.value || 0))
            const svcs = [...bySvc.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4)
            const total = firsts.reduce((n, l) => n + (l.value || 0), 0) || 1
            const odd = firsts.filter(l => l.anomaly).length
            const SVC_COLORS = ['#1668E3', '#85B7EB', '#7F77DD', '#B4B2A9']
            return (
              <Box data-testid="sankey-summary" sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1.3fr 1fr auto' }, gap: 2, alignItems: 'center', mb: 1.5, px: 1.5, py: 1, borderRadius: '3px', bgcolor: 'action.hover' }}>
                <Box sx={{ minWidth: 0 }}>
                  <Typography sx={{ fontSize: 11, color: 'text.secondary' }}>{ko ? '통신량이 가장 많은 경로' : 'Busiest path'}</Typography>
                  {top && (
                    <Typography sx={{ fontSize: 13, fontWeight: 700, overflowWrap: 'anywhere' }}>
                      {(top.source as any).label} → {(top.target as any).name} → {(layout.links as any[])[(layout.links as any[]).indexOf(top) + 1] ? ((layout.links as any[])[(layout.links as any[]).indexOf(top) + 1].target as any).label : ''}
                      <Box component="span" sx={{ fontWeight: 400, color: 'text.secondary', ml: 1 }}>{formatBytes(top.value)} · {Math.round((top.value / total) * 100)}%</Box>
                    </Typography>
                  )}
                </Box>
                <Box sx={{ minWidth: 0 }}>
                  <Typography sx={{ fontSize: 11, color: 'text.secondary' }}>{ko ? '서비스 비율' : 'By service'}</Typography>
                  <Box sx={{ display: 'flex', height: 8, borderRadius: '3px', overflow: 'hidden', my: 0.5 }}>
                    {svcs.map(([name, v], i) => <Box key={name} sx={{ width: `${(v / total) * 100}%`, bgcolor: SVC_COLORS[i] }} />)}
                  </Box>
                  <Typography sx={{ fontSize: 11, color: 'text.secondary', overflowWrap: 'anywhere' }}>{svcs.map(([name, v]) => `${name} ${Math.round((v / total) * 100)}%`).join(' · ')}</Typography>
                </Box>
                <Box sx={{ px: 1.25, py: 0.5, borderRadius: '3px', bgcolor: odd ? `${ANOMALY_RED}1F` : 'transparent', color: moaviText(odd ? ANOMALY_RED : 'text.secondary'), fontSize: 12, fontWeight: 700, whiteSpace: 'nowrap' }}>
                  {ko ? `이상 경로 ${odd}` : `${odd} anomalous`}
                </Box>
              </Box>
            )
          })()}

          {layout && (
          <Box ref={containerRef} sx={{ width: '100%', minWidth: 0, overflowX: 'auto', minHeight: 100 }}>
            <svg
              width={svgWidth}
              height={svgHeight}
              style={{ display: 'block' }}
            >
              {/* Column headers */}
              {categories.map((cat, i) => (
                <text
                  key={i}
                  x={cat.x}
                  y={16}
                  fill={theme.palette.text.secondary}
                  fontSize={12}
                  fontWeight={600}
                  fontFamily="Inter, sans-serif"
                >
                  {cat.label}
                </text>
              ))}

              {/* Flow animation */}
              <defs>
                <style>{`@keyframes flowDash { to { stroke-dashoffset: -40; } } .moavi-flow-band:focus { outline: none; } .moavi-flow-band:focus-visible { stroke-opacity: 0.9; }`}</style>
              </defs>

              <g transform={`translate(${margin.left},${margin.top})`}>
                {/* Links */}
                {layoutLinks.map((link: any, idx: number) => {
                  const path = linkPathGenerator(link)
                  if (!path) return null

                  // MOAVI: 띠 = 보내는 쪽 색, 이상 경로 = 빨강
                  const color = link.anomaly ? ANOMALY_RED : link.tint || FLOW_COLORS[idx % FLOW_COLORS.length]
                  const isHovered = hoveredLink === idx || hoveredLink === idx + 1 || hoveredLink === idx - 1
                  const baseOpacity = hovering ? (isHovered ? 0.6 : 0.08) : emphasizing ? (link.matched ? 0.55 : 0.05) : link.anomaly ? 0.6 : 0.32
                  const dashOpacity = hovering ? (isHovered ? 0.9 : 0.15) : emphasizing ? (link.matched ? 0.9 : 0.08) : 0.6
                  const linkWidth = Math.max(2, link.width || 1)

                  // Animation speed based on flow volume — bigger flow = faster
                  const maxValue = Math.max(...layoutLinks.map((l: any) => l.value || 1))
                  const ratio = (link.value || 1) / maxValue
                  const animDuration = Math.max(0.5, 3 - ratio * 2.5)

                  return (
                    <g key={idx}>
                      {/* Base flow band */}
                      <path
                        d={path}
                        fill="none"
                        stroke={color}
                        strokeWidth={linkWidth}
                        strokeOpacity={!hovering && selected?.id === picked && selected.i === idx - idx % 2 ? 0.85 : baseOpacity}
                        onMouseEnter={() => setHoveredLink(idx)}
                        onMouseLeave={() => setHoveredLink(null)}
                        role="button"
                        tabIndex={0}
                        aria-label={link.source.label + ' → ' + link.target.label}
                        aria-pressed={selected?.i === idx - idx % 2}
                        onKeyDown={event => {
                          if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); selectPath(idx) }
                        }}
                        onClick={() => selectPath(idx)}
                        // MOAVI: 누르면 브라우저 초점 상자(다크에서 하얀 사각형)가 띠 전체를 감싸던 것 — 키보드 초점은 띠를 진하게
                        className="moavi-flow-band"
                        style={{ cursor: 'pointer', transition: 'stroke-opacity 0.2s' }}
                      />
                      {/* Animated flow particles (dashes) */}
                      <path
                        d={path}
                        fill="none"
                        stroke={color}
                        strokeWidth={Math.min(linkWidth * 0.5, 6)}
                        strokeOpacity={dashOpacity}
                        strokeDasharray="8 32"
                        style={{
                          animation: `flowDash ${animDuration}s linear infinite`,
                          transition: 'stroke-opacity 0.2s',
                          pointerEvents: 'none',
                        }}
                      />
                      <title>
                        {`${(link.source as any).label} → ${(link.target as any).label}\n${formatBytes(link.value)} · ${(link.packets || 0).toLocaleString()} pkts`}
                      </title>
                    </g>
                  )
                })}

                {/* Nodes */}
                {layoutNodes.map((node: any, idx: number) => {
                  const nodeHeight = Math.max(4, (node.y1 || 0) - (node.y0 || 0))
                  const nodeAnomaly = (node.sourceLinks ?? []).concat(node.targetLinks ?? []).some((l: any) => l.anomaly)
                  const color = nodeAnomaly && node.category !== 'service' ? ANOMALY_RED : lens && node.category !== 'service' ? lens.colorOf(node.name) : node.category === 'source' ? colorOfName(node.name) : (categoryColors[node.category] || theme.palette.primary.main)
                  const highlighted = isNodeHighlighted(idx)
                  const opacity = hovering ? (highlighted ? 1 : 0.3) : emphasizing ? (layout.litNodes.has(idx) ? 1 : 0.2) : 0.9
                  const isMatch = emphasizing && node.matched

                  return (
                    <g
                      key={idx}
                      onClick={() => handleNodeClick(node, idx)}
                      onMouseEnter={() => setHoveredNode(idx)}
                      onMouseLeave={() => setHoveredNode(null)}
                      style={{ cursor: 'pointer' }}
                    >
                      <rect
                        x={node.x0}
                        y={node.y0}
                        width={(node.x1 || 0) - (node.x0 || 0)}
                        height={nodeHeight}
                        fill={color}
                        rx={6}
                        opacity={opacity}
                        stroke={isMatch ? theme.palette.text.primary : 'none'}
                        strokeWidth={isMatch ? 2 : 0}
                        style={{ transition: 'opacity 0.2s' }}
                      />
                      <text
                        x={node.category === 'destination' ? (node.x0 || 0) - 6 : (node.x1 || 0) + 6}
                        y={(node.y0 || 0) + nodeHeight / 2}
                        dy="0.35em"
                        textAnchor={node.category === 'destination' ? 'end' : 'start'}
                        fill={theme.palette.text.primary}
                        fontSize={11}
                        fontFamily="JetBrains Mono, monospace"
                        fontWeight={isMatch ? 700 : 400}
                        opacity={hovering ? (highlighted ? 1 : 0.3) : emphasizing ? (layout.litNodes.has(idx) ? 1 : 0.3) : 1}
                        style={{ transition: 'opacity 0.2s' }}
                      >
                        {node.label}
                        {/* MOAVI: 이름 옆에 양 */}
                        <tspan fill={theme.palette.text.secondary} fontFamily="Inter, sans-serif" fontSize={10}>{`  ${formatBytes(node.value || 0)}`}</tspan>
                      </text>
                    </g>
                  )
                })}
              </g>
            </svg>
          </Box>
          )}
        </CardContent>
      </Card>

      {selected && <NetPanel title={tr('선택한 통신', 'Selected connection')} icon='route-line'>
        <Box sx={{ p: 2, display: 'grid', gap: 1.5, fontSize: 13 }} aria-live='polite'>
          <strong>{selected.from.label} → {selected.to.label}</strong>
          {!lens && <Box sx={{ color: 'text.secondary' }}>{selected.from.name} → {selected.to.name}</Box>}
          {selected.link.anomaly && <Box sx={{ color: 'error.main' }}>{tr('이상 통신', 'Anomaly')}</Box>}
          <Box>{tr('서비스', 'Service')} · {selected.service}</Box>
          <Box>{tr('통신량', 'Traffic')} · {formatBytes(selected.link.value)}</Box>
          {Number.isFinite(selected.link.packets) && <Box>{tr('패킷', 'Packets')} · {selected.link.packets.toLocaleString()}</Box>}
          {totalBytes > 0 && <Box>{tr('표시 경로 중 비중', 'Share of visible paths')} · {(100 * selected.link.value / totalBytes).toFixed(1)}%</Box>}
          <Button size='small' variant='contained' onClick={() => handleLinkClick(selected.link, selected.i)}>{tr('연결 상세', 'Connection details')}</Button>
          <Button size='small' variant='outlined' onClick={() => handleNodeClick(selected.from, selected.from.index)}>{tr('출발지 상세', 'Source details')}</Button>
        </Box>
      </NetPanel>}
      </Box>
      {selected && <Box sx={{ ...netSplit, mt: 1.5, gridTemplateColumns: { xs: 'minmax(0,1fr)', lg: 'minmax(0,1.3fr) minmax(0,1fr)' } }}>
        <NetPanel title={tr('통신 쌍', 'Connections') + ' · ' + paths.length} icon='list-check'>
          <Table size='small'>
            <TableHead><TableRow><TableCell>{tr('출발', 'Source')}</TableCell><TableCell>{tr('도착', 'Destination')}</TableCell><TableCell>{tr('통신량', 'Traffic')}</TableCell><TableCell>{tr('서비스', 'Service')}</TableCell></TableRow></TableHead>
            <TableBody>{paths.slice((shownPage - 1) * 7, shownPage * 7).map(path => (
              <TableRow key={path.id} hover selected={selected.id === path.id} sx={{ cursor: 'pointer' }} onClick={() => selectPath(path.i)}>
                <TableCell><Button size='small' aria-pressed={selected.id === path.id} sx={{ textTransform: 'none' }} onClick={() => selectPath(path.i)}>{path.from.label}</Button></TableCell>
                <TableCell>{path.to.label}</TableCell>
                <TableCell>{formatBytes(path.link.value)}</TableCell>
                <TableCell>{path.service} {path.link.anomaly && tr('이상', 'Anomaly')}</TableCell>
              </TableRow>
            ))}</TableBody>
          </Table>
          {pages > 1 && <Pagination size='small' count={pages} page={shownPage} onChange={(_, v) => setPage(v)} sx={{ p: 1 }} />}
        </NetPanel>
        <NetPanel title={tr('출발지의 연결별 통신량', 'Connections from source')} icon='bar-chart-line'>
          <Box sx={{ p: 1.5, display: 'grid', gap: 1, maxHeight: 340, overflow: 'auto' }}>
            <strong>{selected.from.label}</strong>
            {paths.filter(path => path.from.name === selected.from.name).map(path => (
              <Button size='small' key={path.id} onClick={() => handleLinkClick(path.link, path.i)} sx={{ justifyContent: 'space-between', textTransform: 'none', gap: 1 }}>
                {path.to.label} · {path.service}<strong>{formatBytes(path.link.value)}</strong>
              </Button>
            ))}
          </Box>
        </NetPanel>
      </Box>}
      {/* Detail Modal */}
      <Dialog
        open={detail !== null}
        onClose={() => setDetail(null)}
        maxWidth="sm"
        fullWidth
        sx={netDialog}
      >
        {detail?.type === 'node' && (
          <>
            <DialogTitle sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', pb: 1 }}>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, minWidth: 0, flexWrap: 'wrap', overflowWrap: 'anywhere' }}>
                <Box sx={{ width: 10, height: 10, borderRadius: '50%', bgcolor: categoryColors[detail.category] }} />
                <Typography variant="h6" fontFamily="JetBrains Mono, monospace" fontSize={16}>
                  {detail.label}
                </Typography>
                {detail.vmid ? (
                  <Chip label={`ID ${detail.vmid}`} size="small" variant="outlined" sx={{ height: 20, fontSize: '0.7rem' }} />
                ) : null}
                <Chip
                  label={categoryLabels[detail.category]}
                  size="small"
                  sx={{
                    bgcolor: `${categoryColors[detail.category]}20`,
                    color: categoryColors[detail.category],
                    fontWeight: 600,
                    fontSize: 11,
                  }}
                />
              </Box>
              <IconButton size="small" aria-label={t('common.close')} onClick={() => setDetail(null)}>
                <i className="ri-close-line" />
              </IconButton>
            </DialogTitle>
            <DialogContent>
              {/* KPI summary */}
              <Box sx={{ display: 'flex', gap: 2, mb: 2 }}>
                <Box sx={{ flex: 1, p: 1.5, borderRadius: '3px', bgcolor: theme.palette.action.hover }}>
                  <Typography variant="caption" color="text.secondary">{t('networkFlows.totalTraffic')}</Typography>
                  <Typography variant="h6" fontWeight={700} fontSize={16}>{formatBytes(detail.totalBytes)}</Typography>
                </Box>
                <Box sx={{ flex: 1, p: 1.5, borderRadius: '3px', bgcolor: theme.palette.action.hover }}>
                  <Typography variant="caption" color="text.secondary">{t('networkFlows.packets')}</Typography>
                  <Typography variant="h6" fontWeight={700} fontSize={16}>{detail.totalPackets.toLocaleString()}</Typography>
                </Box>
                <Box sx={{ flex: 1, p: 1.5, borderRadius: '3px', bgcolor: theme.palette.action.hover }}>
                  <Typography variant="caption" color="text.secondary">{t('networkFlows.connections')}</Typography>
                  <Typography variant="h6" fontWeight={700} fontSize={16}>{detail.connections.length}</Typography>
                </Box>
              </Box>

              <Divider sx={{ mb: 2 }} />

              {/* Connection breakdown */}
              <Typography variant="subtitle2" fontWeight={600} sx={{ mb: 1 }}>
                {t('networkFlows.trafficBreakdown')}
              </Typography>
              <TableContainer>
                <Table size="small">
                  <TableHead>
                    <TableRow>
                      <TableCell sx={{ fontWeight: 600, fontSize: 12 }}>{t('networkFlows.direction')}</TableCell>
                      <TableCell sx={{ fontWeight: 600, fontSize: 12 }}>{t('networkFlows.peer')}</TableCell>
                      <TableCell align="right" sx={{ fontWeight: 600, fontSize: 12 }}>{t('networkFlows.volume')}</TableCell>
                      <TableCell align="right" sx={{ fontWeight: 600, fontSize: 12 }}>%</TableCell>
                      <TableCell sx={{ fontWeight: 600, fontSize: 12, width: 120 }}></TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {detail.connections.map((conn, i) => {
                      const pct = detail.totalBytes > 0 ? (conn.bytes / detail.totalBytes) * 100 : 0
                      return (
                        <TableRow key={i} hover>
                          <TableCell>
                            <Chip
                              label={conn.direction === 'out' ? '→ OUT' : '← IN'}
                              size="small"
                              sx={{
                                fontSize: 10,
                                fontWeight: 700,
                                fontFamily: 'JetBrains Mono, monospace',
                                bgcolor: conn.direction === 'out' ? `${theme.palette.info.main}18` : `${theme.palette.success.main}18`,
                                color: conn.direction === 'out' ? theme.palette.info.main : theme.palette.success.main,
                              }}
                            />
                          </TableCell>
                          <TableCell>
                            <Typography variant="body2" fontFamily="JetBrains Mono, monospace" fontSize={12}>
                              {conn.name}
                            </Typography>
                          </TableCell>
                          <TableCell align="right">
                            <Typography variant="body2" fontWeight={600} fontSize={12}>
                              {formatBytes(conn.bytes)}
                            </Typography>
                          </TableCell>
                          <TableCell align="right">
                            <Typography variant="body2" fontSize={12} color="text.secondary">
                              {pct.toFixed(1)}%
                            </Typography>
                          </TableCell>
                          <TableCell>
                            <LinearProgress
                              variant="determinate"
                              value={pct}
                              sx={{
                                height: 6,
                                borderRadius: '3px',
                                bgcolor: theme.palette.action.hover,
                                '& .MuiLinearProgress-bar': {
                                  borderRadius: '3px',
                                  bgcolor: conn.direction === 'out' ? theme.palette.info.main : theme.palette.success.main,
                                },
                              }}
                            />
                          </TableCell>
                        </TableRow>
                      )
                    })}
                  </TableBody>
                </Table>
              </TableContainer>
            </DialogContent>
          </>
        )}

        {detail?.type === 'link' && (
          <>
            <DialogTitle sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', pb: 1 }}>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                <i className="ri-route-line" style={{ fontSize: 20 }} />
                <Typography variant="h6" fontSize={16}>{t('networkFlows.flowDetails')}</Typography>
              </Box>
              <IconButton size="small" aria-label={t('common.close')} onClick={() => setDetail(null)}>
                <i className="ri-close-line" />
              </IconButton>
            </DialogTitle>
            <DialogContent>
              {/* Full flow path: Source IP → Service → Destination IP */}
              <Box sx={{
                display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 1.5, p: 2, mb: 2, flexWrap: 'wrap', overflowWrap: 'anywhere',
                borderRadius: '3px', bgcolor: theme.palette.action.hover,
              }}>
                <Box sx={{ textAlign: 'center' }}>
                  <Typography variant="caption" color="text.secondary" display="block">{t('networkFlows.source')}</Typography>
                  <Typography fontFamily="JetBrains Mono, monospace" fontWeight={700} fontSize={13} color="warning.main">
                    {nodeLabel(detail.srcIP)}
                  </Typography>
                </Box>
                <i className="ri-arrow-right-line" style={{ fontSize: 18, color: theme.palette.text.secondary }} />
                <Box sx={{ textAlign: 'center' }}>
                  <Typography variant="caption" color="text.secondary" display="block">{t('networkFlows.application')}</Typography>
                  <Chip
                    label={detail.service}
                    size="small"
                    color="primary"
                    sx={{ fontWeight: 700, fontSize: 12, fontFamily: 'JetBrains Mono, monospace' }}
                  />
                </Box>
                <i className="ri-arrow-right-line" style={{ fontSize: 18, color: theme.palette.text.secondary }} />
                <Box sx={{ textAlign: 'center' }}>
                  <Typography variant="caption" color="text.secondary" display="block">{t('networkFlows.destination')}</Typography>
                  <Typography fontFamily="JetBrains Mono, monospace" fontWeight={700} fontSize={13} color="success.main">
                    {nodeLabel(detail.dstIP)}
                  </Typography>
                </Box>
              </Box>

              {/* Flow metrics */}
              <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 2, mb: 2 }}>
                <Box sx={{ p: 1.5, borderRadius: '3px', bgcolor: theme.palette.action.hover }}>
                  <Typography variant="caption" color="text.secondary">{t('networkFlows.volume')}</Typography>
                  <Typography variant="h6" fontWeight={700} fontSize={16}>{formatBytes(detail.bytes)}</Typography>
                </Box>
                <Box sx={{ p: 1.5, borderRadius: '3px', bgcolor: theme.palette.action.hover }}>
                  <Typography variant="caption" color="text.secondary">{t('networkFlows.packets')}</Typography>
                  <Typography variant="h6" fontWeight={700} fontSize={16}>{detail.packets.toLocaleString()}</Typography>
                </Box>
                <Box sx={{ p: 1.5, borderRadius: '3px', bgcolor: theme.palette.action.hover }}>
                  <Typography variant="caption" color="text.secondary">{t('networkFlows.protocol')}</Typography>
                  <Typography variant="h6" fontWeight={700} fontSize={16}>
                    {detail.protocol.toUpperCase()}
                  </Typography>
                </Box>
                <Box sx={{ p: 1.5, borderRadius: '3px', bgcolor: theme.palette.action.hover }}>
                  <Typography variant="caption" color="text.secondary">{t('networkFlows.port')}</Typography>
                  <Typography variant="h6" fontWeight={700} fontSize={16}>
                    {detail.port}
                  </Typography>
                </Box>
              </Box>

              {/* Share of total */}
              {detail.totalBytes > 0 && (
                <Box sx={{ p: 1.5, borderRadius: '3px', bgcolor: theme.palette.action.hover, mb: 2 }}>
                  <Box sx={{ display: 'flex', justifyContent: 'space-between', mb: 0.5 }}>
                    <Typography variant="caption" color="text.secondary">{t('networkFlows.shareOfTotal')}</Typography>
                    <Typography variant="caption" fontWeight={700}>
                      {((detail.bytes / detail.totalBytes) * 100).toFixed(1)}%
                    </Typography>
                  </Box>
                  <LinearProgress
                    variant="determinate"
                    value={(detail.bytes / detail.totalBytes) * 100}
                    sx={{
                      height: 8,
                      borderRadius: '3px',
                      bgcolor: theme.palette.action.hover,
                      '& .MuiLinearProgress-bar': { borderRadius: '3px' },
                    }}
                  />
                </Box>
              )}

            </DialogContent>
          </>
        )}
      </Dialog>
    </>
  )
}
