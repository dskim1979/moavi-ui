'use client'

// MOAVI IP·MAC 관리 탭 (네트워크 구성 화면) — 노드(호스트) 아래에 VM 을 묶어 MAC·IP 를 한눈에
//  Proxmox: /api/v1/inventory(노드 IP·상태·CPU·메모리) + /api/v1/vms(VM MAC·IP·CPU·메모리)
//  VMware · Hyper-V · Nutanix · Citrix XenServer: /api/v1/moavi/ipmac (처음 읽는 연결은 잠시 뒤 다시 부름)
//  보기 전용 — 예약·할당은 다음 단계. 겹침(다른 VM·노드와 같은 MAC·IP)·IP 확인 안 됨 표시, CSV 내려받기
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/ipmac/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'

import Link from 'next/link'
import { useLocale } from 'next-intl'
import {
  Alert, Box, Button, Card, Chip, CircularProgress, FormControl, IconButton, InputAdornment, LinearProgress, MenuItem, Select,
  Table, TableBody, TableCell, TableContainer, TableHead, TablePagination, TableRow, TextField, ToggleButton, ToggleButtonGroup, Tooltip, Typography,
} from '@mui/material'

import type { IpMacHvConn } from '@/lib/moavi/ipmac/merge'
import { KIND_COLOR, KIND_LOGO, KIND_ORDER } from '@/lib/moavi/ipmac/kinds'
import {
  buildIpMac, fromHv, fromProxmox, groupIpMac, ipMacCsv, KIND_LABEL, summarize,
  type IpMacHost, type IpMacKind, type IpMacNic, type IpMacVm, type PveGuest, type PveInventory,
} from '@/lib/moavi/ipmac/rows'
import MoaviIpamPanel from './MoaviIpamPanel'

const TXT = {
  ko: {
    search: 'IP · MAC · 이름 · 네트워크 검색 (예: bc:24:11, 192.168.0.)',
    allKind: '전체', allConn: '모든 연결',
    hosts: '노드', guests: 'VM', macs: 'MAC', ips: 'IP',
    dupMac: 'MAC 겹침', dupIp: 'IP 겹침', noIp: 'IP 확인 안 됨',
    refresh: '새로 고침', csv: 'CSV 내려받기',
    colVm: 'VM', colCpu: 'CPU', colMem: '메모리', colMac: 'MAC 주소', colIp: 'IP 주소', colNet: '네트워크',
    tpl: '템플릿', ct: '컨테이너',
    online: '온라인', offline: '오프라인', maintenance: '점검 중', unknown: '상태 모름',
    stale: '마지막 확인', staleTip: '지금은 확인되지 않는 마지막 IP 입니다 (VM 꺼짐 또는 게스트 에이전트 응답 없음).',
    dupMacTip: '다른 VM 이나 노드도 이 MAC 을 씁니다. 눌러서 같은 MAC 을 쓰는 곳을 봅니다.',
    dupIpTip: '다른 VM 이나 노드도 이 IP 를 씁니다. 눌러서 같은 IP 를 쓰는 곳을 봅니다.',
    noIpCell: '확인 안 됨',
    noIpTip: 'VM 설정에 고정 IP 가 없고 게스트 도구(에이전트)도 IP 를 알려 주지 않았습니다.',
    noMacPve: 'Proxmox 는 노드 MAC 을 API 로 주지 않습니다',
    open: '인벤토리에서 열기',
    vmCount: (shown: number, total: number) => (shown === total ? `VM ${total}` : `VM ${shown} / ${total}`),
    noVm: '이 노드에 맞는 VM 이 없습니다.',
    warming: 'Proxmox VM 안의 IP 를 모으는 중입니다. 잠시 뒤 새로 고침하면 더 많은 IP 가 보입니다.',
    partial: '일부 Proxmox 연결이나 VM 정보를 읽지 못해 빠진 값이 있을 수 있습니다.',
    reading: '읽는 중',
    readFail: '읽지 못함',
    addrFail: '주소를 읽지 못함',
    note: 'IP 는 VM 설정에 고정한 값과 VM 안 게스트 도구(QEMU guest agent · VMware Tools · Hyper-V 통합 서비스 · Nutanix Guest Tools · XenServer VM Tools)가 알려 준 값입니다. 게스트 도구가 없으면 "확인 안 됨"으로 보입니다.',
    empty: '맞는 항목이 없습니다.',
    fail: '목록을 불러오지 못했습니다',
    rows: '쪽당 노드 수',
    expandAll: '모두 펼치기', collapseAll: '모두 접기',
    modeList: '주소 목록', modeIpam: '서브넷·예약',
  },
  en: {
    search: 'Search IP, MAC, name or network (e.g. bc:24:11, 192.168.0.)',
    allKind: 'All', allConn: 'All connections',
    hosts: 'Nodes', guests: 'VMs', macs: 'MAC', ips: 'IP',
    dupMac: 'MAC overlap', dupIp: 'IP overlap', noIp: 'IP unknown',
    refresh: 'Refresh', csv: 'Download CSV',
    colVm: 'VM', colCpu: 'CPU', colMem: 'Memory', colMac: 'MAC address', colIp: 'IP address', colNet: 'Network',
    tpl: 'template', ct: 'container',
    online: 'online', offline: 'offline', maintenance: 'maintenance', unknown: 'unknown',
    stale: 'last seen', staleTip: 'Last known IP, not confirmed now (VM stopped or guest agent not answering).',
    dupMacTip: 'Another VM or node uses this MAC too. Click to list them.',
    dupIpTip: 'Another VM or node uses this IP too. Click to list them.',
    noIpCell: 'unknown',
    noIpTip: 'No static IP in the VM config and the guest tools reported none.',
    noMacPve: 'Proxmox does not report node MACs over its API',
    open: 'Open in inventory',
    vmCount: (shown: number, total: number) => (shown === total ? `${total} VMs` : `${shown} / ${total} VMs`),
    noVm: 'No VM of this node matches.',
    warming: 'Collecting IPs from inside the Proxmox VMs. Refresh in a moment to see more.',
    partial: 'Some Proxmox connections or VMs could not be read, so values may be missing.',
    reading: 'Reading',
    readFail: 'Could not read',
    addrFail: 'Could not read addresses',
    note: 'IPs come from static addresses in the VM config and from the guest tools inside the VM (QEMU guest agent, VMware Tools, Hyper-V integration services, Nutanix Guest Tools, XenServer VM Tools). Without guest tools the IP shows as "unknown".',
    empty: 'Nothing matches.',
    fail: 'Could not load the list',
    rows: 'Nodes per page',
    expandAll: 'Expand all', collapseAll: 'Collapse all',
    modeList: 'Addresses', modeIpam: 'Subnets & reservations',
  },
}

