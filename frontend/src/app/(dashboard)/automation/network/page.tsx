'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'

import {
  Alert, Box, Button, Card, Dialog, Divider, FormControl, IconButton, InputLabel, Menu, MenuItem,
  Select, useTheme, alpha
} from '@mui/material'

import { usePageTitle } from "@/contexts/PageTitleContext"
import EnterpriseGuard from '@/components/guards/EnterpriseGuard'
import ProviderTenantGuard from '@/components/guards/ProviderTenantGuard'
import { Features, useLicense } from '@/contexts/LicenseContext'
import { usePVEConnections } from '@/hooks/useConnections'
import { useSWRFetch } from '@/hooks/useSWRFetch'
import { useFirewallData, Connection } from '@/hooks/useFirewallData'
import { useVMFirewallRules } from '@/hooks/useVMFirewallRules'
import { useGroupUsage } from '@/hooks/useGroupUsage'
import { useHostFirewallRules } from '@/hooks/useHostFirewallRules'

import DashboardTab, { type GuestFilter } from './components/DashboardTab'
import { MICROSEG_SUBTABS, readStoredSubTab, type MicrosegSubTab, type ObservationFocus } from './components/microseg/microsegTabTypes'
import RulesTab from './components/RulesTab'
import ObjectsTab from './components/ObjectsTab'
import SecurityGroupsPanel from './components/rules/SecurityGroupsPanel'
import LoggingTab from './components/LoggingTab'
import MicrosegTab from './components/microseg/MicrosegTab'
import MoaviDriftNotice, { DriftTabLabel } from '@/components/moavi/enterprise/network/MoaviDriftNotice'
import { MonitoringShortcuts, TabActions } from '@/components/moavi/enterprise/network/overview/Overview'
import { useCollectionSettings } from '@/components/moavi/enterprise/network/overview/useCollectionSettings'
import { linkedView, type View } from '@/components/moavi/enterprise/network/overview/model'
import MoaviEnterpriseModule, { type MoaviModuleGroup } from '@/components/moavi/enterprise/MoaviEnterpriseModule'
import MoaviAnomalyTab from '@/components/moavi/enterprise/network/traffic/MoaviAnomalyTab'
import FlowsTab from './components/flows/FlowsTab'
import ClusterGroupProbe from './components/microseg/ClusterGroupProbe'
import { entryOf, selectionAfterDissociation, selectorEntries, sharedConnections, visible } from './components/microseg/clusterModel'
import { ConnectionKindsContext, ConnectionsLabel, useConnectionKinds } from './components/microseg/ConnectionGlyph'
import { MicrosegWriteContext, useCanManageMicroseg } from './components/microseg/microsegAccess'
import MoaviZoneTable from '@/components/moavi/enterprise/network/rules/MoaviZoneTable'
import { connectionOfVm, parseNetworkLink, pickConnection, readStoredConnection, storeConnection, TAB } from './networkLink'

/* ═══════════════════════════════════════════════════════════════════════════
   MAIN PAGE, 8 tabs: Dashboard, Micro-segmentation, Network flows (sFlow licence), Firewalling, Logging, Security Groups,
   IP Sets, Aliases (order = NETWORK_TABS; each Tab carries its index, so the flows tab can be missing)
═══════════════════════════════════════════════════════════════════════════ */


// MOAVI: 탭 8개 + 마이크로세그·흐름 안의 하위 탭을 묶음 4개(현황 · 트래픽 · 마이크로세그 · 방화벽)로
//  틀의 탭 값: 보통 탭은 원래 번호(TAB), 마이크로세그 하위 탭은 100 + 순서, 흐름 하위 탭은 200 + 순서
const MS_BASE = 100
const FLOW_BASE = 200
/** MOAVI 객체 · 설정 > 영역 (읽기만 하는 영역 표) */
const ZONES_TAB = 90

