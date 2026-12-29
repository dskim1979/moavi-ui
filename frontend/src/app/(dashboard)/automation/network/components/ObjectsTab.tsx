'use client'

import { NetMetrics, NetPanel, NetSearch, NetSelect, netSplit, useNetText } from '@/components/moavi/enterprise/network/NetPanels'

import { paletteAlpha } from './paletteAlpha'
import { useEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'

import {
  Box, Button, Chip, Dialog, DialogTitle, DialogContent, DialogActions,
  IconButton, Paper, Stack, Table, TableBody, TableCell, TableContainer,
  TableHead, TableRow, TextField, Tooltip, Typography, useTheme, alpha
} from '@mui/material'

import * as firewallAPI from '@/lib/api/firewall'
import { useToast } from '@/contexts/ToastContext'

import { useMicrosegPolicy } from '@/lib/microseg/useMicroseg'

import FirewallLoadAlert from './FirewallLoadAlert'
import { WriteTip, useMicrosegWrite } from './microseg/microsegAccess'
import MicrosegConfirmDialog from './microseg/MicrosegConfirmDialog'
import { objectChipSx, objectColour, objectDotSx } from './microseg/objectColour'
import { ZONE_GROUP_PREFIX } from './rules/shared/groupMembership'
import { OBJECT_NAME_RE, validAliasCidr, validIpsetEntry } from '@/lib/firewall/objectValidate'

interface ObjectsTabProps {
  aliases: firewallAPI.Alias[]
  ipsets: firewallAPI.IPSet[]
  selectedConnection: string
  loading: boolean
  /** What failed on the last load of the firewall data, null when it all loaded. */
  loadError?: string | null
  reload: () => void
  view?: 'aliases' | 'ipsets'
}

export default function ObjectsTab({ aliases, ipsets, selectedConnection, loading, loadError, reload, view }: ObjectsTabProps) {
  const theme = useTheme()
  const t = useTranslations()
  const { showToast } = useToast()
  // A read-only user (no node.manage on the connection) sees every write control disabled, with the reason.
  const { canWrite } = useMicrosegWrite()
  const writable = canWrite && !!selectedConnection
  const { data: microsegPolicy } = useMicrosegPolicy(selectedConnection || null)
  const zones = microsegPolicy?.zones ?? []

  // Alias state
  const [aliasDialogOpen, setAliasDialogOpen] = useState(false)
  const [editingAlias, setEditingAlias] = useState<firewallAPI.Alias | null>(null)
  const [newAlias, setNewAlias] = useState({ name: '', cidr: '', comment: '' })

  const tr = useNetText()
  const [query, setQuery] = useState('')
  const [kind, setKind] = useState('')
  useEffect(() => {
    setAliasDialogOpen(false)
    setEditingAlias(null)
    setNewAlias({ name: '', cidr: '', comment: '' })
    setQuery('')
    setKind('')
  }, [selectedConnection])

  const ranges = aliases.filter(a => a.cidr.includes('/')).length
  const single = tr('단일 주소', 'Single address')
  const range = tr('주소 대역', 'Address range')
  const visible = aliases.filter(a => (!kind || (a.cidr.includes('/') ? 'range' : 'single') === kind)
    && [a.name, a.cidr, a.comment].join(' ').toLowerCase().includes(query.trim().toLowerCase()))

  // IP Set state
  const [ipsetDialogOpen, setIPSetDialogOpen] = useState(false)
  const [editingIPSet, setEditingIPSet] = useState<{ name: string; comment: string } | null>(null)
  const [newIPSet, setNewIPSet] = useState({ name: '', comment: '' })
  const [ipsetEntryDialog, setIPSetEntryDialog] = useState<{ open: boolean; ipsetName: string }>({ open: false, ipsetName: '' })
  const [newIPSetEntry, setNewIPSetEntry] = useState({ cidr: '', comment: '' })

  // The alias or IP set whose deletion is asked (themed dialog, never a native confirm), and that deletion while it runs
  // ipsetEntry: name = 세트 이름, cidr = 지울 항목 (살아 있는 방화벽에서 바로 지워지므로 확인을 거침)
  const [toDelete, setToDelete] = useState<{ kind: 'alias' | 'ipset' | 'ipsetEntry'; name: string; cidr?: string } | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const askDelete = (kind: 'alias' | 'ipset' | 'ipsetEntry', name: string, cidr?: string) => {
    setDeleteError(null)
    setToDelete({ kind, name, cidr })
  }

  const totalIPSetEntries = ipsets.reduce((acc, s) => acc + (s.members?.length || 0), 0)

  // The zone objects (pcz-*) are the micro-segmentation engine's: read-only here, as in the Firewalling table.
  const isZoneObject = (name: string) => name.toLowerCase().startsWith(ZONE_GROUP_PREFIX)
  const zoneLock = t('networkPage.zoneObjectLocked')
  const lockTip = (name: string) => (isZoneObject(name) ? { allowed: false, hint: zoneLock } : {})
  const objectWritable = (name: string) => writable && !isZoneObject(name)
  const lockChip = (name: string) => isZoneObject(name) && (
    <Tooltip title={zoneLock}>
      <Chip size="small" variant="outlined" data-testid={`object-locked-${name}`} icon={<i className="ri-lock-line" style={{ fontSize: 12 }} />} label={t('networkPage.zoneObjectChip')} sx={{ height: 20, fontSize: 10 }} />
    </Tooltip>
  )

  // One write at a time: the dialogs' buttons wait for it (a second click would send it twice).
  const [busy, setBusyState] = useState(false)
  // The ref stops a second click that lands before the buttons re-render disabled.
  const busyRef = useRef(false)
  const setBusy = (on: boolean) => { busyRef.current = on; setBusyState(on) }
  /** Runs a write; a failure is said in Korean first, with what the server answered after it. */
  const runWrite = async (write: () => Promise<void>, done: () => void) => {
    if (busyRef.current) return
    setBusy(true)
    try {
      await write()
      done()
      reload()
    } catch (err: any) {
      showToast(t('networkPage.objectWriteFailed', { reason: err?.message || t('networkPage.error') }), 'error')
    } finally {
      setBusy(false)
    }
  }

  // What the forms refuse before sending (the server refuses it too, with a 400)
  const nameError = (name: string) => (!name ? undefined : isZoneObject(name) ? t('networkPage.zoneNameReserved') : !OBJECT_NAME_RE.test(name) ? t('networkPage.objectNameInvalid') : undefined)
  const cidrError = (cidr: string) => (cidr && !validAliasCidr(cidr) ? t('networkPage.objectCidrInvalid') : undefined)
  const entryError = (cidr: string) => (cidr && !validIpsetEntry(cidr) ? t('networkPage.objectEntryInvalid') : undefined)

  // ── Alias handlers ──
  const handleCreateAlias = () => runWrite(
    () => firewallAPI.createAlias(selectedConnection, newAlias),
    () => {
      showToast(t('networkPage.aliasCreated'), 'success')
      setAliasDialogOpen(false)
      setNewAlias({ name: '', cidr: '', comment: '' })
    },
  )

  const handleUpdateAlias = async () => {
    if (!editingAlias) return
    const { name, cidr, comment } = editingAlias
    await runWrite(
      () => firewallAPI.updateAlias(selectedConnection, name, { cidr, comment: comment || '' }),
      () => {
        showToast(t('networkPage.aliasUpdated'), 'success')
        setEditingAlias(null)
      },
    )
  }

  const confirmDelete = async () => {
    if (!toDelete) return
    setDeleting(true)
    try {
      if (toDelete.kind === 'alias') await firewallAPI.deleteAlias(selectedConnection, toDelete.name)
      else if (toDelete.kind === 'ipsetEntry') await firewallAPI.deleteIPSetEntry(selectedConnection, toDelete.name, toDelete.cidr || '')
      else await firewallAPI.deleteIPSet(selectedConnection, toDelete.name)
      showToast(t(toDelete.kind === 'alias' ? 'networkPage.aliasDeleted' : toDelete.kind === 'ipsetEntry' ? 'networkPage.entryDeleted' : 'networkPage.ipSetDeleted'), 'success')
      setToDelete(null)
      reload()
    } catch (err: any) {
      setDeleteError(t('networkPage.objectWriteFailed', { reason: err?.message || t('networkPage.error') }))
    } finally {
      setDeleting(false)
    }
  }

  // ── IP Set handlers ──
  const handleCreateIPSet = () => runWrite(
    () => firewallAPI.createIPSet(selectedConnection, newIPSet),
    () => {
      showToast(t('networkPage.ipSetCreated'), 'success')
      setIPSetDialogOpen(false)
      setNewIPSet({ name: '', comment: '' })
    },
  )

  const handleUpdateIPSet = async () => {
    if (!editingIPSet) return
    const { name, comment } = editingIPSet
    await runWrite(
      () => firewallAPI.updateIPSetComment(selectedConnection, name, comment),
      () => {
        showToast(t('networkPage.ipSetUpdated'), 'success')
        setEditingIPSet(null)
      },
    )
  }

  const handleAddIPSetEntry = async () => {
    const ipsetName = ipsetEntryDialog.ipsetName
    if (!ipsetName) return
    await runWrite(
      () => firewallAPI.addIPSetEntry(selectedConnection, ipsetName, { ...newIPSetEntry, cidr: newIPSetEntry.cidr.trim() }),
      () => {
        showToast(t('networkPage.entryAdded'), 'success')
        setIPSetEntryDialog({ open: false, ipsetName: '' })
        setNewIPSetEntry({ cidr: '', comment: '' })
      },
    )
  }

  return (
    <Box sx={{ p: 3 }}>
      <FirewallLoadAlert error={loadError} onRetry={reload} />

      {/* ── Aliases Section ── */}
      {(!view || view === 'aliases') && <Box sx={{ mb: 2 }}>
        <NetMetrics items={[
          { label: tr('전체 별칭', 'Total aliases'), value: aliases.length, icon: 'price-tag-3-line', onClick: () => setKind(''), active: !kind },
          { label: single, value: aliases.length - ranges, total: aliases.length, color: 'success.main', onClick: () => setKind('single'), active: kind === 'single' },
          { label: range, value: ranges, total: aliases.length, icon: 'global-line', onClick: () => setKind('range'), active: kind === 'range' },
          { label: tr('설명 등록', 'Documented'), value: aliases.filter(a => a.comment?.trim()).length, total: aliases.length, icon: 'file-text-line' },
        ]} />
        <Box sx={netSplit}>
        <NetPanel title={t('firewall.aliases')} action={<>
          <Chip label={t('firewall.aliasesCount', { count: aliases.length })} size="small" />
          <NetSearch label={tr('이름, 주소, 설명 검색', 'Name, address, description')} value={query} onChange={setQuery} />
          <NetSelect label={tr('유형', 'Type')} value={kind} onChange={setKind} options={[['', tr('모든 유형', 'All types')], ['single', single], ['range', range]]} />
          <WriteTip>
            <Button variant="contained" startIcon={<i className="ri-add-line" />} onClick={() => { setEditingAlias(null); setAliasDialogOpen(true) }} disabled={!writable || busy}>
              {t('networkPage.new')}
            </Button>
          </WriteTip>
        </>}>
        <TableContainer>
          <Table size="small">
            <TableHead>
              <TableRow sx={{ bgcolor: alpha(theme.palette.background.default, 0.6) }}>
                <TableCell sx={{ fontWeight: 700 }}>{t('common.name')}</TableCell>
                <TableCell sx={{ fontWeight: 700 }}>{t('firewall.cidr')}</TableCell>
                <TableCell sx={{ fontWeight: 700 }}>{tr('유형', 'Type')}</TableCell>
                <TableCell sx={{ fontWeight: 700 }}>{t('firewall.description')}</TableCell>
                <TableCell sx={{ width: 100 }}></TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {visible.map((alias) => (
                <TableRow key={alias.name} hover>
                  <TableCell>
                    <Chip
                      size="small"
                      variant="outlined"
                      label={alias.name}
                      data-testid={`alias-chip-${alias.name}`}
                      sx={objectChipSx(objectColour(alias.name, zones), theme)}
                    />
                    {lockChip(alias.name)}
                  </TableCell>
                  <TableCell><span style={{ fontSize: 13 }}>{alias.cidr}</span></TableCell>
                  <TableCell>{alias.cidr.includes('/') ? range : single}</TableCell>
                  <TableCell sx={{ color: 'text.secondary', fontSize: 13 }}>{alias.comment || '-'}</TableCell>
                  <TableCell>
                    <Box sx={{ display: 'flex', gap: 0.5 }}>
                      <WriteTip title={t('networkPage.edit')} {...lockTip(alias.name)}>
                        <IconButton size="small" aria-label={t('networkPage.edit')} disabled={!objectWritable(alias.name) || busy} onClick={() => { setAliasDialogOpen(false); setEditingAlias({ ...alias }) }}>
                          <i className="ri-edit-line" style={{ fontSize: 16 }} />
                        </IconButton>
                      </WriteTip>
                      <WriteTip title={t('networkPage.delete')} {...lockTip(alias.name)}>
                        <IconButton size="small" aria-label={t('networkPage.delete')} color="error" disabled={!objectWritable(alias.name)} onClick={() => askDelete('alias', alias.name)}>
                          <i className="ri-delete-bin-line" style={{ fontSize: 16 }} />
                        </IconButton>
                      </WriteTip>
                    </Box>
                  </TableCell>
                </TableRow>
              ))}
              {visible.length === 0 && !loading && !loadError && (
                <TableRow>
                  <TableCell colSpan={5} sx={{ textAlign: 'center', py: 4, color: 'text.secondary' }}>
                    {aliases.length ? tr('검색 결과가 없습니다.', 'No matches.') : t('networkPage.noAliasConfiguredLabel')}
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </TableContainer>
        </NetPanel>
        <Stack spacing={1.5}>
      {/* Create Alias */}
       {aliasDialogOpen && <Box role="dialog" aria-label={t('networkPage.createAliasTitle')}>
        <NetPanel title={t('networkPage.createAliasTitle')} icon="edit-line">
        <Box sx={{ px: 2 }}>
          <Stack spacing={2} sx={{ mt: 2 }}>
            <TextField autoFocus label={t('common.name')} value={newAlias.name} onChange={(e) => setNewAlias({ ...newAlias, name: e.target.value })} placeholder="net-mgmt" fullWidth size="small"
              error={!!nameError(newAlias.name)} helperText={nameError(newAlias.name)} />
            <TextField label={t('firewall.cidr')} value={newAlias.cidr} onChange={(e) => setNewAlias({ ...newAlias, cidr: e.target.value })} placeholder="10.99.99.0/24" fullWidth size="small"
              error={!!cidrError(newAlias.cidr)} helperText={cidrError(newAlias.cidr)} />
            <TextField label={t('common.description')} value={newAlias.comment} onChange={(e) => setNewAlias({ ...newAlias, comment: e.target.value })} fullWidth size="small" />
          </Stack>
          <Typography sx={{ my: 2, fontSize: 12, color: 'text.secondary' }}>{tr('규칙의 출발지와 도착지에 사용할 주소나 대역을 입력하세요.', 'Enter an address or range to use as a rule source or destination.')}</Typography>
        </Box>
        <DialogActions>
          <Button onClick={() => setAliasDialogOpen(false)}>{t('common.cancel')}</Button>
          <Button variant="contained" onClick={() => { void handleCreateAlias() }} disabled={!writable || busy || !newAlias.name || !newAlias.cidr || !!nameError(newAlias.name) || !!cidrError(newAlias.cidr)}>{t('networkPage.createButton')}</Button>
        </DialogActions>
        </NetPanel>
      </Box>}

      {/* Edit Alias */}
       {!!editingAlias && <Box role="dialog" aria-label={t('networkPage.editAlias')}>
        <NetPanel title={t('networkPage.editAlias')} icon="edit-line">
        <Box sx={{ px: 2 }}>
          <Stack spacing={2} sx={{ mt: 2 }}>
            <TextField label={t('common.name')} value={editingAlias?.name || ''} disabled fullWidth size="small" />
            <TextField autoFocus label={t('firewall.cidr')} value={editingAlias?.cidr || ''} onChange={(e) => setEditingAlias(prev => prev ? { ...prev, cidr: e.target.value } : null)} fullWidth size="small"
              error={!!cidrError(editingAlias?.cidr || '')} helperText={cidrError(editingAlias?.cidr || '')} />
            <TextField label={t('common.description')} value={editingAlias?.comment || ''} onChange={(e) => setEditingAlias(prev => prev ? { ...prev, comment: e.target.value } : null)} fullWidth size="small" />
          </Stack>
          <Typography sx={{ my: 2, fontSize: 12, color: 'text.secondary' }}>{tr('규칙의 출발지와 도착지에 사용할 주소나 대역을 입력하세요.', 'Enter an address or range to use as a rule source or destination.')}</Typography>
        </Box>
        <DialogActions>
          <Button onClick={() => setEditingAlias(null)}>{t('common.cancel')}</Button>
          <Button variant="contained" onClick={() => { void handleUpdateAlias() }} disabled={!editingAlias || !objectWritable(editingAlias.name) || busy || !editingAlias?.cidr || !!cidrError(editingAlias?.cidr || '')}>{t('common.save')}</Button>
        </DialogActions>
        </NetPanel>
      </Box>}

          <NetPanel title={tr('등록한 주소', 'Registered addresses')} icon="global-line">
            <Box sx={{ p: 2, fontSize: 13 }}>{tr('IP 세트', 'IP sets')} {ipsets.length}</Box>
          </NetPanel>
        </Stack>
        </Box>
      </Box>}

      {/* ── IP Sets Section ── */}
      {(!view || view === 'ipsets') && <Paper sx={{ border: `1px solid ${paletteAlpha(theme, 'divider', 0.15)}` }}>
        <Box sx={{ p: 2, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 1, minHeight: 54, borderBottom: `1px solid ${paletteAlpha(theme, 'divider', 0.15)}` }}>
          <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 2 }}>
            <Typography variant="h6" sx={{ fontWeight: 700 }}>{t('firewall.ipSets')}</Typography>
            <Chip label={t('networkPage.setsAndEntries', { sets: ipsets.length, entries: totalIPSetEntries })} size="small" />
          </Box>
          <WriteTip>
            <Button variant="contained" startIcon={<i className="ri-add-line" />} onClick={() => setIPSetDialogOpen(true)} disabled={!writable}>
              {t('networkPage.new')}
            </Button>
          </WriteTip>
        </Box>

        <Box sx={{ p: 2 }}>
          <Stack spacing={2}>
            {ipsets.map((ipset) => {
              const colour = objectColour(ipset.name, zones)
              return (
              <Paper key={ipset.name} sx={{ border: `1px solid ${paletteAlpha(theme, 'divider', 0.15)}`, overflow: 'hidden' }}>
                <Box
                  data-testid={`ipset-header-${ipset.name}`}
                  sx={{ p: 2, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 1, overflowWrap: 'anywhere', bgcolor: alpha(theme.palette.background.default, 0.5), borderLeft: `4px solid ${colour}` }}
                >
                  <Box sx={{ minWidth: 0 }}>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                      <Box component="span" data-testid={`ipset-dot-${ipset.name}`} sx={objectDotSx(colour)} />
                      <span style={{ fontSize: 14, fontWeight: 600 }}>{ipset.name}</span>
                      {lockChip(ipset.name)}
                    </Box>
                    <Typography variant="caption" sx={{ color: 'text.secondary', fontSize: 12, display: 'block' }}>{ipset.comment || t('networkPage.noDescription')}</Typography>
                  </Box>
                  <Box sx={{ display: 'flex', gap: 1, alignItems: 'center', flexWrap: 'wrap' }}>
                    <Chip label={`${ipset.members?.length || 0} ${t('networkPage.entries')}`} size="small" />
                    <WriteTip {...lockTip(ipset.name)}>
                      <Button size="small" startIcon={<i className="ri-add-line" />} disabled={!objectWritable(ipset.name)} onClick={() => setIPSetEntryDialog({ open: true, ipsetName: ipset.name })}>
                        {t('networkPage.add')}
                      </Button>
                    </WriteTip>
                    <WriteTip title={t('networkPage.edit')} {...lockTip(ipset.name)}>
                      <IconButton size="small" aria-label={t('networkPage.edit')} disabled={!objectWritable(ipset.name)} onClick={() => setEditingIPSet({ name: ipset.name, comment: ipset.comment || '' })}>
                        <i className="ri-edit-line" />
                      </IconButton>
                    </WriteTip>
                    <WriteTip title={t('networkPage.delete')} {...lockTip(ipset.name)}>
                      <IconButton size="small" aria-label={t('networkPage.delete')} color="error" disabled={!objectWritable(ipset.name)} onClick={() => askDelete('ipset', ipset.name)}>
                        <i className="ri-delete-bin-line" />
                      </IconButton>
                    </WriteTip>
                  </Box>
                </Box>
                {ipset.members && ipset.members.length > 0 && (
                  <Box sx={{ p: 2, pt: 1 }}>
                    <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
                      {ipset.members.map((member, idx) => (
                        <Chip
                          key={idx}
                          label={<span style={{ fontSize: 12 }}>{member.cidr}</span>}
                          size="small"
                          variant="outlined"
                          onDelete={objectWritable(ipset.name) ? () => askDelete('ipsetEntry', ipset.name, member.cidr) : undefined}
                          data-testid={`ipset-entry-${ipset.name}`}
                          sx={objectChipSx(colour, theme)}
                        />
                      ))}
                    </Box>
                  </Box>
                )}
              </Paper>
              )
            })}
            {ipsets.length === 0 && !loading && (
              <Paper sx={{ p: 4, textAlign: 'center', border: `1px dashed ${paletteAlpha(theme, 'divider', 0.4)}` }}>
                <Typography variant="body2" sx={{ color: 'text.secondary' }}>{t('networkPage.noIpSetConfigured')}</Typography>
              </Paper>
            )}
          </Stack>
        </Box>
      </Paper>}

      {/* ══ DIALOGS ══ */}

      {/* Delete an alias or an IP set */}
      <MicrosegConfirmDialog
        open={!!toDelete}
        title={!toDelete ? '' : toDelete.kind === 'ipsetEntry'
          ? t('networkPage.deleteIpSetEntryConfirm', { name: toDelete.name, cidr: toDelete.cidr || '' })
          : t(toDelete.kind === 'alias' ? 'networkPage.deleteAliasConfirm' : 'networkPage.deleteIpSetConfirm', { name: toDelete.name })}
        body={!toDelete ? '' : toDelete.kind === 'ipsetEntry'
          ? t('networkPage.deleteIpSetEntryWarning', { name: toDelete.name, cidr: toDelete.cidr || '' })
          : t(toDelete.kind === 'alias' ? 'networkPage.deleteAliasWarning' : 'networkPage.deleteIpSetWarning', { name: toDelete.name })}
        confirmLabel={t('common.delete')}
        color='error'
        busy={deleting}
        error={deleteError}
        onConfirm={() => { void confirmDelete() }}
        onCancel={() => setToDelete(null)}
      />

      {/* Create IP Set */}
      <Dialog open={ipsetDialogOpen} onClose={() => setIPSetDialogOpen(false)} maxWidth="sm" fullWidth>
        <DialogTitle>{t('networkPage.createIpSetTitle')}</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ mt: 2 }}>
            <TextField label={t('common.name')} value={newIPSet.name} onChange={(e) => setNewIPSet({ ...newIPSet, name: e.target.value })} placeholder="trusted-hosts" fullWidth size="small"
              error={!!nameError(newIPSet.name)} helperText={nameError(newIPSet.name)} />
            <TextField label={t('common.description')} value={newIPSet.comment} onChange={(e) => setNewIPSet({ ...newIPSet, comment: e.target.value })} fullWidth size="small" />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setIPSetDialogOpen(false)}>{t('common.cancel')}</Button>
          <Button variant="contained" onClick={() => { void handleCreateIPSet() }} disabled={busy || !newIPSet.name || !!nameError(newIPSet.name)}>{t('networkPage.createButton')}</Button>
        </DialogActions>
      </Dialog>

      {/* Edit IP Set */}
      <Dialog open={!!editingIPSet} onClose={() => setEditingIPSet(null)} maxWidth="sm" fullWidth>
        <DialogTitle>{t('networkPage.editIpSet')}</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ mt: 2 }}>
            <TextField label={t('common.name')} value={editingIPSet?.name || ''} disabled fullWidth size="small" />
            <TextField label={t('common.description')} value={editingIPSet?.comment || ''} onChange={(e) => setEditingIPSet(prev => prev ? { ...prev, comment: e.target.value } : null)} fullWidth size="small" />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setEditingIPSet(null)}>{t('common.cancel')}</Button>
          <Button variant="contained" onClick={() => { void handleUpdateIPSet() }} disabled={busy}>{t('common.save')}</Button>
        </DialogActions>
      </Dialog>

      {/* Add IP Set Entry */}
      <Dialog open={ipsetEntryDialog.open} onClose={() => setIPSetEntryDialog({ open: false, ipsetName: '' })} maxWidth="sm" fullWidth>
        <DialogTitle>{t('networkPage.addToTitle', { name: ipsetEntryDialog.ipsetName })}</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ mt: 2 }}>
            <TextField label={t('firewall.cidr')} value={newIPSetEntry.cidr} onChange={(e) => setNewIPSetEntry({ ...newIPSetEntry, cidr: e.target.value })} placeholder="10.0.0.0/24" fullWidth size="small"
              error={!!entryError(newIPSetEntry.cidr)} helperText={entryError(newIPSetEntry.cidr)} />
            <TextField label={t('networkPage.comment')} value={newIPSetEntry.comment} onChange={(e) => setNewIPSetEntry({ ...newIPSetEntry, comment: e.target.value })} fullWidth size="small" />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setIPSetEntryDialog({ open: false, ipsetName: '' })}>{t('common.cancel')}</Button>
          <Button variant="contained" onClick={() => { void handleAddIPSetEntry() }} disabled={busy || !newIPSetEntry.cidr || !!entryError(newIPSetEntry.cidr)}>{t('networkPage.add')}</Button>
        </DialogActions>
      </Dialog>
    </Box>
  )
}
