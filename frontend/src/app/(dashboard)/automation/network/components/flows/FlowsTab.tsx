'use client'

import { NetMetrics, NetPanel, NetSearch, NetSelect, netDialog, netHead, netSplit, useNetText } from '@/components/moavi/enterprise/network/NetPanels'

import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { useTranslations } from 'next-intl'
import { AreaChart, Area, BarChart, Bar, XAxis, YAxis, Tooltip as RechartsTooltip, CartesianGrid, Cell } from 'recharts'
import ChartContainer from '@/components/ChartContainer'

import {
  Alert,
  AlertTitle,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  Collapse,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  InputAdornment,
  LinearProgress,
  Tooltip as MuiTooltip,
  Tab,
  Tabs,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Typography,
  useTheme,
} from '@mui/material'

import { formatBytes } from '@/utils/format'
import NumericTextField from '@/components/ui/NumericTextField'
import { SFLOW_MIN_SAMPLING } from '@/lib/ssh/sudo'
import dynamic from 'next/dynamic'
import {
  formatElapsed,
  summarizeTelemetry,
  telemetryChip,
  telemetryOf,
  type TelemetryHealth,
  type TelemetryState,
} from '@/lib/sflow/telemetryState'
import { MicrosegAccessProvider, useMicrosegAccess } from '@/app/(dashboard)/automation/network/components/microseg/microsegAccess'

import GroupBySelector from './GroupBySelector'
import { MicrosegPairStatus, ZoneEndpointCell, usePairActions } from './MicrosegPairStatus'
import TrafficByZoneStrip from './TrafficByZoneStrip'
import { useAnomalies } from '@/components/moavi/enterprise/network/traffic/MoaviAnomalyTab'

// MOAVI: 밖에 열려 있으면 주의할 포트 — 많이 쓴 포트 막대를 노랗게 (Telnet · SMB · RDP · VNC · DB 기본 포트 등)
const RISKY_PORTS = new Set([21, 23, 135, 139, 445, 1433, 3306, 3389, 5900, 6379, 9200, 27017])
import { useGroupBy, useLensConnection, useTrafficLens } from './useTrafficLens'

const NO_CONNECTIONS: never[] = []

const SankeyChart = dynamic(() => import('./SankeyChart'), { ssr: false })


interface SFlowStatus {
  enabled: boolean
  listen_address: string
  agents: Array<{ agent_ip: string; node: string; last_seen: string; flow_rate: number; sample_count: number; active: boolean; datagram_count?: number; counter_count?: number; source_ip?: string }>
  total_flows: number
  flow_rate: number
  active_vms: number
  uptime_seconds: number
}

interface TopTalker {
  vmid: number
  vm_name: string
  node: string
  bytes_in: number
  bytes_out: number
  packets: number
  connection_id: string
}

interface IPPair {
  src_ip: string
  dst_ip: string
  src_vmid?: number
  dst_vmid?: number
  bytes: number
  packets: number
  protocol: string
  dst_port: number
}

interface TopPort {
  port: number
  protocol: string
  service: string
  bytes: number
  packets: number
  percent: number
}

async function fetchSFlow(endpoint: string, params?: Record<string, string>) {
  const query = new URLSearchParams({ endpoint, ...params })
  const res = await fetch(`/api/v1/orchestrator/sflow?${query}`)
  if (!res.ok) throw new Error(`sFlow API error: ${res.status}`)
  return res.json()
}

// Well-known port → service name
function portToService(port: number, protocol: string): string {
  const services: Record<number, string> = {
    22: 'SSH', 53: 'DNS', 80: 'HTTP', 443: 'HTTPS', 3306: 'MySQL',
    5432: 'PostgreSQL', 6379: 'Redis', 8006: 'PVE API', 8080: 'HTTP-Alt',
    25: 'SMTP', 110: 'POP3', 143: 'IMAP', 3389: 'RDP', 5900: 'VNC',
    6789: 'Ceph MON', 3300: 'Ceph MON', 2049: 'NFS', 445: 'SMB',
    9090: 'Prometheus', 9100: 'Node Exp', 5044: 'Logstash',
  }
  return services[port] || `${port}/${protocol}`
}

// Empty state for the flow panels.
//
// A spinner is only honest while nothing has arrived. Once samples are being
// decoded and still no flow can be tied to a guest, waiting will not help: the
// guest interfaces are not visible where the sampling happens. Saying so is the
// difference between a user who adjusts their setup and one who watches a
// spinner forever.
function FlowPanelEmptyState({ totalFlows, activeVMs }: { totalFlows: number; activeVMs: number }) {
  const t = useTranslations()

  if (totalFlows > 0 && activeVMs === 0) {
    return (
      <Alert severity="warning" sx={{ my: 2 }}>
        <AlertTitle sx={{ fontSize: '0.85rem' }}>{t('networkFlows.noAttributionTitle')}</AlertTitle>
        <Typography variant="body2">{t('networkFlows.noAttributionHelp')}</Typography>
      </Alert>
    )
  }

  return (
    <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 1.5, py: 4, opacity: 0.5 }}>
      <CircularProgress size={16} />
      <Typography variant="body2">{t('networkFlows.waitingForData')}</Typography>
    </Box>
  )
}

/**
 * The Network flows tab of Network Security. `connectionId` is the connection picked in the selector of the page: the
 * zones of its policy group the pairs. Without it (rendered alone), the tab offers its own choice of connection.
 */
// MOAVI: 업무 화면 패널 — 진한 테두리, 왼쪽 4px 구역 색 띠, 머리 줄은 회색 띠 (영역마다 확실히 나뉘게)
const panelSx = (accent: string) => ({
  borderRadius: 1.5, borderColor: 'var(--moavi-panel-line)', borderLeft: `4px solid ${accent}`,
  boxShadow: '0 1px 3px rgba(16,24,40,0.08)', overflow: 'hidden',
}) as const
const panelHeadSx = { mx: -2, mt: -2, mb: 1.5, px: 2, minHeight: 46, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1, bgcolor: 'var(--moavi-panel-head)', borderBottom: '1px solid var(--moavi-panel-line)' } as const
const panelTitleSx = { fontSize: 14.5, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 0.75 } as const

// MOAVI: 표 글자 — 작고 얇아 회색처럼 보이던 것, 13px · 본문색 · 머리 줄 회색 띠
const flowTableSx = {
  '& td': { fontSize: '13px !important' },
  '& td .MuiTypography-body2': { fontSize: '13px !important', color: 'text.primary', fontWeight: 500 },
  '& td .MuiTypography-caption': { fontSize: 12, color: 'text.secondary' },
  '& th': { fontSize: '12.5px !important', fontWeight: 700, color: 'text.primary', bgcolor: 'var(--moavi-panel-head, #EEF2F7)', borderBottom: '1px solid var(--moavi-panel-line, #C9D1DD)' },
  '& td .MuiChip-label': { fontSize: 12, fontWeight: 600 },
} as const

