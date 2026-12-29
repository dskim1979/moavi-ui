'use client'

import { NetMetrics, NetPanel, netSplit, netHead, netRow, useNetText } from '@/components/moavi/enterprise/network/NetPanels'

import { paletteAlpha } from '../paletteAlpha'
import { Fragment, useRef, useState, useMemo } from 'react'
import { useTranslations } from 'next-intl'

import {
  Alert, Box, Button, Chip, Dialog, DialogTitle, DialogContent, DialogActions,
  IconButton, Paper, Stack, Table, TableBody, TableCell,
  TableContainer, TableRow, TextField, Tooltip, Typography,
  useTheme, alpha
} from '@mui/material'

import * as firewallAPI from '@/lib/api/firewall'
import { isRuleEnabled } from './shared/isRuleEnabled'
import { ruleToFormData } from './shared/ruleToFormData'
import { VMFirewallInfo } from '@/hooks/useVMFirewallRules'
import type { GroupUsage } from '@/hooks/useGroupUsage'
import { useToast } from '@/contexts/ToastContext'
import { PolicySection } from '../../types'
import FirewallLoadAlert from '../FirewallLoadAlert'
import RuleFormDialog, { RuleFormData } from './RuleFormDialog'
import RulesTableHead from './shared/RulesTableHead'
import SecurityGroupMembersDialog from './shared/SecurityGroupMembersDialog'
import FirewallLogDialog from '@/components/firewall/FirewallLogDialog'
import { useLastRevisionSnapshot } from '@/lib/microseg/useLastRevision'
import { useMicrosegPolicy } from '@/lib/microseg/useMicroseg'
import { useZoneGuests } from '../microseg/useZoneGuests'
import { ZONE_GROUP_PREFIX, groupMembers, orphanGroups } from './shared/groupMembership'
import DeleteSecurityGroupDialog from './shared/DeleteSecurityGroupDialog'
import { detachGroup } from './shared/groupDetach'
import GuestOnNodeLine from './shared/GuestOnNodeLine'
import { objectColour, objectDotSx } from '../microseg/objectColour'
import { RuleActionCell, RuleLogCommentCells, RuleRowActionsCell, RuleRowLeadingCells, RuleTrafficCells } from './shared/RuleTableCells'
import { WriteTip, useMicrosegWrite } from '../microseg/microsegAccess'
import MicrosegConfirmDialog from '../microseg/MicrosegConfirmDialog'
import { useConfirm } from '@/components/common/useConfirm'
import { groupRulesUnchanged, ruleSummary } from './shared/groupRulesGuard'

// ── Props ──

interface SecurityGroupsPanelProps {
  securityGroups: firewallAPI.SecurityGroup[]
  vmFirewallData: VMFirewallInfo[]
  loadingVMRules: boolean
  /** Guests the firewall scan left out, so the membership count can say it is partial. */
  guestsNotScanned: number
  clusterRules: firewallAPI.FirewallRule[]
  hostRulesByNode: Record<string, firewallAPI.FirewallRule[]>
  selectedConnection: string
  totalRules: number
  aliases: firewallAPI.Alias[]
  ipsets: firewallAPI.IPSet[]
  /** What failed on the last load of the firewall data, null when it all loaded. */
  loadError?: string | null
  reload: () => void
  /** Reads one guest's rules (the members dialog asks it before detaching a guest whose rules were not read). */
  loadGuestRules: (vm: VMFirewallInfo) => Promise<firewallAPI.FirewallRule[]>
  reloadVMFirewallRules: (vm: VMFirewallInfo) => Promise<void>
  /** Which guests carry which group, as the server read their rules; null until read or when the read failed. */
  groupUsage: GroupUsage | null
  groupUsageLoading: boolean
  reloadGroupUsage: (force?: boolean) => Promise<void>
  /** Reads the rules of every guest again: asked before a group is deleted. */
  checkGroupUsage: () => Promise<GroupUsage>
  /** The PVE status of each node (online, offline), for the dot of a node named in a dialog. */
  nodeStatus?: Record<string, string>
}

/**
 * A security group can also be referenced outside guests: by a cluster rule or
 * by a node's own rules. Both are supported elsewhere in this UI, and a group
 * used that way used to read "0 VMs", which reads as "unused" and invites
 * deleting a group that is in fact enforcing traffic.
 */
function computeScopeRefs(
  sgName: string,
  clusterRules: firewallAPI.FirewallRule[],
  hostRulesByNode: Record<string, firewallAPI.FirewallRule[]>
): { cluster: boolean; nodes: string[] } {
  const referencesGroup = (rules: firewallAPI.FirewallRule[] | undefined) =>
    (rules || []).some(r => r.type === 'group' && r.action === sgName)

  return {
    cluster: referencesGroup(clusterRules),
    nodes: Object.entries(hostRulesByNode || {})
      .filter(([, rules]) => referencesGroup(rules))
      .map(([node]) => node)
      .sort((a, b) => a.localeCompare(b)),
  }
}

// ── Main Component ──

