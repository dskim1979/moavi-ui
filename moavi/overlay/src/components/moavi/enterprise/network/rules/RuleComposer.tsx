'use client'

import { useMemo, useState } from 'react'
import {
  Alert,
  Box,
  Button,
  Checkbox,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  MenuItem,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
} from '@mui/material'
import { useFormatter, useTranslations } from 'next-intl'
import type { IPSet } from '@/lib/api/firewall'
import { useMicrosegSuggestions } from '@/lib/microseg/useMicrosegLists'
import { FlowSide, useZoneMembers, type FlowDialogProps } from '@/app/(dashboard)/automation/network/components/microseg/FlowDialog'
import { flowZoneHint } from '@/app/(dashboard)/automation/network/components/microseg/flowZoneHint'
import { useGroupGuests } from '@/app/(dashboard)/automation/network/components/microseg/useGroupGuests'
import { FLOW_PROTOS, validateFlowForm } from '@/app/(dashboard)/automation/network/components/microseg/zoneForm'
import { guestId, memberId, zoneMembers, type PolicyGuest } from '@/app/(dashboard)/automation/network/components/microseg/zoneModel'
import { useDialogAction } from '@/app/(dashboard)/automation/network/components/microseg/dialogParts'
import { useMicrosegWrite } from '@/app/(dashboard)/automation/network/components/microseg/microsegAccess'
import type { ZoneEdits } from '@/app/(dashboard)/automation/network/components/microseg/useZoneEdits'
import ExceptionDialog, { useExceptionScope } from '@/app/(dashboard)/automation/network/components/microseg/ExceptionDialog'
import {
  EXCEPTION_SERVICES,
  exceptionServiceFlows,
  servicesToChoices,
} from '@/app/(dashboard)/automation/network/components/microseg/exceptionModel'
import { netBorder, netCard, netDialog, netRow } from '../NetPanels'
import { addressMatches, listAddresses, matchingObservations, vmAddresses } from './addresses'
import MoaviFlowAssist from './MoaviFlowAssist'

type Side = { kind: 'zone' | 'vm' | 'list' | 'cidr'; zone: string; cidr: string; ids: string[]; list: string; query: string }
const initialSide = (zone = '', cidr = ''): Side => ({ kind: cidr ? 'cidr' : 'zone', zone, cidr, ids: [], list: '', query: '' })
const ref = ({ type, vmid, name }: PolicyGuest) => ({ type, vmid, name })

