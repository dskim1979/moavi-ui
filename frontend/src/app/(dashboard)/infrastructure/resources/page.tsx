'use client'

import { useEffect, useState, useMemo, useRef } from 'react'

import { useRouter, useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { useLocale, useTranslations } from 'next-intl'
import { getDateLocale } from '@/lib/i18n/date'
import EnterpriseGuard from '@/components/guards/EnterpriseGuard'
import ProviderTenantGuard from '@/components/guards/ProviderTenantGuard'
import { Features } from '@/contexts/LicenseContext'
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  IconButton,
  Stack,
  Typography,
  Tooltip,
} from '@mui/material'

import { PageSkeleton } from '@/components/skeletons'

import { usePageTitle } from '@/contexts/PageTitleContext'
import { useResourceData } from './hooks/useResourceData'
import { useHistoryWindow } from './hooks/useHistoryWindow'
import { usePlanningAssumptions } from './hooks/usePlanningAssumptions'
import { useAiReading } from './hooks/useAiReading'
import type { ForecastInsights } from '@/lib/resources/forecastInsights'
import type { OptimizationPlan } from '@/lib/resources/optimizationPlan'
import { calculateImprovedPredictions } from './algorithms/improvedPrediction'
import { calculateHealthScoreWithDetails } from './algorithms/healthScore'
import {
  buildActionItems,
  computeClusterRunway,
  type ActionItem,
  type ActionSection,
} from './algorithms/capacityPlanning'

import { RefreshIcon } from './components/icons'
import { overprovisioningFromPolicy, policyLine, usageColLabel, type RsResult } from '@/lib/moavi/rightsizing/model'
import PredictiveAlertsCard from './components/PredictiveAlertsCard'
import ProjectionChart from './components/ProjectionChart'
import GreenMetricsCard from './components/GreenMetricsCard'
import ClusterSelector from './components/ClusterSelector'
import NetworkIoCard from './components/NetworkIoCard'
import VmDetailDrawer from './components/VmDetailDrawer'
import ActionList from './components/cockpit/ActionList'
import ClusterCapacityTable from './components/cockpit/ClusterCapacityTable'
import NodeHeatmap from './components/cockpit/NodeHeatmap'
import StoragePoolsTable from './components/cockpit/StoragePoolsTable'
import TopConsumersCard from './components/cockpit/TopConsumersCard'
import CapacitySimulator from './components/cockpit/CapacitySimulator'
import ForecastInsightsCard from './components/cockpit/ForecastInsightsCard'
import OptimizationPlanCard from './components/cockpit/OptimizationPlanCard'
import SavingsStrip from './components/savings/SavingsStrip'
import RightsizingTable from './components/savings/RightsizingTable'
import AllocationCard from './components/savings/AllocationCard'
import { BareSections, SectionCard } from './components/cockpit/ui'
import * as styles from './overviewStyles'
import ScoreDrawer from './components/savings/ScoreDrawer'
import { computeRecoverable } from './algorithms/rightsizing'
import type { VmIdentity } from './types'

type Detail = 'clusters' | 'nodes' | 'pools'
type Target = ActionSection | 'rightsizing' | 'allocation' | 'green' | 'efficiency' | 'todo'

const legacyTargets: Record<string, Target> = {
  simulation: 'simulator', ai: 'todo', efficiency: 'efficiency', sustainability: 'green', capacity: 'savings',
}

type Focus = { section: Target; key?: string; nonce: number }

// Mount inside both guards so a late license/tenant response cannot lose a deep link.
function ScrollToTarget({ focus }: { focus: Focus | null }) {
  useEffect(() => {
    if (!focus) return
    const card = document.getElementById(`cockpit-${focus.section}`)
    if (!card) return
    const row = card.querySelector<HTMLElement>('[data-focused="true"]')
    const target = row ?? card
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    target.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: row ? 'center' : 'start' })
    if (!row) {
      const pulse = card.animate?.([{ outlineColor: 'currentColor' }, { outlineColor: 'transparent' }], {
        duration: reduced ? 0 : 2400,
      })
      return () => pulse?.cancel()
    }
  }, [focus])

  return null
}

