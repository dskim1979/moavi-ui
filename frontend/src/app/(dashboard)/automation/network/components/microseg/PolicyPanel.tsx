'use client'

import { NetDialog, NetPanel, netCard, netHead, netRow, useNetText } from '@/components/moavi/enterprise/network/NetPanels'

import { useContext, useMemo, useRef, useState } from 'react'
import { Alert, Box, Button } from '@mui/material'
import { useLocale, useTranslations } from 'next-intl'

import type { MicrosegZone, ZoneState } from '@/lib/microseg/types'
import { clustersToRead, useMergedClusters } from '@/lib/microseg/useMerged'
import { useCachedMicrosegStatus } from '@/lib/microseg/useMicrosegStatus'

import { FlowActions } from './ObservationActions'
import { useResolveSuggestions } from './observationParts'
import DiscardDraft from './DiscardDraft'
import AssignGuestsDialog from './AssignGuestsDialog'
import { zoneDeleteBody } from './exceptionModel'
import { shownClusterName } from './ClusterRunRow'
import { useDialogAction } from './dialogParts'
import FlowTable from './FlowTable'
import MicrosegConfirmDialog from './MicrosegConfirmDialog'
import MicrosegErrorAlert from './MicrosegErrorAlert'
import { MicrosegActionsSlot, SlotActions, WriteTip, useMicrosegWrite } from './microsegAccess'
import type { MicrosegSubTabProps } from './microsegTabTypes'
import ZoneDialog from './ZoneDialog'
import { zoneGateOf } from './zoneGate'
import type { ZoneFormValues } from './zoneForm'
import ZoneList from './ZoneList'
import MoaviZoneRail, { ALL_ZONES, flowTouches } from '@/components/moavi/enterprise/network/rules/MoaviZoneRail'
import { AdminContext, ZONES_TAB } from '@/components/moavi/enterprise/network/NetworkShell'
import ZoneMembers from '@/components/moavi/enterprise/network/rules/ZoneMembers'
import RuleList from '@/components/moavi/enterprise/network/rules/RuleList'
import MoaviZoneFocus from '@/components/moavi/enterprise/network/rules/MoaviZoneFocus'
import MoaviPolicyKpis from '@/components/moavi/enterprise/network/rules/MoaviPolicyKpis'
import { zoneMembers } from './zoneModel'
import { linkedRuleWarning, ZoneStateConfirm, useEgressChange, useFlowEditor } from './ZonePanelActions'
import { useZoneUncovered } from './useZoneUncovered'
import { usePendingChanges } from './usePendingChanges'
import { useZoneEdits, type ExceptionCreated } from './useZoneEdits'
import { useGroupGuests, withUnreachable } from './useGroupGuests'
import { GroupGuestsUnread } from './GroupGuestsUnread'
import { targetPeers } from './targetModel'
import { TrafficClustersContext } from './SelectionTraffic'

type Editing<T> = { item: T | null } | null

/** A cluster named by its ID, when the tab gives no lookup. */
const bareId = (id: string) => id

/**
 * The Policy sub-tab: zones of the draft (one compact line each, members and flows side by side under the chevron),
 * then its flows as one table grouped by destination zone, each zone and flow marked with how it differs from the
 * applied revision, each zone group with the traffic into it no flow covered over 24 hours (one history read for the
 * tab, no Proxmox call).
 * Every write carries the draft version; a VERSION_CONFLICT reloads the policy and keeps the dialog (and its input)
 * open. A zone state change starts a run, followed in the strip of the tab (it survives a switch of sub-tab).
 */