export default function RuleComposer({
  edits,
  ipsets,
  flow,
  initial,
  zones,
  onClose,
  onSave,
  clusterIds,
}: FlowDialogProps & { edits: ZoneEdits; ipsets: IPSet[] }) {
  const t = useTranslations()
  const a = useTranslations('networkAdmin')
  const d = useTranslations('microsegPilot.policy.flowDialog')
  const format = useFormatter()
  const seed = flow ?? initial
  const [src, setSrc] = useState(initialSide(seed?.src_zone_id, seed?.src_cidr))
  const [dst, setDst] = useState(initialSide(seed?.dst_zone_id, seed?.dst_cidr))
  const [proto, setProto] = useState(seed?.proto ?? 'tcp')
  const [port, setPort] = useState(seed?.dport ?? '')
  const [comment, setComment] = useState(seed?.comment ?? '')
  const [review, setReview] = useState(false)
  const { canWrite } = useMicrosegWrite()
  const { busy, error, run } = useDialogAction()
  const { policy, connectionId } = edits
  const { guests, status, errors: guestErrors } = useGroupGuests(clusterIds ?? [connectionId])
  const { clusters } = useExceptionScope(policy, connectionId, edits.clusterName)
  const hints = useZoneMembers(clusterIds)
  const pending = useMicrosegSuggestions(connectionId, { status: 'pending', limit: 200 })
  const choices = useMemo(() => guests.map((g) => ({ g, key: guestId(g), addresses: vmAddresses(g) })), [guests])
  const picked = (s: Side) => choices.filter((o) => s.ids.includes(o.key))
  const ranges = (s: Side) =>
    s.kind === 'vm'
      ? [...new Set(picked(s).flatMap((o) => o.addresses))]
      : s.kind === 'list'
        ? listAddresses(ipsets.find((i) => i.name === s.list))
        : [s.kind === 'cidr' ? s.cidr.trim() : '']
  const left = ranges(src),
    right = ranges(dst)
  const pair = src.kind === 'vm' && dst.kind === 'vm'
  const sources = picked(src).map((o) => o.g),
    destinations = picked(dst).map((o) => o.g)
  const cluster = sources[0]?.connectionId
  const renamed = edits.pendingChanges.diff?.renamedZones
  const members = useMemo(
    () =>
      zones.map((z) => ({
        z,
        list: zoneMembers(
          { ...z, name: renamed?.get(z.id) ?? z.name },
          policy.policy.tag_prefix,
          guests,
          policy.pending_members,
          zones
        ).filter((m) => !m.change),
      })),
    [zones, guests, policy, renamed]
  )
  const target = pair && destinations.length ? members.find((row) => dst.ids.every((id) => row.list.some((m) => memberId(m) === id))) : null
  const validPair =
    !!target &&
    sources.length === src.ids.length &&
    destinations.length === dst.ids.length &&
    !!cluster &&
    [...sources, ...destinations].every((g) => g.connectionId === cluster) &&
    (!clusters || clusters.options.some((o) => o.id === cluster)) &&
    !flow &&
    (!['tcp', 'udp'].includes(proto) || !!port.trim())
  const dport = port.trim()
  const base = {
    src_zone_id: src.kind === 'zone' ? src.zone : '',
    dst_zone_id: dst.kind === 'zone' ? dst.zone : '',
    proto,
    dport,
    comment: comment.trim(),
    origin: flow?.origin ?? 'manual',
  }
  const rules = pair ? [] : left.flatMap((src_cidr) => right.map((dst_cidr) => ({ ...base, src_cidr, dst_cidr })))
  const values = rules[0] ?? { ...base, src_cidr: '', dst_cidr: '' }
  const errors = validateFlowForm(values)
  const invalidVM = [src, dst].some(
    (s) => s.kind === 'vm' && (picked(s).some((o) => !o.addresses.length) || picked(s).length !== s.ids.length)
  )
  const multi = rules.length > 1
  const invalid = pair
    ? !validPair || !!errors.dport || !!errors.proto
    : invalidVM || !rules.length || (!!flow && multi) || rules.some((r) => Object.keys(validateFlowForm(r)).length > 0)
  const hits = pair
    ? matchingObservations(pending.data ?? [], [], { left, right, proto, dport })
    : matchingObservations(pending.data ?? [], rules)
  const services = EXCEPTION_SERVICES.flatMap((name) =>
    exceptionServiceFlows(name)
      .filter((f) => f.dport)
      .map((f) => ({ ...f, name }))
  )
  const service = services.find((f) => f.proto === proto && f.dport === dport)
  const affected = new Set<string>()
  for (const side of [src, dst]) {
    if (side.kind === 'vm') side.ids.forEach((id) => affected.add(id))
    else if (side.kind === 'zone') members.find((row) => row.z.id === side.zone)?.list.forEach((m) => affected.add(memberId(m)))
    else {
      const addresses = ranges(side)
      for (const o of choices)
        if (o.addresses.some((ip) => addresses.some((range) => addressMatches(ip.split('/')[0], range)))) affected.add(o.key)
    }
  }
  const save = () => {
    if (invalid || !canWrite || busy) return
    if (pair) {
      setReview(true)
      return
    }
    void run(async () => {
      if (multi) {
        await edits.saveFlows(rules)
        onClose()
      } else await onSave(values)
    })
  }
  const side = (s: Side, other: Side, set: (next: Side) => void, key: 'src' | 'dst') => {
    const update = (p: Partial<Side>) => set({ ...s, ...p })
    const selected = picked(s)
    const toggle = (id: string) => update({ ids: s.ids.includes(id) ? s.ids.filter((k) => k !== id) : [...s.ids, id] })
    const label = a(key)
    const addresses = key === 'src' ? left : right
    return (
      <Box sx={{ pb: 2, mb: 2, borderBottom: 1, borderColor: 'divider' }}>
        <Box sx={{ ...netRow, justifyContent: 'space-between', mb: 1.5 }}>
          <b>{label}</b>
          <ToggleButtonGroup
            sx={{
              bgcolor: 'action.hover',
              p: 0.75,
              '& button': { fontSize: 12, fontWeight: 650, border: '0 !important', px: 2, borderRadius: '6px !important' },
              '& .Mui-selected': { color: 'primary.main', bgcolor: 'background.paper', boxShadow: 1 },
            }}
            exclusive
            size='small'
            disabled={busy}
            value={s.kind}
            aria-label={d(key === 'src' ? 'srcKind' : 'dstKind')}
            onChange={(_, kind) => kind && update({ kind })}
          >
            <ToggleButton value='zone'>{d('kindZone')}</ToggleButton>
            <ToggleButton value='vm' disabled={other.kind !== 'zone' && (!!flow || other.kind !== 'vm')}>
              VM
            </ToggleButton>
            <ToggleButton value='list' disabled={other.kind !== 'zone'}>
              {a('lists')}
            </ToggleButton>
            <ToggleButton value='cidr' disabled={other.kind !== 'zone'}>
              {a('cidr')}
            </ToggleButton>
          </ToggleButtonGroup>
        </Box>
        {s.kind === 'vm' ? (
          <>
            <TextField
              fullWidth
              size='small'
              disabled={busy}
              label={a('vmSearch')}
              value={s.query}
              onChange={(e) => update({ query: e.target.value })}
            />
            <Box sx={{ ...netRow, my: 1 }}>
              {selected.map((o) => (
                <Chip
                  key={o.key}
                  size='small'
                  color='primary'
                  variant='outlined'
                  disabled={busy}
                  label={o.g.name || o.g.vmid}
                  onDelete={() => toggle(o.key)}
                />
              ))}
            </Box>
            <Box sx={{ ...netCard, maxHeight: 162, overflowY: 'auto' }}>
              {status !== 'ready' && (status === 'error' ? t('networkLayout.unavailable') : t('microsegPilot.loading'))}
              {choices
                .filter(({ g, addresses }) =>
                  [g.name, g.vmid, g.node, ...addresses].join(' ').toLowerCase().includes(s.query.trim().toLowerCase())
                )
                .map(({ g, key: id, addresses }) => (
                  <Box
                    component='label'
                    key={id}
                    sx={{
                      ...netRow,
                      borderBottom: 1,
                      borderColor: 'divider',
                      pr: 1.5,
                      bgcolor: s.ids.includes(id) ? 'action.selected' : undefined,
                    }}
                  >
                    <Checkbox size='small' checked={s.ids.includes(id)} disabled={busy} onChange={() => toggle(id)} />
                    <b>{g.name || g.vmid}</b> {g.vmid} · {edits.clusterName?.(g.connectionId)} · {g.node}
                    <Box sx={{ ml: 'auto', fontSize: 12 }}>{addresses.join(', ') || '—'}</Box>
                  </Box>
                ))}
            </Box>
          </>
        ) : s.kind === 'list' ? (
          <TextField
            select
            size='small'
            fullWidth
            label={a('lists')}
            disabled={busy}
            value={s.list}
            onChange={(e) => update({ list: e.target.value })}
          >
            <MenuItem value='' disabled>
              {a('lists')}
            </MenuItem>
            {ipsets.map((i) => (
              <MenuItem key={i.name} value={i.name} disabled={!listAddresses(i).length}>
                {i.name} · {listAddresses(i).length}
              </MenuItem>
            ))}
          </TextField>
        ) : (
          <FlowSide
            side={key}
            kind={s.kind}
            zoneId={s.zone}
            cidr={s.cidr}
            zones={zones}
            disabled={busy}
            cidrBlocked={other.kind !== 'zone'}
            error={errors[key]?.endsWith('.sideRequired') ? undefined : errors[key]}
            hint={flowZoneHint(s.cidr, hints, zones)}
            onKind={(kind) => update({ kind, zone: flowZoneHint(s.cidr, hints, zones)?.zoneId ?? s.zone })}
            onZone={(zone) => update({ zone })}
            onCidr={(cidr) => update({ cidr })}
          />
        )}
        {!pair && (s.kind === 'vm' || s.kind === 'list') && (
          <Box sx={{ mt: 1, fontSize: 12, color: 'text.secondary', overflowWrap: 'anywhere' }}>
            {a('snapshot')}
            <br />
            {addresses.join(', ') || '—'} {flow && multi && a('single')}
          </Box>
        )}
      </Box>
    )
  }
  return (
    <Dialog
      open
      onClose={busy ? undefined : onClose}
      maxWidth='lg'
      fullWidth
      aria-labelledby='microseg-flow-title'
      sx={{ ...netDialog, '& .MuiDialog-paper': { maxWidth: 1100, borderRadius: '10px' } }}
    >
      <DialogTitle sx={{ '&&': { minHeight: 58, px: 5 } }} id='microseg-flow-title'>
        {flow ? d('editTitle') : a('create')}
        <IconButton disabled={busy} sx={{ ml: 'auto' }} aria-label={t('networkLayout.close')} onClick={onClose}>
          <i className='ri-close-line' />
        </IconButton>
      </DialogTitle>
      <DialogContent
        sx={{ '&&': { p: 0 }, display: 'grid', gridTemplateColumns: { xs: 'minmax(0,1fr)', md: 'minmax(0,2fr) minmax(0,1fr)' } }}
      >
        <Box sx={{ p: { xs: 2, md: 6 }, fontSize: 14, minWidth: 0 }}>
          {side(src, dst, setSrc, 'src')}
          {side(dst, src, setDst, 'dst')}
          <Box sx={{ ...netRow, my: 4, gap: 2, alignItems: 'flex-start' }}>
            <TextField
              select
              label={a('service')}
              size='small'
              value={service?.name ?? ''}
              disabled={busy}
              sx={{ minWidth: 138, flex: 1 }}
              onChange={(e) => {
                const preset = services.find((f) => f.name === e.target.value)
                if (preset) {
                  setProto(preset.proto)
                  setPort(preset.dport)
                }
              }}
            >
              {services.map((f) => (
                <MenuItem key={f.name} value={f.name}>
                  {f.name.toUpperCase()} · {f.dport}
                </MenuItem>
              ))}
            </TextField>
            <TextField
              select
              label={d('proto')}
              disabled={busy}
              size='small'
              value={proto}
              onChange={(e) => setProto(e.target.value)}
              sx={{ minWidth: 125 }}
            >
              {FLOW_PROTOS.map((p) => (
                <MenuItem key={p} value={p}>
                  {p}
                </MenuItem>
              ))}
            </TextField>
            <TextField
              label={d('dport')}
              disabled={busy}
              size='small'
              value={port}
              onChange={(e) => setPort(e.target.value)}
              error={!!errors.dport}
              helperText={errors.dport ? t(errors.dport) : d('dportHint')}
              sx={{ flex: '1 1 180px' }}
            />
          </Box>
          <TextField
            fullWidth
            label={d('comment')}
            size='small'
            disabled={busy}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            slotProps={{ htmlInput: { maxLength: 200 } }}
          />
          {pair && <Alert severity='info'>{a('pairHint')}</Alert>}
          {error && (
            <Alert severity='error'>
              {error} {multi && a('partialWrite')}
            </Alert>
          )}
        </Box>
        <Box sx={{ bgcolor: 'action.hover', p: 5, borderLeft: netBorder, overflowWrap: 'anywhere', fontSize: 13 }}>
          <h3>
            <i className='ri-eye-line' /> {a('impact')}
          </h3>
          <p>{a('sample')}</p>
          <Box sx={{ ...netCard, p: 4, mb: 3, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 2 }}>
            <Box>
              {a('inventory')}
              <Box sx={{ fontWeight: 750, fontSize: 22 }}>
                {invalid || status !== 'ready' || Object.keys(guestErrors).length ? '—' : format.number(affected.size)}
              </Box>
            </Box>
            <Box sx={{ borderLeft: netBorder, pl: 3 }}>
              {a('matching')}
              <Box sx={{ fontWeight: 750, fontSize: 22 }}>
                {pending.error || !pending.data || invalid || (pair && invalidVM) ? '—' : format.number(hits.length)}
              </Box>
            </Box>
          </Box>
          <Box sx={{ ...netRow, justifyContent: 'space-between', fontSize: 15, fontWeight: 700, mb: 2 }}>
            {proto.toUpperCase()} {dport}
            <Chip size='small' color='primary' label={a('allow')} />
          </Box>
          {pending.error && <Alert severity='warning'>{t('networkLayout.unavailable')}</Alert>}
          {!invalid && (
            <Box sx={{ maxHeight: 235, overflowY: 'auto' }}>
              {hits.map((s, i) => (
                <Box key={s.id + i} sx={{ ...netCard, p: 1.5, mb: 1 }}>
                  <b>
                    {s.src_ip} → {s.dst_ip}
                  </b>
                  <br />
                  {s.proto.toUpperCase()} {s.dport} · ×{format.number(s.hits)}
                </Box>
              ))}
            </Box>
          )}
          {src.kind === 'zone' && dst.kind === 'zone' && (
            <MoaviFlowAssist
              connectionId={connectionId}
              flows={edits.flows}
              zones={zones}
              values={values}
              editingId={flow?.id}
              onPick={(p, v) => {
                setProto(p)
                setPort(v)
              }}
            />
          )}
        </Box>
      </DialogContent>
      <DialogActions sx={{ px: 5, py: 3, borderTop: netBorder }}>
        <Button disabled={busy} onClick={onClose}>
          {t('common.cancel')}
        </Button>
        <Button variant='contained' disabled={!canWrite || busy || invalid || !!(multi && error)} onClick={save}>
          {pair ? a('exception') : a('draft')}
          {!pair && multi ? ' · ' + rules.length : ''}
        </Button>
      </DialogActions>
      {review && target && validPair && (
        <ExceptionDialog
          open
          guests={guests}
          clusters={clusters}
          members={target.list}
          exception={{
            connectionId: cluster,
            sources: sources.map(ref),
            destinations: destinations.map(ref),
            services: servicesToChoices([{ proto, dport }]),
            comment,
          }}
          onClose={() => setReview(false)}
          onSave={async (draft) => {
            await edits.saveException(target.z.id, draft)
            onClose()
          }}
        />
      )}
    </Dialog>
  )
}