export default function ResourcesPage() {
  const t = useTranslations()
  const locale = useLocale()
  const dateLocale = getDateLocale(locale)
  const { setPageInfo } = usePageTitle()
  const router = useRouter()
  const searchParams = useSearchParams()

  const [selectedConnection, setSelectedConnection] = useState('all')
  const [drawerVm, setDrawerVm] = useState<VmIdentity | null>(null)
  const [scoreOpen, setScoreOpen] = useState(false)
  const [expanded, setExpanded] = useState({ clusters: false, nodes: false, pools: false })
  const [todoOpen, setTodoOpen] = useState(true)
  const [aiScope, setAiScope] = useState<string | null>(null)
  const [simOpen, setSimOpen] = useState(false)
  const [historyDays, setHistoryDays] = useHistoryWindow()
  const [assumptions, setAssumptions] = usePlanningAssumptions()
  const tabParam = searchParams?.get('tab') ?? null
  const [aiIntro, setAiIntro] = useState(tabParam === 'ai')

  const {
    loading, error, kpis, trends, trendsPeriod, historyAvailableDays,
    topCpuVms, topRamVms, green, greenConfigured, greenDisplay, overprovisioning,
    networkMetrics, connections, thresholds, storagePools, healthScoreHistory,
    clusters, nodes, stoppedAllocation, largestStopped,
    loadData,
  } = useResourceData(selectedConnection === 'all' ? undefined : selectedConnection, historyDays)

  useEffect(() => {
    setPageInfo(t('navigation.resources'), t('dashboard.widgets.resources'), 'ri-pie-chart-fill')
    return () => setPageInfo('', '', '')
  }, [setPageInfo, t])

  // A deep link can reveal the invitation, but only a click enables either SWR key.
  const scopeId = selectedConnection === 'all' ? undefined : selectedConnection
  const scope = JSON.stringify([selectedConnection, locale])
  const aiOpen = aiScope === scope && Boolean(kpis)
  const forecast = useAiReading<ForecastInsights>('/api/v1/resources/forecast-insights', scopeId, aiOpen)
  const plan = useAiReading<OptimizationPlan>('/api/v1/resources/optimization-plan', scopeId, aiOpen)
  const compact = todoOpen && !aiOpen

  const nonce = useRef(0)
  const [focus, setFocus] = useState<Focus | null>(null)
  const [simulatorPreset, setSimulatorPreset] = useState<{ clusterId?: string; nonce: number } | null>(null)

  const jump = (section: Target, key?: string) => setFocus({ section, key, nonce: ++nonce.current })
  const openAction = ({ target: { section, key } }: ActionItem) => {
    if (section === 'simulator') {
      updateLink('simulation')
      setSimOpen(true)
      setExpanded(prev => ({ ...prev, clusters: true }))
      setSimulatorPreset({ clusterId: key, nonce: ++nonce.current })
    } else if (section !== 'savings') {
      setExpanded(prev => ({ ...prev, [section]: true }))
    }
    jump(section, key)
  }

  const firstLoad = loading && !kpis
  const hasOverview = Boolean(kpis && (clusters.length || kpis.vms.total || kpis.cpu.total || kpis.ram.total || kpis.storage.total))
  const lastLink = useRef<string | null>(null)
  useEffect(() => {
    if (firstLoad || lastLink.current === tabParam) return
    lastLink.current = tabParam
    if (!tabParam || !Object.hasOwn(legacyTargets, tabParam)) return
    if (tabParam === 'simulation') {
      setSimOpen(true)
      setExpanded(prev => ({ ...prev, clusters: true }))
    }
    if (tabParam === 'ai') {
      setTodoOpen(true)
      setAiIntro(true)
    }
    jump(legacyTargets[tabParam])
  }, [tabParam, firstLoad])

  // Keep shared links working without replaying the deep-link scroll after local actions.
  function updateLink(next: 'ai' | 'simulation' | null) {
    if (next === tabParam) return
    const url = new URL(window.location.href)
    if (next) url.searchParams.set('tab', next)
    else url.searchParams.delete('tab')
    lastLink.current = next
    router.replace(url.pathname + url.search + url.hash, { scroll: false })
  }

  function toggleSimulation() {
    updateLink(simOpen ? (aiOpen ? 'ai' : null) : 'simulation')
    if (!simOpen) setExpanded(prev => ({ ...prev, clusters: true }))
    setSimulatorPreset(null)
    setSimOpen(!simOpen)
  }

  function toggleAi() {
    setAiIntro(false)
    setAiScope(aiOpen ? null : scope)
    setTodoOpen(true)
    updateLink(aiOpen ? (simOpen ? 'simulation' : null) : 'ai')
  }

  const rowFocus = (section: Detail) => focus?.section === section && focus.key ? { key: focus.key, nonce: focus.nonce } : null

  // Forecast with the thresholds configured in the settings, not the defaults.
  const { projectedTrends, alerts } = useMemo(() => {
    if (!kpis || trends.length === 0) return { projectedTrends: [], alerts: [] }
    return calculateImprovedPredictions(kpis, trends, thresholds, undefined, dateLocale)
  }, [kpis, trends, thresholds, dateLocale])

  const { healthScore, healthBreakdown } = useMemo(() => {
    if (!kpis) return { healthScore: 0, healthBreakdown: null }
    const result = calculateHealthScoreWithDetails(kpis, alerts, thresholds)
    return { healthScore: result.score, healthBreakdown: result.breakdown }
  }, [kpis, alerts, thresholds])

  const runways = useMemo(() => clusters.map(c => computeClusterRunway(c, thresholds, historyDays)), [clusters, thresholds, historyDays])
  const actions = useMemo(
    () => buildActionItems({ clusters, runways, nodes, pools: storagePools, stopped: stoppedAllocation, thresholds }),
    [clusters, runways, nodes, storagePools, stoppedAllocation, thresholds],
  )
  const multiCluster = clusters.length > 1
  // MOAVI: 줄일 수 있는 VM 은 판단 정책으로 (사용 기록의 평균·p95·최대) — 회수량 카드·표·할당 현황·보고서가 같은 결과
  const [policyRs, setPolicyRs] = useState<RsResult | null>(null)
  useEffect(() => {
    let live = true
    const q = selectedConnection === 'all' ? '' : `?connectionId=${encodeURIComponent(selectedConnection)}`
    fetch(`/api/v1/moavi/rightsizing${q}`, { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .then(j => { if (live) setPolicyRs(j?.results ? j : null) })
      .catch(() => { if (live) setPolicyRs(null) })
    return () => { live = false }
  }, [selectedConnection, kpis])
  const sized = useMemo(() => (overprovisioning && policyRs ? overprovisioningFromPolicy(overprovisioning, policyRs.results) : overprovisioning), [overprovisioning, policyRs])
  const policyNote = policyRs ? policyLine(policyRs.policy, policyRs.mode, locale === 'en') : undefined
  const useLabel = policyRs ? usageColLabel(policyRs.policy, policyRs.mode, locale === 'en') : undefined
  const rightsizingHref = `/infrastructure/resources/rightsizing${selectedConnection === 'all' ? '' : `?connectionId=${encodeURIComponent(selectedConnection)}`}`
  const recoverable = useMemo(() => computeRecoverable(sized), [sized])

  const details = [
    { key: 'clusters', title: t('resources.cockpit.clusters'), icon: 'ri-server-line', count: clusters.length,
      table: <ClusterCapacityTable clusters={clusters} nodes={nodes} runways={runways} thresholds={thresholds} focus={rowFocus('clusters')} /> },
    { key: 'nodes', title: t('resources.cockpit.nodeMap'), icon: 'ri-grid-line', count: nodes.length,
      table: <NodeHeatmap nodes={nodes} thresholds={thresholds} showClusters={multiCluster} focus={rowFocus('nodes')} /> },
    { key: 'pools', title: t('resources.cockpit.pools'), icon: 'ri-database-2-line', count: storagePools.length,
      table: <StoragePoolsTable pools={storagePools} nodes={nodes} thresholds={thresholds} showClusters={multiCluster} focus={rowFocus('pools')} /> },
  ] as const

  const reportQuery = selectedConnection === 'all' ? '' : `?connectionId=${encodeURIComponent(selectedConnection)}`
  const reportHref = `/api/v1/resources/report${reportQuery}`

  return (
    <ProviderTenantGuard>
      <EnterpriseGuard requiredFeature={Features.GREEN_METRICS} featureName={t('resources.greenMetricsFeature')}>
        <Box sx={styles.overviewStyles}>
          {error && <Alert severity="error" sx={{ mb: 3 }}>{error}</Alert>}

          {firstLoad ? (
            <PageSkeleton />
          ) : (
            <>
              <Stack direction="row" flexWrap="wrap" alignItems="center" gap="9px" sx={styles.toolbar}>
                <Typography component="h1" sx={{ fontSize: 24, fontWeight: 800, mr: 'auto' }}>{t('navigation.resources')}</Typography>
                <ClusterSelector connections={connections} value={selectedConnection} onChange={id => {
                  setSelectedConnection(id)
                  setAiScope(null)
                  if (tabParam === 'ai') setAiIntro(true)
                  setSimulatorPreset(null)
                  setFocus(null)
                }} />
                <Tooltip title={t('common.refresh')} arrow>
                  <span>
                    <IconButton aria-label={t('common.refresh')} onClick={loadData} disabled={loading} color="primary"
                      sx={{ border: 1, borderColor: 'divider', borderRadius: '8px', width: 37, height: 37 }}>
                      {loading ? <CircularProgress size={18} /> : <RefreshIcon />}
                    </IconButton>
                  </span>
                </Tooltip>
                {/* MOAVI: 줄일 수 있는 VM 판단 정책 — 눈에 띄게 보고서 만들기 앞에, 누르면 정책 편집 창까지 열림 */}
                <Button component={Link} href={`${rightsizingHref}${rightsizingHref.includes('?') ? '&' : '?'}edit=1`} variant="outlined"
                  startIcon={<i className="ri-equalizer-line" />} title={locale === 'en' ? 'Policy that decides which VMs can be resized — reports use it too' : '줄일 수 있는 VM 을 판단하는 정책 — 보고서도 이 정책으로'}>
                  {locale === 'en' ? 'Sizing policy' : '판단 정책'}
                </Button>
                <Button component="a" href={reportHref} download variant="outlined" disabled={loading || !kpis}
                  startIcon={<i className="ri-file-chart-line" />} aria-label={t('resources.exportPdf')} title={t('resources.rightsizing.reportHint')}>
                  {t('resources.overview.report')}
                </Button>
                <Button variant="contained" startIcon={<i className="ri-flask-line" />} aria-expanded={simOpen}
                  onClick={toggleSimulation}>
                  {simOpen ? t('resources.overview.closeSimulation') : t('resources.cockpit.tabs.simulation')}
                </Button>
              </Stack>

              <SavingsStrip data={sized} recoverable={recoverable} stopped={stoppedAllocation} largestStopped={largestStopped}
                kpis={hasOverview ? kpis : null} healthScore={healthScore} history={healthScoreHistory} toHandle={actions.length}
                greenConfigured={greenConfigured} green={greenConfigured ? green : null} display={greenDisplay} onJump={jump}
                onOpenScore={() => setScoreOpen(true)} onOpenVm={setDrawerVm} />

              {simOpen && (
                <CapacitySimulator key={simulatorPreset?.nonce ?? selectedConnection}
                  initialScenario={simulatorPreset ? { addVms: 0, loseLargestNode: true, addNodes: 0 } : undefined}
                  clusters={clusters} nodes={nodes} thresholds={thresholds} assumptions={assumptions}
                  onAssumptionsChange={setAssumptions} initialClusterId={simulatorPreset?.clusterId ?? scopeId}
                  onClose={toggleSimulation} />
              )}

              <Box sx={compact ? styles.first : styles.expanded}>
                <ActionList noData={!hasOverview} items={actions} onOpen={openAction} open={todoOpen}
                  onToggle={() => {
                    if (todoOpen) {
                      setAiScope(null)
                      setAiIntro(false)
                      if (tabParam === 'ai') updateLink(simOpen ? 'simulation' : null)
                    }
                    setTodoOpen(!todoOpen)
                  }}
                  aiOpen={aiOpen} aiDisabled={!kpis} onToggleAi={toggleAi}>
                  {aiIntro && !aiOpen && <Alert severity="info"><strong>{t('resources.cockpit.tabs.ai')}</strong> · {t('resources.overview.aiHint')}</Alert>}
                  {aiOpen && (
                    <Stack gap="12px" sx={{ p: '12px', bgcolor: 'action.hover' }}>
                      <ForecastInsightsCard insights={forecast.reading} loading={forecast.loading} failed={forecast.failed}
                        onRegenerate={() => void forecast.regenerate()} nodes={nodes} isAllScope={selectedConnection === 'all'} />
                      <OptimizationPlanCard plan={plan.reading} loading={plan.loading} failed={plan.failed}
                        onRegenerate={() => void plan.regenerate()} onOpenVm={setDrawerVm} />
                    </Stack>
                  )}
                </ActionList>
                <ProjectionChart data={projectedTrends} loading={loading} period={trendsPeriod}
                  windowDays={historyDays} availableDays={historyAvailableDays} onWindowDaysChange={setHistoryDays} compact={compact}>
                  {compact && <PredictiveAlertsCard alerts={alerts} loading={loading} compact />}
                </ProjectionChart>
                {!compact && <PredictiveAlertsCard alerts={alerts} loading={loading} />}
              </Box>

              <GreenMetricsCard green={green} greenConfigured={greenConfigured} display={greenDisplay} loading={loading} />
              <Box sx={styles.sizing}>
                <RightsizingTable data={sized} loading={loading} onOpenVm={setDrawerVm} policyNote={policyNote} moreHref={rightsizingHref} useLabel={useLabel} />
                <AllocationCard data={sized} recoverable={recoverable} loading={loading} />
              </Box>
              <Box id="cockpit-efficiency" sx={styles.efficiency}>
                <TopConsumersCard topCpu={topCpuVms} topRam={topRamVms} thresholds={thresholds} onOpenVm={setDrawerVm} />
                <NetworkIoCard metrics={networkMetrics} loading={loading} />
              </Box>

              {details.map(({ key, title, icon, count, table }) => (
                <SectionCard key={key} id={`cockpit-${key}`} title={title} icon={icon} flush
                  subtitle={t('resources.overview.count', { count })} open={expanded[key]}
                  onToggle={() => setExpanded(prev => ({ ...prev, [key]: !prev[key] }))}>
                  <BareSections>{table}</BareSections>
                </SectionCard>
              ))}

              <ScrollToTarget focus={focus} />
              <VmDetailDrawer vm={drawerVm} onClose={() => setDrawerVm(null)} />
              <ScoreDrawer open={scoreOpen} onClose={() => setScoreOpen(false)} score={healthScore} kpis={kpis} alerts={alerts} breakdown={healthBreakdown} history={healthScoreHistory} />
            </>
          )}
        </Box>
      </EnterpriseGuard>
    </ProviderTenantGuard>
  )
}
