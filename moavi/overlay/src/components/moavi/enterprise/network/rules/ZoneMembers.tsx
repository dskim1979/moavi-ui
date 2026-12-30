'use client'

import { useMemo, useState } from 'react'
import { Box, Button, ButtonBase, Dialog, DialogContent, MenuItem, Select, TextField, ToggleButton, ToggleButtonGroup } from '@mui/material'
import { useTranslations } from 'next-intl'
import type { MicrosegZone, ZoneState } from '@/lib/microseg/types'
import type { ZoneEdits } from '@/app/(dashboard)/automation/network/components/microseg/useZoneEdits'
import { useMicrosegClusterWrite, useMicrosegWrite } from '@/app/(dashboard)/automation/network/components/microseg/microsegAccess'
import {
  guestId,
  memberId,
  zoneMembers,
  type PolicyGuest,
  type ZoneMember,
} from '@/app/(dashboard)/automation/network/components/microseg/zoneModel'
import { ZoneHeaderActions } from '@/app/(dashboard)/automation/network/components/microseg/ZonePanelActions'
import { NetPanel, netBorder, netCard, netRow } from '../NetPanels'
import MoaviZoneTable from './MoaviZoneTable'

type Props = {
  edits: ZoneEdits
  guests: PolicyGuest[]
  known: boolean
  add: () => void
  assign: (zone: MicrosegZone) => void
  change: (zone: MicrosegZone, state: ZoneState) => void
  inspect: (zone: MicrosegZone) => void
  selected: string | null
  select: (id: string) => void
}