type VmsPayload = { vms?: PveGuest[]; ipIndexWarming?: boolean; partial?: boolean }

const MONO = { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', fontSize: '0.8rem' }
function KindLogo({ kind, size = 18 }: { kind: IpMacKind; size?: number }) {
  return <Box component='img' src={KIND_LOGO[kind]} alt={KIND_LABEL[kind]} sx={{ width: size, height: size, flexShrink: 0, objectFit: 'contain' }} />
}
const MAX_POLLS = 8

function Addr({ value, dup, stale, tip, staleTip, staleLabel, onPick }: {
  value: string; dup: boolean; stale?: boolean; tip: string; staleTip: string; staleLabel: string; onPick: (v: string) => void
}) {
  const body = (
    <Box
      component='span'
      onClick={dup ? () => onPick(value) : undefined}
      sx={{
        ...MONO, display: 'inline-flex', alignItems: 'center', gap: 0.5,
        color: dup ? 'error.main' : stale ? 'text.disabled' : 'text.primary',
        cursor: dup ? 'pointer' : 'default', fontWeight: dup ? 600 : 400,
      }}
    >
      {dup && <i className='ri-error-warning-line' style={{ fontSize: 14 }} />}
      {value}
      {stale && <Typography component='span' variant='caption' color='text.disabled'>({staleLabel})</Typography>}
    </Box>
  )
  const title = [dup ? tip : '', stale ? staleTip : ''].filter(Boolean).join(' ')
  return title ? <Tooltip title={title}>{body}</Tooltip> : body
}

const pctText = (n: number | null) => (n == null ? '—' : `${n.toFixed(n < 10 ? 1 : 0)}%`)

export default function MoaviIpMacTab() {
  const en = useLocale() === 'en'
  const T = en ? TXT.en : TXT.ko

  const [inv, setInv] = useState<PveInventory | null>(null)
  const [vms, setVms] = useState<VmsPayload | null>(null)
  const [hv, setHv] = useState<IpMacHvConn[] | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const [kind, setKind] = useState<IpMacKind | ''>('')
  const [connId, setConnId] = useState('')
  const [onlyDup, setOnlyDup] = useState(false)
  const [onlyNoIp, setOnlyNoIp] = useState(false)
  const [page, setPage] = useState(0)
  const [perPage, setPerPage] = useState(20)
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set())
  const [mode, setMode] = useState<'list' | 'ipam'>('list')
  const polls = useRef(0)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const getJson = async (url: string) => {
    const res = await fetch(url, { cache: 'no-store' })
    const json = await res.json().catch(() => null)
    if (!res.ok) throw new Error(json?.error || `HTTP ${res.status}`)
    return json?.data
  }

  // 다른 하이퍼바이저 — 처음 읽는 연결이 있으면 잠시 뒤 다시 (최대 MAX_POLLS 번)
  const loadHv = useCallback(async (refresh = false) => {
    if (timer.current) clearTimeout(timer.current)
    try {
      const data: IpMacHvConn[] = await getJson(refresh ? '/api/v1/moavi/ipmac?refresh=1' : '/api/v1/moavi/ipmac')
      setHv(data ?? [])
      if ((data ?? []).some(c => c.reading) && polls.current < MAX_POLLS) {
        polls.current++
        timer.current = setTimeout(() => loadHv(), 5000)
      }
    } catch {
      // 연결 조회 권한이 없거나 실패 — Proxmox 만 보여 줌
      setHv([])
    }
  }, [])

  const load = useCallback(async (refresh = false) => {
    setLoading(true)
    setError(null)
    polls.current = 0
    const pve = Promise.all([getJson('/api/v1/inventory'), getJson(refresh ? '/api/v1/vms?refresh=1' : '/api/v1/vms')])
      .then(([i, v]) => { setInv(i ?? {}); setVms(v ?? {}) })
      .catch((e: any) => setError(e?.message || String(e)))
    await Promise.all([pve, loadHv(refresh)])
    setLoading(false)
  }, [loadHv])

  useEffect(() => {
    load()
    return () => { if (timer.current) clearTimeout(timer.current) }
  }, [load])

  // 주소의 ?q= (구성도 상세 창의 'IP·MAC 관리에서 보기') → 처음 검색어
  useEffect(() => {
    const sp = new URLSearchParams(window.location.search)
    const q0 = sp.get('q')
    if (q0) setQ(q0)
    if (sp.get('sub') === 'ipam') setMode('ipam')
  }, [])

  const data = useMemo(() => buildIpMac(fromProxmox(inv, vms?.vms), fromHv(hv)), [inv, vms, hv])
  const kinds = useMemo(() => KIND_ORDER.filter(k => data.hosts.some(h => h.kind === k) || data.vms.some(v => v.kind === k)), [data])
  const counts = useMemo(() => Object.fromEntries(KIND_ORDER.map(k => [k, {
    hosts: data.hosts.filter(h => h.kind === k).length, vms: data.vms.filter(v => v.kind === k).length,
  }])) as Record<IpMacKind, { hosts: number; vms: number }>, [data])
  const conns = useMemo(() => [...new Map(data.hosts.filter(h => !kind || h.kind === kind).map(h => [h.connId, h.connectionName])).entries()], [data, kind])
  const scoped = useMemo(() => ({
    hosts: data.hosts.filter(h => (!kind || h.kind === kind) && (!connId || h.connId === connId)),
    vms: data.vms.filter(v => (!kind || v.kind === kind) && (!connId || v.connId === connId)),
  }), [data, kind, connId])
  const sum = useMemo(() => summarize(scoped), [scoped])
  const groups = useMemo(() => groupIpMac(data, { q, kind, connId, onlyDup, onlyNoIp }), [data, q, kind, connId, onlyDup, onlyNoIp])

  useEffect(() => { setPage(0) }, [q, kind, connId, onlyDup, onlyNoIp])

  const pick = (v: string) => { setQ(v); setOnlyDup(false); setOnlyNoIp(false) }
  const toggle = (key: string) => setCollapsed(prev => {
    const next = new Set(prev)
    if (next.has(key)) next.delete(key); else next.add(key)
    return next
  })

  const downloadCsv = () => {
    const blob = new Blob([ipMacCsv(groups, en)], { type: 'text/csv;charset=utf-8' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `moavi-ip-mac-${new Date().toISOString().slice(0, 10)}.csv`
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  }

  const stat = (label: string, n: number, opts: { warn?: boolean; active?: boolean; onClick?: () => void } = {}) => (
    <Chip
      label={`${label} ${n.toLocaleString()}`}
      size='small'
      variant={opts.active ? 'filled' : 'outlined'}
      color={opts.warn && n > 0 ? 'error' : opts.active ? 'primary' : 'default'}
      onClick={opts.onClick}
      sx={{ fontWeight: 600 }}
    />
  )

  const addrProps = { staleTip: T.staleTip, staleLabel: T.stale, onPick: pick }

  // VM 의 MAC · IP · 네트워크 칸 — 카드별 정보가 있으면 카드마다 한 줄로 맞춤
  const nicLines = (v: IpMacVm) => {
    if (v.nics.length > 0) {
      return v.nics.map((n: IpMacNic, i) => ({ key: `${n.mac}-${i}`, mac: n.mac, ips: n.ips, stale: [] as string[], net: [n.label, n.network].filter(Boolean).join(' · ') }))
    }
    return [{ key: 'all', mac: '', ips: v.ips, stale: v.staleIps, net: '', macs: v.macs }] as any[]
  }

  const statusChip = (h: IpMacHost) => {
    const color = h.status === 'online' ? 'success' : h.status === 'offline' ? 'error' : h.status === 'maintenance' ? 'warning' : 'default'
    return <Chip size='small' label={T[h.status]} color={color as any} variant='outlined' sx={{ height: 20, fontSize: '0.7rem' }} />
  }

  const shownGroups = groups.slice(page * perPage, page * perPage + perPage)
  const pending = (hv ?? []).filter(c => c.reading)
  const failed = (hv ?? []).filter(c => !c.reading && (!c.ok || c.addrError))

  // 주소 목록 | 서브넷·예약 (IP 관리 대장)
  const modeBar = (
    <ToggleButtonGroup exclusive size='small' value={mode} onChange={(_e, v) => { if (v) setMode(v) }}
      sx={{ '& .MuiToggleButton-root': { textTransform: 'none', gap: 0.75, px: 1.5, py: 0.5 } }}>
      <ToggleButton value='list'><i className='ri-list-check-2' style={{ fontSize: 16 }} />{T.modeList}</ToggleButton>
      <ToggleButton value='ipam'><i className='ri-node-tree' style={{ fontSize: 16 }} />{T.modeIpam}</ToggleButton>
    </ToggleButtonGroup>
  )

  if (mode === 'ipam') {
    return (
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, flex: 1, minHeight: 0 }}>
        {modeBar}
        {loading && <LinearProgress />}
        <MoaviIpamPanel data={data} en={en} onPick={ip => { setMode('list'); pick(ip) }} />
      </Box>
    )
  }

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, flex: 1, minHeight: 0 }}>
      {modeBar}
      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, alignItems: 'center' }}>
        <TextField
          size='small'
          value={q}
          onChange={e => setQ(e.target.value)}
          placeholder={T.search}
          sx={{ minWidth: 320, flex: '1 1 320px', maxWidth: 480 }}
          InputProps={{ startAdornment: <InputAdornment position='start'><i className='ri-search-line' /></InputAdornment> }}
        />
        <FormControl size='small' sx={{ minWidth: 170 }}>
          <Select value={connId} displayEmpty onChange={e => setConnId(String(e.target.value))}>
            <MenuItem value=''>{T.allConn}</MenuItem>
            {conns.map(([id, name]) => <MenuItem key={id} value={id}>{name}</MenuItem>)}
          </Select>
        </FormControl>
        <Box sx={{ ml: 'auto', display: 'flex', gap: 1 }}>
          <Button size='small' variant='text' onClick={() => setCollapsed(collapsed.size ? new Set() : new Set(groups.map(g => g.host.key)))}>
            {collapsed.size ? T.expandAll : T.collapseAll}
          </Button>
          <Button size='small' variant='outlined' onClick={() => load(true)} disabled={loading}
            startIcon={loading ? <CircularProgress size={14} /> : <i className='ri-refresh-line' />}>{T.refresh}</Button>
          <Button size='small' variant='outlined' onClick={downloadCsv} disabled={groups.length === 0}
            startIcon={<i className='ri-download-2-line' />}>{T.csv}</Button>
        </Box>
      </Box>

      {/* 하이퍼바이저별로 나눠 보기 — 로고 · 이름 · 노드/VM 수 */}
      <ToggleButtonGroup
        exclusive
        size='small'
        value={kind}
        onChange={(_e, v) => { if (v !== null) { setKind(v); setConnId('') } }}
        sx={{ flexWrap: 'wrap', '& .MuiToggleButton-root': { textTransform: 'none', gap: 1, px: 1.5, py: 0.5 } }}
      >
        <ToggleButton value=''>
          <i className='ri-apps-2-line' style={{ fontSize: 16 }} />
          <Typography variant='body2' sx={{ fontWeight: 600 }}>{T.allKind}</Typography>
          <Typography variant='caption' color='text.secondary'>{data.hosts.length} · {data.vms.length}</Typography>
        </ToggleButton>
        {kinds.map(k => (
          <ToggleButton key={k} value={k} sx={{ borderBottom: `3px solid ${KIND_COLOR[k]} !important` }}>
            <KindLogo kind={k} />
            <Typography variant='body2' sx={{ fontWeight: 600 }}>{KIND_LABEL[k]}</Typography>
            <Typography variant='caption' color='text.secondary'>{counts[k]?.hosts ?? 0} · {counts[k]?.vms ?? 0}</Typography>
          </ToggleButton>
        ))}
      </ToggleButtonGroup>

      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, alignItems: 'center' }}>
        {stat(T.hosts, sum.hosts)}
        {stat(T.guests, sum.guests)}
        {stat(T.macs, sum.macs)}
        {stat(T.ips, sum.ips)}
        {stat(T.dupMac, sum.dupMacs, { warn: true, active: onlyDup, onClick: () => { setOnlyDup(v => !v); setOnlyNoIp(false) } })}
        {stat(T.dupIp, sum.dupIps, { warn: true, active: onlyDup, onClick: () => { setOnlyDup(v => !v); setOnlyNoIp(false) } })}
        {stat(T.noIp, sum.noIp, { active: onlyNoIp, onClick: () => { setOnlyNoIp(v => !v); setOnlyDup(false) } })}
      </Box>

      {error && <Alert severity='error'>{T.fail}: {error}</Alert>}
      {vms?.ipIndexWarming && <Alert severity='info'>{T.warming}</Alert>}
      {vms?.partial && <Alert severity='warning'>{T.partial}</Alert>}
      {pending.length > 0 && (
        <Alert severity='info' icon={<CircularProgress size={16} />}>
          {T.reading}: {pending.map(c => `${c.name} (${KIND_LABEL[c.type as IpMacKind] ?? c.type})`).join(', ')}
        </Alert>
      )}
      {failed.map(c => (
        <Alert key={c.id} severity='warning'>
          {c.ok ? T.addrFail : T.readFail}: {c.name} ({KIND_LABEL[c.type as IpMacKind] ?? c.type}) — {c.addrError || c.error}
        </Alert>
      ))}

      <Card sx={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
        <TableContainer sx={{ flex: 1, minHeight: 0 }}>
          <Table size='small' stickyHeader>
            <TableHead>
              <TableRow>
                <TableCell sx={{ width: 36 }} />
                <TableCell>{T.colVm}</TableCell>
                <TableCell align='right' sx={{ width: 70 }}>{T.colCpu}</TableCell>
                <TableCell align='right' sx={{ width: 80 }}>{T.colMem}</TableCell>
                <TableCell>{T.colMac}</TableCell>
                <TableCell>{T.colIp}</TableCell>
                <TableCell>{T.colNet}</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {loading && !inv && !hv && (
                <TableRow><TableCell colSpan={7} align='center' sx={{ py: 6 }}><CircularProgress size={24} /></TableCell></TableRow>
              )}
              {!loading && shownGroups.length === 0 && (
                <TableRow><TableCell colSpan={7} align='center' sx={{ py: 6, color: 'text.secondary' }}>{T.empty}</TableCell></TableRow>
              )}
              {shownGroups.map(({ host: h, vms: list, total }, gi) => {
                const open = !collapsed.has(h.key)
                const firstOfKind = gi === 0 || shownGroups[gi - 1].host.kind !== h.kind
                return (
                  <Fragment key={h.key}>
                    {/* 하이퍼바이저 구역 머리 — 종류가 바뀌는 곳마다 */}
                    {firstOfKind && (
                      <TableRow>
                        <TableCell colSpan={7} sx={{ py: 1, borderLeft: `4px solid ${KIND_COLOR[h.kind]}`, bgcolor: 'background.default' }}>
                          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                            <KindLogo kind={h.kind} size={22} />
                            <Typography variant='subtitle2' sx={{ fontWeight: 700 }}>{KIND_LABEL[h.kind]}</Typography>
                            <Typography variant='caption' color='text.secondary'>
                              {T.hosts} {counts[h.kind]?.hosts ?? 0} · {T.guests} {counts[h.kind]?.vms ?? 0}
                            </Typography>
                          </Box>
                        </TableCell>
                      </TableRow>
                    )}
                    {/* 노드 줄 — 노드 정보와 노드의 IP·MAC */}
                    <TableRow sx={{ bgcolor: 'action.hover', verticalAlign: 'top', '& td': { borderBottomColor: 'divider' } }}>
                      <TableCell sx={{ px: 0.5, borderLeft: `4px solid ${KIND_COLOR[h.kind]}` }}>
                        <IconButton size='small' onClick={() => toggle(h.key)}>
                          <i className={open ? 'ri-arrow-down-s-line' : 'ri-arrow-right-s-line'} />
                        </IconButton>
                      </TableCell>
                      <TableCell>
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                          <Tooltip title={KIND_LABEL[h.kind]}><Box sx={{ display: 'inline-flex' }}><KindLogo kind={h.kind} size={20} /></Box></Tooltip>
                          {h.href ? (
                            <Tooltip title={T.open}>
                              <Typography component={Link} href={h.href} variant='body2' sx={{ fontWeight: 700, color: 'text.primary', textDecoration: 'none', '&:hover': { color: 'primary.main' } }}>
                                {h.name}
                              </Typography>
                            </Tooltip>
                          ) : <Typography variant='body2' sx={{ fontWeight: 700 }}>{h.name}</Typography>}
                          {statusChip(h)}
                          <Typography variant='caption' color='text.secondary'>
                            {[KIND_LABEL[h.kind], h.connectionName, h.cluster].filter(Boolean).join(' · ')}
                          </Typography>
                          <Chip size='small' label={T.vmCount(list.length, total)} sx={{ height: 20, fontSize: '0.7rem' }} />
                        </Box>
                      </TableCell>
                      <TableCell align='right'><Typography variant='body2'>{pctText(h.cpuPct)}</Typography></TableCell>
                      <TableCell align='right'><Typography variant='body2'>{pctText(h.memPct)}</Typography></TableCell>
                      <TableCell>
                        {h.macs.length === 0
                          ? <Tooltip title={h.kind === 'pve' ? T.noMacPve : ''}><Typography variant='body2' color='text.disabled'>—</Typography></Tooltip>
                          : h.nics.filter(n => n.mac).map((n, i) => (
                            <Box key={`${n.mac}-${i}`}><Addr value={n.mac} dup={h.dupMacs.includes(n.mac)} tip={T.dupMacTip} {...addrProps} /></Box>
                          ))}
                      </TableCell>
                      <TableCell>
                        {h.ips.length === 0
                          ? <Typography variant='body2' color='text.disabled'>—</Typography>
                          : h.ips.map(ip => <Box key={ip}><Addr value={ip} dup={h.dupIps.includes(ip)} tip={T.dupIpTip} {...addrProps} /></Box>)}
                      </TableCell>
                      <TableCell>
                        {h.nics.filter(n => n.label || n.network).map((n, i) => (
                          <Typography key={i} variant='caption' component='div' color='text.secondary' sx={{ lineHeight: 1.7 }}>
                            {[n.label, n.network].filter(Boolean).join(' · ')}
                          </Typography>
                        ))}
                      </TableCell>
                    </TableRow>

                    {open && list.length === 0 && total > 0 && (
                      <TableRow><TableCell /><TableCell colSpan={6}><Typography variant='caption' color='text.secondary'>{T.noVm}</Typography></TableCell></TableRow>
                    )}

                    {/* VM 줄 */}
                    {open && list.map(v => {
                      const lines = nicLines(v)
                      return (
                        <TableRow key={v.key} hover sx={{ verticalAlign: 'top' }}>
                          <TableCell sx={{ borderLeft: `4px solid ${KIND_COLOR[v.kind]}33` }} />
                          <TableCell sx={{ pl: 3 }}>
                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                              <Box sx={{ width: 8, height: 8, borderRadius: '50%', flexShrink: 0, bgcolor: v.status === 'running' ? 'success.main' : v.status === 'paused' ? 'warning.main' : 'text.disabled' }} />
                              <Tooltip title={T.open}>
                                <Typography component={Link} href={v.href} variant='body2' sx={{ fontWeight: 600, color: 'primary.main', textDecoration: 'none' }}>
                                  {v.name}
                                </Typography>
                              </Tooltip>
                              {v.vmid && <Typography variant='caption' color='text.secondary'>{v.vmid}</Typography>}
                              {v.template && <Chip size='small' label={T.tpl} variant='outlined' sx={{ height: 18, fontSize: '0.7rem' }} />}
                              {!v.template && v.guestType === 'lxc' && <Chip size='small' label={T.ct} variant='outlined' sx={{ height: 18, fontSize: '0.7rem' }} />}
                            </Box>
                          </TableCell>
                          <TableCell align='right'><Typography variant='body2' color='text.secondary'>{v.status === 'running' ? pctText(v.cpuPct) : '—'}</Typography></TableCell>
                          <TableCell align='right'><Typography variant='body2' color='text.secondary'>{v.status === 'running' ? pctText(v.memPct) : '—'}</Typography></TableCell>
                          <TableCell>
                            {v.nics.length > 0
                              ? lines.map(l => <Box key={l.key} sx={{ minHeight: 22 }}>{l.mac ? <Addr value={l.mac} dup={v.dupMacs.includes(l.mac)} tip={T.dupMacTip} {...addrProps} /> : <Typography variant='body2' color='text.disabled'>—</Typography>}</Box>)
                              : v.macs.length === 0
                                ? <Typography variant='body2' color='text.disabled'>—</Typography>
                                : v.macs.map(m => <Box key={m}><Addr value={m} dup={v.dupMacs.includes(m)} tip={T.dupMacTip} {...addrProps} /></Box>)}
                          </TableCell>
                          <TableCell>
                            {v.nics.length > 0
                              ? lines.map(l => (
                                <Box key={l.key} sx={{ minHeight: 22 }}>
                                  {l.ips.length === 0
                                    ? <Tooltip title={T.noIpTip}><Typography variant='body2' color='text.disabled'>{T.noIpCell}</Typography></Tooltip>
                                    : l.ips.map((ip: string) => <Box key={ip}><Addr value={ip} dup={v.dupIps.includes(ip)} tip={T.dupIpTip} {...addrProps} /></Box>)}
                                </Box>
                              ))
                              : (
                                <>
                                  {v.ips.map(ip => <Box key={ip}><Addr value={ip} dup={v.dupIps.includes(ip)} tip={T.dupIpTip} {...addrProps} /></Box>)}
                                  {v.staleIps.map(ip => <Box key={ip}><Addr value={ip} stale dup={v.dupIps.includes(ip)} tip={T.dupIpTip} {...addrProps} /></Box>)}
                                  {v.ips.length === 0 && v.staleIps.length === 0 && !v.template && (
                                    <Tooltip title={T.noIpTip}><Typography variant='body2' color='text.disabled'>{T.noIpCell}</Typography></Tooltip>
                                  )}
                                </>
                              )}
                          </TableCell>
                          <TableCell>
                            {v.nics.length > 0
                              ? lines.map(l => <Typography key={l.key} variant='caption' component='div' color='text.secondary' sx={{ minHeight: 22, lineHeight: '22px' }}>{l.net || '—'}</Typography>)
                              : <Typography variant='body2' color='text.disabled'>—</Typography>}
                          </TableCell>
                        </TableRow>
                      )
                    })}
                  </Fragment>
                )
              })}
            </TableBody>
          </Table>
        </TableContainer>
        <TablePagination
          component='div'
          count={groups.length}
          page={Math.min(page, Math.max(0, Math.ceil(groups.length / perPage) - 1))}
          onPageChange={(_, p) => setPage(p)}
          rowsPerPage={perPage}
          onRowsPerPageChange={e => { setPerPage(Number(e.target.value)); setPage(0) }}
          rowsPerPageOptions={[10, 20, 50, 100]}
          labelRowsPerPage={T.rows}
        />
      </Card>

      <Typography variant='caption' color='text.secondary'>{T.note}</Typography>
    </Box>
  )
}
