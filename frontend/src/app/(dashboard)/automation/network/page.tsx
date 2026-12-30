'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'

import {
  Alert, Box, Card, FormControl, MenuItem, Select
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
import NetworkShell, {
  DECISIONS, EVENTS, FLOW_BASE, MS_BASE, STATS, VMS, ZONES_TAB, msValue,
} from '@/components/moavi/enterprise/network/NetworkShell'
import MoaviAnomalyTab from '@/components/moavi/enterprise/network/traffic/MoaviAnomalyTab'
import FlowsTab from './components/flows/FlowsTab'
import ClusterGroupProbe from './components/microseg/ClusterGroupProbe'
import { entryOf, selectionAfterDissociation, selectorEntries, sharedConnections, visible } from './components/microseg/clusterModel'
import { ConnectionKindsContext, ConnectionsLabel, useConnectionKinds } from './components/microseg/ConnectionGlyph'
import { MicrosegWriteContext, useCanManageMicroseg } from './components/microseg/microsegAccess'
import { TOOLS } from '@/components/moavi/enterprise/network/NetworkShell'
import { connectionOfVm, parseNetworkLink, pickConnection, readStoredConnection, storeConnection, TAB } from './networkLink'

export default function NetworkAutomationPage() {
  const { setPageInfo } = usePageTitle()
  const t = useTranslations()
  const nt = useTranslations('networkLayout')
  const { isEnterprise, hasFeature } = useLicense()
  const flowsLicensed = hasFeature(Features.SFLOW_MONITORING)

  // ── State ──
  // A link (?tab, ?sub, ?connection, ?vm) decides the tab, the sub-tab and the connection the page opens on; read once.
  const params = useSearchParams()
  const [link] = useState(() => parseNetworkLink(params))
  const [chosenTab, setActiveTab] = useState(link.tab ?? 0)
  // A link to the flows tab without the sFlow licence opens the Dashboard.
  const activeTab = chosenTab === TAB.flows && !flowsLicensed ? TAB.dashboard : chosenTab
  const dashboardView = [TAB.dashboard, STATS, VMS, DECISIONS].includes(activeTab)
  const [rulesSubTab, setRulesSubTab] = useState(0)
  // The connection picked in the selector; until then the link's, the one remembered in the browser, or the first.
  const [pickedConnection, setPickedConnection] = useState('')
  const [storedConnection] = useState(readStoredConnection)
  // Set by a line of the Dashboard's "To do" list, for the tab it opens; dropped on any other tab change.
  const [guestFilter, setGuestFilter] = useState<GuestFilter | null>(null)
  const [microsegSubTab, setMicrosegSubTab] = useState<MicrosegSubTab | null>(link.sub)
  const [initialDriftsZone, setInitialDriftsZone] = useState<string | null>(null)
  const [observationFocus, setObservationFocus] = useState<ObservationFocus | null>(null)
  // MOAVI: 묶음 틀이 그리는 하위 탭 — 마이크로세그(마지막에 본 것 기억)·흐름
  const [msSub, setMsSub] = useState<MicrosegSubTab>(() => link.sub ?? readStoredSubTab() ?? 'overview')
  const [flowSub, setFlowSub] = useState(0)
  const [mapAnomalyOnly, setMapAnomalyOnly] = useState(false)
  const changeTab = (tab: number) => {
    setActiveTab(tab)
    setGuestFilter(null)
    setMicrosegSubTab(null)
    setObservationFocus(null)
    setInitialDriftsZone(null)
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
  const groupsShown = ([TAB.microseg, ZONES_TAB, TOOLS].includes(activeTab) || dashboardView) && connections.length > 1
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
      ? { label: `${nt('fwOn')} · ${nt('inbound', { policy: currentOptions.policy_in || 'DROP' })}`, tone: 'ok' as const }
      : { label: nt('fwOff'), tone: 'warn' as const }
  const shellValue = activeTab === TAB.microseg ? MS_BASE + Math.max(0, MICROSEG_SUBTABS.indexOf(msSub))
    : activeTab === TAB.flows ? FLOW_BASE + flowSub
      : activeTab
  const onShellChange = (v: number) => {
    if (v >= FLOW_BASE) { if (activeTab !== TAB.flows) changeTab(TAB.flows); setMapAnomalyOnly(false); setFlowSub(v - FLOW_BASE); return }
    if (v >= MS_BASE) { if (activeTab !== TAB.microseg) changeTab(TAB.microseg); setMsSub(MICROSEG_SUBTABS[v - MS_BASE]); return }
    changeTab(v)
  }

  const microsegContent = (
            <MicrosegTab
              key={selectedConnection}
              connectionId={selectedConnection}
              connectionName={connections.find(c => c.id === selectedConnection)?.name}
              initialSubTab={microsegSubTab ?? undefined}
              subTab={activeTab === TAB.dashboard ? 'overview' : activeTab === TAB.microseg ? msSub : 'policy'}
              onSubTabChange={(sub, zoneId) => {
                onShellChange(msValue(sub))
                setObservationFocus(sub === 'observation' && zoneId ? { zoneId } : null)
                setInitialDriftsZone(sub === 'drifts' && zoneId ? zoneId : null)
              }}
              initialDriftsZone={initialDriftsZone}
              initialObservation={observationFocus}
              targetVm={linkedVm}
              connections={connections}
              groupedConnections={groupedConnections}
              onDissociated={followGroup}
              firewall={{ clusterOptions, clusterRules, nodesList, nodeStatus, firewallMode, onComplete: loadFirewallData }}
            />
  )

  return (
    <ProviderTenantGuard>
    <EnterpriseGuard requiredFeature={Features.MICROSEGMENTATION} featureName={t('networkPage.featureName')}>
      <Box sx={{ minHeight: 'calc(100vh - 130px)', display: 'flex', flexDirection: 'column' }}>

        {!selectedConnection && !waitingForVm && (
          <Alert severity="info" sx={{ mb: 3 }}>
            {t('networkPage.noPveConnection')}
          </Alert>
        )}

        {/* Main Content Card */}
        <ConnectionKindsContext.Provider value={connectionKinds}>
        <MicrosegWriteContext.Provider value={canWriteFirewall}>
        <NetworkShell
          key={selectedConnection}
          connectionId={selectedConnection}
          ipsets={loading ? [] : ipsets}
          title={t('network.title')}
          refresh={loadFirewallData}
          loading={loading}
          status={netStatus}
          flowsLicensed={flowsLicensed}
          value={shellValue}
          onChange={onShellChange}
          actions={
            <>
              <FormControl size="small" sx={{ width: { xs: 150, sm: 185 }, maxWidth: '100%' }}>
                {/* A group's label ("PVE-PROD + PVE-DR") is cut with an ellipsis; the whole label shows on hover. */}
                <Select
                  value={selectorValue}
                  inputProps={{ 'aria-label': t('firewall.connection') }}
                  onChange={(e) => {
                    setPickedConnection(e.target.value)
                    setVMFirewallData([])
                  }}
                  renderValue={(value) => {
                    const entry = selectorItems.find(c => c.value === value)
                    return entry ? <ConnectionsLabel connections={visible(entry.ids, connections)} kinds={connectionKinds} title={entry.label} /> : null
                  }}
                  sx={{ bgcolor: 'background.paper', borderRadius: '8px', minHeight: 37 }}
                >
                  {selectorItems.map((c) => (
                    <MenuItem key={c.value} value={c.value} title={c.label} sx={{ maxWidth: 420 }}>
                      <ConnectionsLabel connections={visible(c.ids, connections)} kinds={connectionKinds} />
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>
              {groupsShown && connections.map(c => <ClusterGroupProbe key={c.id} connectionId={c.id} onGroup={reportGroup} />)}
            </>
          }
        >
        {/* MOAVI: 바깥 흰 판을 두지 않음 — 페이지 바탕(옅은 회색) 위에 칸마다 흰 카드로 나뉘어 보이게 (리소스 화면과 같음) */}
        <Card elevation={0} sx={{ background: 'transparent', boxShadow: 'none', border: 'none', borderRadius: 0, overflow: 'visible', flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
          {/* Tab: Dashboard */}
          {dashboardView && (
            <DashboardTab
              overview={activeTab === TAB.dashboard ? microsegContent : undefined}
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
              onOpenMicroseg={(subTab, focus) => { changeTab(TAB.microseg); setMicrosegSubTab(subTab ?? null); if (subTab) setMsSub(subTab); setObservationFocus(focus ?? null) }}
              onOpenAnomaly={flowsLicensed ? () => onShellChange(FLOW_BASE + 2) : undefined}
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
          {(activeTab === TAB.logging || activeTab === EVENTS) && selectedConnection && (
            <LoggingTab
              key={JSON.stringify([selectedConnection, activeTab])}
              openEvents={activeTab === EVENTS}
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
              connectionId={selectedConnection || undefined}
              onOpenFirewall={() => onShellChange(TAB.firewalling)}
              onOpenMap={() => { setMapAnomalyOnly(true); setFlowSub(1) }}
              onOpenMicroseg={() => onShellChange(msValue('overview'))} // MOAVI: 스캔 의심 VM 격리
            />
          )}
          {activeTab === TAB.flows && flowSub !== 2 && (
            <FlowsTab key={mapAnomalyOnly ? 'anomaly' : 'all'} connectionId={selectedConnection || undefined} subTab={flowSub} onSubTabChange={setFlowSub} anomalyOnlyAtStart={mapAnomalyOnly && flowSub === 1} />
          )}

          {/* Tab: Micro-segmentation (keyed: another connection starts from no state) */}
          {[TAB.microseg, TOOLS, ZONES_TAB].includes(activeTab) && (
            microsegContent
          )}

        </Card>
        </NetworkShell>
        </MicrosegWriteContext.Provider>
        </ConnectionKindsContext.Provider>
      </Box>
    </EnterpriseGuard>
    </ProviderTenantGuard>
  )
}