export default function ZoneMembers({ edits, guests, known, add, assign, change, inspect, selected, select }: Props) {
  const t = useTranslations('networkAdmin')
  const n = useTranslations('networkLayout')
  const p = useTranslations('microsegPilot.policy')
  const { canWrite } = useMicrosegWrite()
  const { canWriteOn, canWriteSome } = useMicrosegClusterWrite()
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('')
  const [moving, setMoving] = useState('')
  const [details, setDetails] = useState(false)
  const { policy, zones, flows } = edits
  const renamed = edits.pendingChanges.diff?.renamedZones
  const members = useMemo(() => {
    const rows = new Map(
      zones.map((z) => [
        z.id,
        zoneMembers({ ...z, name: renamed?.get(z.id) ?? z.name }, policy.policy.tag_prefix, guests, policy.pending_members, zones),
      ])
    )
    const assigned = new Set([...rows.values()].flatMap((list) => list.map(memberId)))
    rows.set(
      '',
      guests
        .filter((g) => !assigned.has(guestId(g)))
        .map((guest) => ({
          connectionId: guest.connectionId,
          guest,
          ref: { vmid: guest.vmid, type: guest.type, node: guest.node },
          pending: false,
        }))
    )
    return rows
  }, [zones, policy, guests, renamed])
  const visible = zones.filter((z) => [z.name, z.label].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
  const zone = selected === '' ? undefined : (visible.find((z) => z.id === selected) ?? visible[0])
  const rows = members.get(zone?.id ?? '') ?? []
  const count = (id: string) => flows.filter((f) => f.src_zone_id === id || f.dst_zone_id === id).length
  const pick = (id: string) => {
    select(id)
    setFilter('')
    setMoving('')
  }
  const columns = { display: 'grid', gridTemplateColumns: 'minmax(0,2fr) .7fr 1fr .7fr', gap: 1, alignItems: 'center', p: 1.5 }
  const member = (m: ZoneMember) => {
    const key = memberId(m)
    const disabled = !canWriteOn(m.connectionId) || edits.memberBusy
    const name = m.guest?.name || m.ref.type + ' ' + m.ref.vmid
    const text = [m.ref.vmid, m.ref.node, ...(m.guest?.ips ?? []), policy.clusters.length > 1 && edits.clusterName?.(m.connectionId)]
      .filter(Boolean)
      .join(' · ')
    if (![name, text].join(' ').toLowerCase().includes(filter.trim().toLowerCase())) return null
    return (
      <Box key={key} sx={{ ...netCard, ...netRow, p: 1.5 }}>
        <i className='ri-computer-line' />
        <Box sx={{ flex: '1 1 110px' }}>
          <strong>{name}</strong>
          <Box sx={{ fontSize: 12, color: 'text.secondary' }}>{text}</Box>
          {(m.pending || m.change) && (
            <Box color='warning.main'>
              {n('change')} · {m.change ? (m.change.kind === 'move' ? '→ ' + m.change.zoneName : t('remove')) : zone?.name}
            </Box>
          )}
        </Box>
        {m.change || m.pending ? (
          <Button size='small' disabled={disabled} onClick={() => edits.keepMember(m.ref, m.connectionId)}>
            {t('undo')}
          </Button>
        ) : (
          <>
            {zones.length > Number(!!zone) && (
              <Button size='small' disabled={disabled} onClick={() => setMoving(moving === key ? '' : key)} aria-expanded={moving === key}>
                {zone ? t('move') : t('assign')}
              </Button>
            )}
            {zone && (
              <Button size='small' color='error' disabled={disabled} onClick={() => edits.changeMember(m.ref, '', m.connectionId)}>
                {t('remove')}
              </Button>
            )}
            {moving === key && (
              <Select
                fullWidth
                size='small'
                value=''
                displayEmpty
                disabled={disabled}
                inputProps={{ 'aria-label': t('move') }}
                onChange={(e) => {
                  edits.changeMember(m.ref, e.target.value, m.connectionId)
                  setMoving('')
                }}
              >
                <MenuItem disabled value=''>
                  {t('assign')}
                </MenuItem>
                {zones
                  .filter((z) => z.id !== zone?.id)
                  .map((z) => (
                    <MenuItem value={z.id} key={z.id}>
                      {z.name}
                    </MenuItem>
                  ))}
              </Select>
            )}
          </>
        )}
      </Box>
    )
  }
  return (
    <NetPanel
      title={n('zones')}
      icon='layout-grid-line'
      action={
        <>
          <Button size='small' onClick={() => setDetails(true)}>
            {n('details')}
          </Button>
          <Button disabled={!canWrite} variant='contained' onClick={add} startIcon={<i className='ri-add-line' />}>
            {t('newZone')}
          </Button>
        </>
      }
    >
      <Box
        sx={{
          display: 'grid',
          gridTemplateColumns: { xs: 'minmax(0,1fr)', lg: '56% 44%' },
          minHeight: { lg: 'calc(100dvh - 248px)' },
          fontSize: 13.5,
        }}
      >
        <Box sx={{ p: 2, minWidth: 0 }}>
          <TextField size='small' label={t('zoneSearch')} value={query} onChange={(e) => setQuery(e.target.value)} sx={{ mb: 2 }} />
          <Box sx={{ ...columns, bgcolor: 'action.hover', color: 'text.secondary' }}>
            <span>{n('zones')}</span>
            <span>VM</span>
            <span>{t('state')}</span>
            <span>{t('rules')}</span>
          </Box>
          <Box sx={{ maxHeight: '56vh', overflowY: 'auto' }}>
            {visible.map((z) => (
              <ButtonBase
                key={z.id}
                aria-pressed={z.id === zone?.id}
                onClick={() => pick(z.id)}
                sx={{
                  ...columns,
                  width: '100%',
                  textAlign: 'left',
                  minHeight: 52,
                  borderBottom: netBorder,
                  bgcolor: z.id === zone?.id ? 'action.selected' : undefined,
                  '&:hover': { bgcolor: 'action.hover' },
                }}
              >
                <strong>
                  <span style={{ color: z.color }}>■</span> {z.name}
                </strong>
                <span>{known ? members.get(z.id)?.filter((m) => !m.change).length : '—'}</span>
                <Box
                  component='span'
                  color={z.state === 'enforce' ? 'success.main' : z.state === 'observe' ? 'warning.main' : 'text.secondary'}
                >
                  {t(z.state)}
                </Box>
                <span>{count(z.id)} ›</span>
              </ButtonBase>
            ))}
            {!visible.length && <Box sx={{ p: 2 }}>{p('table.noMatch')}</Box>}
          </Box>
          <Button fullWidth onClick={() => pick('')} aria-pressed={!zone} sx={{ justifyContent: 'space-between', minHeight: 50 }}>
            {t('unassigned')} VM <strong>{known ? members.get('')?.length : '—'} ›</strong>
          </Button>
        </Box>
        <Box sx={{ minWidth: 0, borderLeft: netBorder, bgcolor: 'action.hover', p: 2.25 }}>
          <Box sx={{ ...netRow, justifyContent: 'space-between', mb: 2 }}>
            <strong>{zone?.name ?? t('unassigned')}</strong>
            {zone && <ZoneHeaderActions key={zone.id} zone={zone} edits={edits} onAssign={() => assign(zone)} onDeleted={() => pick('')} />}
          </Box>
          {zone && (
            <>
              <Box sx={{ ...netRow, justifyContent: 'space-between' }}>
                {t('incoming')}
                <ToggleButtonGroup
                  exclusive
                  size='small'
                  value={zone.state}
                  disabled={!canWrite}
                  onChange={(_, state) => {
                    if (state) change(zone, state)
                  }}
                >
                  {(['disabled', 'observe', 'enforce'] as const).map((s) => (
                    <ToggleButton key={s} value={s}>
                      {t(s)}
                    </ToggleButton>
                  ))}
                </ToggleButtonGroup>
              </Box>
              <Box sx={{ my: 2, color: 'text.secondary' }}>{t('observeHint')}</Box>
            </>
          )}
          <Box sx={{ ...netRow, justifyContent: 'space-between', mb: 1.5 }}>
            <strong>
              {t('members')} {known ? rows.filter((m) => !m.change).length : '—'}
            </strong>
            {zone && (
              <Button size='small' disabled={!canWriteSome} variant='contained' onClick={() => assign(zone)}>
                ＋ {t('addVm')}
              </Button>
            )}
          </Box>
          {(rows.length > 5 || filter) && (
            <TextField
              fullWidth
              size='small'
              label={t('vmSearch')}
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              sx={{ mb: 1 }}
            />
          )}
          <Box sx={{ display: 'grid', gap: 1, maxHeight: '42vh', overflowY: 'auto' }}>{rows.map(member)}</Box>
          {zone && (
            <Button sx={{ mt: 2 }} onClick={() => inspect(zone)}>
              {n('allowed')} · {count(zone.id)} ›
            </Button>
          )}
        </Box>
      </Box>
      <Dialog open={details} maxWidth='lg' fullWidth onClose={() => setDetails(false)}>
        <DialogContent>
          <Button onClick={() => setDetails(false)}>{n('close')}</Button>
          <MoaviZoneTable
            connectionId={edits.connectionId}
            onOpenZone={(id) => {
              setDetails(false)
              setQuery('')
              if (id) pick(id)
              else if (canWrite) add()
            }}
          />
        </DialogContent>
      </Dialog>
    </NetPanel>
  )
}