export default function FlowsTab({ connectionId, subTab: shownSubTab, onSubTabChange, anomalyOnlyAtStart = false }: Readonly<{
  connectionId?: string
  /** MOAVI: 흐름 지도를 이상 경로만으로 열기 (이상 트래픽 화면에서 넘어올 때) */
  anomalyOnlyAtStart?: boolean
  /** MOAVI: 하위 탭(0 개요 · 1 흐름 지도)을 페이지 틀이 그릴 때 — 주면 안쪽 탭 줄은 그리지 않음 */
  subTab?: number
  onSubTabChange?: (tab: number) => void
}> = {}) {
  const t = useTranslations()
  const theme = useTheme()
  const [ownSubTab, setSubTab] = useState(0)
  const subTab = onSubTabChange && shownSubTab !== undefined ? shownSubTab : ownSubTab
  // MOAVI: 흐름 지도에서 이상 경로를 빨갛게 — 지도를 볼 때만 읽음 (최근 1시간 · 7일)
  const anomalyData = useAnomalies(connectionId, 3600, subTab === 1).data
  const anomalyKeys = useMemo(() => (anomalyData ? new Set(anomalyData.anomalies.filter(a => a.kind !== 'new' && a.kind !== 'drop').flatMap(a => a.pairKeys)) : null), [anomalyData])

  const [status, setStatus] = useState<SFlowStatus | null>(null)
  // Per-node telemetry verdict of the orchestrator (roadmap#52): configured
  // over SSH is one thing, heard by the collector is another.
  const [health, setHealth] = useState<TelemetryHealth | null>(null)
  const [topTalkers, setTopTalkers] = useState<TopTalker[]>([])
  const [topPairs, setTopPairs] = useState<IPPair[]>([])
  const [topPorts, setTopPorts] = useState<TopPort[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  // Node sFlow agent status
  const [nodeAgents, setNodeAgents] = useState<Array<{
    node: string; ip: string; connectionId: string; connectionName: string;
    online: boolean; hasOvs: boolean; ovsVersion: string; sflowConfigured: boolean; sflowTarget: string; sflowSampling: number; bridges: string[]
    portMapError?: string
  }>>([])
  // Outcome of the last configure run, so a failure is visible instead of silent.
  const [configResult, setConfigResult] = useState<{
    configured: number; total: number; failures: Array<{ node: string; error?: string }>
  } | null>(null)
  const tr = useNetText()
  const [agentQuery, setAgentQuery] = useState('')
  const [agentState, setAgentState] = useState('')
  const [targetNode, setTargetNode] = useState('')
  const [agentsLoading, setAgentsLoading] = useState(true)
  const [agentsExpanded, setAgentsExpanded] = useState(false) // MOAVI: 기본은 접음 — 머리줄의 수신 상태만
  const [configuringNodes, setConfiguringNodes] = useState(false)
  const [configDialogOpen, setConfigDialogOpen] = useState(false)
  const [collectorTarget, setCollectorTarget] = useState('')
  const [samplingRate, setSamplingRate] = useState(512)
  const [configSingleNode, setConfigSingleNode] = useState<typeof nodeAgents[0] | null>(null)

  // VM detail modal
  const [selectedVM, setSelectedVM] = useState<TopTalker | null>(null)

  // Port detail modal
  const [selectedPort, setSelectedPort] = useState<TopPort | null>(null)
  const [portPairs, setPortPairs] = useState<Array<{ src_ip: string; dst_ip: string; bytes: number; packets: number; protocol: string; dst_port: number }>>([])
  const [portPairsLoading, setPortPairsLoading] = useState(false)

  // Search filters
  const [talkerSearch, setTalkerSearch] = useState('')
  const [pairSearch, setPairSearch] = useState('')

  // Mini time-series for VM detail dialog
  const [vmTimeSeries, setVmTimeSeries] = useState<Array<{ time: number; bytes_in: number; bytes_out: number }>>([])
  const [vmTsLoading, setVmTsLoading] = useState(false)

  // Pair detail modal
  const [selectedPair, setSelectedPair] = useState<IPPair | null>(null)
  const [pairTimeSeries, setPairTimeSeries] = useState<Array<{ time: number; bytes_in: number }>>([])
  const [pairTsLoading, setPairTsLoading] = useState(false)

  const primaryColor = theme.palette.primary.main

  // Micro-segmentation lens (UA35): the pairs read through the zones of one connection.
  const [groupBy, setGroupBy] = useGroupBy()
  const lensConnection = useLensConnection()
  const lensConnectionId = connectionId || lensConnection.connectionId
  // MOAVI: 개요·흐름 지도의 VM·짝·포트는 고른 연결(클러스터)의 것만 — 다른 클러스터의 VM 이 섞이지 않게
  const scope = useMemo((): Record<string, string> => (lensConnectionId ? { connection_id: lensConnectionId } : {}), [lensConnectionId])
  const lensRead = useTrafficLens(lensConnectionId, lensConnection.connections)
  const lens = groupBy === 'zone' ? lensRead.lens : null
  // In Zone mode the reply direction of a pair is folded into it (the firewall is stateful): one row per connection.
  const lensRows = useMemo(() => (lens ? lens.rows(topPairs) : null), [lens, topPairs])
  // Zone stays the choice while the zones load (or cannot be used): the page shows the VM grouping meanwhile.
  const shownGroupBy = lens || groupBy !== 'zone' ? groupBy : 'vm'
  const pairActions = usePairActions(lensRead)
  // The pair actions write the policy (accept, new flow): on a shared one, the right on every cluster of the draft the
  // lens already read (no request of its own).
  const lensClusters = lensRead.lens?.policy.clusters
  const lensClusterIds = useMemo(() => (lensClusters ?? []).map(c => c.connection_id), [lensClusters])
  const microsegAccess = useMicrosegAccess(lensConnectionId ?? '', lensClusterIds)

  // Sparkline data for top talkers (keyed by vmid)
  const [sparklineData, setSparklineData] = useState<Map<number, { time: number; total: number }[]>>(new Map())

  // Fetch sparklines for top talkers — only fetch VMs we don't have yet, refresh every 60s
  const sparklineRef = useRef<Map<number, { time: number; total: number }[]>>(new Map())
  const sparklineTimerRef = useRef<number>(0)

  useEffect(() => {
    if (topTalkers.length === 0) return
    let cancelled = false

    const fetchMissing = async () => {
      const top10 = topTalkers.slice(0, 10)
      const now = Math.floor(Date.now() / 1000)
      const from = now - 1800 // last 30 minutes
      const staleThreshold = now - 60 // refresh if data older than 60s

      // Determine which VMs need fetching (missing or stale)
      const toFetch = top10.filter(t => {
        const existing = sparklineRef.current.get(t.vmid)
        if (!existing || existing.length === 0) return true
        const lastPoint = existing[existing.length - 1]?.time || 0
        return lastPoint < staleThreshold
      })

      if (toFetch.length === 0) return

      const results = await Promise.all(
        toFetch.map(async (talker) => {
          try {
            if (!talker.connection_id || !talker.node) return [talker.vmid, []] as [number, { time: number; total: number }[]]
            const path = `/nodes/${talker.node}/qemu/${talker.vmid}`
            const res = await fetch(`/api/v1/connections/${talker.connection_id}/rrd?path=${encodeURIComponent(path)}&timeframe=hour`)
            const d = await res.json()
            const points = Array.isArray(d?.data)
              ? d.data.filter((p: any) => p.netin != null || p.netout != null).map((p: any) => ({ time: p.time || 0, total: (p.netin || 0) + (p.netout || 0) }))
              : []
            return [talker.vmid, points] as [number, { time: number; total: number }[]]
          } catch {
            return [talker.vmid, []] as [number, { time: number; total: number }[]]
          }
        })
      )

      if (cancelled) return

      // Merge with existing data
      const merged = new Map(sparklineRef.current)
      for (const [vmid, points] of results) {
        merged.set(vmid, points)
      }
      sparklineRef.current = merged
      setSparklineData(new Map(merged))
    }

    void fetchMissing()
    // Also refresh all sparklines periodically
    sparklineTimerRef.current = window.setInterval(() => {
      sparklineRef.current = new Map() // force full refresh
      void fetchMissing()
    }, 60000)

    return () => {
      cancelled = true
      clearInterval(sparklineTimerRef.current)
    }
  }, [topTalkers])

  // Fetch VM network RRD when VM dialog opens
  useEffect(() => {
    if (!selectedVM) { setVmTimeSeries([]); return }
    if (!selectedVM.connection_id || !selectedVM.node) { setVmTimeSeries([]); return }
    setVmTsLoading(true)
    const path = `/nodes/${selectedVM.node}/qemu/${selectedVM.vmid}`
    fetch(`/api/v1/connections/${selectedVM.connection_id}/rrd?path=${encodeURIComponent(path)}&timeframe=hour`)
      .then(r => r.json())
      .then(d => {
        const points = Array.isArray(d?.data) ? d.data : []
        setVmTimeSeries(points.filter((p: any) => p.netin != null || p.netout != null).map((p: any) => ({
          time: p.time || 0,
          bytes_in: p.netin || 0,
          bytes_out: p.netout || 0,
        })))
      })
      .catch(() => setVmTimeSeries([]))
      .finally(() => setVmTsLoading(false))
  }, [selectedVM])

  // Fetch IP pair time-series when pair dialog opens
  useEffect(() => {
    if (!selectedPair) { setPairTimeSeries([]); return }
    setPairTsLoading(true)
    const now = new Date()
    const from = new Date(now.getTime() - 60 * 60 * 1000)
    fetchSFlow('timeseries/ip', { src_ip: selectedPair.src_ip, dst_ip: selectedPair.dst_ip, from: from.toISOString(), to: now.toISOString() })
      .then(d => setPairTimeSeries(Array.isArray(d) ? d : []))
      .catch(() => setPairTimeSeries([]))
      .finally(() => setPairTsLoading(false))
  }, [selectedPair])

  // Handle port bar click
  const handlePortClick = useCallback(async (port: TopPort) => {
    setSelectedPort(port)
    setPortPairs([])
    setPortPairsLoading(true)
    try {
      const data = await fetchSFlow('ip-pairs', { n: '200' })
      const pairs = Array.isArray(data) ? data : []
      const filtered = pairs.filter((p: any) => p.dst_port === port.port && p.protocol === port.protocol)
      filtered.sort((a: any, b: any) => b.bytes - a.bytes)
      setPortPairs(filtered)
    } catch {
      setPortPairs([])
    } finally {
      setPortPairsLoading(false)
    }
  }, [])

  // Load node agent status
  const loadAgents = useCallback(async () => {
    try {
      const res = await fetch('/api/v1/orchestrator/sflow/agents')
      if (res.ok) {
        const json = await res.json()
        setNodeAgents(json.data || [])
      }
    } catch {} finally {
      setAgentsLoading(false)
    }
  }, [])

  useEffect(() => { void loadAgents() }, [loadAgents])

  // Open configure dialog (all unconfigured nodes)
  const handleOpenConfigDialog = () => {
    setConfigSingleNode(null)
    if (!collectorTarget) {
      setCollectorTarget(`${window.location.hostname}:6343`)
    }
    setConfigDialogOpen(true)
  }

  // Configure sFlow on nodes
  const handleConfigureNodes = async () => {
    if (!collectorTarget) return

    // If configuring a single node, use that; otherwise configure all unconfigured
    const nodesToConfigure = configSingleNode
      ? [configSingleNode]
      : nodeAgents.filter(n => n.hasOvs && !n.sflowConfigured)

    if (nodesToConfigure.length === 0) {
      setConfigResult({ configured: 0, total: 0, failures: [{ node: '', error: t('networkFlows.noNodeToConfigure') }] })

      return
    }

    setConfigDialogOpen(false)
    setConfigSingleNode(null)
    setConfiguringNodes(true)
    setConfigResult(null)
    try {
      const res = await fetch('/api/v1/orchestrator/sflow/agents', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nodes: nodesToConfigure.map(n => ({ node: n.node, ip: n.ip, connectionId: n.connectionId })),
          collectorTarget,
          samplingRate,
        }),
      })

      // The response carries a per-node outcome. Reading it is the whole point:
      // this action used to return 200 and say nothing when every node failed.
      const payload = await res.json().catch(() => null)
      const results: Array<{ node: string; success: boolean; error?: string }> = payload?.results ?? []

      setConfigResult({
        configured: payload?.configured ?? 0,
        total: payload?.total ?? nodesToConfigure.length,
        failures: results.filter(r => !r.success).map(r => ({ node: r.node, error: r.error })),
      })

      await loadAgents()
      await loadHealth()
    } catch (e: any) {
      setConfigResult({
        configured: 0,
        total: nodesToConfigure.length,
        failures: [{ node: '', error: e?.message || t('networkFlows.configureRequestFailed') }],
      })
    } finally {
      setConfiguringNodes(false)
    }
  }

  // Best effort on its own: an orchestrator older than this route must not
  // take the flow panels down with it.
  const loadHealth = useCallback(async () => {
    try {
      const data = await fetchSFlow('health')
      setHealth(data && Array.isArray(data.agents) ? data : null)
    } catch {
      setHealth(null)
    }
  }, [])

  const loadData = useCallback(async () => {
    try {
      setError(null)
      const [statusData, talkersData, pairsData, portsData] = await Promise.all([
        fetchSFlow('status'),
        fetchSFlow('top-talkers', { n: '100', ...scope }),
        fetchSFlow('ip-pairs', { n: '500', ...scope }),
        fetchSFlow('top-ports', { n: '10', ...scope }),
        loadHealth(),
      ])
      setStatus(statusData)
      setTopTalkers(Array.isArray(talkersData) ? talkersData : [])
      setTopPairs(Array.isArray(pairsData) ? pairsData : [])
      setTopPorts(Array.isArray(portsData) ? portsData : [])
    } catch (e: any) {
      setError(e.message)
    } finally {
      setLoading(false)
    }
  }, [loadHealth, scope])

  useEffect(() => {
    void loadData()
    const interval = setInterval(loadData, 10000) // Refresh every 10s
    return () => clearInterval(interval)
  }, [loadData])

  // ── Loading state ──
  if (loading && !status) {
    return (
      <Box sx={{ p: 4, textAlign: 'center' }}>
        <CircularProgress size={32} />
        <Typography variant="body2" color="text.secondary" sx={{ mt: 2 }}>
          {t('common.loading')}
        </Typography>
      </Box>
    )
  }

  // ── sFlow collector status ──
  const collectorOff = !!(status && !status.enabled)
  const collectorEnabled = !!status?.enabled
  // The agents KPI counts the configured nodes the collector hears from, not
  // the addresses it ever heard: the verdict, when there is one.
  const telemetryCounts = summarizeTelemetry(health?.agents)
  const expectedAgents = health?.agents?.length ?? 0
  // MOAVI: 많이 주고받은 VM 막대의 기준
  const visibleTalkers = topTalkers.filter(t => !talkerSearch || (t.vm_name || `VM ${t.vmid}`).toLowerCase().includes(talkerSearch.toLowerCase()) || String(t.vmid).includes(talkerSearch))
  const visiblePairs = (lensRows ?? topPairs).filter(p => !pairSearch || p.src_ip.includes(pairSearch) || p.dst_ip.includes(pairSearch) || String(p.dst_port).includes(pairSearch))
  const talkerMax = Math.max(1, ...topTalkers.map(t => t.bytes_in + t.bytes_out))
  const activeAgents = expectedAgents > 0 ? (telemetryCounts.receiving ?? 0) : (status?.agents?.filter(a => a.active).length || 0)
  const totalAgents = expectedAgents > 0 ? expectedAgents : (status?.agents?.length || 0)
  const telemetrySummary = (['receiving', 'awaiting', 'missing', 'identity_unknown', 'host_offline'] as TelemetryState[])
    .filter(state => (telemetryCounts[state] ?? 0) > 0)
  // Agents the collector hears from that no node row is keyed on. Before #1066
  // the agent address was left to Open vSwitch, which reports the source of its
  // route to the collector: samples then arrived under an address the table
  // never showed, and the node looked configured but silent. Active ones only:
  // the collector keeps an agent forever, also after the node was reconfigured.
  const agentChip = (agent: typeof nodeAgents[number]) => telemetryChip(agent, telemetryOf(health, agent), collectorEnabled)
  const agentStates = new Map(nodeAgents.map(agent => {
    const chip = agentChip(agent)
    return [chip.kind, t('networkFlows.' + chip.labelKey)] as const
  }))
  const agentKey = (agent: typeof nodeAgents[number]) => JSON.stringify([agent.connectionId, agent.node])
  const configurable = nodeAgents.filter(agent => agent.hasOvs)
  const selectedNode = configurable.find(agent => agentKey(agent) === targetNode)
  const visibleAgents = nodeAgents.filter(a => (!agentState || agentChip(a).kind === agentState)
    && [a.node, a.ip, a.connectionName].join(' ').toLowerCase().includes(agentQuery.trim().toLowerCase()))
  const samples = status?.agents?.filter(a => a.active).reduce((sum,a) => sum + a.sample_count, 0)
  const rates = new Set(nodeAgents.filter(a => a.sflowConfigured && a.sflowSampling > 0).map(a => a.sflowSampling))
  const unmatchedAgents = (status?.agents || []).filter(a => a.active && !nodeAgents.some(n => n.ip === a.agent_ip))

  return (
    <Box sx={{ p: 2, display: 'flex', flexDirection: 'column', gap: 2, height: '100%' }}>

      {error && <Alert severity="warning" sx={{ mb: 1 }}>{error}</Alert>}

      {collectorOff && (
        <Alert severity="warning" sx={{ '& .MuiAlert-message': { width: '100%' } }}>
          <AlertTitle sx={{ fontWeight: 700 }}>
            {t('networkFlows.collectorOffTitle')}
          </AlertTitle>
          <Typography variant="body2" sx={{ mb: 1 }}>
            {t('networkFlows.collectorOffDesc')}
          </Typography>
          <Box
            component="pre"
            sx={{
              bgcolor: 'action.hover',
              p: 1.5,
              borderRadius: 1,
              fontSize: '0.75rem',
              overflow: 'auto',
              my: 1,
              whiteSpace: 'pre',
            }}
          >
{`orchestrator:
  ports:
    - "6343:6343/udp"
  environment:
    - PROXCENTER_SFLOW_ENABLED=true
    - PROXCENTER_SFLOW_LISTEN_ADDRESS=0.0.0.0:6343`}
          </Box>
          <Typography variant="caption" color="text.secondary">
            {t('networkFlows.collectorOffHint')}
          </Typography>
        </Alert>
      )}

      {/* Sub-tabs, and the grouping of the pairs on the right */}
      <Box sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 1, borderBottom: 1, borderColor: 'divider' }}>
      {onSubTabChange ? <Box sx={{ flex: '1 1 320px' }} /> : <Tabs
        value={subTab}
        onChange={(_, v) => setSubTab(v)}
        sx={{ flex: '1 1 320px', minWidth: 0 }}
      >
        <Tab
          icon={<i className="ri-dashboard-line" style={{ fontSize: 16 }} />}
          iconPosition="start"
          label={t('networkFlows.overview')}
          sx={{ textTransform: 'none', fontSize: 13 }}
        />
        <Tab
          icon={<i className="ri-git-branch-line" style={{ fontSize: 16 }} />}
          iconPosition="start"
          label={t('networkFlows.flowDiagram')}
          sx={{ textTransform: 'none', fontSize: 13 }}
        />
      </Tabs>}
      <GroupBySelector
        value={shownGroupBy}
        onChange={setGroupBy}
        lensState={lensRead.state}
        connections={connectionId ? NO_CONNECTIONS : lensConnection.connections}
        connectionId={lensConnectionId}
        onConnection={lensConnection.choose}
      />
      </Box>

      {lens && lensRows && lensRows.length > 0 && <TrafficByZoneStrip pairs={lensRows} lens={lens} />}

      {/* Overview sub-tab */}
      {subTab === 0 && (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>

          {/* KPI — MOAVI: 한 줄 요약 칸 (아이콘 상자 · 큰 숫자) */}
          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'repeat(2, minmax(0, 1fr))', md: 'repeat(4, minmax(0, 1fr))' }, border: 1, borderColor: theme.palette.mode === 'dark' ? 'rgba(255,255,255,0.16)' : '#C9D1DD', borderRadius: 1.5, overflow: 'hidden', bgcolor: 'background.paper', boxShadow: '0 1px 3px rgba(16,24,40,0.08)' }}>
            {[
              { icon: 'ri-speed-up-line', color: '#1668E3', label: t('networkFlows.flowRate'), value: status?.flow_rate ? status.flow_rate.toFixed(1) : '0', hint: t('networkFlows.flowsPerSecond') },
              { icon: 'ri-computer-line', color: '#7F77DD', label: t('networkFlows.activeVms'), value: String(topTalkers.length || status?.active_vms || 0), hint: t('networkFlows.withTraffic') },
              { icon: 'ri-exchange-line', color: '#1D9E75', label: t('networkFlows.totalBandwidth'), value: topTalkers.length > 0 ? formatBytes(topTalkers.reduce((sum, t) => sum + t.bytes_in + t.bytes_out, 0)) : '0 B', hint: t('networkFlows.currentWindow') },
              { icon: 'ri-radar-line', color: activeAgents > 0 && activeAgents === totalAgents ? '#1D9E75' : activeAgents > 0 ? '#EF9F27' : '#888780', label: t('networkFlows.agents'), value: `${activeAgents}/${totalAgents}`, hint: t('networkFlows.sflowAgents') },
            ].map((k, i) => (
              <Box key={k.label} sx={{ display: 'flex', alignItems: 'center', gap: 1.5, px: 2, py: 1.5, borderLeft: { md: i ? '1px solid var(--mui-palette-divider)' : 0 }, borderTop: { xs: i > 1 ? '1px solid var(--mui-palette-divider)' : 0, md: 0 }, borderColor: 'divider', minWidth: 0 }}>
                <Box sx={{ width: 36, height: 36, borderRadius: 2, display: 'grid', placeItems: 'center', bgcolor: `${k.color}1F`, color: k.color, flexShrink: 0 }}>
                  <i className={k.icon} style={{ fontSize: 19 }} aria-hidden="true" />
                </Box>
                <Box sx={{ minWidth: 0 }}>
                  <Typography sx={{ fontSize: 13, fontWeight: 600, color: 'text.primary' }} noWrap>{k.label}</Typography>
                  <Typography sx={{ fontSize: 22, fontWeight: 800, lineHeight: 1.2, color: 'text.primary' }}>{k.value}</Typography>
                  <Typography sx={{ fontSize: 12, color: 'text.secondary' }} noWrap>{k.hint}</Typography>
                </Box>
              </Box>
            ))}
          </Box>

          {/* sFlow Agents Status */}
          {agentsLoading && (
            <Card variant="outlined" sx={{ borderRadius: 2 }}>
              <CardContent sx={{ p: 2, '&:last-child': { pb: 2 }, display: 'flex', alignItems: 'center', gap: 1.5 }}>
                <CircularProgress size={16} />
                <Typography variant="body2" color="text.secondary">{t('networkFlows.sflowAgents')}...</Typography>
              </CardContent>
            </Card>
          )}
          {!agentsLoading && nodeAgents.length > 0 && (
            <Card variant="outlined" sx={{ ...panelSx('#1D9E75'), borderRadius: '3px', '--moavi-panel-line': theme.palette.mode === 'dark' ? 'rgba(255,255,255,0.16)' : '#C9D1DD', '--moavi-panel-head': theme.palette.mode === 'dark' ? 'rgba(255,255,255,0.05)' : '#EEF2F7' }}>
              <CardContent sx={{ p: 0, '&:last-child': { pb: 0 } }}>
                <Box
                  sx={{ ...netHead, justifyContent: 'space-between', cursor: 'pointer' }}
                  onClick={() => setAgentsExpanded(prev => !prev)}
                >
                  <Box component="button" type="button" aria-expanded={agentsExpanded} sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 1, color: 'inherit', bgcolor: 'transparent', cursor: 'pointer', border: 0 }}>
                    <i className="ri-radar-line"  style={{ fontSize: 18, color: '#1D9E75' }} />
                    <Typography sx={panelTitleSx}>
                      {t('networkFlows.sflowAgents')}
                    </Typography>
                    <Chip
                      label={nodeAgents.length}
                      size="small"
                      sx={{ height: 20, fontSize: '0.65rem', fontWeight: 700 }}
                    />
                    {/* One chip per telemetry state in use, the verdict of the
                        collector rather than of the configuration. */}
                    {collectorEnabled && telemetrySummary.map(state => {
                      const chip = telemetryChip({ hasOvs: true, sflowConfigured: true }, { state } as any, true)
                      return (
                        <Chip
                          key={state}
                          data-testid={`telemetry-summary-${state}`}
                          label={`${telemetryCounts[state]} ${t(`networkFlows.${chip.labelKey}`).toLowerCase()}`}
                          size="small"
                          color={chip.color}
                          variant={chip.variant}
                          sx={{ height: 20, fontSize: '0.65rem' }}
                        />
                      )
                    })}
                    <i className={agentsExpanded ? 'ri-arrow-up-s-line' : 'ri-arrow-down-s-line'} style={{ fontSize: 18, opacity: 0.5 }} />
                  </Box>
                  <Box sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 1 }}>
                    {collectorEnabled && nodeAgents.some(n => n.hasOvs && n.sflowConfigured) && (
                      <MuiTooltip title={t('networkFlows.verifyReceptionHelp')}>
                        <Button
                          size="small"
                          variant="outlined"
                          startIcon={<i className="ri-refresh-line" style={{ fontSize: 14 }} />}
                          onClick={(e) => { e.stopPropagation(); setAgentsExpanded(true); void loadHealth() }}
                        >
                          {t('networkFlows.verifyReception')}
                        </Button>
                      </MuiTooltip>
                    )}
                    {nodeAgents.some(n => n.hasOvs && !n.sflowConfigured) && (
                      <Button
                        size="small"
                        variant="contained"
                        startIcon={configuringNodes ? <CircularProgress size={16} color="inherit" /> : <i className="ri-settings-3-line" style={{ fontSize: 14 }} />}
                        disabled={configuringNodes}
                        onClick={(e) => { e.stopPropagation(); handleOpenConfigDialog() }}
                      >
                        {t('networkFlows.configureAll')}
                      </Button>
                    )}
                  </Box>
                </Box>
                {configResult && (
                  <Alert
                    severity={configResult.failures.length === 0 ? 'success' : configResult.configured > 0 ? 'warning' : 'error'}
                    onClose={() => setConfigResult(null)}
                    sx={{ mx: 1, mb: 1 }}
                  >
                    <AlertTitle sx={{ fontSize: '0.85rem' }}>
                      {t('networkFlows.configureOutcome', { configured: configResult.configured, total: configResult.total })}
                    </AlertTitle>
                    {/* Success here means the OVS configuration was applied, not
                        that a datagram arrived: the table says that, per node. */}
                    {configResult.configured > 0 && (
                      <Typography variant="body2">{t('networkFlows.configureAppliedAwaiting')}</Typography>
                    )}
                    {configResult.failures.map((f, i) => (
                      <Typography key={`${f.node}-${i}`} variant="body2">
                        {f.node ? `${f.node}: ${f.error}` : f.error}
                      </Typography>
                    ))}
                  </Alert>
                )}
                {/* One line per node whose telemetry is missing: the same text
                    the alert and the notification carry, so the operator
                    reads the diagnostics without opening the Alerts page. */}
                {collectorEnabled && (() => {
                  const missing = (health?.agents ?? []).filter(a => a.state === 'missing')
                  // Never heard, while an unknown address is: a diagnostic, listed
                  // with its explanation, never an alert.
                  const unknown = (health?.agents ?? []).filter(a => a.state === 'identity_unknown')
                  if (missing.length === 0 && unknown.length === 0) return null
                  return (
                    <Alert severity={missing.length > 0 ? 'error' : 'warning'} sx={{ mx: 1, mb: 1 }} data-testid="telemetry-missing-alert">
                      {missing.length > 0 && (
                        <AlertTitle sx={{ fontSize: '0.85rem' }}>{t('networkFlows.telemetryMissingTitle', { count: missing.length })}</AlertTitle>
                      )}
                      {[...missing, ...unknown].map(a => (
                        <Typography key={`${a.connection_id}-${a.node}`} variant="body2" sx={{ mb: 0.5 }}>
                          <strong>{a.node}</strong> ({a.agent_ip}): {a.detail}
                        </Typography>
                      ))}
                      {missing.length > 0 && !health?.alerts_enabled && (
                        <Typography variant="caption" color="text.secondary">{t('networkFlows.telemetryAlertsOff')}</Typography>
                      )}
                    </Alert>
                  )
                })()}
                {unmatchedAgents.length > 0 && (
                  <Alert severity="info" sx={{ mx: 1, mb: 1 }}>
                    <AlertTitle sx={{ fontSize: '0.85rem' }}>{t('networkFlows.unmatchedAgentsTitle')}</AlertTitle>
                    <Typography variant="body2">
                      {t('networkFlows.unmatchedAgentsDesc', { agents: unmatchedAgents.map(a => a.agent_ip).join(', ') })}
                    </Typography>
                  </Alert>
                )}
                <Collapse in={agentsExpanded}>
                  <Box sx={{ p: 1.5 }}>
                  <NetMetrics items={[
                    { label: tr('전체 노드', 'Total nodes'), value: nodeAgents.length, icon: 'server-line' },
                    { label: tr('수신 중', 'Receiving now'), value: health?.agents ? nodeAgents.filter(a => agentChip(a).kind === 'receiving').length : '—', total: nodeAgents.length, color: 'success.main' },
                    { label: tr('수신 대기', 'Awaiting data'), value: health?.agents ? nodeAgents.filter(a => agentChip(a).kind === 'awaiting').length : '—', total: nodeAgents.length, color: 'warning.main', icon: 'time-line' },
                    { label: tr('수신 표본', 'Collected samples'), value: samples ?? '—', icon: 'pulse-line' },
                    { label: tr('표본 비율', 'Sampling ratio'), value: rates.size === 1 ? '1 : ' + [...rates][0].toLocaleString() : rates.size ? tr('노드별 상이', 'Varies by node') : '—' },
                    { label: tr('미연결 에이전트', 'Unmatched agents'), value: status?.agents ? unmatchedAgents.length : '—', icon: 'link-unlink' },
                  ]} />
                  <Box sx={netSplit}>
                  <NetPanel title={tr('노드 수신 상태', 'Node reception')} icon="server-line" action={<>
                    <NetSearch label={tr('노드, 주소 검색', 'Search node or IP')} value={agentQuery} onChange={setAgentQuery} />
                    <NetSelect label={tr('수신 상태','Reception state')} value={agentState} onChange={setAgentState} options={[[ '', tr('모든 상태', 'All states') ], ...agentStates.entries()]} />
                  </>}>
                  <TableContainer sx={{ px: 1, pb: 1.5 }}>
                    <Table size="small" sx={flowTableSx}>
                      <TableHead>
                        <TableRow>
                          <TableCell sx={{ fontWeight: 600, fontSize: '0.75rem', py: 0.5 }}>{t('networkFlows.node')}</TableCell>
                          <TableCell sx={{ fontWeight: 600, fontSize: '0.75rem', py: 0.5 }}>IP</TableCell>
                          <TableCell sx={{ fontWeight: 600, fontSize: '0.75rem', py: 0.5 }}>OVS</TableCell>
                          <TableCell sx={{ fontWeight: 600, fontSize: '0.75rem', py: 0.5 }}>{t('networkFlows.telemetryColumn')}</TableCell>
                          <TableCell sx={{ fontWeight: 600, fontSize: '0.75rem', py: 0.5 }}>{t('networkFlows.target')}</TableCell>
                          <TableCell sx={{ fontWeight: 600, fontSize: '0.75rem', py: 0.5 }}>{t('networkFlows.sampling')}</TableCell>
                          <TableCell align="right" sx={{ fontWeight: 600, fontSize: '0.75rem', py: 0.5 }}>{t('networkFlows.flowRate')}</TableCell>
                          <TableCell align="right" sx={{ fontWeight: 600, fontSize: '0.75rem', py: 0.5 }}>{t('networkFlows.samples')}</TableCell>
                          <TableCell sx={{ fontWeight: 600, fontSize: '0.75rem', py: 0.5 }}>{t('networkFlows.lastReceived')}</TableCell>
                          <TableCell sx={{ fontWeight: 600, fontSize: '0.75rem', py: 0.5 }}></TableCell>
                        </TableRow>
                      </TableHead>
                      <TableBody>
                        {Array.from(new Set(visibleAgents.map(a => a.connectionName))).map((connName) => {
                          const connAgents = visibleAgents.filter(a => a.connectionName === connName)
                          const multipleConnections = new Set(nodeAgents.map(a => a.connectionName)).size > 1
                          return [
                            multipleConnections && (
                              <TableRow key={`header-${connName}`}>
                                <TableCell colSpan={10} sx={{ py: 0.5, border: 0, bgcolor: 'action.hover' }}>
                                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                                    <i className="ri-database-2-line" style={{ fontSize: 13, opacity: 0.6 }} />
                                    <Typography variant="caption" fontWeight={700} color="text.secondary" sx={{ textTransform: 'uppercase', letterSpacing: 0.5 }}>
                                      {connName}
                                    </Typography>
                                    <Chip label={`${connAgents.length} nodes`} size="small" variant="outlined" sx={{ height: 18, fontSize: '0.6rem' }} />
                                  </Box>
                                </TableCell>
                              </TableRow>
                            ),
                            ...connAgents.map((agent) => (
                              <TableRow key={agentKey(agent)} selected={agent === selectedNode} hover>
                                <TableCell sx={{ py: 0.75, fontSize: '0.8rem' }}>
                                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
                                    <img src={theme.palette.mode === 'dark' ? '/images/proxmox-logo-dark.svg' : '/images/proxmox-logo.svg'} alt="" style={{ width: 14, height: 14, opacity: 0.7 }} />
                                    <Button size="small" color="inherit" disabled={!agent.hasOvs} onClick={() => setTargetNode(agentKey(agent))}>{agent.node}</Button>
                                  </Box>
                                </TableCell>
                                <TableCell sx={{ py: 0.75, fontSize: '0.8rem', fontFamily: 'monospace' }}>
                                  {agent.ip}
                                </TableCell>
                                <TableCell sx={{ py: 0.75 }}>
                                  {agent.hasOvs ? (
                                    <MuiTooltip title={agent.ovsVersion ? `Open vSwitch ${agent.ovsVersion}` : 'Open vSwitch'}>
                                      <Chip label={agent.ovsVersion ? `OVS ${agent.ovsVersion}` : 'OVS'} size="small" color="success" variant="outlined" sx={{ height: 20, fontSize: '0.65rem' }} />
                                    </MuiTooltip>
                                  ) : (
                                    <Chip label="No OVS" size="small" color="default" variant="outlined" sx={{ height: 20, fontSize: '0.65rem' }} />
                                  )}
                                </TableCell>
                                <TableCell sx={{ py: 0.75 }}>
                                  {(() => {
                                    const verdict = telemetryOf(health, agent)
                                    const chip = telemetryChip(agent, verdict, collectorEnabled)
                                    return (
                                      <MuiTooltip title={verdict?.detail || (chip.kind === 'configured' && agent.sflowConfigured ? t('networkFlows.telemetryNotEvaluated') : '')}>
                                        <Chip
                                          data-testid={`telemetry-${agent.node}`}
                                          data-state={chip.kind}
                                          label={t(`networkFlows.${chip.labelKey}`)}
                                          size="small"
                                          color={chip.color}
                                          variant={chip.variant}
                                          sx={{ height: 20, fontSize: '0.65rem' }}
                                        />
                                      </MuiTooltip>
                                    )
                                  })()}
                                  {/* Only surfaced when the port map push actually failed. Before,
                                      that failure was swallowed and a node that could never attribute
                                      a flow looked identical to one simply waiting for traffic. */}
                                  {agent.portMapError && (
                                    <Typography variant="caption" display="block" sx={{ color: 'warning.main', fontSize: '0.65rem', mt: 0.25 }}>
                                      {agent.portMapError}
                                    </Typography>
                                  )}
                                </TableCell>
                                <TableCell sx={{ py: 0.75, fontSize: '0.75rem', fontFamily: 'monospace', color: 'text.secondary' }}>
                                  {agent.sflowTarget || '—'}
                                </TableCell>
                                <TableCell sx={{ py: 0.75, fontSize: '0.75rem', fontFamily: 'monospace', color: 'text.secondary' }}>
                                  {agent.sflowSampling ? `1:${agent.sflowSampling}` : '—'}
                                </TableCell>
                                {(() => {
                                  const sflowAgent = status?.agents?.find(a => a.agent_ip === agent.ip)
                                  const verdict = telemetryOf(health, agent)
                                  const lastSeen = verdict?.last_seen ?? sflowAgent?.last_seen
                                  const elapsed = formatElapsed(verdict?.seconds_since_seen)
                                  const neverLabel = agent.sflowConfigured && verdict ? t('networkFlows.neverReceived') : '—'
                                  const lastReceived = lastSeen ? new Date(lastSeen).toLocaleTimeString() : neverLabel
                                  // Counter datagrams are reception too: a DR node
                                  // with every guest off shows 0 samples and keeps
                                  // receiving, so the datagram count is shown next
                                  // to the samples.
                                  const datagrams = verdict?.datagram_count ?? sflowAgent?.datagram_count
                                  return (<>
                                    <TableCell align="right" sx={{ py: 0.75, fontSize: '0.75rem', fontFamily: 'monospace', color: 'text.secondary' }}>
                                      {sflowAgent ? `${sflowAgent.flow_rate.toFixed(1)} f/s` : '—'}
                                    </TableCell>
                                    <TableCell align="right" sx={{ py: 0.75, fontSize: '0.75rem', fontFamily: 'monospace', color: 'text.secondary' }}>
                                      {sflowAgent ? sflowAgent.sample_count.toLocaleString() : '—'}
                                      {datagrams != null && datagrams > 0 && (
                                        <Typography variant="caption" display="block" sx={{ fontSize: '0.65rem', color: 'text.disabled' }}>
                                          {t('networkFlows.datagramCount', { count: datagrams })}
                                        </Typography>
                                      )}
                                    </TableCell>
                                    <TableCell sx={{ py: 0.75, fontSize: '0.75rem', color: 'text.secondary' }} data-testid={`last-received-${agent.node}`}>
                                      {lastReceived}
                                      {elapsed && (
                                        <Typography variant="caption" display="block" sx={{ fontSize: '0.65rem', color: verdict?.state === 'missing' ? 'error.main' : 'text.disabled' }}>
                                          {t('networkFlows.elapsedAgo', { elapsed })}
                                        </Typography>
                                      )}
                                    </TableCell>
                                  </>)
                                })()}
                                <TableCell sx={{ py: 0.75 }}>
                                  {agent.hasOvs && (
                                    <MuiTooltip title={agent.sflowConfigured ? t('networkFlows.reconfigure') : t('networkFlows.configure')}>
                                      <IconButton
                                        size="small"
                                        onClick={(e) => {
                                          e.stopPropagation()
                                          setConfigSingleNode(agent)
                                          if (!collectorTarget) setCollectorTarget(`${window.location.hostname}:6343`)
                                          setConfigDialogOpen(true)
                                        }}
                                        sx={{ color: agent.sflowConfigured ? 'text.secondary' : 'warning.main' }}
                                      >
                                        <i className={agent.sflowConfigured ? 'ri-refresh-line' : 'ri-play-circle-line'} style={{ fontSize: 16 }} />
                                      </IconButton>
                                    </MuiTooltip>
                                  )}
                                </TableCell>
                              </TableRow>
                            )),
                          ]
                        })}
                      </TableBody>
                    </Table>
                  </TableContainer>
                  {!visibleAgents.length && <Box sx={{ p: 2 }}>{t('networkFlows.noSearchMatch')}</Box>}
                  </NetPanel>
                  <Box sx={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr)', gap: 1.5 }}>
                    <NetPanel title={tr('수집기 설정','Collector settings')} icon="equalizer-line">
                      <Box sx={{ p: 1.5, display: 'grid', gap: 1.5 }}>
                        <NetSelect label={tr('구성 대상', 'Configuration target')} value={targetNode} onChange={setTargetNode}
                          options={[[ '',tr('미구성 노드 전체','All unconfigured nodes') ], ...configurable.map((a): [string, string] => [agentKey(a), a.connectionName + ' · ' + a.node])]} />
                        <TextField size="small" label={t('networkFlows.collectorTarget')} value={collectorTarget} onChange={e => setCollectorTarget(e.target.value)} />
                        <NumericTextField size="small" type="number" label={t('networkFlows.sampling')} value={samplingRate} onChange={setSamplingRate} fallback={512} min={SFLOW_MIN_SAMPLING} />
                        <Button variant="outlined" disabled={configuringNodes || (targetNode ? !selectedNode : !configurable.some(a => !a.sflowConfigured))}
                          onClick={() => { handleOpenConfigDialog(); if (selectedNode) setConfigSingleNode(selectedNode) }}>{tr('구성 대상 확인', 'Review configuration')}</Button>
                      </Box>
                    </NetPanel>
                    <NetPanel title={tr('수신 진단','Reception diagnostics')} icon="pulse-line">
                      <Box sx={{ p: 1.5, fontSize: 13 }}>
                        {tr('경보','Alerts')} · {health?.alerts_enabled == null ? '—' : health.alerts_enabled ? tr('켜짐','On') : tr('꺼짐','Off')}
                        {health?.evaluated_at && <div>{tr('확인 시각', 'Checked')} · {new Date(health.evaluated_at).toLocaleString()}</div>}
                        {nodeAgents.filter(a => ['missing','awaiting','identity_unknown'].includes(agentChip(a).kind)).map(a =>
                          <Box key={agentKey(a)} sx={{ mt: 1 }}>{a.node} · {t('networkFlows.' + agentChip(a).labelKey)}</Box>)}
                      </Box>
                    </NetPanel>
                  </Box>
                  </Box>
                  </Box>
                </Collapse>
              </CardContent>
            </Card>
          )}

          {/* Top Talkers + Top Sources/Destinations */}
          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: lens ? 'minmax(0, 1fr)' : 'repeat(2, minmax(0, 1fr))' }, gap: 2 }}>

            {/* Top Talkers */}
            <Card variant="outlined" sx={{ ...panelSx('#1668E3'), '--moavi-panel-line': theme.palette.mode === 'dark' ? 'rgba(255,255,255,0.16)' : '#C9D1DD', '--moavi-panel-head': theme.palette.mode === 'dark' ? 'rgba(255,255,255,0.05)' : '#EEF2F7' }}>
              <CardContent sx={{ p: 2, '&:last-child': { pb: 2 } }}>
                <Box sx={panelHeadSx}>
                  <Typography sx={panelTitleSx}>
                    <i className="ri-bar-chart-horizontal-line" style={{ fontSize: 18, color: '#1668E3' }} />
                    {t('networkFlows.topTalkers')}
                  </Typography>
                  <Chip label={t('networkFlows.flowCount', { count: status?.total_flows || 0 })} size="small" variant="outlined" sx={{ height: 22, fontSize: '0.7rem' }} />
                </Box>
                <TextField
                  size="small"
                  placeholder={t('common.search')}
                  inputProps={{ 'aria-label': t('networkFlows.searchVM') }}
                  value={talkerSearch}
                  onChange={(e) => setTalkerSearch(e.target.value)}
                  sx={{ mb: 1 }}
                  fullWidth
                  InputProps={{
                    startAdornment: <InputAdornment position="start"><i className="ri-search-line" style={{ fontSize: 14, opacity: 0.5 }} /></InputAdornment>,
                    sx: { fontSize: '0.8rem', height: 32 }
                  }}
                />
                {topTalkers.length === 0 ? (
                  <FlowPanelEmptyState totalFlows={status?.total_flows ?? 0} activeVMs={status?.active_vms ?? 0} />
                ) : !visibleTalkers.length ? (
                  <Typography role="status" color="text.secondary" sx={{ p: 2 }}>{t('networkFlows.noSearchMatch')}</Typography>
                ) : (
                  <TableContainer sx={{ maxHeight: 400 }}>
                    <Table size="small" stickyHeader sx={flowTableSx}>
                      <TableHead>
                        <TableRow>
                          <TableCell sx={{ fontWeight: 600, fontSize: '0.75rem', py: 0.5 }}>VM</TableCell>
                          <TableCell align="right" sx={{ fontWeight: 600, fontSize: '0.75rem', py: 0.5 }}>{t('networkFlows.received')}</TableCell>
                          <TableCell align="right" sx={{ fontWeight: 600, fontSize: '0.75rem', py: 0.5 }}>{t('networkFlows.sent')}</TableCell>
                          <TableCell align="right" sx={{ fontWeight: 600, fontSize: '0.75rem', py: 0.5, width: 70 }}>{t('networkFlows.trend')}</TableCell>
                        </TableRow>
                      </TableHead>
                      <TableBody>
                        {visibleTalkers.map((talker) => (
                          <TableRow key={talker.vmid} hover sx={{ cursor: 'pointer' }} onClick={() => setSelectedVM(talker)}>
                            <TableCell sx={{ py: 0.75, fontSize: '0.8rem' }}>
                              <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
                                <i className="ri-computer-line" style={{ fontSize: 14, opacity: 0.5 }} />
                                <Typography variant="body2" fontWeight={500} sx={{ fontSize: '0.8rem' }}>
                                  {talker.vm_name || `VM ${talker.vmid}`}
                                </Typography>
                                <Typography variant="caption" color="text.secondary">
                                  ({talker.vmid})
                                </Typography>
                              </Box>
                              {/* MOAVI: 받음·보냄 막대 (가장 많이 쓴 VM 대비) */}
                              <Box sx={{ display: 'flex', height: 5, borderRadius: 3, overflow: 'hidden', mt: 0.5, bgcolor: 'action.hover', width: '100%', maxWidth: 220 }} aria-hidden="true">
                                <Box sx={{ width: `${(talker.bytes_in / talkerMax) * 100}%`, bgcolor: '#1D9E75' }} />
                                <Box sx={{ width: `${(talker.bytes_out / talkerMax) * 100}%`, bgcolor: '#1668E3' }} />
                              </Box>
                            </TableCell>
                            <TableCell align="right" sx={{ py: 0.75, fontSize: '0.8rem', fontFamily: 'monospace', color: 'success.main' }}>
                              {formatBytes(talker.bytes_in)}
                            </TableCell>
                            <TableCell align="right" sx={{ py: 0.75, fontSize: '0.8rem', fontFamily: 'monospace', color: '#1668E3' }}>
                              {formatBytes(talker.bytes_out)}
                            </TableCell>
                            <TableCell align="right" sx={{ py: 0.75, px: 0.5, width: 70 }}>
                              {sparklineData.get(talker.vmid)?.length ? (
                                <ChartContainer width={60} height={24}>
                                  <AreaChart data={sparklineData.get(talker.vmid)} margin={{ top: 0, right: 0, bottom: 0, left: 0 }}>
                                    <defs>
                                      <linearGradient id={`spark-${talker.vmid}`} x1="0" y1="0" x2="0" y2="1">
                                        <stop offset="0%" stopColor={primaryColor} stopOpacity={0.3} />
                                        <stop offset="100%" stopColor={primaryColor} stopOpacity={0.05} />
                                      </linearGradient>
                                    </defs>
                                    <Area
                                      type="monotone"
                                      dataKey="total"
                                      stroke={primaryColor}
                                      strokeWidth={1.5}
                                      fill={`url(#spark-${talker.vmid})`}
                                      isAnimationActive={false}
                                    />
                                  </AreaChart>
                                </ChartContainer>
                              ) : (
                                <Typography variant="caption" color="text.disabled">—</Typography>
                              )}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </TableContainer>
                )}
              </CardContent>
            </Card>

            {/* Top Pairs */}
            <Card variant="outlined" sx={{ ...panelSx('#7F77DD'), '--moavi-panel-line': theme.palette.mode === 'dark' ? 'rgba(255,255,255,0.16)' : '#C9D1DD', '--moavi-panel-head': theme.palette.mode === 'dark' ? 'rgba(255,255,255,0.05)' : '#EEF2F7' }}>
              <CardContent sx={{ p: 2, '&:last-child': { pb: 2 } }}>
                <Box sx={panelHeadSx}>
                  <Typography sx={panelTitleSx}>
                    <i className="ri-arrow-left-right-line" style={{ fontSize: 18, color: '#7F77DD' }} />
                    {t('networkFlows.topPairs')}
                  </Typography>
                </Box>
                <TextField
                  size="small"
                  placeholder={t('common.search')}
                  inputProps={{ 'aria-label': t('networkFlows.searchPair') }}
                  value={pairSearch}
                  onChange={(e) => setPairSearch(e.target.value)}
                  sx={{ mb: 1 }}
                  fullWidth
                  InputProps={{
                    startAdornment: <InputAdornment position="start"><i className="ri-search-line" style={{ fontSize: 14, opacity: 0.5 }} /></InputAdornment>,
                    sx: { fontSize: '0.8rem', height: 32 }
                  }}
                />
                {lens && pairActions.failure}
                {lens?.policy.pending_changes && (
                  <Typography variant="caption" color="text.secondary" display="block" sx={{ mb: 1 }}>
                    {t('microsegPilot.trafficLens.draftNote')}
                  </Typography>
                )}
                {topPairs.length === 0 ? (
                  <FlowPanelEmptyState totalFlows={status?.total_flows ?? 0} activeVMs={status?.active_vms ?? 0} />
                ) : !visiblePairs.length ? (
                  <Typography role="status" color="text.secondary" sx={{ p: 2 }}>{t('networkFlows.noSearchMatch')}</Typography>
                ) : (
                  <MicrosegAccessProvider value={microsegAccess}>
                  <TableContainer sx={{ maxHeight: 400 }}>
                    <Table size="small" stickyHeader sx={flowTableSx}>
                      <TableHead>
                        <TableRow>
                          <TableCell sx={{ fontWeight: 600, fontSize: '0.75rem', py: 0.5 }}>{t('networkFlows.source')}</TableCell>
                          <TableCell sx={{ fontWeight: 600, fontSize: '0.75rem', py: 0.5 }}></TableCell>
                          <TableCell sx={{ fontWeight: 600, fontSize: '0.75rem', py: 0.5 }}>{t('networkFlows.destination')}</TableCell>
                          <TableCell align="right" sx={{ fontWeight: 600, fontSize: '0.75rem', py: 0.5 }}>{t('networkFlows.volume')}</TableCell>
                          <TableCell sx={{ fontWeight: 600, fontSize: '0.75rem', py: 0.5 }}>{t('networkFlows.protocol')}</TableCell>
                          {lens && <TableCell sx={{ fontWeight: 600, fontSize: '0.75rem', py: 0.5 }}>{t('microsegPilot.tab.title')}</TableCell>}
                        </TableRow>
                      </TableHead>
                      <TableBody>
                        {visiblePairs.map((pair, idx) => (
                          <TableRow key={idx} hover sx={{ cursor: 'pointer' }} onClick={() => setSelectedPair(pair)}>
                            <TableCell sx={{ py: 0.75, maxWidth: 260 }}>
                              {lens ? (
                                <ZoneEndpointCell ip={pair.src_ip} endpoint={lens.resolve(pair.src_ip, pair.src_vmid)} lens={lens} />
                              ) : (
                                <Typography variant="body2" fontSize="0.8rem" fontFamily="JetBrains Mono, monospace">{pair.src_ip}</Typography>
                              )}
                            </TableCell>
                            <TableCell sx={{ py: 0.75, textAlign: 'center' }}>
                              <i className="ri-arrow-right-line" style={{ fontSize: 14, opacity: 0.4 }} />
                            </TableCell>
                            <TableCell sx={{ py: 0.75, maxWidth: 260 }}>
                              {lens ? (
                                <ZoneEndpointCell ip={pair.dst_ip} endpoint={lens.resolve(pair.dst_ip, pair.dst_vmid)} lens={lens} />
                              ) : (
                                <Typography variant="body2" fontSize="0.8rem" fontFamily="JetBrains Mono, monospace">{pair.dst_ip}</Typography>
                              )}
                            </TableCell>
                            <TableCell align="right" sx={{ py: 0.75, fontSize: '0.8rem', fontFamily: 'monospace' }}>
                              {formatBytes(pair.bytes)}
                            </TableCell>
                            <TableCell sx={{ py: 0.75 }}>
                              <Chip label={portToService(pair.dst_port, pair.protocol)} size="small" variant="outlined" sx={{ height: 20, fontSize: '0.65rem' }} />
                            </TableCell>
                            {lens && (
                              <TableCell sx={{ py: 0.75 }}>
                                <MicrosegPairStatus pair={pair} lens={lens} actions={pairActions} />
                              </TableCell>
                            )}
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </TableContainer>
                  </MicrosegAccessProvider>
                )}
                {lens && pairActions.dialog}
              </CardContent>
            </Card>
          </Box>

          {/* Top Ports */}
          <Card variant="outlined" sx={{ ...panelSx('#EF9F27'), '--moavi-panel-line': theme.palette.mode === 'dark' ? 'rgba(255,255,255,0.16)' : '#C9D1DD', '--moavi-panel-head': theme.palette.mode === 'dark' ? 'rgba(255,255,255,0.05)' : '#EEF2F7' }}>
            <CardContent sx={{ p: 2, '&:last-child': { pb: 2 } }}>
              <Box sx={panelHeadSx}>
                <Typography sx={panelTitleSx}>
                  <i className="ri-router-line" style={{ fontSize: 18, color: '#EF9F27' }} />
                  {t('networkFlows.topPorts')}
                </Typography>
                <Typography sx={{ fontSize: '0.7rem', color: 'text.secondary', display: 'flex', alignItems: 'center', gap: 0.5 }}>
                  <Box component="span" sx={{ width: 10, height: 10, borderRadius: 0.5, bgcolor: '#EF9F27' }} />RDP · SMB · DB …
                </Typography>
              </Box>
              {topPorts.length === 0 ? (
                <FlowPanelEmptyState totalFlows={status?.total_flows ?? 0} activeVMs={status?.active_vms ?? 0} />
              ) : (
                <Box sx={{ height: Math.max(200, topPorts.length * 32 + 40) }}>
                  <ChartContainer>
                    <BarChart
                      data={topPorts.map(p => ({
                        name: `${p.port}/${p.protocol}${p.service ? ` (${p.service})` : ''}`,
                        bytes: p.bytes,
                        percent: p.percent,
                      }))}
                      layout="vertical"
                      margin={{ top: 5, right: 60, left: 10, bottom: 5 }}
                    >
                      <XAxis type="number" tickFormatter={(v) => formatBytes(v)} tick={{ fontSize: 11 }} />
                      <YAxis type="category" dataKey="name" tick={{ fontSize: 11 }} width={140} />
                      <RechartsTooltip
                        cursor={{ fill: theme.palette.action.hover }}
                        formatter={(value: number) => [formatBytes(value), 'Traffic']}
                        contentStyle={{
                          fontSize: 12,
                          borderRadius: 8,
                          backgroundColor: theme.palette.background.paper,
                          borderColor: theme.palette.divider,
                          color: theme.palette.text.primary,
                        }}
                        itemStyle={{ color: theme.palette.text.primary }}
                        labelStyle={{ color: theme.palette.text.secondary }}
                      />
                      <Bar dataKey="bytes" radius={[0, 4, 4, 0]} maxBarSize={20} onClick={(_data: any, idx: number) => handlePortClick(topPorts[idx])} style={{ cursor: 'pointer' }}>
                        {topPorts.map((_, idx) => (
                          <Cell key={idx} fill={RISKY_PORTS.has(Number(topPorts[idx].port)) ? '#EF9F27' : idx === 0 ? '#1D9E75' : `#1D9E75${Math.max(40, 99 - idx * 8)}`} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ChartContainer>
                </Box>
              )}
            </CardContent>
          </Card>
        </Box>
      )}

      {/* Sankey Flow Diagram sub-tab */}
      {subTab === 1 && (
        <SankeyChart groupBy={shownGroupBy} lens={lens} anomalyKeys={anomalyKeys} anomalyOnlyAtStart={anomalyOnlyAtStart} connectionId={lensConnectionId || undefined} />
      )}


      {/* VM Detail Dialog */}
      <Dialog open={!!selectedVM} onClose={() => setSelectedVM(null)} maxWidth="md" fullWidth>
        <DialogTitle sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            <i className="ri-computer-line" style={{ fontSize: 20 }} />
            {selectedVM?.vm_name || `VM ${selectedVM?.vmid}`}
            <Chip label={`ID ${selectedVM?.vmid}`} size="small" variant="outlined" sx={{ height: 20, fontSize: '0.7rem' }} />
          </Box>
          <IconButton size="small" onClick={() => setSelectedVM(null)}>
            <i className="ri-close-line" />
          </IconButton>
        </DialogTitle>
        <DialogContent>
          {selectedVM && (
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
              {/* Traffic summary */}
              <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 2, overflowWrap: 'anywhere' }}>
                <Card variant="outlined" sx={{ borderRadius: 2 }}>
                  <CardContent sx={{ p: 2, '&:last-child': { pb: 2 }, textAlign: 'center' }}>
                    <Typography variant="caption" color="text.secondary" fontWeight={600}>
                      <i className="ri-arrow-down-line" style={{ fontSize: 12, color: theme.palette.success.main }} /> {t('networkFlows.received')}
                    </Typography>
                    <Typography variant="h6" fontWeight={800} color="success.main">
                      {formatBytes(selectedVM.bytes_in)}
                    </Typography>
                  </CardContent>
                </Card>
                <Card variant="outlined" sx={{ borderRadius: 2 }}>
                  <CardContent sx={{ p: 2, '&:last-child': { pb: 2 }, textAlign: 'center' }}>
                    <Typography variant="caption" color="text.secondary" fontWeight={600}>
                      <i className="ri-arrow-up-line" style={{ fontSize: 12, color: theme.palette.warning.main }} /> {t('networkFlows.sent')}
                    </Typography>
                    <Typography variant="h6" fontWeight={800} color="warning.main">
                      {formatBytes(selectedVM.bytes_out)}
                    </Typography>
                  </CardContent>
                </Card>
              </Box>

              {/* Mini Time Series */}
              <Box>
                <Typography variant="subtitle2" fontWeight={700} sx={{ mb: 1 }}>
                  <i className="ri-line-chart-line" style={{ fontSize: 14, marginRight: 6 }} />
                  {t('networkFlows.bandwidthRate')} (1h)
                </Typography>
                {vmTsLoading ? (
                  <Box sx={{ display: 'flex', justifyContent: 'center', py: 3 }}><CircularProgress size={20} /></Box>
                ) : vmTimeSeries.length === 0 ? (
                  <Box sx={{ textAlign: 'center', py: 2, opacity: 0.4 }}>
                    <Typography variant="caption">{t('networkFlows.noTimeSeriesData')}</Typography>
                  </Box>
                ) : (
                  <Box sx={{ height: 160 }}>
                    <ChartContainer>
                      <AreaChart data={vmTimeSeries.map(p => ({ time: p.time * 1000, in: p.bytes_in || 0, out: p.bytes_out || 0 }))}>
                        <CartesianGrid strokeDasharray="3 3" stroke={theme.palette.divider} />
                        <XAxis dataKey="time" type="number" domain={['dataMin', 'dataMax']} tickFormatter={(v) => new Date(v).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} tick={{ fontSize: 10 }} />
                        <YAxis tickFormatter={(v) => `${formatBytes(v)}/s`} tick={{ fontSize: 10 }} width={70} />
                        <RechartsTooltip
                          labelFormatter={(v) => new Date(v as number).toLocaleTimeString()}
                          formatter={(value: number, name: string) => [`${formatBytes(value)}/s`, name === 'in' ? `↓ ${t('networkFlows.received')}` : `↑ ${t('networkFlows.sent')}`]}
                          contentStyle={{ fontSize: 11, borderRadius: 8, backgroundColor: theme.palette.background.paper, borderColor: theme.palette.divider, color: theme.palette.text.primary }}
                        />
                        <Area type="monotone" dataKey="in" stroke={theme.palette.success.main} fill={`${theme.palette.success.main}30`} strokeWidth={1.5} isAnimationActive={false} />
                        <Area type="monotone" dataKey="out" stroke={theme.palette.warning.main} fill={`${theme.palette.warning.main}30`} strokeWidth={1.5} isAnimationActive={false} />
                      </AreaChart>
                    </ChartContainer>
                  </Box>
                )}
              </Box>
            </Box>
          )}
        </DialogContent>
      </Dialog>

      {/* IP Pair Detail Dialog */}
      <Dialog open={!!selectedPair} onClose={() => setSelectedPair(null)} maxWidth="md" fullWidth PaperProps={{ sx: { borderRadius: 2 } }}>
        {selectedPair && (
          <>
            <DialogTitle sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', pb: 1 }}>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
                <i className="ri-arrow-left-right-line" style={{ fontSize: 20 }} />
                <Typography variant="h6" fontSize={16} fontWeight={700}>
                  {t('networkFlows.flowDetails')}
                </Typography>
              </Box>
              <IconButton size="small" onClick={() => setSelectedPair(null)}>
                <i className="ri-close-line" />
              </IconButton>
            </DialogTitle>
            <DialogContent>
              {/* Flow path */}
              <Box sx={{
                display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 2, p: 2, mb: 2,
                borderRadius: 1.5, bgcolor: theme.palette.action.hover,
              }}>
                <Box sx={{ textAlign: 'center' }}>
                  <Typography variant="caption" color="text.secondary" display="block">{t('networkFlows.source')}</Typography>
                  <Typography fontFamily="JetBrains Mono, monospace" fontWeight={700} fontSize={14} color="warning.main">
                    {selectedPair.src_ip}
                  </Typography>
                </Box>
                <i className="ri-arrow-right-line" style={{ fontSize: 20, color: theme.palette.text.secondary }} />
                <Box sx={{ textAlign: 'center' }}>
                  <Typography variant="caption" color="text.secondary" display="block">{t('networkFlows.destination')}</Typography>
                  <Typography fontFamily="JetBrains Mono, monospace" fontWeight={700} fontSize={14} color="success.main">
                    {selectedPair.dst_ip}
                  </Typography>
                </Box>
              </Box>

              {/* KPIs */}
              <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'repeat(2, minmax(0, 1fr))', sm: 'repeat(4, minmax(0, 1fr))' }, gap: 2, mb: 2, overflowWrap: 'anywhere' }}>
                <Box sx={{ p: 1.5, borderRadius: 1.5, bgcolor: theme.palette.action.hover }}>
                  <Typography variant="caption" color="text.secondary">{t('networkFlows.volume')}</Typography>
                  <Typography variant="h6" fontWeight={700} fontSize={16}>{formatBytes(selectedPair.bytes)}</Typography>
                </Box>
                <Box sx={{ p: 1.5, borderRadius: 1.5, bgcolor: theme.palette.action.hover }}>
                  <Typography variant="caption" color="text.secondary">{t('networkFlows.packets')}</Typography>
                  <Typography variant="h6" fontWeight={700} fontSize={16}>{selectedPair.packets.toLocaleString()}</Typography>
                </Box>
                <Box sx={{ p: 1.5, borderRadius: 1.5, bgcolor: theme.palette.action.hover }}>
                  <Typography variant="caption" color="text.secondary">{t('networkFlows.protocol')}</Typography>
                  <Typography variant="h6" fontWeight={700} fontSize={16}>{selectedPair.protocol.toUpperCase()}</Typography>
                </Box>
                <Box sx={{ p: 1.5, borderRadius: 1.5, bgcolor: theme.palette.action.hover }}>
                  <Typography variant="caption" color="text.secondary">{t('networkFlows.port')}</Typography>
                  <Typography variant="h6" fontWeight={700} fontSize={16}>{selectedPair.dst_port}</Typography>
                </Box>
              </Box>

              {/* Time Series */}
              <Box>
                <Typography variant="subtitle2" fontWeight={700} sx={{ mb: 1 }}>
                  <i className="ri-line-chart-line" style={{ fontSize: 14, marginRight: 6 }} />
                  {t('networkFlows.bandwidthRate')} (1h)
                </Typography>
                {pairTsLoading ? (
                  <Box sx={{ display: 'flex', justifyContent: 'center', py: 3 }}><CircularProgress size={20} /></Box>
                ) : pairTimeSeries.length === 0 ? (
                  <Box sx={{ textAlign: 'center', py: 2, opacity: 0.4 }}>
                    <Typography variant="caption">{t('networkFlows.noTimeSeriesData')}</Typography>
                  </Box>
                ) : (
                  <Box sx={{ height: 180 }}>
                    <ChartContainer>
                      <AreaChart data={pairTimeSeries.map(p => ({ time: p.time * 1000, bytes: p.bytes_in || 0 }))}>
                        <CartesianGrid strokeDasharray="3 3" stroke={theme.palette.divider} />
                        <XAxis dataKey="time" type="number" domain={['dataMin', 'dataMax']} tickFormatter={(v) => new Date(v).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} tick={{ fontSize: 10 }} />
                        <YAxis tickFormatter={(v) => formatBytes(v)} tick={{ fontSize: 10 }} width={60} />
                        <RechartsTooltip
                          labelFormatter={(v) => new Date(v as number).toLocaleTimeString()}
                          formatter={(value: number) => [formatBytes(value), 'Traffic']}
                          contentStyle={{ fontSize: 11, borderRadius: 8, backgroundColor: theme.palette.background.paper, borderColor: theme.palette.divider, color: theme.palette.text.primary }}
                        />
                        <Area type="monotone" dataKey="bytes" stroke={theme.palette.primary.main} fill={`${theme.palette.primary.main}30`} strokeWidth={1.5} />
                      </AreaChart>
                    </ChartContainer>
                  </Box>
                )}
              </Box>
            </DialogContent>
          </>
        )}
      </Dialog>

      {/* Port Detail Dialog */}
      <Dialog open={!!selectedPort} onClose={() => setSelectedPort(null)} maxWidth="sm" fullWidth PaperProps={{ sx: { borderRadius: 2 } }}>
        {selectedPort && (
          <>
            <DialogTitle sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', pb: 1 }}>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
                <i className="ri-router-line" style={{ fontSize: 20, color: primaryColor }} />
                <Typography variant="h6" fontSize={16} fontWeight={700}>
                  {selectedPort.service || `${selectedPort.port}/${selectedPort.protocol}`}
                </Typography>
                <Chip
                  label={`${selectedPort.port}/${selectedPort.protocol.toUpperCase()}`}
                  size="small"
                  variant="outlined"
                  sx={{ fontFamily: 'JetBrains Mono, monospace', fontSize: 11 }}
                />
              </Box>
              <IconButton size="small" onClick={() => setSelectedPort(null)}>
                <i className="ri-close-line" />
              </IconButton>
            </DialogTitle>
            <DialogContent>
              {/* KPI summary */}
              <Box sx={{ display: 'flex', gap: 2, mb: 2 }}>
                <Box sx={{ flex: 1, p: 1.5, borderRadius: 1.5, bgcolor: theme.palette.action.hover }}>
                  <Typography variant="caption" color="text.secondary">{t('networkFlows.totalTraffic')}</Typography>
                  <Typography variant="h6" fontWeight={700} fontSize={16}>{formatBytes(selectedPort.bytes)}</Typography>
                </Box>
                <Box sx={{ flex: 1, p: 1.5, borderRadius: 1.5, bgcolor: theme.palette.action.hover }}>
                  <Typography variant="caption" color="text.secondary">{t('networkFlows.packets')}</Typography>
                  <Typography variant="h6" fontWeight={700} fontSize={16}>{selectedPort.packets.toLocaleString()}</Typography>
                </Box>
                <Box sx={{ flex: 1, p: 1.5, borderRadius: 1.5, bgcolor: theme.palette.action.hover }}>
                  <Typography variant="caption" color="text.secondary">{t('networkFlows.shareOfTotal')}</Typography>
                  <Typography variant="h6" fontWeight={700} fontSize={16}>{selectedPort.percent.toFixed(1)}%</Typography>
                </Box>
              </Box>

              {/* IP pairs using this port */}
              <Typography variant="subtitle2" fontWeight={600} sx={{ mb: 1 }}>
                <i className="ri-arrow-left-right-line" style={{ fontSize: 14, marginRight: 6 }} />
                {t('networkFlows.communications')}
              </Typography>
              {portPairsLoading ? (
                <Box sx={{ display: 'flex', justifyContent: 'center', py: 3 }}>
                  <CircularProgress size={24} />
                </Box>
              ) : portPairs.length === 0 ? (
                <Box sx={{ textAlign: 'center', py: 3, opacity: 0.5 }}>
                  <Typography variant="body2">{t('networkFlows.waitingForData')}</Typography>
                </Box>
              ) : (
                <TableContainer>
                  <Table size="small" sx={flowTableSx}>
                    <TableHead>
                      <TableRow>
                        <TableCell sx={{ fontWeight: 600, fontSize: 12 }}>{t('networkFlows.source')}</TableCell>
                        <TableCell sx={{ fontWeight: 600, fontSize: 12 }}>{t('networkFlows.destination')}</TableCell>
                        <TableCell align="right" sx={{ fontWeight: 600, fontSize: 12 }}>{t('networkFlows.volume')}</TableCell>
                        <TableCell align="right" sx={{ fontWeight: 600, fontSize: 12 }}>%</TableCell>
                        <TableCell sx={{ fontWeight: 600, fontSize: 12, width: 100 }}></TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {portPairs.slice(0, 20).map((pair, i) => {
                        const pct = selectedPort.bytes > 0 ? (pair.bytes / selectedPort.bytes) * 100 : 0
                        return (
                          <TableRow key={i} hover>
                            <TableCell>
                              <Typography variant="body2" fontFamily="JetBrains Mono, monospace" fontSize={12}>
                                {pair.src_ip}
                              </Typography>
                            </TableCell>
                            <TableCell>
                              <Typography variant="body2" fontFamily="JetBrains Mono, monospace" fontSize={12}>
                                {pair.dst_ip}
                              </Typography>
                            </TableCell>
                            <TableCell align="right">
                              <Typography variant="body2" fontWeight={600} fontSize={12}>
                                {formatBytes(pair.bytes)}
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
                                value={Math.min(100, pct)}
                                sx={{
                                  height: 6,
                                  borderRadius: 3,
                                  bgcolor: theme.palette.action.hover,
                                  '& .MuiLinearProgress-bar': { borderRadius: 3 },
                                }}
                              />
                            </TableCell>
                          </TableRow>
                        )
                      })}
                    </TableBody>
                  </Table>
                </TableContainer>
              )}
            </DialogContent>
          </>
        )}
      </Dialog>

      {/* Configure sFlow Dialog */}
      <Dialog sx={netDialog} open={configDialogOpen} onClose={() => setConfigDialogOpen(false)} maxWidth="sm" fullWidth>
        <DialogTitle sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <i className="ri-settings-3-line" style={{ fontSize: 20 }} />
          {t('networkFlows.configureSflowTitle')}
        </DialogTitle>
        <DialogContent>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
            {t('networkFlows.configureSflowDesc')}
          </Typography>
          <TextField
            fullWidth
            size="small"
            label={t('networkFlows.collectorTarget')}
            value={collectorTarget}
            onChange={(e) => setCollectorTarget(e.target.value)}
            placeholder="10.0.0.1:6343"
            helperText={t('networkFlows.collectorTargetHelp')}
            InputProps={{ sx: { fontFamily: 'monospace' } }}
            sx={{ mb: 2 }}
          />
          <NumericTextField
            fullWidth
            size="small"
            type="number"
            label={t('networkFlows.sampling')}
            value={samplingRate}
            onChange={setSamplingRate}
            fallback={512}
            min={SFLOW_MIN_SAMPLING}
            InputProps={{ sx: { fontFamily: 'monospace' } }}
          />
          <Box sx={{ mt: 1, p: 1.5, borderRadius: 1, bgcolor: 'action.hover' }}>
            <Typography variant="caption" color="text.secondary" display="block" sx={{ mb: 0.5 }}>
              <i className="ri-information-line" style={{ fontSize: 12, marginRight: 4 }} />{' '}
              {t.rich('networkFlows.samplingRateInfo', { rate: samplingRate, strong: (chunks) => <strong>{chunks}</strong> })}
            </Typography>
            <Typography variant="caption" color="text.secondary" display="block">
              {samplingRate <= 128 && t('networkFlows.samplingVeryHigh')}
              {samplingRate > 128 && samplingRate <= 256 && t('networkFlows.samplingHigh')}
              {samplingRate > 256 && samplingRate <= 512 && t('networkFlows.samplingBalanced')}
              {samplingRate > 512 && samplingRate <= 1024 && t('networkFlows.samplingLight')}
              {samplingRate > 1024 && t('networkFlows.samplingVeryLight')}
            </Typography>
          </Box>
          <Alert severity="info" icon={<i className="ri-shield-check-line" />} sx={{ mt: 2 }}>
            {t('networkFlows.collectorFirewallHint')}
          </Alert>
          <Box sx={{ mt: 2 }}>
            <Typography variant="caption" fontWeight={600} sx={{ mb: 0.5, display: 'block' }}>
              {t('networkFlows.nodesToConfigure')}
            </Typography>
            {configSingleNode ? (
              <Chip
                label={`${configSingleNode.node} (${configSingleNode.ip})`}
                size="small"
                color="primary"
                variant="outlined"
                sx={{ height: 24, fontSize: '0.75rem' }}
              />
            ) : (
              nodeAgents.filter(n => n.hasOvs && !n.sflowConfigured).map(n => (
                <Chip
                  key={n.ip}
                  label={`${n.node} (${n.ip})`}
                  size="small"
                  variant="outlined"
                  sx={{ mr: 0.5, mb: 0.5, height: 24, fontSize: '0.75rem' }}
                />
              ))
            )}
          </Box>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setConfigDialogOpen(false)}>{t('common.cancel')}</Button>
          <Button
            variant="contained"
            disabled={!collectorTarget || configuringNodes}
            startIcon={configuringNodes ? <CircularProgress size={16} color="inherit" /> : <i className="ri-play-circle-line" />}
            onClick={handleConfigureNodes}
          >
            {configSingleNode ? t('networkFlows.configure') : t('networkFlows.configureAll')}
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  )
}