export default function SecurityGroupsPanel({
  securityGroups, vmFirewallData, loadingVMRules, guestsNotScanned, clusterRules, hostRulesByNode,
  selectedConnection, totalRules, aliases, ipsets, loadError, reload, loadGuestRules, reloadVMFirewallRules,
  groupUsage, groupUsageLoading, reloadGroupUsage, checkGroupUsage, nodeStatus
}: SecurityGroupsPanelProps) {
  const theme = useTheme()
  const t = useTranslations()
  const { showToast } = useToast()
  // A read-only user (no node.manage on the connection) sees every write control disabled, with the reason.
  const { canWrite } = useMicrosegWrite()
  const writable = canWrite && !!selectedConnection
  const { confirm, confirmDialog } = useConfirm()
  // A write on a group runs: every other write waits for it (a second click would act on the list as it was).
  const [busy, setBusyState] = useState(false)
  // The state re-renders the buttons; the ref stops a second click that lands before that render.
  const busyRef = useRef(false)
  const setBusy = (on: boolean) => { busyRef.current = on; setBusyState(on) }
  // The zone groups (pcz-*) are the micro-segmentation engine's: read-only here, as in the Firewalling table (the
  // engine would put them back on its next run anyway).
  const isZoneGroup = (group: string) => group.toLowerCase().startsWith(ZONE_GROUP_PREFIX)
  const zoneLock = t('networkPage.zoneObjectLocked')
  const lockOf = (group: string) => (isZoneGroup(group) ? zoneLock : undefined)
  const groupWritable = (group: string) => writable && !isZoneGroup(group)

  // Membership: Proxmox keeps no member list, so the server reads the guests' rules once for every viewer
  // (groupUsage). The zone groups of the deployed micro-segmentation revision also have their members from the zone
  // tags, known before any rule is read.
  const { data: microsegPolicy, loading: policyLoading } = useMicrosegPolicy(selectedConnection || null)
  const { revision: deployed, loading: revisionLoading } = useLastRevisionSnapshot(selectedConnection || null, microsegPolicy?.last_revision?.id)
  const deployedSnapshot = deployed?.snapshot ?? null
  // The members of a zone group come from the deployed revision: until it is read, its count is not known yet (a
  // "0 VMs" shown meanwhile reads as an unused group).
  // The zone tags as the zone map reads them (one guest list read, read again after every run), only once a
  // revision is deployed: the two screens then count the same members.
  const zoneGuests = useZoneGuests(microsegPolicy?.last_revision && selectedConnection ? selectedConnection : null)
  const zoneTags = useMemo(
    () => (zoneGuests.status === 'ready' ? new Map(zoneGuests.guests.map(g => [`${g.type}/${g.vmid}`, g.tags])) : null),
    [zoneGuests.status, zoneGuests.guests],
  )
  const deploymentPending = !!policyLoading || (!!microsegPolicy?.last_revision && zoneGuests.status === 'loading') || (!!microsegPolicy?.last_revision && !!revisionLoading)
  const membersPending = (group: string) => loadingVMRules || groupUsageLoading || (deploymentPending && group.startsWith(ZONE_GROUP_PREFIX))

  // ── State ──
  const [expandedSections, setExpandedSections] = useState<Set<string>>(new Set())
  const tr = useNetText()
  const [focus, setFocus] = useState('')
  const [usage, setUsage] = useState<'all' | 'used' | 'unused' | 'zone'>('all')
  const [search, setSearch] = useState('')

  // Rule CRUD
  const [ruleDialogOpen, setRuleDialogOpen] = useState(false)
  const [ruleDialogIsNew, setRuleDialogIsNew] = useState(true)
  const [ruleDialogScope, setRuleDialogScope] = useState<{ type: 'cluster' | 'security-group'; name?: string }>({ type: 'security-group' })
  const [ruleDialogEditPos, setRuleDialogEditPos] = useState<number | null>(null)
  // The rules of the group as shown when the edit dialog opened: the list on Proxmox must still be this one to save.
  const [ruleDialogShown, setRuleDialogShown] = useState<firewallAPI.FirewallRule[]>([])
  const [ruleForm, setRuleForm] = useState<RuleFormData>({ type: 'in', action: 'ACCEPT', enable: 1, proto: '', dport: '', sport: '', source: '', dest: '', macro: '', iface: '', log: 'nolog', comment: '' })

  // SG create dialog
  const [groupDialogOpen, setGroupDialogOpen] = useState(false)
  const [newGroup, setNewGroup] = useState({ group: '', comment: '' })

  // The group whose deletion is asked (themed dialog, never a native confirm), and that deletion while it runs
  const [groupToDelete, setGroupToDelete] = useState<string | null>(null)
  // Removing the rules that still name a deleted group: asked, then running
  const [orphansAsked, setOrphansAsked] = useState(false)
  const [removingOrphans, setRemovingOrphans] = useState(false)
  const [orphansError, setOrphansError] = useState<string | null>(null)

  // Members (which guests this group is attached to)
  const [membersOf, setMembersOf] = useState<string | null>(null)

  // Firewall log of one group, read from every node (its hits log with VMID 0)
  const [logsOf, setLogsOf] = useState<string | null>(null)
  // ...or of one of its rules
  const [ruleLogs, setRuleLogs] = useState<{ group: string; pos: number } | null>(null)
  const guestsByVmid = useMemo(
    () => Object.fromEntries(vmFirewallData.map(v => [v.vmid, { name: v.name, type: v.type, status: v.status }])),
    [vmFirewallData]
  )

  const guestStatusByKey = useMemo(
    () => Object.fromEntries(vmFirewallData.map(v => [`${v.type}/${v.vmid}`, v.status])),
    [vmFirewallData]
  )

  const membersLabel = (section: PolicySection) => {
    if (membersPending(section.id)) return '…'
    // Not every guest could be read: "N+" with some seen, and with none the count is not given at all ("0 VMs"
    // would read as an unused group, which invites deleting one that guests carry).
    if (section.appliedToKnown === false) {
      return section.appliedTo.length > 0
        ? t('networkPage.rulesOnDemand.membersUnknownCount', { count: section.appliedTo.length })
        : t('networkPage.groupUsage.notCounted')
    }
    return t('networkPage.vmCount', { count: section.appliedTo.length })
  }

  // Drag & drop
  const [dragState, setDragState] = useState<{ sectionId: string; draggedPos: number | null; dragOverPos: number | null }>({ sectionId: '', draggedPos: null, dragOverPos: null })

  // ── Build SG sections ──
  const sections: PolicySection[] = useMemo(() => {
    return securityGroups.map(sg => {
      const rules = sg.rules || []
      const membership = groupMembers(sg.group, vmFirewallData, deployedSnapshot, groupUsage, zoneTags)
      return {
        id: sg.group,
        type: 'security-group' as const,
        name: sg.group,
        comment: sg.comment,
        rules,
        appliedTo: membership.members.map(vm => ({ vmid: vm.vmid, name: vm.name, node: vm.node })),
        appliedToKnown: membership.known,
        ruleCount: rules.length,
        activeRuleCount: rules.filter(isRuleEnabled).length,
      }
    })
  }, [securityGroups, vmFirewallData, deployedSnapshot, groupUsage, zoneTags])

  const known = (s: PolicySection) => !membersPending(s.id) && s.appliedToKnown !== false && guestsNotScanned === 0 && !loadError
  const linked = new Set(sections.flatMap(s => s.appliedTo.map(vm => vm.vmid)))
  const used = sections.filter(s => s.appliedTo.length > 0)
  const unused = sections.filter(s => known(s) && s.appliedTo.length === 0)
  const managed = sections.filter(s => isZoneGroup(s.id))
  // ── Filter by search ──
  const filteredSections = useMemo(() => {
    const source = usage === 'all' ? sections : usage === 'zone' ? managed : usage === 'used' ? used : unused
    if (!search.trim()) return source
    const q = search.toLowerCase()
    return source.filter(s =>
      s.name.toLowerCase().includes(q) ||
      s.comment?.toLowerCase().includes(q) ||
      s.rules.some(r => r.comment?.toLowerCase().includes(q) || r.source?.toLowerCase().includes(q) || r.dest?.toLowerCase().includes(q))
    )
  }, [sections, search, usage, managed, used, unused])
  const selectedGroup = filteredSections.find(s => s.id === focus)

  // ── Section expand/collapse ──
  const toggleSection = (id: string) => {
    setFocus(id)
    setExpandedSections(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }
  const expandAll = () => setExpandedSections(new Set(filteredSections.map(s => s.id)))
  const collapseAll = () => setExpandedSections(new Set())

  // ── Open rule dialog ──
  const openAddRule = (sgName: string) => {
    setRuleDialogScope({ type: 'security-group', name: sgName })
    setRuleDialogIsNew(true)
    setRuleDialogEditPos(null)
    setRuleForm({ type: 'in', action: 'ACCEPT', enable: 1, proto: '', dport: '', sport: '', source: '', dest: '', macro: '', iface: '', log: 'nolog', comment: '' })
    setRuleDialogOpen(true)
  }

  const openEditRule = (section: PolicySection, rule: firewallAPI.FirewallRule) => {
    const sgName = section.id
    setRuleDialogScope({ type: 'security-group', name: sgName })
    setRuleDialogIsNew(false)
    setRuleDialogEditPos(rule.pos)
    setRuleDialogShown(section.rules)
    setRuleForm(ruleToFormData(rule))
    setRuleDialogOpen(true)
  }

  /** A failed write, in Korean first; what Proxmox said follows. */
  const writeFailed = (err: any) => showToast(t('networkPage.sgWriteFailed', { reason: err?.message || t('networkPage.error') }), 'error')

  /**
   * Runs one write on a group, never two at once. A write by position (edit, switch, delete, move) first reads the
   * group again: when its rules are no longer the ones shown, nothing is written and the list is read again.
   */
  const runWrite = async (group: string, shown: firewallAPI.FirewallRule[] | null, write: () => Promise<void>): Promise<boolean> => {
    if (busyRef.current || !selectedConnection || isZoneGroup(group)) return false
    setBusy(true)
    try {
      if (shown) {
        let same: boolean
        try {
          same = await groupRulesUnchanged(selectedConnection, group, shown)
        } catch (err: any) {
          showToast(t('networkPage.sgRulesReadFailed', { reason: err?.message || t('networkPage.error') }), 'error')
          return false
        }
        if (!same) {
          showToast(t('networkPage.sgRulesChanged', { group }), 'warning')
          reload()
          return false
        }
      }
      await write()
      return true
    } catch (err: any) {
      writeFailed(err)
      return false
    } finally {
      setBusy(false)
    }
  }

  // ── Rule CRUD handlers ──
  const handleRuleSubmit = async () => {
    const sgName = ruleDialogScope.name!
    const isNew = ruleDialogIsNew
    const pos = ruleDialogEditPos
    if (!isNew && pos === null) return
    const done = await runWrite(sgName, isNew ? null : ruleDialogShown, () => (isNew
      ? firewallAPI.addSecurityGroupRule(selectedConnection, sgName, ruleForm)
      : firewallAPI.updateSecurityGroupRule(selectedConnection, sgName, pos!, ruleForm)))
    if (!done) return
    showToast(isNew ? t('network.ruleAdded') : t('network.ruleUpdated'), 'success')
    setRuleDialogOpen(false)
    reload()
  }

  // ── Toggle enable ──
  const handleToggleEnable = async (section: PolicySection, rule: firewallAPI.FirewallRule) => {
    const newEnable = isRuleEnabled(rule) ? 0 : 1
    const done = await runWrite(section.id, section.rules, () => firewallAPI.updateSecurityGroupRule(selectedConnection, section.id, rule.pos, { ...rule, enable: newEnable }))
    if (!done) return
    showToast(newEnable === 1 ? t('network.ruleEnabled') : t('network.ruleDisabled'), 'success')
    reload()
  }

  // ── Delete rule: the group and the rule are named, and the list must still be the one shown ──
  const handleDeleteRule = async (section: PolicySection, rule: firewallAPI.FirewallRule) => {
    if (busyRef.current) return
    const ok = await confirm({
      title: t('networkPage.deleteRuleConfirm'),
      message: t('networkPage.deleteSgRuleWarning', { group: section.name, rule: ruleSummary(rule, t('networkPage.anyAddress')) }),
    })
    if (!ok) return
    const done = await runWrite(section.id, section.rules, () => firewallAPI.deleteSecurityGroupRule(selectedConnection, section.id, rule.pos))
    if (!done) return
    showToast(t('network.ruleDeleted'), 'success')
    reload()
  }

  // ── Delete SG ──
  const nodeNames = useMemo(() => Object.keys(nodeStatus ?? {}), [nodeStatus])
  const handleDeleteGroup = (name: string) => setGroupToDelete(name)
  const groupDeleted = (detached: Array<{ type: string; vmid: string }>) => {
    showToast(t('networkPage.securityGroupDeleted'), 'success')
    setGroupToDelete(null)
    refreshGuests(detached)
    reload()
    void reloadGroupUsage()
  }

  /** The guests of the page whose rules ProxCenter just changed: read again, so their rows and the counts follow. */
  const refreshGuests = (touched: Array<{ type: string; vmid: string | number }>) => {
    const keys = new Set(touched.map(g => `${g.type}/${g.vmid}`))
    vmFirewallData.filter(v => keys.has(`${v.type}/${v.vmid}`)).forEach(v => { void reloadVMFirewallRules(v) })
  }

  // ── Rules naming a group that no longer exists ──
  const orphans = useMemo(() => orphanGroups(groupUsage, securityGroups.map(g => g.group)), [groupUsage, securityGroups])
  const orphansTitle = orphans
    .map(o => {
      const carriers = (groupUsage?.groups[o.group] ?? []).map(m => `${m.name} (${m.vmid})`).join(', ')

      return `${o.group}: ${carriers}`
    })
    .join(' · ')
  const orphanGuests = useMemo(() => {
    const byKey = new Map<string, { type: string; vmid: string; node: string; name: string }>()
    for (const o of orphans) for (const m of groupUsage?.groups[o.group] ?? []) byKey.set(`${m.type}/${m.vmid}`, m)

    return [...byKey.values()]
  }, [orphans, groupUsage])
  const removeOrphans = async () => {
    setRemovingOrphans(true)
    setOrphansError(null)
    const touched: Array<{ type: string; vmid: string }> = []
    try {
      for (const o of orphans) {
        for (const member of groupUsage?.groups[o.group] ?? []) {
          await detachGroup(selectedConnection, member, o.group)
          touched.push(member)
        }
      }
      showToast(t('networkPage.groupUsage.orphansRemoved', { count: orphanGuests.length }), 'success')
      setOrphansAsked(false)
    } catch (err: any) {
      setOrphansError(err?.message || t('networkPage.error'))
    } finally {
      setRemovingOrphans(false)
      refreshGuests(touched)
      void reloadGroupUsage()
    }
  }

  // ── Create SG ──
  // A pcz-* name is the engine's: a group made by hand under it would collide with a zone.
  const newGroupReserved = isZoneGroup(newGroup.group.trim())
  const handleCreateGroup = async () => {
    if (busyRef.current || newGroupReserved) return
    setBusy(true)
    try {
      await firewallAPI.createSecurityGroup(selectedConnection, newGroup)
      showToast(t('networkPage.securityGroupCreated'), 'success')
      setGroupDialogOpen(false)
      setNewGroup({ group: '', comment: '' })
      reload()
    } catch (err: any) {
      writeFailed(err)
    } finally {
      setBusy(false)
    }
  }

  // ── Drag & drop ──
  const handleDragStart = (e: React.DragEvent, sectionId: string, pos: number) => {
    setDragState({ sectionId, draggedPos: pos, dragOverPos: null })
    e.dataTransfer.effectAllowed = 'move'
    e.dataTransfer.setData('text/plain', pos.toString())
    // React nulls the event's currentTarget as soon as the handler returns,
    // so the row must be captured before the opacity change is deferred.
    const draggedRow = e.currentTarget as HTMLElement

    setTimeout(() => { draggedRow.style.opacity = '0.5' }, 0)
  }
  const handleDragEnd = (e: React.DragEvent) => {
    (e.currentTarget as HTMLElement).style.opacity = '1'
    setDragState({ sectionId: '', draggedPos: null, dragOverPos: null })
  }
  const handleDragOver = (e: React.DragEvent, sectionId: string, pos: number) => {
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
    if (dragState.sectionId === sectionId && dragState.draggedPos !== null && dragState.draggedPos !== pos) {
      setDragState(prev => ({ ...prev, dragOverPos: pos }))
    }
  }
  const handleDragLeave = () => setDragState(prev => ({ ...prev, dragOverPos: null }))
  const handleDrop = async (e: React.DragEvent, section: PolicySection, toPos: number) => {
    e.preventDefault()
    const fromPos = dragState.draggedPos
    setDragState({ sectionId: '', draggedPos: null, dragOverPos: null })
    if (fromPos === null || fromPos === toPos || dragState.sectionId !== section.id) return
    const done = await runWrite(section.id, section.rules, () => firewallAPI.updateSecurityGroupRule(selectedConnection, section.id, fromPos, { moveto: toPos }))
    if (!done) return
    showToast(t('network.ruleMoved'), 'success')
    reload()
  }

  // ── Section row color ──
  const sectionRowBg = alpha(theme.palette.primary.main, 0.1)
  const sectionRowHoverBg = alpha(theme.palette.primary.main, 0.16)

  // ── Render a rule row ──
  const renderRuleRow = (section: PolicySection, rule: firewallAPI.FirewallRule, idx: number) => {
    const isDragging = dragState.sectionId === section.id && dragState.draggedPos === rule.pos
    const isDragOver = dragState.sectionId === section.id && dragState.dragOverPos === rule.pos
    const draggable = canWrite && !busy && !isZoneGroup(section.id)

    return (
      <TableRow
        key={`${section.id}-rule-${idx}`}
        hover draggable={draggable}
        onDragStart={e => handleDragStart(e, section.id, rule.pos)}
        onDragEnd={handleDragEnd}
        onDragOver={e => handleDragOver(e, section.id, rule.pos)}
        onDragLeave={handleDragLeave}
        onDrop={e => handleDrop(e, section, rule.pos)}
        sx={{
          cursor: draggable ? 'grab' : 'default', opacity: isDragging ? 0.5 : 1,
          borderTop: isDragOver ? `2px solid ${theme.palette.primary.main}` : undefined,
          '&:active': { cursor: 'grabbing' }
        }}
      >
        {/* A security group cannot itself hold a group rule (PVE forbids
            nesting), so `isGroupRule` stays off here: no purple chips, no
            dashed-out source/destination. */}
        <RuleRowLeadingCells
          rule={rule}
          enabled={isRuleEnabled(rule)}
          onToggleEnable={() => handleToggleEnable(section, rule)}
          locked={lockOf(section.id)}
          busy={busy}
        />
        <RuleTrafficCells rule={rule} />
        {/* No "Applied to" cell per rule: membership belongs to the group, not
            to one of its rules, and repeating the same count on every row said
            nothing. It lives on the group header, next to the members action. */}
        <RuleActionCell rule={rule} />
        <RuleLogCommentCells rule={rule} />
        <RuleRowActionsCell
          onEdit={() => openEditRule(section, rule)}
          onDelete={() => { void handleDeleteRule(section, rule) }}
          logs={{ rule, onOpen: () => setRuleLogs({ group: section.id, pos: rule.pos }) }}
          locked={lockOf(section.id)}
          busy={busy}
        />
      </TableRow>
    )
  }

  // ── Render SG section row ──
  const renderSectionRow = (section: PolicySection) => {
    const isExpanded = expandedSections.has(section.id)

    return (
      <TableRow
        key={`section-${section.id}`}
        sx={{
          bgcolor: sectionRowBg,
          '&:hover': { bgcolor: sectionRowHoverBg },
          cursor: 'pointer',
          '& td': { borderBottom: `1px solid ${paletteAlpha(theme, 'divider', 0.15)}` }
        }}
        tabIndex={0}
        aria-expanded={isExpanded}
        onKeyDown={e => {
          if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); toggleSection(section.id) }
        }}
        onClick={() => toggleSection(section.id)}
      >
        <TableCell
          colSpan={11}
          data-testid={`sg-header-${section.id}`}
          sx={{ py: 1, px: 2, borderLeft: `4px solid ${objectColour(section.id, microsegPolicy?.zones)}` }}
        >
          <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, minWidth: 0 }}>
              <i
                className={isExpanded ? 'ri-arrow-down-s-line' : 'ri-arrow-right-s-line'}
                style={{ fontSize: 20, color: theme.palette.text.secondary, flexShrink: 0 }}
              />
              <Box component="span" data-testid={`sg-dot-${section.id}`} sx={objectDotSx(objectColour(section.id, microsegPolicy?.zones))} />
              <span style={{ fontSize: 13, fontWeight: 700, whiteSpace: 'normal', overflowWrap: 'anywhere' }}>{section.name}</span>
              {isZoneGroup(section.id) && (
                <Tooltip title={zoneLock}>
                  <Chip size="small" variant="outlined" data-testid={`sg-locked-${section.id}`} icon={<i className="ri-lock-line" style={{ fontSize: 12 }} />} label={t('networkPage.zoneObjectChip')} sx={{ height: 20, fontSize: 10 }} />
                </Tooltip>
              )}
              {section.comment && (
                <Typography variant="caption" title={section.comment} sx={{ color: 'text.secondary', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  · {section.comment}
                </Typography>
              )}
              <Chip
                label={t('firewall.rulesCount', { count: section.ruleCount })}
                size="small"
                sx={{ height: 20, fontSize: 10, ml: 0.5 }}
              />
              <Tooltip
                title={membersPending(section.id)
                  ? t('networkPage.loading')
                  : [
                    section.appliedToKnown === false ? t('networkPage.rulesOnDemand.membersUnknown') : '',
                    section.appliedTo.length > 0
                      ? section.appliedTo.map(v => `${v.name} (${v.vmid})`).join(', ')
                      : (section.appliedToKnown === false ? '' : t('networkPage.noVmsReferencing')),
                    guestsNotScanned > 0 ? t('firewall.membersPartial', { count: guestsNotScanned }) : '',
                  ].filter(Boolean).join(' · ')
                }
              >
                <Chip
                  icon={<i className="ri-computer-line" style={{ fontSize: 12 }} />}
                  label={membersLabel(section)}
                  data-testid={`sg-members-${section.id}`}
                  size="small"
                  variant="outlined"
                  onClick={() => setMembersOf(section.id)}
                  sx={{ height: 20, fontSize: 10 }}
                />
              </Tooltip>
              {/* A group can also be attached at cluster or node scope; without
                  this the chip above would read "0 VMs" on a group that is very
                  much in use. */}
              {(() => {
                const scope = computeScopeRefs(section.id, clusterRules, hostRulesByNode)

                if (!scope.cluster && scope.nodes.length === 0) return null

                const parts = [
                  scope.cluster ? t('firewall.membersScopeCluster') : '',
                  scope.nodes.length > 0 ? t('firewall.membersScopeNodes', { nodes: scope.nodes.join(', ') }) : '',
                ].filter(Boolean)

                return (
                  <Tooltip title={parts.join(' · ')}>
                    <Chip
                      icon={<i className="ri-server-line" style={{ fontSize: 12 }} />}
                      label={scope.cluster ? t('firewall.cluster') : scope.nodes.length}
                      size="small"
                      variant="outlined"
                      color="primary"
                      sx={{ height: 20, fontSize: 10, cursor: 'help' }}
                    />
                  </Tooltip>
                )
              })()}
            </Box>

            <Box sx={{ display: 'flex', gap: 0.5, alignItems: 'center', flexShrink: 0 }} onClick={e => e.stopPropagation()}>
              <Tooltip title={t('firewall.membersTitle', { group: section.name })}>
                <IconButton size="small" onClick={() => setMembersOf(section.id)}>
                  <i className="ri-links-line" style={{ fontSize: 16 }} />
                </IconButton>
              </Tooltip>
              <Tooltip title={t('networkPage.firewallLogs')}>
                <IconButton size="small" onClick={() => setLogsOf(section.id)}>
                  <i className="ri-terminal-box-line" style={{ fontSize: 16 }} />
                </IconButton>
              </Tooltip>
              <WriteTip title={t('networkPage.addRule')} {...(isZoneGroup(section.id) ? { allowed: false, hint: zoneLock } : {})}>
                <IconButton size="small" aria-label={t('networkPage.addRule')} disabled={!groupWritable(section.id) || busy} onClick={() => openAddRule(section.id)}>
                  <i className="ri-add-line" style={{ fontSize: 16 }} />
                </IconButton>
              </WriteTip>
              <WriteTip title={t('networkPage.delete')} {...(isZoneGroup(section.id) ? { allowed: false, hint: zoneLock } : {})}>
                <IconButton size="small" aria-label={t('networkPage.delete')} color="error" disabled={!groupWritable(section.id) || busy} onClick={() => handleDeleteGroup(section.id)}>
                  <i className="ri-delete-bin-line" style={{ fontSize: 14 }} />
                </IconButton>
              </WriteTip>
            </Box>
          </Box>
        </TableCell>
      </TableRow>
    )
  }

  // ── Render rule rows for a SG section ──
  const renderSGRuleRows = (section: PolicySection) => {
    if (!expandedSections.has(section.id)) return null

    if (section.rules.length === 0) {
      return (
        <TableRow key={`empty-${section.id}`}>
          <TableCell colSpan={11} sx={{ py: 3, textAlign: 'center', color: 'text.secondary' }}>
            <Typography variant="body2">{t('networkPage.noRules')}</Typography>
            <WriteTip {...(isZoneGroup(section.id) ? { allowed: false, hint: zoneLock } : {})}>
              <Button size="small" sx={{ mt: 1 }} disabled={!groupWritable(section.id) || busy} onClick={() => openAddRule(section.id)}>
                {t('networkPage.addRule')}
              </Button>
            </WriteTip>
          </TableCell>
        </TableRow>
      )
    }

    return section.rules.map((rule, idx) => renderRuleRow(section, rule, idx))
  }

  return (
    <Box sx={{ p: 3 }}>
      <FirewallLoadAlert error={loadError} onRetry={reload} />
      {orphans.length > 0 && (
        <Alert
          severity='warning'
          data-testid='sg-orphans'
          sx={{ mb: 2, py: 0.25, '& .MuiAlert-message': { minWidth: 0, overflow: 'hidden', flex: '1 1 0' } }}
          action={(
            <WriteTip>
              <Button color='inherit' size='small' disabled={!writable} onClick={() => { setOrphansError(null); setOrphansAsked(true) }} sx={{ whiteSpace: 'nowrap' }}>
                {t('networkPage.groupUsage.orphansRemove')}
              </Button>
            </WriteTip>
          )}
        >
          <Tooltip title={orphansTitle}>
            <Typography variant='body2' noWrap>
              {t('networkPage.groupUsage.orphans', { count: orphanGuests.length, groups: orphans.map(o => o.group).join(', ') })}
            </Typography>
          </Tooltip>
        </Alert>
      )}

      <NetMetrics items={[
        { label: tr('보안 그룹', 'Security groups'), value: sections.length, icon: 'shield-line', active: usage === 'all', onClick: () => setUsage('all') },
        { label: tr('그룹 규칙', 'Group rules'), value: sections.reduce((n,s) => n + s.ruleCount, 0), icon: 'list-check' },
        { label: tr('연결된 VM', 'Linked guests'), value: sections.every(known) ? linked.size : linked.size ? linked.size + '+' : '—', icon: 'computer-line' },
        { label: tr('영역 관리', 'Managed by zones'), value: managed.length, total: sections.length, active: usage === 'zone', onClick: () => setUsage(usage === 'zone' ? 'all' : 'zone') },
        { label: tr('미사용 그룹', 'No linked guests'), value: unused.length, total: sections.length, color: 'warning.main', hint: tr('조회 완료 기준','Verified groups only'), active: usage === 'unused', onClick: () => setUsage(usage === 'unused' ? 'all' : 'unused') },
        { label: tr('사용 중인 그룹', 'Groups in use'), value: used.length, total: sections.length, color: 'success.main', active: usage === 'used', onClick: () => setUsage(usage === 'used' ? 'all' : 'used') },
      ]} />
      {/* Toolbar */}
      <Box sx={{ ...netHead, justifyContent: 'space-between', mb: 1 }}>
        {/* MOAVI: 왼쪽 묶음이 남은 폭을 써야 '모두 접기'가 아래 줄로 내려가지 않음 */}
        <Box sx={{ ...netRow, flex: '1 1 auto' }}>
          <TextField
            size="small" placeholder={t('networkPage.searchPolicies')} value={search}
            onChange={e => setSearch(e.target.value)}
            InputProps={{
              startAdornment: <i className="ri-search-line" style={{ marginRight: 6, fontSize: 16, color: theme.palette.text.disabled }} />,
              sx: { fontSize: 13 }
            }}
            sx={{ width: 'min(240px,100%)' }}
          />
          <Button size="small" variant="outlined" onClick={expandAll}>{t('common.expandAll')}</Button>
          <Button size="small" variant="outlined" onClick={collapseAll}>{t('common.collapseAll')}</Button>
        </Box>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
          <WriteTip>
            <Button size="small" variant="contained" startIcon={<i className="ri-add-line" />} onClick={() => setGroupDialogOpen(true)} disabled={!writable}>
              {t('networkPage.newPolicy')}
            </Button>
          </WriteTip>
          <Button size="small" variant="outlined" startIcon={<i className="ri-refresh-line" />} onClick={() => { reload(); void reloadGroupUsage(true) }}>
            {t('networkPage.refresh')}
          </Button>
        </Box>
      </Box>

      <Box sx={{ ...netSplit, gridTemplateColumns: { xs: 'minmax(0,1fr)', xl: selectedGroup ? 'minmax(0,1fr) 300px' : 'minmax(0,1fr)' } }}>
      {/* SG flat table */}
      {filteredSections.length > 0 ? (
        <TableContainer component={Paper} sx={{ borderRadius: '3px', border: `1px solid ${paletteAlpha(theme, 'divider', 0.1)}` }}>
          <Table size="small">
            <RulesTableHead withLogs />
            <TableBody>
              {filteredSections.map(section => (
                <Fragment key={section.id}>{renderSectionRow(section)}{renderSGRuleRows(section)}</Fragment>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      ) : (
        <Paper sx={{ p: 4, textAlign: 'center', border: `1px dashed ${paletteAlpha(theme, 'divider', 0.3)}` }}>
          <i className="ri-shield-line" style={{ fontSize: 48, opacity: 0.3 }} />
          <Typography variant="body1" sx={{ mt: 2, color: 'text.secondary' }}>{t('networkPage.noSecurityGroup')}</Typography>
          <WriteTip>
            <Button sx={{ mt: 2 }} disabled={!writable} onClick={() => setGroupDialogOpen(true)}>{t('networkPage.createGroup')}</Button>
          </WriteTip>
        </Paper>
      )}

      {selectedGroup && <NetPanel title={tr('그룹 상세', 'Group details')} icon="shield-line">
        <Box sx={{ p: 1.5, fontSize: 13 }}>
          <b>{tr('이름', 'Name')} · {selectedGroup.name}</b>
          <Box sx={{ color: 'text.secondary', my: 1 }}>{selectedGroup.comment}</Box>
          {isZoneGroup(selectedGroup.id) && <Alert severity="info">{zoneLock}</Alert>}
          <Box sx={{ my: 1 }}>{tr('활성 규칙', 'Enabled rules')} · {selectedGroup.activeRuleCount} / {selectedGroup.ruleCount}</Box>
          <Box sx={netHead}>{tr('연결된 VM', 'Linked guests')}</Box>
          {selectedGroup.appliedTo.map(vm => <Box key={vm.vmid} sx={{ py: 1, borderBottom: '1px solid var(--mui-palette-divider)' }}>{vm.name} · {vm.vmid} · {vm.node}</Box>)}
          {!known(selectedGroup) ? <Typography variant="caption">{t('networkPage.rulesOnDemand.membersUnknown')}</Typography> : !selectedGroup.appliedTo.length && <Typography variant="caption">{t('networkPage.noVmsReferencing')}</Typography>}
          <Box sx={{ ...netRow, mt: 1.5 }}>
            <Button size="small" variant="outlined" onClick={() => setMembersOf(selectedGroup.id)}>{tr('구성원 보기','View members')}</Button>
            <Button size="small" onClick={() => setLogsOf(selectedGroup.id)}>{tr('방화벽 기록 보기','View firewall logs')}</Button>
            <Button size="small" color="inherit" onClick={() => setFocus('')}>{tr('상세 닫기','Hide details')}</Button>
          </Box>
        </Box>
      </NetPanel>}
      </Box>
      {/* ══ DIALOGS ══ */}

      {/* Rule form dialog */}
      <RuleFormDialog
        open={ruleDialogOpen}
        onClose={() => setRuleDialogOpen(false)}
        onSubmit={() => { void handleRuleSubmit() }}
        submitDisabled={busy}
        isNew={ruleDialogIsNew}
        scope={ruleDialogScope}
        rule={ruleForm}
        onRuleChange={setRuleForm}
        securityGroups={securityGroups}
        aliases={aliases}
        ipsets={ipsets}
      />

      {/* Members: which guests carry a rule referencing this group */}
      {membersOf && (
        <SecurityGroupMembersDialog
          open
          groupName={membersOf}
          connectionId={selectedConnection}
          guests={vmFirewallData}
          membership={groupMembers(membersOf, vmFirewallData, deployedSnapshot, groupUsage, zoneTags)}
          loadGuestRules={loadGuestRules}
          guestsNotScanned={guestsNotScanned}
          onClose={() => setMembersOf(null)}
          onChanged={touched => { touched.forEach(guest => { void reloadVMFirewallRules(guest) }) }}
          locked={isZoneGroup(membersOf) ? t('networkPage.zoneMembersLocked') : undefined}
        />
      )}

      {logsOf && (
        <FirewallLogDialog
          open
          onClose={() => setLogsOf(null)}
          connectionId={selectedConnection}
          scope={{ kind: 'group', group: logsOf }}
          subject={logsOf}
          guests={guestsByVmid}
        />
      )}

      {ruleLogs && (
        <FirewallLogDialog
          open
          onClose={() => setRuleLogs(null)}
          connectionId={selectedConnection}
          scope={{ kind: 'group', group: ruleLogs.group }}
          subject={t('firewallLog.ruleSubject', { name: ruleLogs.group, pos: ruleLogs.pos })}
          guests={guestsByVmid}
          ruleFilter={{ kind: 'groupRule', group: ruleLogs.group, pos: ruleLogs.pos }}
        />
      )}

      {/* Create Security Group */}
      <Dialog open={groupDialogOpen} onClose={() => setGroupDialogOpen(false)} maxWidth="sm" fullWidth>
        <DialogTitle>{t('networkPage.createSgTitle')}</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ mt: 2 }}>
            <TextField label={t('common.name')} value={newGroup.group} onChange={e => setNewGroup({ ...newGroup, group: e.target.value })} placeholder="sg-web" fullWidth size="small"
              error={newGroupReserved} helperText={newGroupReserved ? t('networkPage.zoneNameReserved') : undefined} />
            <TextField label={t('common.description')} value={newGroup.comment} onChange={e => setNewGroup({ ...newGroup, comment: e.target.value })} fullWidth size="small" />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setGroupDialogOpen(false)}>{t('common.cancel')}</Button>
          <Button variant="contained" onClick={() => { void handleCreateGroup() }} disabled={!newGroup.group || newGroupReserved || busy}>{t('networkPage.createButton')}</Button>
        </DialogActions>
      </Dialog>

      {/* Delete Security Group: the guests carrying it are read first, and detached with it */}
      {groupToDelete && (
        <DeleteSecurityGroupDialog
          key={groupToDelete}
          groupName={groupToDelete}
          connectionId={selectedConnection}
          rules={securityGroups.find(g => g.group === groupToDelete)?.rules ?? []}
          scope={computeScopeRefs(groupToDelete, clusterRules, hostRulesByNode)}
          nodes={nodeNames}
          check={checkGroupUsage}
          guestStatus={guestStatusByKey}
          nodeStatus={nodeStatus}
          onClose={() => setGroupToDelete(null)}
          onDeleted={groupDeleted}
        />
      )}

      {/* Rules naming a deleted group: removed from the guests that still carry one */}
      <MicrosegConfirmDialog
        open={orphansAsked}
        title={t('networkPage.groupUsage.orphansConfirmTitle')}
        body={t('networkPage.groupUsage.orphansConfirmBody')}
        infoLines={orphans.flatMap(o => (groupUsage?.groups[o.group] ?? []).map(m => ({
          icon: '',
          text: `${m.type}/${m.vmid}/${o.group}`,
          content: <GuestOnNodeLine guest={m} guestStatus={guestStatusByKey[`${m.type}/${m.vmid}`]} nodeStatus={nodeStatus?.[m.node]} extra={o.group} />,
        }))).slice(0, 8)}
        confirmLabel={t('networkPage.groupUsage.orphansRemove')}
        color='warning'
        busy={removingOrphans}
        error={orphansError}
        onConfirm={() => { void removeOrphans() }}
        onCancel={() => setOrphansAsked(false)}
      />

      {/* Delete Rule Confirmation: names the group and the rule */}
      {confirmDialog}
    </Box>
  )
}
