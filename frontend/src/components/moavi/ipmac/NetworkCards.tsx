'use client'

import { useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import {
  Alert,
  Box,
  Button,
  ButtonBase,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  LinearProgress,
  Typography,
  alpha
} from '@mui/material'

import type { InventoryCluster, TopologyFilters } from '@/app/(dashboard)/infrastructure/topology/types'
import type { NetworkMap } from '@/app/(dashboard)/infrastructure/topology/hooks/useTopologyNetworks'
import type { IpMacHvConn } from '@/lib/moavi/ipmac/merge'
import { inventoryHref, KIND_LABEL } from '@/lib/moavi/ipmac/rows'
import { kindOf } from '@/lib/moavi/ipmac/kinds'
import { vmStatusOf } from '@/lib/moavi/ipmac/topoHv'

type Guest = {
  name: string
  host: string
  status: string
  href: string
  tags?: string
  ips: string[]
}
type Group = { name: string; detail: string; guests: Map<string, Guest> }
type Source = {
  connections: InventoryCluster[]
  filters: TopologyFilters
  hv: IpMacHvConn[] | null
  networkMap: NetworkMap
}

// 구성이 같은 NIC가 여러 개여도 VM 수는 한 번만 세고 이 네트워크의 IP만 모은다.
export function groupNetworks({ connections, filters, hv, networkMap }: Source, unknown: string, noVlan: string) {
  const groups = new Map<string, Group>()
  function add(key: string[], name: string, detail: string, guest: Omit<Guest, 'ips'>, ips: string[]) {
    const id = JSON.stringify(key)
    const group = groups.get(id) ?? {
      name,
      detail,
      guests: new Map<string, Guest>()
    }
    const previous = group.guests.get(guest.href)
    group.guests.set(guest.href, {
      ...guest,
      ips: [...new Set([...(previous?.ips ?? []), ...ips])]
    })
    groups.set(id, group)
  }
  const visible = (status: string) => !filters.vmStatus || filters.vmStatus === 'all' || filters.vmStatus === status
  for (const c of connections) {
    if (filters.connectionId && c.id !== filters.connectionId) continue
    for (const host of c.nodes)
      for (const v of host.guests ?? []) {
        if (!visible(v.status)) continue
        const type = v.type || 'qemu'
        const href = inventoryHref({
          vmid: String(v.vmid),
          connId: c.id,
          node: host.node,
          type
        })
        const guest = {
          name: v.name || 'VM ' + v.vmid,
          host: host.node,
          status: v.status,
          href,
          tags: v.tags
        }
        const nics = networkMap.get([c.id, type, host.node, v.vmid].join(':'))
        if (!nics?.length) add(['pve', c.id], unknown, c.name, guest, [])
        for (const nic of nics ?? []) {
          const s = nic.segment
          const bridge = nic.bridge === 'unknown' ? '' : nic.bridge
          const label = s.key === 'no-vlan' ? (bridge ? noVlan : unknown) : s.label
          const detail = [c.name, bridge, s.vnet, s.zone, s.zoneType?.toUpperCase()].filter(Boolean).join(' · ')
          add(['pve', c.id, s.key, bridge], label, detail, guest, nic.ip ? [nic.ip] : [])
        }
      }
  }
  for (const c of hv ?? []) {
    if (filters.connectionId && c.id !== filters.connectionId) continue
    const hosts = new Map(c.hosts.map(h => [h.id, h.name]))
    for (const v of c.vms) {
      const status = vmStatusOf(v.power)
      if (!visible(status)) continue
      const href =
        '/infrastructure/inventory?' +
        new URLSearchParams({
          selectType: 'extvm',
          selectId: c.id + ':' + v.id
        })
      const guest = {
        name: v.name,
        host: hosts.get(v.hostId) ?? '',
        status,
        href
      }
      const detail = c.name + ' · ' + KIND_LABEL[kindOf(c.type)]
      for (const n of v.nics.length ? v.nics : [{ network: '', ips: [] }]) {
        add(['hv', c.id, n.network], n.network || unknown, detail, guest, n.ips)
      }
    }
  }
  return groups
}

const colors = ['#2874e9', '#8059d5', '#009889', '#585bd9']
/** MOAVI: 카드마다 먼저 보이는 VM 수 — 나머지는 '더 보기'(네트워크 창) */
const FOLD = 6

export default function NetworkCards({
  connections,
  filters,
  hv,
  networkMap,
  busy,
  toolbar,
  actions,
  children
}: Source & { actions?: HTMLElement | null; busy: boolean; toolbar: ReactNode; children: ReactNode }) {
  const t = useTranslations()
  const tr = useTranslations('networkCards')
  const [graph, setGraph] = useState(false)
  const [selected, setSelected] = useState<{
    id: string
    href?: string
  } | null>(null)
  const [error, setError] = useState(false)
  const grid = useRef<HTMLDivElement>(null)
  const groups = useMemo(
    () => groupNetworks({ connections, filters, hv, networkMap }, tr('unknown'), tr('untagged')),
    [connections, filters, hv, networkMap, tr]
  )
  const target = selected && groups.get(selected.id)
  const guests = target ? [...target.guests.values()].filter(g => !selected?.href || selected.href === g.href) : []
  const status = (v: string) => (['running', 'stopped', 'paused'].includes(v) ? t('topologyGlance.' + v) : tr('state'))
  const exportCards = async () => {
    setError(false)
    try {
      const { toPng } = await import('html-to-image')
      if (!grid.current) return
      const link = document.createElement('a')
      link.download = 'networks.png'
      link.href = await toPng(grid.current, { pixelRatio: 2 })
      link.click()
    } catch {
      setError(true)
    }
  }
  const controls = (
    <Box
      sx={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'flex-end',
        flexWrap: 'wrap',
        gap: 1
      }}
    >
      <Button
        size='small'
        onClick={() => setGraph(!graph)}
        startIcon={<i className={graph ? 'ri-layout-grid-line' : 'ri-node-tree'} />}
      >
        {graph ? tr('cards') : tr('graph')}
      </Button>
      {graph ? (
        toolbar
      ) : (
        <Button
          size='small'
          variant='outlined'
          disabled={!groups.size || busy}
          onClick={exportCards}
          startIcon={<i className='ri-download-2-line' />}
        >
          {t('topology.exportPng')}
        </Button>
      )}
    </Box>
  )
  return (
    <>
      {actions ? createPortal(controls, actions) : controls}
      {graph ? (
        children
      ) : (
        <>
          {busy && <LinearProgress />}
          {error && <Alert severity='error'>{tr('failed')}</Alert>}
          {!busy && !groups.size && <Typography sx={{ p: 5, textAlign: 'center' }}>{tr('empty')}</Typography>}
          <Box
            ref={grid}
            sx={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit,minmax(min(245px,100%),1fr))',
              gap: 3,
              p: 4,
              bgcolor: 'background.paper',
              // MOAVI: 구성도와 같은 높이 — 길어지면 안에서 스크롤, 카드는 위로 맞춤
              alignItems: 'start',
              maxHeight: 'clamp(440px, 65vh, 840px)',
              overflowY: 'auto'
            }}
          >
            {[...groups].map(([id, group], index) => {
              const color = colors[index % colors.length]
              return (
                <Box
                  key={id}
                  sx={{
                    borderRadius: '10px',
                    border: 1,
                    borderColor: alpha(color, 0.32),
                    borderTop: '3px solid ' + color,
                    p: 3,
                    bgcolor: alpha(color, 0.055)
                  }}
                >
                  <ButtonBase
                    onClick={() => setSelected({ id })}
                    sx={{
                      // MOAVI: 짧은 이름 뒤에 설명이 같은 줄로 붙던 것 (VLAN 없음FC-DC) — 이름은 한 줄 차지
                      display: 'flex',
                      textAlign: 'left',
                      fontFamily: 'inherit',
                      fontWeight: 750,
                      color: 'primary.main',
                      maxWidth: '100%'
                    }}
                  >
                    {group.name}
                  </ButtonBase>
                  <Typography variant='caption' component='div' color='text.secondary' sx={{ mb: 2 }}>
                    {group.detail} · {tr('count', { count: group.guests.size })}
                  </Typography>
                  {[...group.guests.values()].slice(0, FOLD).map(g => (
                    <ButtonBase
                      key={g.href}
                      onClick={() => setSelected({ id, href: g.href })}
                      sx={{
                        display: 'flex',
                        textAlign: 'left',
                        width: '100%',
                        py: 1,
                        gap: 2,
                        fontFamily: 'inherit',
                        '&:hover': { bgcolor: 'action.hover' }
                      }}
                    >
                      <Box
                        component='span'
                        sx={{
                          fontSize: 13,
                          fontWeight: 650,
                          flex: 1,
                          minWidth: 0
                        }}
                      >
                        {g.name}
                      </Box>
                      <Typography variant='caption' color='text.secondary' sx={{ maxWidth: '55%', textAlign: 'right' }}>
                        {g.ips.join(', ') || tr('ip')}
                      </Typography>
                      <Box
                        component='span'
                        title={status(g.status)}
                        role='img'
                        aria-label={status(g.status)}
                        sx={{
                          borderRadius: '50%',
                          width: 8,
                          height: 8,
                          bgcolor:
                            g.status === 'running'
                              ? 'success.main'
                              : g.status === 'paused'
                                ? 'warning.main'
                                : 'text.disabled'
                        }}
                      />
                    </ButtonBase>
                  ))}
                  {group.guests.size > FOLD && (
                    <ButtonBase onClick={() => setSelected({ id })}
                      sx={{ mt: 1, fontFamily: 'inherit', fontSize: 12.5, fontWeight: 650, color: 'primary.main' }}>
                      {tr('more', { count: group.guests.size - FOLD })}
                    </ButtonBase>
                  )}
                </Box>
              )
            })}
          </Box>
          <Dialog
            scroll='body'
            fullWidth
            maxWidth='sm'
            open={!!guests.length}
            onClose={() => setSelected(null)}
            aria-labelledby='network-title'
            sx={{ '& .MuiDialog-paper': { overflowWrap: 'anywhere' } }}
          >
            <DialogTitle id='network-title'>{target?.name}</DialogTitle>
            <DialogContent>
              <Typography color='text.secondary'>{target?.detail}</Typography>
              {guests.map(g => (
                <Box key={g.href} sx={{ mt: 3, borderTop: 1, borderColor: 'divider', pt: 3 }}>
                  <Typography fontWeight={700}>
                    {g.name} · {status(g.status)}
                  </Typography>
                  <Typography variant='body2'>
                    {[g.host, g.tags, g.ips.join(', ') || tr('ip')].filter(Boolean).join(' · ')}
                  </Typography>
                  <Button component={Link} href={g.href} size='small'>
                    {t('topology.viewInInventory')}
                  </Button>
                </Box>
              ))}
            </DialogContent>
            <DialogActions>
              <Button onClick={() => setSelected(null)}>{t('common.close')}</Button>
            </DialogActions>
          </Dialog>
        </>
      )}
    </>
  )
}