export default function NetworkAutomationPage() {
  const theme = useTheme()
  const { setPageInfo } = usePageTitle()
  const t = useTranslations()
  const nt = useTranslations('networkView')
  const { isEnterprise, hasFeature } = useLicense()
  const flowsLicensed = hasFeature(Features.SFLOW_MONITORING)

  // ── State ──
  // A link (?tab, ?sub, ?connection, ?vm) decides the tab, the sub-tab and the connection the page opens on; read once.
  const params = useSearchParams()
  const [link] = useState(() => parseNetworkLink(params))
  const [initialView, setInitialView] = useState<View | undefined>(() => linkedView(params?.get('tab'), params?.get('sub'), link.vm))
  const [chosenTab, setActiveTab] = useState(initialView ? TAB.dashboard : link.tab ?? 0)
  const [action, setAction] = useState<'guide'>()
  const collection = useCollectionSettings()
  const [header, setHeader] = useState<HTMLDivElement | null>(null)
  const [tools, setTools] = useState<'zone' | 'vm' | 'plan' | 'preflight'>()
  const [target, setTarget] = useState(link.vm)
  // A link to the flows tab without the sFlow licence opens the Dashboard.
  const activeTab = chosenTab === TAB.flows && !flowsLicensed ? TAB.dashboard : chosenTab
  const [rulesSubTab, setRulesSubTab] = useState(0)
  // The connection picked in the selector; until then the link's, the one remembered in the browser, or the first.
  const [pickedConnection, setPickedConnection] = useState('')
  const [storedConnection] = useState(readStoredConnection)
  // Set by a line of the Dashboard's "To do" list, for the tab it opens; dropped on any other tab change.
  const [guestFilter, setGuestFilter] = useState<GuestFilter | null>(null)
  const [microsegSubTab, setMicrosegSubTab] = useState<MicrosegSubTab | null>(link.sub)
  const [observationFocus, setObservationFocus] = useState<ObservationFocus | null>(null)
  // MOAVI: 묶음 틀이 그리는 하위 탭 — 마이크로세그(마지막에 본 것 기억)·흐름
  const [msSub, setMsSub] = useState<MicrosegSubTab>(() => {
    const sub = link.sub ?? readStoredSubTab()
    return !sub || sub === 'overview' ? 'policy' : sub
  })
  const [flowSub, setFlowSub] = useState(0)
  const [moreAnchor, setMoreAnchor] = useState<HTMLElement | null>(null)
  const [mapAnomalyOnly, setMapAnomalyOnly] = useState(false)
  const [anomalyTarget, setAnomalyTarget] = useState<{ id: string; vmid?: number }>()
  const [records, setRecords] = useState(false)
  const one = useTranslations('networkOne')
  const changeTab = (tab: number) => {
    setAnomalyTarget(undefined)
    setTools(undefined)
    setAction(undefined)
    setInitialView(undefined)
    setTarget(null)
    setMapAnomalyOnly(false)
    setRecords(false)
    setActiveTab(tab)
    setGuestFilter(null)
    setMicrosegSubTab(null)
    setObservationFocus(null)
  }

  const openMicroseg = (subTab?: MicrosegSubTab, focus?: ObservationFocus) => {
    if (subTab === 'overview') { changeTab(TAB.dashboard); setInitialView('zone'); return }
    changeTab(TAB.microseg)
    setMicrosegSubTab(subTab ?? null)
    if (subTab) setMsSub(subTab)
    setObservationFocus(focus ?? null)
  }

  // ── Connections ──
  const { data: connectionsData } = usePVEConnections()
  const connections: Connection[] = useMemo(() => (isEnterprise ? (connectionsData?.data || []) : []), [isEnterprise, connectionsData])

  // A ?vm= link without ?connection=: the connection holding that guest, from the inventory the app keeps cached
  // server side (no Proxmox call when it is warm). Nothing is selected while it is read, so no other connection's
  // data is computed meanwhile; a refusal or a guest found nowhere falls back to the usual choice.
  const vmLookup = isEnterprise && link.vm !== null && !link.connection && !pickedConnection
  const { data: inventory, error: inventoryError } = useSWRFetch(vmLookup ? '/api/v1/inventory' : null, { revalidateOnFocus: false, dedupingInterval: 60000 })
  const vmConnection = vmLookup && inventory && link.vm !== null ? connectionOfVm(inventory, link.vm) : null
  const waitingForVm = vmLookup && !inventory && !inventoryError
  const selectedConnection = pickedConnection
    || (waitingForVm ? '' : pickConnection(connections, [link.connection, vmConnection, storedConnection]))
  // The live ?vm= (the Overview drops it from the address once the admin picks or clears a target).
  const linkedVm = params?.get('vm') ?? null

  // ── Groups of connections sharing one micro-segmentation policy ──
  // On the Dashboard and Micro-segmentation tabs (both show the whole policy), the clusters of one group are one entry
  // of the selector, valued with the group's anchor: the same entry stays selected from one of them to the other. Each
  // connection's group is read once (a page with a single connection reads none); the other tabs keep the plain list.
  const [groups, setGroups] = useState<Record<string, string[]>>({})
  const reportGroup = useCallback((id: string, ids: string[]) => {
    setGroups(prev => (prev[id]?.join() === ids.join() ? prev : { ...prev, [id]: ids }))
  }, [])
  const groupsShown = (activeTab === TAB.microseg || activeTab === TAB.dashboard) && connections.length > 1
  const selectorItems = useMemo(
    () => (groupsShown ? selectorEntries(connections, groups) : connections.map(c => ({ value: c.id, label: c.name, ids: [c.id] }))),
    [groupsShown, connections, groups],
  )
  const selectorValue = (selectedConnection && entryOf(selectorItems, selectedConnection)?.value) || selectedConnection
  // The connection the page is on left its group: stay on the group (a cluster that remains), not on its own new policy.
  const followGroup = useCallback((left: string, remaining: string[]) => {
    const next = selectionAfterDissociation(selectedConnection, left, remaining, connections)
    if (next !== selectedConnection) setPickedConnection(next)
  }, [selectedConnection, connections])
  const groupedConnections = useMemo(() => sharedConnections(groups), [groups])
  // Cluster or standalone node, and its state, for the glyphs of the selector and of the cluster chips: read once.
  const connectionIds = useMemo(() => connections.map(c => c.id), [connections])
  const connectionKinds = useConnectionKinds(connectionIds, true)

  // ── Data hooks ──
  const {
    aliases, ipsets, securityGroups, clusterOptions, clusterRules,
    nodeOptions, firewallMode, nodesList, nodeStatus,
    loading, loadError, reload: loadFirewallData, setClusterRules, setClusterOptions,
  } = useFirewallData(isEnterprise ? selectedConnection || null : null, isEnterprise)

  const {
    vmFirewallData, loadingVMRules, vmRulesError, guestsNotScanned, loadVMFirewallData, loadGuestRules, reloadVMFirewallRules, setVMFirewallData,
  } = useVMFirewallRules(isEnterprise ? selectedConnection || null : null)
  const enterpriseConnection = isEnterprise ? selectedConnection || null : null

  // Which guests carry which security group: read by the server (bounded there), only once this tab is shown.
  const {
    usage: groupUsage, loading: groupUsageLoading, reload: reloadGroupUsage, check: checkGroupUsage,
  } = useGroupUsage(enterpriseConnection, activeTab === TAB.groups)

  const {
    hostRulesByNode, hostRulesError, setHostRulesByNode,
  } = useHostFirewallRules(enterpriseConnection, nodesList)

  // The firewall tabs write with node.manage on the connection, like the micro-segmentation: a read-only user sees
  // every write control of Firewalling, Aliases, IP Sets and Security Groups disabled, with the reason (WriteTip).
  const canWriteFirewall = useCanManageMicroseg(selectedConnection)

  // ── Derived values ──
  const currentOptions = firewallMode === 'cluster' ? clusterOptions : nodeOptions
  const totalRules = clusterRules.length + securityGroups.reduce((acc, g) => acc + (g.rules?.length || 0), 0)
  const totalIPSetEntries = ipsets.reduce((acc, s) => acc + (s.members?.length || 0), 0)
  const firewallLoadError = [...new Set([loadError, hostRulesError, vmRulesError].filter(Boolean))].join(' · ')

  // ── Effects ──
  // No summary strip or alert above the tabs any more: a broken backend must still leave a trace to diagnose.
  useEffect(() => {
    if (selectedConnection && firewallLoadError) console.error('Network security: firewall data could not be loaded:', firewallLoadError)
  }, [selectedConnection, firewallLoadError])

  useEffect(() => {
    setPageInfo(t('network.title'), t('microseg.subtitle'), 'ri-shield-flash-fill')
    return () => setPageInfo('', '', '')
  }, [setPageInfo, t])

  // The connection shown is remembered: a reopen of the page starts on it, not on the first connection.
  useEffect(() => {
    if (selectedConnection) storeConnection(selectedConnection)
  }, [selectedConnection])

  useEffect(() => {
    setVMFirewallData([])
    setHostRulesByNode({})
  }, [selectedConnection, setVMFirewallData, setHostRulesByNode])

  // A standalone node has no cluster firewall: Firewalling opens on its host rules instead.
  const shownRulesSubTab = firewallMode === 'standalone' && rulesSubTab === 0 ? 1 : rulesSubTab

  // The guest list (firewall state, VLANs, tags) on Firewalling (tab 1: its guest sections and the VMs covered of its
  // status bar) and Security Groups only: one request to the coverage route, computed and cached on the
  // server with one Proxmox call per guest at most (UA44). A guest's rules are read when its section is opened,
  // never for every guest on mount.
  useEffect(() => {
    if (isEnterprise && selectedConnection && !loadingVMRules && vmFirewallData.length === 0) {
      if (activeTab === TAB.groups || activeTab === TAB.firewalling) {
        void loadVMFirewallData()
      }
    }
  }, [isEnterprise, activeTab, selectedConnection, vmFirewallData.length, loadingVMRules, loadVMFirewallData])

  // The Aliases and IP Sets tabs are the same objects view on the same data.
  const objectsProps = {
    aliases, ipsets, selectedConnection, loading, loadError: firewallLoadError || null, reload: loadFirewallData,
  }

  // 오른쪽 위 상태 — 이 연결의 방화벽이 켜져 있는지 (클러스터 또는 단독 노드)
  const netStatus = !selectedConnection || !currentOptions
    ? undefined
    : currentOptions.enable === 1
      ? { label: `${nt('fwOn')} · ${nt(currentOptions.policy_in === 'ACCEPT' ? 'accept' : currentOptions.policy_in === 'REJECT' ? 'reject' : 'drop')}`, tone: 'ok' as const }
      : { label: nt('fwOff'), tone: 'warn' as const }
  const shellValue = activeTab === TAB.microseg ? MS_BASE + Math.max(0, MICROSEG_SUBTABS.indexOf(msSub))
    : activeTab === TAB.flows ? FLOW_BASE + flowSub
      : activeTab
  const onShellChange = (v: number) => {
    if (v === FLOW_BASE + 1 || v === MS_BASE) {
      changeTab(TAB.dashboard)
      setInitialView(v === MS_BASE ? 'zone' : 'vm')
      return
    }
    if (v >= FLOW_BASE) { if (activeTab !== TAB.flows) changeTab(TAB.flows); setMapAnomalyOnly(false); setFlowSub(v - FLOW_BASE); return }
    if (v >= MS_BASE) { setRecords(false); if (activeTab !== TAB.microseg) changeTab(TAB.microseg); setMsSub(MICROSEG_SUBTABS[v - MS_BASE]); return }
    changeTab(v)
  }
  // MOAVI: 일하는 순서대로 네 묶음 — 현황(보기) · 정책(허용 흐름 정하고 적용) · 통신 기록(막힌 · 이상 · 양 · 로그) · 객체 · 설정.
  //  지운 화면은 없음: 예전 '더보기'의 화면도 모두 이 네 묶음 안으로 옮김
  const msValue = (sub: MicrosegSubTab) => MS_BASE + MICROSEG_SUBTABS.indexOf(sub)
  const netGroups: MoaviModuleGroup[] = [
    { key: 'overview', label: nt('overview'), icon: 'ri-dashboard-3-line', tabs: [
      { value: TAB.dashboard, label: nt('summary'), icon: 'ri-dashboard-line' },
    ] },
    { key: 'zones', label: nt('zones'), icon: 'ri-shield-check-line', tabs: [
      { value: msValue('policy'), label: nt('ruleList'), icon: 'ri-list-check-3' },
      { value: msValue('history'), label: nt('history'), icon: 'ri-history-line' },
      { value: msValue('drifts'), label: enterpriseConnection ? <DriftTabLabel connectionId={enterpriseConnection} connections={connections} /> : nt('drifts') },
    ] },
    { key: 'traffic', label: nt('traffic'), icon: 'ri-arrow-left-right-line', tabs: [
      // MOAVI: 막기 전에 지켜보는 '관찰'이 맨 앞, 실제로 막힌 것만 '막힌 통신'
      { value: msValue('observe'), label: nt('observe'), icon: 'ri-eye-line' },
      { value: msValue('observation'), label: nt('decide'), icon: 'ri-forbid-line' },
      ...(flowsLicensed ? [
        { value: FLOW_BASE + 2, label: nt('anomaly'), icon: 'ri-radar-line' },
        { value: FLOW_BASE, label: nt('flowOverview'), icon: 'ri-bar-chart-box-line' },
      ] : []),
      { value: TAB.logging, label: nt('logs'), icon: 'ri-terminal-box-line' },
    ] },
    { key: 'firewall', label: nt('firewall'), icon: 'ri-settings-3-line', tabs: [
      { value: ZONES_TAB, label: nt('zoneTable'), icon: 'ri-layout-grid-line' },
      { value: TAB.groups, label: nt('groups'), icon: 'ri-shield-check-line' },
      { value: TAB.ipsets, label: nt('ipsets'), icon: 'ri-database-2-line' },
      { value: TAB.aliases, label: nt('aliases'), icon: 'ri-price-tag-3-line' },
      { value: TAB.firewalling, label: nt('fwRules'), icon: 'ri-shield-flash-fill' },
    ] },
  ]
  // 예전 '더보기' 항목은 모두 위 묶음으로 옮김 — 빈 목록이면 단추를 그리지 않음
  const moreItems: { value: number; label: string; icon: string }[] = []
  const moreShown = moreItems.find(m => m.value === shellValue)

  return (
    <ProviderTenantGuard>
    <EnterpriseGuard requiredFeature={Features.MICROSEGMENTATION} featureName={t('networkPage.featureName')}>
      <Box
        // Tab으로 이미 선택한 요소를 누르면 브라우저가 :focus-visible을 유지할 수 있다.
        onPointerDownCapture={event => {
          const focused = document.activeElement
          if (focused?.matches(':is(button, [role="button"], tr[tabindex], svg [tabindex], .recharts-surface):focus-visible')
            && focused.contains(event.target as Node)) event.currentTarget.dataset.pointerFocus = 'true'
        }}
        onKeyDownCapture={event => { delete event.currentTarget.dataset.pointerFocus }}
        onBlurCapture={event => { delete event.currentTarget.dataset.pointerFocus }}
        sx={{ minHeight: 'calc(100vh - 130px)', minWidth: 0,
        '&[data-pointer-focus] :is(button, [role="button"], [tabindex], .recharts-surface):focus-visible, &[data-pointer-focus] :focus-visible::before': { outline: 'none !important' },
        pb: '88px',
        '& .MuiTab-root': { whiteSpace: 'nowrap' },
        '& .MuiButton-textPrimary:not(.Mui-disabled), & .MuiButton-outlinedPrimary:not(.Mui-disabled)': {
          color: theme.palette.mode === 'dark' ? '#a6cdff' : '#144f9f',
        },
        '& .MuiButton-outlinedError:not(.Mui-disabled)': { color: theme.palette.mode === 'dark' ? '#ff9ca6' : '#ae2334' },
        '& .MuiButton-containedPrimary:not(.Mui-disabled)': { bgcolor: '#185cb6', color: '#fff', '&:hover': { bgcolor: '#124e9f' } },
        '& :is(button, [role="button"], [tabindex], .recharts-surface):focus:not(:focus-visible)': { outline: 'none' },
        '& :is(button, [role="button"], [tabindex], .recharts-surface):focus-visible': {
          outline: '2px solid', outlineColor: theme.palette.mode === 'dark' ? '#8cbaff' : '#154fc5', outlineOffset: -2,
        },
        '& svg [tabindex]:focus-visible': { outline: '2px solid ' + (theme.palette.mode === 'dark' ? '#8cbaff' : '#154fc5') + ' !important', outlineOffset: 2 },
        display: 'flex', flexDirection: 'column',
      }}>

        {/* 본문 길이가 달라도 머리줄 위치를 유지한다. 창이 열리면 스크롤 보정은 MUI가 맡는다. */}
        <style>{'html:not(:has(body[style*="overflow: hidden"])) { scrollbar-gutter: stable }'}</style>

        {!selectedConnection && !waitingForVm && (
          <Alert severity="info" sx={{ mb: 3 }}>
            {t('networkPage.noPveConnection')}
          </Alert>
        )}

        {/* Main Content Card */}
        <ConnectionKindsContext.Provider value={connectionKinds}>
        <MicrosegWriteContext.Provider value={canWriteFirewall}>
        <MoaviEnterpriseModule
          title={t('network.title')}
          status={netStatus}
          compactSingle
          subActions={<>
            {shellValue === msValue('observation') &&
              <Button size='small' variant='outlined' onClick={() => setRecords(!records)}>
                {one(records ? 'backToRecords' : 'recordDetails')}
              </Button>}
            {flowsLicensed && selectedConnection &&
              <MonitoringShortcuts key={selectedConnection} collection={collection} />}
          </>}
          groups={netGroups}
          value={shellValue}
          onChange={onShellChange}
          actions={
                <Box sx={{ display: 'flex', gap: 1, alignItems: 'center', flexWrap: 'wrap', pt: 0.75 }}>
                  {activeTab === TAB.dashboard ? <div ref={setHeader} /> :
                    <TabActions key={selectedConnection} connection={selectedConnection || ''} connections={connections}
                      licensed={flowsLicensed} firewall={!loadError && currentOptions?.enable === 1}
                      onOpen={next => {
                        if (next === 'firewall') { changeTab(TAB.firewalling); setRulesSubTab(2) }
                        else { changeTab(TAB.dashboard); setAction(next) }
                      }} />}
                  <FormControl size="small" sx={{ minWidth: 200 }}>
                    <InputLabel>{t('firewall.connection')}</InputLabel>
                    {/* A group's label ("PVE-PROD + PVE-DR") is cut with an ellipsis; the whole label shows on hover. */}
                    <Select
                      value={selectorValue}
                      label={t('firewall.connection')}
                      onChange={(e) => {
                        setAnomalyTarget(undefined)
                        setTools(undefined)
                        setTarget(null)
                        setAction(undefined)
                        setRecords(false)
                        setPickedConnection(e.target.value)
                        setVMFirewallData([])
                      }}
                      renderValue={(value) => {
                        const entry = selectorItems.find(c => c.value === value)
                        return entry ? <ConnectionsLabel connections={visible(entry.ids, connections)} kinds={connectionKinds} title={entry.label} /> : null
                      }}
                      sx={{ maxWidth: 320 }}
                    >
                      {selectorItems.map((c) => (
                        <MenuItem key={c.value} value={c.value} title={c.label} sx={{ maxWidth: 420 }}>
                          <ConnectionsLabel connections={visible(c.ids, connections)} kinds={connectionKinds} />
                        </MenuItem>
                      ))}
                    </Select>
                  </FormControl>
                  {groupsShown && connections.map(c => <ClusterGroupProbe key={c.id} connectionId={c.id} onGroup={reportGroup} />)}
                  <IconButton aria-label={t('common.refresh')} title={t('common.refresh')} onClick={loadFirewallData} disabled={loading || !selectedConnection} size="small">
                    <i className={`ri-refresh-line ${loading ? 'animate-spin' : ''}`} />
                  </IconButton>
                  {/* MOAVI: 더보기 — 위 네 묶음에 없는 화면 (지금은 없음) */}
                  {moreItems.length > 0 && <>
                  <Button
                    size="small" variant="outlined" color="inherit"
                    endIcon={<i className="ri-arrow-down-s-line" />}
                    onClick={e => setMoreAnchor(e.currentTarget)}
                    aria-haspopup="menu"
                    sx={{ textTransform: 'none', borderColor: 'divider', whiteSpace: 'nowrap' }}
                  >
                    {nt('more')}
                  </Button>
                  <Menu anchorEl={moreAnchor} open={!!moreAnchor} onClose={() => setMoreAnchor(null)} anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }} transformOrigin={{ vertical: 'top', horizontal: 'right' }}>
                    {moreItems.map((m, i) => [
                      i === 3 ? <Divider key={`d${m.value}`} /> : null,
                      <MenuItem key={m.value} selected={m.value === shellValue} onClick={() => { setMoreAnchor(null); onShellChange(m.value) }} sx={{ gap: 1.25, fontSize: 14 }}>
                        <i className={m.icon} style={{ fontSize: 17, opacity: 0.75 }} />{m.label}
                      </MenuItem>,
                    ])}
                  </Menu>
                  </>}
                </Box>
          }
        >
        {/* MOAVI: 바깥 흰 판을 두지 않음 — 페이지 바탕(옅은 회색) 위에 칸마다 흰 카드로 나뉘어 보이게 (리소스 화면과 같음) */}
        <Card elevation={0} sx={{ background: 'transparent', boxShadow: 'none', border: 'none', borderRadius: 0, overflow: 'visible', flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
          {/* MOAVI: 더보기에서 연 화면 — 위치와 닫기 */}
          {moreShown && (
            <Box data-testid="net-more-bar" sx={{ display: 'flex', alignItems: 'center', gap: 1, px: 3, py: 1.25, borderBottom: 1, borderColor: 'divider', bgcolor: alpha('#1668E3', 0.04) }}>
              <i className="ri-more-2-line" style={{ opacity: 0.6 }} />
              <Box component="span" sx={{ fontSize: 13, color: 'text.secondary' }}>{nt('more')}</Box>
              <i className="ri-arrow-right-s-line" style={{ opacity: 0.5 }} />
              <i className={moreShown.icon} style={{ color: 'var(--mui-palette-primary-main)' }} />
              <Box component="span" sx={{ fontSize: 14, fontWeight: 600 }}>{moreShown.label}</Box>
              <Button size="small" onClick={() => onShellChange(TAB.dashboard)} startIcon={<i className="ri-close-line" />} sx={{ ml: 'auto', textTransform: 'none' }}>{t('common.close')}</Button>
            </Box>
          )}

          {/* Tab: Dashboard */}
          {(activeTab === TAB.dashboard || records) && (
            <DashboardTab
              key={selectedConnection}
              overview={{
                records, header, action, collection, initialView, targetVm: target ?? undefined, odd: mapAnomalyOnly,
                firewall: !loadError && currentOptions?.enable === 1,
                open: where => {
                  if (where === 'drifts') openMicroseg('drifts')
                  else if (where === 'zones') changeTab(ZONES_TAB)
                  else if (where === 'firewall') { changeTab(TAB.firewalling); setRulesSubTab(2) }
                  else setTools(where)
                },
              }}
              securityGroups={securityGroups}
              clusterOptions={clusterOptions}
              clusterRules={clusterRules}
              aliases={aliases}
              ipsets={ipsets}
              firewallMode={firewallMode}
              currentOptions={currentOptions}
              selectedConnection={selectedConnection}
              connectionName={connections.find(c => c.id === selectedConnection)?.name}
              connections={connections}
              totalRules={totalRules}
              totalIPSetEntries={totalIPSetEntries}
              nodesList={nodesList}
              loadError={firewallLoadError || null}
              loading={loading}
              reload={loadFirewallData}
              onNavigateTab={changeTab}
              onNavigateRulesSubTab={setRulesSubTab}
              onOpenGuests={filter => { changeTab(TAB.firewalling); setRulesSubTab(2); setGuestFilter(filter ?? null) }}
              onOpenMicroseg={openMicroseg}
              onOpenAnomaly={flowsLicensed ? target => {
                onShellChange(FLOW_BASE + 2)
                setAnomalyTarget(target)
              } : undefined}
            />
          )}

          {/* Tab: Firewalling */}
          {activeTab === TAB.firewalling && (
            <RulesTab
              activeSubTab={shownRulesSubTab}
              onSubTabChange={setRulesSubTab}
              guestFilter={guestFilter}
              onClearGuestFilter={() => setGuestFilter(null)}
              clusterRules={clusterRules}
              setClusterRules={setClusterRules}
              clusterOptions={clusterOptions}
              setClusterOptions={setClusterOptions}
              hostRulesByNode={hostRulesByNode}
              setHostRulesByNode={setHostRulesByNode}
              nodesList={nodesList}
              nodeStatus={nodeStatus}
              vmFirewallData={vmFirewallData}
              setVMFirewallData={setVMFirewallData}
              loadingVMRules={loadingVMRules}
              loadVMFirewallData={loadVMFirewallData}
              loadGuestRules={loadGuestRules}
              securityGroups={securityGroups}
              aliases={aliases}
              ipsets={ipsets}
              firewallMode={firewallMode}
              selectedConnection={selectedConnection}
              connectionName={connections.find(c => c.id === selectedConnection)?.name}
              loadError={firewallLoadError || null}
              reload={loadFirewallData}
            />
          )}

          {/* Tab: Aliases */}
          {activeTab === TAB.aliases && (
            <ObjectsTab {...objectsProps} view="aliases" />
          )}

          {/* MOAVI: 객체 · 설정 > 영역 — 영역마다 무엇을 막는지 한 줄 (고치기는 정책에서) */}
          {activeTab === ZONES_TAB && (
            <MoaviZoneTable connectionId={enterpriseConnection} onOpenZone={() => onShellChange(msValue('policy'))} />
          )}

          {/* Tab: IP Sets */}
          {activeTab === TAB.ipsets && (
            <ObjectsTab {...objectsProps} view="ipsets" />
          )}

          {/* Tab: Security Groups */}
          {activeTab === TAB.groups && (
            <SecurityGroupsPanel
              securityGroups={securityGroups}
              vmFirewallData={vmFirewallData}
              loadingVMRules={loadingVMRules}
              guestsNotScanned={guestsNotScanned}
              clusterRules={clusterRules}
              hostRulesByNode={hostRulesByNode}
              selectedConnection={selectedConnection}
              totalRules={totalRules}
              aliases={aliases}
              ipsets={ipsets}
              loadError={firewallLoadError || null}
              reload={loadFirewallData}
              loadGuestRules={loadGuestRules}
              reloadVMFirewallRules={reloadVMFirewallRules}
              groupUsage={groupUsage}
              groupUsageLoading={groupUsageLoading}
              reloadGroupUsage={reloadGroupUsage}
              checkGroupUsage={checkGroupUsage}
              nodeStatus={nodeStatus}
            />
          )}

          {/* Tab: Logging (keyed: another connection starts from no element) */}
          {activeTab === TAB.logging && selectedConnection && (
            <LoggingTab
              key={selectedConnection}
              selectedConnection={selectedConnection}
              nodesList={nodesList}
              securityGroups={securityGroups}
              firewallMode={firewallMode}
              connections={connections}
            />
          )}

          {/* Tab: Network flows (sFlow), the zones of the connection selected above grouping its pairs */}
          {/* MOAVI: 트래픽 › 이상 트래픽 */}
          {activeTab === TAB.flows && flowSub === 2 && (
            <MoaviAnomalyTab
              key={selectedConnection}
              initialTarget={anomalyTarget}
              connectionId={selectedConnection || undefined}
              onOpenFirewall={() => onShellChange(TAB.firewalling)}
              onOpenMap={() => { onShellChange(FLOW_BASE + 1); setMapAnomalyOnly(true) }}
              onOpenMicroseg={() => onShellChange(msValue('overview'))} // MOAVI: 스캔 의심 VM 격리
            />
          )}
          {activeTab === TAB.flows && flowSub !== 2 && (
            <FlowsTab key={mapAnomalyOnly ? 'anomaly' : 'all'} connectionId={selectedConnection || undefined} subTab={flowSub} onSubTabChange={sub => onShellChange(FLOW_BASE + sub)} anomalyOnlyAtStart={mapAnomalyOnly && flowSub === 1} />
          )}

          {tools && <Dialog open fullScreen onClose={() => setTools(undefined)} aria-label={nt(tools === 'vm' ? 'vmMap' : 'map')}>
            <Box sx={{ display: 'flex', alignItems: 'center', px: 3, py: 1, gap: 2, borderBottom: 1, borderColor: 'divider' }}>
              <Button onClick={() => setTools(undefined)} startIcon={<i className='ri-arrow-left-line' />}>{nt('overview')}</Button>
              <strong>{nt(tools === 'vm' ? 'vmMap' : 'map')}</strong>
            </Box>
            {(tools === 'vm' || tools === 'zone') && enterpriseConnection && (
              <MoaviDriftNotice connectionId={enterpriseConnection} connections={connections} onOpenDrifts={() => openMicroseg('drifts')} />
            )}
            {tools === 'vm' ? flowsLicensed && <FlowsTab connectionId={selectedConnection} subTab={1} onSubTabChange={sub => onShellChange(FLOW_BASE + sub)} anomalyOnlyAtStart={mapAnomalyOnly} /> :
              <MicrosegTab
                key={selectedConnection} connectionId={selectedConnection} connectionName={connections.find(c => c.id === selectedConnection)?.name}
                subTab="overview" initialSubTab="overview" initialTool={tools} targetVm={target == null ? null : linkedVm}
                onSubTabChange={sub => openMicroseg(sub)} connections={connections} groupedConnections={groupedConnections}
                onDissociated={followGroup} firewall={{ clusterOptions, clusterRules, nodesList, nodeStatus, firewallMode, onComplete: loadFirewallData }}
              />}
          </Dialog>}

          {/* Tab: Micro-segmentation (keyed: another connection starts from no state) */}
          {activeTab === TAB.microseg && !records && (
            <MicrosegTab
              key={selectedConnection}
              connectionId={selectedConnection}
              connectionName={connections.find(c => c.id === selectedConnection)?.name}
              initialSubTab={microsegSubTab ?? undefined}
              subTab={msSub}
              onSubTabChange={sub => sub === 'overview' ? openMicroseg(sub) : setMsSub(sub)}
              initialObservation={observationFocus}
              targetVm={linkedVm}
              connections={connections}
              groupedConnections={groupedConnections}
              onDissociated={followGroup}
              firewall={{ clusterOptions, clusterRules, nodesList, nodeStatus, firewallMode, onComplete: loadFirewallData }}
            />
          )}

        </Card>
        </MoaviEnterpriseModule>
        </MicrosegWriteContext.Provider>
        </ConnectionKindsContext.Provider>
      </Box>
    </EnterpriseGuard>
    </ProviderTenantGuard>
  )
}
