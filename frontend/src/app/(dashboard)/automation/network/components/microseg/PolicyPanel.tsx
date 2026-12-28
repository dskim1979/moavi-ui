'use client'

import { useContext, useMemo, useState } from 'react'
import { Box, Button } from '@mui/material'
import { useLocale, useTranslations } from 'next-intl'

import type { MicrosegZone, ZoneState } from '@/lib/microseg/types'
import { clustersToRead, useMergedClusters } from '@/lib/microseg/useMerged'
import { useCachedMicrosegStatus } from '@/lib/microseg/useMicrosegStatus'

import AssignGuestsDialog from './AssignGuestsDialog'
import { zoneDeleteBody } from './exceptionModel'
import { shownClusterName } from './ClusterRunRow'
import { useDialogAction } from './dialogParts'
import FlowTable from './FlowTable'
import MicrosegConfirmDialog from './MicrosegConfirmDialog'
import MicrosegErrorAlert from './MicrosegErrorAlert'
import { MicrosegActionsSlot, SlotActions, useMicrosegWrite } from './microsegAccess'
import type { MicrosegSubTabProps } from './microsegTabTypes'
import ZoneDialog from './ZoneDialog'
import { zoneGateOf } from './zoneGate'
import type { ZoneFormValues } from './zoneForm'
import ZoneList from './ZoneList'
import MoaviPolicyCards from '@/components/moavi/enterprise/network/rules/MoaviPolicyCards'
import { MoaviViewSwitch, useMoaviView } from '@/components/moavi/enterprise/network/rules/MoaviViewSwitch'
import MoaviZoneRail, { ALL_ZONES, flowTouches } from '@/components/moavi/enterprise/network/rules/MoaviZoneRail'
import { zoneMembers } from './zoneModel'
import { ZoneStateConfirm, useEgressChange, useFlowEditor } from './ZonePanelActions'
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
export default function PolicyPanel({ connectionId, policy, reloadPolicy, goToSubTab, startRun, onOpenPlan, onOpenPreflight, anchor, clusterIds, clusterName, moaviView }: MicrosegSubTabProps) {
  const t = useTranslations('microsegPilot.policy')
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
  // MOAVI 표 보기: 왼쪽에서 고른 영역 (처음엔 첫 영역 — 영역과 그 VM 이 바로 보이게)
  const [railPick, setRailPick] = useState<string | null>(null)
  const removal = useDialogAction()
  const edits = useZoneEdits({ connectionId, policy, reloadPolicy, startRun, onOpenPlan, clusterName })
  const flowEditor = useFlowEditor(edits)
  const egressChange = useEgressChange(edits)
  const { diff, count: pendingCount } = usePendingChanges(connectionId, policy)
  // MOAVI: 그림 보기(규칙 카드) / 표 보기 — 페이지 틀 안에서만, 기본 그림
  // MOAVI: 기본은 표(영역 목록 + 허용 흐름 표) — 상용 방화벽 정책 화면처럼
  const [view, setView] = useMoaviView('microseg.policy.view2', 'table')
  const ko = useLocale() !== 'en'
  const cards = !!moaviView && view === 'cards'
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
      {onOpenPreflight && (
        <SlotActions order={1}>
          {/* In place (no slot): its own right-aligned row above the sections. */}
          <Box sx={{ display: inSlot ? 'contents' : 'flex', justifyContent: 'flex-end', mb: inSlot ? 0 : 1 }}>
            <Button size='small' variant='outlined' startIcon={<i className='ri-heart-pulse-line' />} onClick={onOpenPreflight}>{t('preflightButton')}</Button>
          </Box>
        </SlotActions>
      )}
      {edits.memberError != null && <MicrosegErrorAlert error={edits.memberError} onClose={edits.clearMemberError} />}
      {guestsStatus === 'ready' && <GroupGuestsUnread errors={guestErrors} clusterName={clusterName} />}

      {/* MOAVI: 이 화면이 무엇인지 한 줄로 — 허용 흐름만 지나가고, 막는 규칙은 따로 없음 */}
      {moaviView && (
        <Box data-testid='moavi-policy-intro' sx={{ mb: 1.5, px: 2, py: 1.25, borderRadius: 2, border: 1, borderColor: 'divider', bgcolor: 'action.hover', fontSize: 13, lineHeight: 1.6, color: 'text.primary' }}>
          {ko
            ? <><b>제로 트러스트</b> — 아래 <b>허용 흐름</b>에 적은 통신만 지나갑니다. 그 밖의 통신은 영역이 <b>적용</b>이면 막고, <b>관찰</b>이면 막지 않고 기록만 합니다. 막는 규칙은 따로 만들지 않습니다. 막히는 통신은 <b>통신 기록 › 막힌 통신</b>에서 골라 허용 흐름으로 만들 수 있습니다.</>
            : <><b>Zero trust</b> — only the <b>allowed flows</b> below pass. Other traffic is blocked in an <b>enforced</b> zone and only logged in an <b>observed</b> one. There are no deny rules to write: pick blocked traffic in <b>Traffic log › Blocked traffic</b> to allow it.</>}
        </Box>
      )}
      {moaviView && <MoaviViewSwitch value={view} onChange={setView} />}
      {cards && (
        <MoaviPolicyCards
          connectionId={connectionId}
          policy={policy}
          reloadPolicy={reloadPolicy}
          diff={diff}
          pendingCount={pendingCount}
          membersOf={zone => (guestsStatus === 'ready' ? zoneMembers(zone, policy.policy.tag_prefix, guests, policy.pending_members, policy.zones).length : null)}
          blockedByZone={uncovered.byZone}
          canWrite={canWrite}
          onAddZone={() => setZoneDialog({ item: null })}
          onEditZone={zone => setZoneDialog({ item: zone })}
          onSetState={onSetState}
          onAssign={setAssigning}
          onAddFlow={initial => flowEditor.create(initial)}
          onEditFlow={flowEditor.edit}
          onDeleteFlow={flowEditor.remove}
          onOpenPlan={onOpenPlan}
        />
      )}
      {!cards && (() => {
      // MOAVI: 왼쪽 영역 목록 · 오른쪽 고른 영역(VM · 상태)과 그 영역의 허용 흐름. MOAVI 화면이 아니면 원래대로 모두 위아래로
      const rail = !!moaviView && policy.zones.length > 0
      const picked = !rail ? ALL_ZONES : railPick && (railPick === ALL_ZONES || policy.zones.some(z => z.id === railPick)) ? railPick : (policy.zones[0]?.id ?? ALL_ZONES)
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
      if (!rail) return right
      return (
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '300px minmax(0, 1fr)' }, gap: 2, alignItems: 'start' }}>
          <MoaviZoneRail
            zones={policy.zones}
            flows={policy.flows}
            selected={picked}
            membersOf={zone => (guestsStatus === 'ready' ? zoneMembers(zone, policy.policy.tag_prefix, guests, policy.pending_members, policy.zones).length : null)}
            onSelect={setRailPick}
            onAdd={canWrite ? () => setZoneDialog({ item: null }) : undefined}
          />
          <Box sx={{ minWidth: 0 }}>{right}</Box>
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