export default function PolicyPanel({ connectionId, policy, reloadPolicy, goToSubTab, startRun, onOpenPlan, onOpenPreflight, onOpenSettings, anchor, clusterIds, clusterName, moaviView }: MicrosegSubTabProps) {
  const t = useTranslations('microsegPilot.policy')
  const admin = useContext(AdminContext)
  const [memberZone, setMemberZone] = useState<string | null>(null)
  const [inspect, setInspect] = useState<string | null>(null)
  const inSlot = useContext(MicrosegActionsSlot) !== null
  // The guests of every cluster sharing the policy (the connection alone until the group is known).
  const groupIds = clusterIds ?? [connectionId]
  const { guests, status: guestsStatus, errors: readErrors } = useGroupGuests(groupIds)
  const shared = groupIds.length > 1
  // The statuses the banner reads (the visible clusters of a shared policy), from its cache: no request of their own.
  const statusIds = useMemo(
    () => (shared ? groupIds.filter(id => shownClusterName(id, connectionId, clusterName) !== null) : []),
    [shared, groupIds, connectionId, clusterName],
  )
  const { byCluster: statuses } = useMergedClusters(statusIds, useCachedMicrosegStatus)
  const guestErrors = useMemo(() => (shared ? withUnreachable(readErrors, guests, statuses) : readErrors), [shared, readErrors, guests, statuses])

  const [zoneDialog, setZoneDialog] = useState<Editing<MicrosegZone>>(null)
  const [deleting, setDeleting] = useState<MicrosegZone | null>(null)
  // Every state change goes through a dialog: it is applied at once, with the whole draft (UA30).
  const [changing, setChanging] = useState<{ zone: MicrosegZone; state: ZoneState } | null>(null)
  const [assigning, setAssigning] = useState<MicrosegZone | null>(null)
  const warn = useTranslations('networkAdmin')
  const nt = useTranslations('networkLayout')
  const [zonesOpen, setZonesOpen] = useState(false)
  // 영역 선택은 중앙 창에서 한다. 기존의 첫 영역과 전체 보기 선택을 유지한다.
  const [railPick, setRailPick] = useState<string | null>(null)
  const removal = useDialogAction()
  const edits = useZoneEdits({ connectionId, policy, reloadPolicy, startRun, onOpenPlan, clusterName })
  const flowEditor = useFlowEditor(edits)
  const egressChange = useEgressChange(edits)
  const { diff, count: pendingCount } = usePendingChanges(connectionId, policy)
  // MOAVI: 그림 보기(규칙 카드) / 표 보기 — 페이지 틀 안에서만, 기본 그림
  // MOAVI: 기본은 표(영역 목록 + 허용 흐름 표) — 상용 방화벽 정책 화면처럼
  const tr = useNetText()
  const reloadList = useRef<() => Promise<unknown>>(async () => undefined)
  const suggestions = useResolveSuggestions(connectionId, policy.version, reloadPolicy, () => reloadList.current())
  const ko = useLocale() === 'ko'
  const { canWrite } = useMicrosegWrite()
  // Each cluster of a shared policy logs the traffic of its own guests: the history of every one of them is summed.
  const trafficIds = useMemo(() => clustersToRead(connectionId, { anchor, clusterIds }), [connectionId, anchor, clusterIds])
  const uncovered = useZoneUncovered(connectionId, trafficIds)
  // The details of a zone card show the zone panel of the map: they write through the same edits.
  const peers = useMemo(() => targetPeers(guests), [guests])
  const memberCluster = shared ? clusterName ?? bareId : undefined
  // Some cluster's guests could not be read: each zone card and zone panel says its members are not all counted.
  const membersNote = useMemo(
    () => (guestsStatus === 'ready' && Object.keys(guestErrors).length > 0 ? <GroupGuestsUnread errors={guestErrors} clusterName={clusterName} counted /> : null),
    [guestsStatus, guestErrors, clusterName],
  )
  const work = useMemo(
    () => ({ connectionId, edits, version: policy.version, reloadPolicy, peers, clusterName: memberCluster, membersNote }),
    [connectionId, edits, policy.version, reloadPolicy, peers, memberCluster, membersNote],
  )

  const saveZone = (zone: MicrosegZone | null) => async (values: ZoneFormValues, onExceptionCreated: ExceptionCreated) => {
    await edits.saveZone(zone, values, onExceptionCreated)
    setZoneDialog(null)
  }

  const confirmDelete = async () => {
    if (!deleting) return
    const ok = await removal.run(() => edits.deleteZone(deleting))
    if (ok) setDeleting(null)
  }

  const onSetState = (zone: MicrosegZone, state: ZoneState) => {
    edits.clearMemberError()
    setChanging({ zone, state })
  }

  return (
    // The zone details read the traffic of every cluster of the policy, as the cards' uncovered counts do.
    <TrafficClustersContext.Provider value={trafficIds}>
    <Box>
      {/* MOAVI 화면에서는 사전 점검이 위쪽 ⋯ 메뉴에 있음 */}
      {onOpenPreflight && !moaviView && (
        <SlotActions order={1}>
          {/* In place (no slot): its own right-aligned row above the sections. */}
          <Box sx={{ display: inSlot ? 'contents' : 'flex', justifyContent: 'flex-end', mb: inSlot ? 0 : 1 }}>
            <Button size='small' variant='outlined' startIcon={<i className='ri-heart-pulse-line' />} onClick={onOpenPreflight}>{t('preflightButton')}</Button>
          </Box>
        </SlotActions>
      )}
      {edits.memberError != null && <MicrosegErrorAlert error={edits.memberError} onClose={edits.clearMemberError} />}
      {guestsStatus === 'ready' && <GroupGuestsUnread errors={guestErrors} clusterName={clusterName} />}

      {/* MOAVI: 영역이 있으면 위에 숫자 칸 네 개, 없으면 이 화면이 무엇인지 한 줄로 — 허용 흐름만 지나가고, 막는 규칙은 따로 없음 */}
      {!admin && moaviView && policy.zones.length > 0 && (() => {
        const inZones = guestsStatus === 'ready' ? new Set(policy.zones.flatMap(z => zoneMembers(z, policy.policy.tag_prefix, guests, policy.pending_members, policy.zones).map(m => `${m.connectionId}/${m.ref.type}/${m.ref.vmid}`))).size : null
        return (
          <MoaviPolicyKpis
            connectionId={connectionId}
            zones={policy.zones.length}
            inZones={inZones}
            guests={guestsStatus === 'ready' ? guests.length : null}
            pendingCount={pendingCount}
            lastApplied={policy.last_revision?.created_at ?? null}
            onOpenBlocked={() => goToSubTab('observation')}
            onOpenPending={onOpenPlan}
            onOpenHistory={() => goToSubTab('history')}
          />
        )
      })()}
      {!admin && moaviView && policy.zones.length === 0 && (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, mb: 1.5, flexWrap: 'wrap' }}>
          <Box data-testid='moavi-policy-intro' sx={{ flex: 1, minWidth: 260, fontSize: 13, color: 'text.secondary' }}>
            {ko
              ? <><b>제로 트러스트</b> · 허용 흐름에 적은 통신만 지나가고, 나머지는 <b>적용</b>이면 막고 <b>관찰</b>이면 기록만 합니다.</>
              : <><b>Zero trust</b> · only the allowed flows pass; the rest is blocked when <b>enforced</b>, logged when <b>observed</b>.</>}
          </Box>
        </Box>
      )}
      {(() => {
      // MOAVI: 영역 선택과 그 영역의 허용 흐름. MOAVI 화면이 아니면 원래대로 모두 위아래로
      const rail = !!moaviView && policy.zones.length > 0
      const picked = !rail || (admin && admin.value !== ZONES_TAB) ? ALL_ZONES : railPick && (railPick === ALL_ZONES || policy.zones.some(z => z.id === railPick)) ? railPick : (policy.zones[0]?.id ?? ALL_ZONES)
      const shownZones = picked === ALL_ZONES ? (rail ? [] : policy.zones) : policy.zones.filter(z => z.id === picked)
      const shownFlows = picked === ALL_ZONES ? policy.flows : policy.flows.filter(f => flowTouches(f, picked))
      const right = <>
      {(!rail || shownZones.length > 0) && <ZoneList
        connectionId={connectionId}
        zones={shownZones}
        flows={policy.flows}
        tagPrefix={policy.policy.tag_prefix}
        guests={guests}
        guestsStatus={guestsStatus}
        membersNote={membersNote}
        pendingMembers={policy.pending_members}
        diff={diff}
        readyAfterHours={edits.readyAfterHours}
        work={work}
        uncovered={uncovered.failed ? 'failed' : uncovered.series}
        onAdd={() => setZoneDialog({ item: null })}
        onEdit={zone => setZoneDialog({ item: zone })}
        onDelete={zone => { removal.reset(); setDeleting(zone) }}
        onAddFlow={zone => flowEditor.create({ dst_zone_id: zone.id })}
        onOpenDrifts={zone => goToSubTab('drifts', { zoneId: zone.id })}
        onEditFlow={flowEditor.edit}
        onDeleteFlow={flowEditor.remove}
        onSetState={onSetState}
        onSetEgress={(zone, action) => { edits.clearMemberError(); egressChange.ask(zone, action) }}
        onAssign={setAssigning}
        onRemoveMember={(ref, cluster) => edits.changeMember(ref, '', cluster)}
        removeBusy={edits.memberBusy}
      />}
      <FlowTable
        flows={shownFlows}
        zones={policy.zones}
        diff={diff}
        uncovered={uncovered.byZone}
        onOpenObservation={zoneId => goToSubTab('observation', { zoneId })}
        onAdd={dst => flowEditor.create(dst ? { dst_zone_id: dst } : {})}
        onEdit={flowEditor.edit}
        onDelete={flowEditor.remove}
      />
      </>
      if (admin?.value === ZONES_TAB && !inspect) return <ZoneMembers
        edits={edits} guests={guests} known={guestsStatus === 'ready'} selected={memberZone} select={setMemberZone}
        add={() => setZoneDialog({item:null})} assign={setAssigning} change={onSetState}
        inspect={zone => { setRailPick(zone.id); setInspect(zone.id) }} />
      if (admin && admin.value !== ZONES_TAB) return (
        <RuleList edits={edits} editor={flowEditor} diff={diff} grouped={right} />
      )
      if (!rail) return right
      const focusZone = picked === ALL_ZONES ? null : policy.zones.find(z => z.id === picked) ?? null
      const focus = focusZone && (
        <MoaviZoneFocus
          key={focusZone.id}
          zone={focusZone}
          renderActions={(suggestion, source, reload) => (
            <FlowActions suggestion={suggestion} source={source} destination={focusZone.name} busy={suggestions.busy}
              onResolve={(action, prefix) => {
                reloadList.current = reload
                void suggestions.resolve([suggestion.id], action, prefix)
              }} />
          )}
          pendingPanel={<NetPanel title={tr('전체 정책 변경 대기', 'Pending policy changes')} icon='time-line'>
            <Box sx={{ ...netRow, p: 1.5 }}>
              <strong>{pendingCount ?? '—'}</strong>
              {!!pendingCount && <DiscardDraft connectionId={connectionId} policy={policy} count={pendingCount} />}
              <Button size='small' variant='contained' disabled={!canWrite || !pendingCount || !onOpenPlan} onClick={onOpenPlan}>{tr('미리 보고 적용', 'Preview and apply')}</Button>
              {onOpenPreflight && <Button size='small' onClick={onOpenPreflight}>{t('preflightButton')}</Button>}
            </Box>
          </NetPanel>}
          zones={policy.zones}
          flows={policy.flows}
          members={guestsStatus === 'ready'
            ? zoneMembers(focusZone, policy.policy.tag_prefix, guests, policy.pending_members, policy.zones).map(m => ({
              key: `${m.connectionId}/${m.ref.type}/${m.ref.vmid}`,
              name: m.guest?.name || `${m.ref.type === 'lxc' ? 'CT' : 'VM'} ${m.ref.vmid}`,
              pending: m.pending,
              leaving: !!m.change,
              onRemove: m.change ? undefined : () => edits.changeMember(m.ref, '', m.connectionId),
            }))
            : null}
          flowDiff={diff?.flows}
          connectionId={connectionId}
          canWrite={canWrite}
          onSetState={onSetState}
          onSetEgress={(zone, action) => { edits.clearMemberError(); egressChange.ask(zone, action) }}
          onEdit={zone => setZoneDialog({ item: zone })}
          onDelete={zone => { removal.reset(); setDeleting(zone) }}
          onOpenDrifts={zone => goToSubTab('drifts', { zoneId: zone.id })}
          onOpenBlocked={zone => goToSubTab('observation', { zoneId: zone.id })}
          onAssign={setAssigning}
          onAddFlow={initial => flowEditor.create(initial)}
          onEditFlow={flowEditor.edit}
          onDeleteFlow={flowEditor.remove}
          onShowAll={() => setRailPick(ALL_ZONES)}
        />
      )
      return (
        <Box sx={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr)', gap: 1.5 }}>
          {admin && <Button sx={{justifySelf:'start'}} onClick={()=>setInspect(null)}>‹ {nt('zones')}</Button>}
          <Box sx={{ ...netCard, ...netHead }}>
            <i className='ri-shield-check-line' /><strong>{nt('allowed')}</strong>
            <Button data-testid='policy-zones' size='small' variant='outlined' onClick={() => setZonesOpen(true)} aria-haspopup='dialog'
              endIcon={<i className='ri-arrow-down-s-line' />} sx={{ ml: 'auto', maxWidth: '100%' }}>
              {focusZone?.name ?? nt('zones')}
            </Button>
            <WriteTip>
              <Button size='small' variant='outlined' disabled={!canWrite} onClick={() => setZoneDialog({ item: null })}
                startIcon={<i className='ri-add-line' />}>{t('addZone')}</Button>
            </WriteTip>
            {onOpenSettings && <Button size='small' onClick={onOpenSettings}>{nt('settings')}</Button>}
          </Box>
          <NetDialog open={zonesOpen} title={nt('zones')} close={() => setZonesOpen(false)}>
          <MoaviZoneRail
            zones={policy.zones}
            flows={policy.flows}
            selected={picked}
            membersOf={zone => (guestsStatus === 'ready' ? zoneMembers(zone, policy.policy.tag_prefix, guests, policy.pending_members, policy.zones).length : null)}
            memberNames={zone => (guestsStatus === 'ready' ? zoneMembers(zone, policy.policy.tag_prefix, guests, policy.pending_members, policy.zones).map(m => m.guest?.name ?? '') : [])}
            onSelect={id => { setRailPick(id); setZonesOpen(false) }}
            onAdd={canWrite ? () => { setZonesOpen(false); setZoneDialog({ item: null }) } : undefined}
            onReload={reloadPolicy}
          />
          </NetDialog>
          <Box sx={{ minWidth: 0 }}>
            {suggestions.failure && <Alert severity='error' onClose={suggestions.clearFailure}>{suggestions.failure}</Alert>}
            {focus || right}</Box>
        </Box>
      )
      })()}

      {zoneDialog && <ZoneDialog zone={zoneDialog.item} connectionId={connectionId} readyAfterHours={edits.readyAfterHours} onSave={saveZone(zoneDialog.item)} flows={edits.flows} policy={edits.policy} clusterName={clusterName} onClose={() => setZoneDialog(null)} gate={zoneGateOf(edits, () => setZoneDialog(null))} />}
      {flowEditor.dialogs}
      {assigning && (
        <AssignGuestsDialog
          open
          connectionId={connectionId}
          clusterIds={groupIds}
          clusterName={clusterName}
          zone={assigning}
          policy={policy}
          reloadPolicy={reloadPolicy}
          onClose={() => setAssigning(null)}
        />
      )}
      {changing && <ZoneStateConfirm zone={changing.zone} state={changing.state} edits={edits} onClose={() => setChanging(null)} />}
      {egressChange.dialog}
      <MicrosegConfirmDialog
        open={deleting !== null}
        title={deleting ? t('delete.zoneTitle', { name: deleting.name }) : ''}
        body={deleting ? zoneDeleteBody(t, deleting.id, policy.exceptions) : ''}
        infoLines={deleting ? linkedRuleWarning(deleting.id, policy.flows, warn) : []}
        confirmLabel={t('delete.confirm')}
        color='error'
        busy={removal.busy}
        error={removal.error}
        onConfirm={confirmDelete}
        onCancel={() => setDeleting(null)}
      />
    </Box>
    </TrafficClustersContext.Provider>
  )
}
