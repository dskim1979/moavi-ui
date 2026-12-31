'use client'

// MOAVI IP·MAC 관리 탭 (네트워크 구성 화면) — 노드(호스트) 아래에 VM 을 묶어 MAC·IP 를 한눈에
//  Proxmox: /api/v1/inventory(노드 IP·상태·CPU·메모리) + /api/v1/vms(VM MAC·IP·CPU·메모리)
//  VMware · Hyper-V · Nutanix · Citrix XenServer: /api/v1/moavi/ipmac (처음 읽는 연결은 잠시 뒤 다시 부름)
//  보기 전용 — 예약·할당은 다음 단계. 겹침(다른 VM·노드와 같은 MAC·IP)·IP 확인 안 됨 표시, CSV 내려받기
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/ipmac/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { type ReactNode, Fragment, useEffect, useMemo, useState } from 'react'

import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { useSWRFetch } from '@/hooks/useSWRFetch'
import { PageBar, Panel, Summary, Tasks, jumpTo, stack, type Action } from '../glance/Glance'
import { viewOf } from './MoaviTopologyTabs'
import { useLocale, useTranslations } from 'next-intl'
import {
  Alert, Box, Button, Chip, CircularProgress, IconButton, InputAdornment, MenuItem, Select,
  Table, TableBody, TableCell, TableContainer, TableHead, TablePagination, TableRow, TextField, ToggleButton, ToggleButtonGroup, Tooltip, Typography,
} from '@mui/material'

import type { IpMacHvConn } from '@/lib/moavi/ipmac/merge'
import { KIND_COLOR, KIND_LOGO, KIND_ORDER } from '@/lib/moavi/ipmac/kinds'
import {
  buildIpMac, fromHv, fromProxmox, groupIpMac, ipMacCsv, KIND_LABEL, summarize,
  type IpMacHost, type IpMacKind, type IpMacNic, type IpMacVm, type PveGuest, type PveInventory,
} from '@/lib/moavi/ipmac/rows'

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
      component={dup ? 'button' : 'span'}
      onClick={dup ? () => onPick(value) : undefined}
      sx={{
        ...MONO, background: 'none', border: 0, p: 0, overflowWrap: 'anywhere', maxWidth: '100%', display: 'inline-flex', alignItems: 'center', gap: 0.5,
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

export default function MoaviIpMacTab({ children }: {
  children: (connectionId: string, hv: IpMacHvConn[] | null, network: boolean, toggle: () => void) => ReactNode
}) {
  const tr = useTranslations('topologyGlance')
  const t = useTranslations()
  const params = useSearchParams()
  const view = params.get('view')
  const query = params.get('q') ?? ''
  const [network, setNetwork] = useState(view === 'network')
  const [at, setAt] = useState<Date | null>(null)
  const en = useLocale() !== 'ko'
  const T = en ? TXT.en : TXT.ko

  const inventory = useSWRFetch<{data:PveInventory}>('/api/v1/inventory')
  const inv = inventory.data?.data
  const [vms, setVms] = useState<VmsPayload | null>(null)
  const [hv, setHv] = useState<IpMacHvConn[] | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [q, setQ] = useState(query)
  const [kind, setKind] = useState<IpMacKind | ''>('')
  const [connId, setConnId] = useState('')
  const [onlyDup, setOnlyDup] = useState(false)
  const [onlyNoIp, setOnlyNoIp] = useState(false)
  const [page, setPage] = useState(0)
  const [perPage, setPerPage] = useState(20)
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set())
  const [revision, setRevision] = useState(0)


  const getJson = async (url: string) => {
    const res = await fetch(url, { cache: 'no-store' })
    const json = await res.json().catch(() => null)
    if (!res.ok) throw new Error(json?.error || `HTTP ${res.status}`)
    return json?.data
  }

  // 구성도와 표가 같은 외부 연결 응답을 사용한다.
  useEffect(() => {
    let stopped = false
    let polls = 0
    let timer: ReturnType<typeof setTimeout>
    const loadHv = async (refresh = false) => {
      try {
        const list: IpMacHvConn[] = await getJson(refresh ? '/api/v1/moavi/ipmac?refresh=1' : '/api/v1/moavi/ipmac') ?? []
        if (stopped) return
        setHv(list)
        const pending = list.some(c => c.reading) && polls++ < MAX_POLLS
        timer = setTimeout(() => loadHv(), pending ? 5000 : 60000)
      } catch {
        if (stopped) return
        setHv(prev => prev ?? [])
        timer = setTimeout(() => loadHv(), 60000)
      }
    }
    setLoading(true)
    setError(null)
    const pve = getJson(revision ? '/api/v1/vms?refresh=1' : '/api/v1/vms')
      .then(v => { if (!stopped) { setVms(v ?? {}); setAt(new Date()) } })
      .catch(e => { if (!stopped) setError(String(e.message || e)) })
    void Promise.all([pve, loadHv(revision > 0)]).then(() => { if (!stopped) setLoading(false) })
    return () => { stopped = true; clearTimeout(timer) }
  }, [revision])

  useEffect(() => {
    setQ(query)
    if (view === 'network') setNetwork(true)
    if (view === 'ipam' || query) {
      setKind('')
      setConnId('')
      setOnlyDup(false)
      setOnlyNoIp(false)
      setCollapsed(new Set())
    }
  }, [view, query])

  const ready = !!(vms || error) && hv !== null && !!(inv || inventory.error)
  useEffect(() => {
    if (ready && (view || query)) jumpTo(viewOf(view ?? 'ipam'))
  }, [ready, view, query])

  const data = useMemo(() => buildIpMac(fromProxmox(inv, vms?.vms), fromHv(hv)), [inv, vms, hv])
  const kinds = useMemo(() => KIND_ORDER.filter(k => data.hosts.some(h => h.kind === k) || data.vms.some(v => v.kind === k)), [data])
  const counts = useMemo(() => Object.fromEntries(KIND_ORDER.map(k => [k, {
    hosts: data.hosts.filter(h => h.kind === k).length, vms: data.vms.filter(v => v.kind === k).length,
  }])) as Record<IpMacKind, { hosts: number; vms: number }>, [data])
  const conns = [...(inv?.clusters ?? []).map(c => ({id:c.id,name:c.name,kind:'pve' as const})),
    ...(hv ?? []).map(c => ({id:c.id,name:c.name,kind:c.type as IpMacKind}))]
  const scoped = useMemo(() => ({
    hosts: data.hosts.filter(h => (!kind || h.kind === kind) && (!connId || h.connId === connId)),
    vms: data.vms.filter(v => (!kind || v.kind === kind) && (!connId || v.connId === connId)),
  }), [data, kind, connId])
  const sum = useMemo(() => summarize(scoped), [scoped])
  const groups = useMemo(() => groupIpMac(data, { q, kind, connId, onlyDup, onlyNoIp }), [data, q, kind, connId, onlyDup, onlyNoIp])

  useEffect(() => { setPage(0) }, [q, kind, connId, onlyDup, onlyNoIp])

  const pick = (v: string) => { setCollapsed(new Set()); setQ(v); setOnlyDup(false); setOnlyNoIp(false) }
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

  const addrProps = { staleTip: T.staleTip, staleLabel: T.stale, onPick: (address:string) => {setConnId(''); setKind(''); pick(address)} }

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

  const currentPage = Math.min(page, Math.max(0, Math.ceil(groups.length / perPage) - 1))
  const shownGroups = groups.slice(currentPage * perPage, currentPage * perPage + perPage)
  const pending = (hv ?? []).filter(c => c.reading)
  const failed = (hv ?? []).filter(c => !c.reading && (!c.ok || c.addrError))

  const show = (filter = '', value = '') => {
    pick(value)
    setOnlyDup(filter === 'dup')
    setOnlyNoIp(filter === 'unknown')
    jumpTo('ipam')
  }
  const pveScope = (!kind || kind === 'pve') && (!connId || inv?.clusters?.some(c=>c.id===connId))
  const hvKnown = hv?.some(c=>c.ok && (!connId || connId===c.id) && (!kind || kind===c.type))
  const hostsKnown = (pveScope && !!inv?.clusters) || hvKnown
  const known = (pveScope && !!vms?.vms) || hvKnown
  const value = (n:number) => known ? n : null
  const tasks: Action[] = []
  for (const key of ['dupIps','dupMacs'] as const) {
    const first = [...scoped.hosts,...scoped.vms].find(row => row[key].length)?.[key][0]
    if (first) tasks.push({label:key === 'dupIps' ? T.dupIp : T.dupMac, note:first,
      tone:key === 'dupIps'?'red':'amber', icon:key === 'dupIps'?'ri-alert-line':'ri-link', action:tr('compare'),
      onClick:()=>{setConnId('');setKind('');show('',first)}})
  }
  if (sum.noIp) tasks.push({label:tr('unknown',{count:sum.noIp}), note:scoped.vms.filter(v=>!v.template&&!v.ips.length&&!v.staleIps.length).slice(0,2).map(v=>v.name).join(' · '),
    tone:'blue', icon:'ri-search-line',action:tr('list'),onClick:()=>show('unknown')})
  const search = (width:number) => <TextField size='small' type='search' value={q} placeholder={tr('find')} title={T.search}
    inputProps={{'aria-label':tr('find')}} sx={{width,maxWidth:'100%'}}
    InputProps={{startAdornment:<InputAdornment position='start'><i className='ri-search-line'/></InputAdornment>}}
    onChange={e=>setQ(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing)show('',q)}}/>
  const actions = <>
    {search(205)}
    <Select size='small' displayEmpty value={kind} inputProps={{'aria-label':tr('types')}} onChange={e=>setKind(e.target.value as IpMacKind | '')}>
      <MenuItem value=''>{tr('types')}</MenuItem>
      {kinds.map(k=><MenuItem value={k} key={k}><KindLogo kind={k}/>{KIND_LABEL[k]} · {counts[k].hosts} / {counts[k].vms}</MenuItem>)}
    </Select>
    <ToggleButtonGroup exclusive size='small' value={onlyDup?'dup':onlyNoIp?'unknown':'all'}
      sx={{'& button':{fontSize:12,py:'4px',px:'9px'}}}
      onChange={(_,v)=>{setOnlyDup(v==='dup');setOnlyNoIp(v==='unknown');setCollapsed(new Set())}}>
      <ToggleButton value='all'>{T.allKind}</ToggleButton><ToggleButton value='dup'>{tr('overlap')}</ToggleButton>
      <ToggleButton value='unknown'>{T.noIp}</ToggleButton>
    </ToggleButtonGroup>
    <Button size='small' variant='outlined' onClick={() => setCollapsed(collapsed.size ? new Set() : new Set(groups.map(g => g.host.key)))}>
      {collapsed.size ? T.expandAll : T.collapseAll}
    </Button>
    <Button size='small' variant='outlined' aria-label={T.csv} onClick={downloadCsv} disabled={!groups.length}
      startIcon={<i className='ri-download-2-line' />}>CSV</Button>
  </>
  return <Box sx={stack}>
    <PageBar title={t('navigation.topology')} at={at} busy={loading}
      refresh={()=>{void inventory.mutate(); setRevision(n=>n+1)}}>
      {search(240)}
      <Select size='small' value={connId} displayEmpty inputProps={{'aria-label':T.allConn}} sx={{maxWidth:230}}
        onChange={e=>{setConnId(e.target.value);setKind('')}}>
        <MenuItem value=''>{T.allConn}</MenuItem>
        {conns.map(c=><MenuItem key={c.id} value={c.id}><KindLogo kind={c.kind}/>{c.name}</MenuItem>)}
      </Select>
      <Button variant='outlined' startIcon={<i className='ri-price-tag-3-line'/>} onClick={()=>jumpTo('ipam')}>{tr('ipam')}</Button>
    </PageBar>
    <Summary items={[
      {label:T.hosts,icon:'ri-server-line',tone:'blue',value:hostsKnown?sum.hosts:null,unit:tr('unit'),note:hostsKnown&&tr('hosts',{total:conns.filter(c=>(!connId||c.id===connId)&&(!kind||c.kind===kind)).length,online:scoped.hosts.filter(h=>h.status==='online').length}),onClick:()=>jumpTo('infra')},
      {label:tr('guests'),icon:'ri-computer-line',tone:'green',value:value(sum.guests),unit:tr('unit'),note:known&&[tr('running')+' '+scoped.vms.filter(v=>v.status==='running').length,tr('stopped')+' '+scoped.vms.filter(v=>v.status==='stopped').length].join(' · '),onClick:()=>show()},
      {label:T.colIp,icon:'ri-link',tone:'purple',value:value(sum.ips),unit:tr('count'),note:known&&T.colMac+' '+sum.macs,onClick:()=>show()},
      {label:tr('overlap'),icon:'ri-error-warning-line',tone:'red',value:value(sum.dupIps+sum.dupMacs),unit:tr('count'),note:known&&('IP '+sum.dupIps+' · MAC '+sum.dupMacs),onClick:()=>show('dup')},
      {label:T.noIp,icon:'ri-search-line',tone:'amber',value:value(sum.noIp),unit:tr('unit'),note:sum.noIp?tr('check'):null,onClick:()=>show('unknown')}
    ]}/>
    <Tasks items={tasks}/>
    {inventory.error && <Alert severity='error'>{T.fail}</Alert>}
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

      {children(connId,hv,network,()=>setNetwork(v=>!v))}
      <Panel id='ipam' title={tr('ipam')} icon='ri-list-unordered' count={groups.reduce((n,g)=>n+g.vms.length,0)} actions={actions}>
        <TableContainer sx={{'@media (max-width: 760px)':{
          '& thead': {display:'block',position:'absolute',width:'1px',height:'1px',overflow:'hidden',clipPath:'inset(50%)'},
          '&& tbody td:first-child, && tbody td:last-child': {flex:'0 0 46px'},
          '&& tbody td:nth-child(2)': {flex:'1 1 calc(100% - 48px)', minWidth:0},
          '&& tbody td[data-label]': {textAlign:'left'},
          '& td[data-label]::before': {display:'block',content:'attr(data-label)',fontSize:11,color:'text.secondary',mb:1}
        }}}>
          <Table size='small'>
            <TableHead>
              <TableRow>
                <TableCell sx={{ width: 36 }} />
                <TableCell>{T.hosts} / {T.colVm}</TableCell>
                <TableCell>{tr('status')}</TableCell>
                <TableCell align='right' sx={{ width: 70 }}>{T.colCpu}</TableCell>
                <TableCell align='right' sx={{ width: 80 }}>{T.colMem}</TableCell>
                {/* MOAVI: IPv6(fe80:…:cabb) 가 중간에서 끊기지 않게 */}
                <TableCell sx={{ minWidth: 290 }}>{T.colIp}</TableCell>
                {/* MAC 한 줄(17자)이 두 줄로 잘리지 않게 */}
                <TableCell sx={{ minWidth: 170 }}>{T.colMac}</TableCell>
                <TableCell>{T.colNet}</TableCell>
                <TableCell>{tr('open')}</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {loading && !inv && !hv && (
                <TableRow><TableCell colSpan={9} align='center' sx={{ py: 6 }}><CircularProgress size={24} /></TableCell></TableRow>
              )}
              {!loading && shownGroups.length === 0 && (
                <TableRow><TableCell colSpan={9} align='center' sx={{ py: 6, color: 'text.secondary' }}>{T.empty} <Button onClick={()=>{setKind('');setConnId('');pick('')}}>{t('moaviGlance.reset')}</Button></TableCell></TableRow>
              )}
              {shownGroups.map(({ host: h, vms: list, total }) => {
                const open = !collapsed.has(h.key)
                return (
                  <Fragment key={h.key}>
                    {/* 노드 줄 — 노드 정보와 노드의 IP·MAC */}
                    <TableRow sx={{ bgcolor: 'primary.lighterOpacity', verticalAlign: 'middle', '& td': { borderBottomColor: 'divider' } }}>
                      <TableCell sx={{ px: 0.5, borderLeft: `4px solid ${KIND_COLOR[h.kind]}` }}>
                        <IconButton size='small' aria-label={h.name} aria-expanded={open} onClick={() => toggle(h.key)}>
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
                          <Typography variant='caption' color='text.secondary'>
                            {[KIND_LABEL[h.kind], h.connectionName, h.cluster].filter(Boolean).join(' · ')}
                          </Typography>
                          <Chip size='small' label={T.vmCount(list.length, total)} sx={{ height: 20, fontSize: '0.7rem' }} />
                        </Box>
                      </TableCell>
                      <TableCell data-label={tr('status')}>{statusChip(h)}</TableCell>
                      <TableCell data-label={T.colCpu} align='right'><Typography variant='body2'>{pctText(h.cpuPct)}</Typography></TableCell>
                      <TableCell data-label={T.colMem} align='right'><Typography variant='body2'>{pctText(h.memPct)}</Typography></TableCell>
                      <TableCell data-label={T.colIp}>
                        {h.ips.length === 0
                          ? <Typography variant='body2' color='text.disabled'>—</Typography>
                          : h.ips.map(ip => <Box key={ip}><Addr value={ip} dup={h.dupIps.includes(ip)} tip={T.dupIpTip} {...addrProps} /></Box>)}
                      </TableCell>
                      <TableCell data-label={T.colMac}>
                        {h.macs.length === 0
                          ? <Tooltip title={h.kind === 'pve' ? T.noMacPve : ''}><Typography variant='body2' color='text.disabled'>—</Typography></Tooltip>
                          : h.nics.filter(n => n.mac).map((n, i) => (
                            <Box key={`${n.mac}-${i}`}><Addr value={n.mac} dup={h.dupMacs.includes(n.mac)} tip={T.dupMacTip} {...addrProps} /></Box>
                          ))}
                      </TableCell>
                      <TableCell data-label={T.colNet}>
                        {h.nics.filter(n => n.label || n.network).map((n, i) => (
                          <Typography key={i} variant='caption' component='div' color='text.secondary' sx={{ lineHeight: 1.7 }}>
                            {[n.label, n.network].filter(Boolean).join(' · ')}
                          </Typography>
                        ))}
                      </TableCell>
                      <TableCell>{h.href && <IconButton size="small" component={Link} href={h.href} aria-label={T.open}><i className="ri-arrow-right-up-line"/></IconButton>}</TableCell>
                    </TableRow>

                    {open && list.length === 0 && total > 0 && (
                      <TableRow><TableCell /><TableCell colSpan={8}><Typography variant='caption' color='text.secondary'>{T.noVm}</Typography></TableCell></TableRow>
                    )}

                    {/* VM 줄 */}
                    {open && list.map(v => {
                      const lines = nicLines(v)
                      return (
                        <TableRow key={v.key} hover sx={{ verticalAlign: 'middle' }}>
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
                          <TableCell data-label={tr('status')}><Chip size='small' color={v.status==='running'?'success':'default'} label={v.status==='unknown'?T.unknown:tr(v.status)} /></TableCell>
                          <TableCell data-label={T.colCpu} align='right'><Typography variant='body2' color='text.secondary'>{v.status === 'running' ? pctText(v.cpuPct) : '—'}</Typography></TableCell>
                          <TableCell data-label={T.colMem} align='right'><Typography variant='body2' color='text.secondary'>{v.status === 'running' ? pctText(v.memPct) : '—'}</Typography></TableCell>
                          <TableCell data-label={T.colIp}>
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
                          <TableCell data-label={T.colMac}>
                            {v.nics.length > 0
                              ? lines.map(l => <Box key={l.key} sx={{ minHeight: 22 }}>{l.mac ? <Addr value={l.mac} dup={v.dupMacs.includes(l.mac)} tip={T.dupMacTip} {...addrProps} /> : <Typography variant='body2' color='text.disabled'>—</Typography>}</Box>)
                              : v.macs.length === 0
                                ? <Typography variant='body2' color='text.disabled'>—</Typography>
                                : v.macs.map(m => <Box key={m}><Addr value={m} dup={v.dupMacs.includes(m)} tip={T.dupMacTip} {...addrProps} /></Box>)}
                          </TableCell>
                          <TableCell data-label={T.colNet}>
                            {v.nics.length > 0
                              ? lines.map(l => <Typography key={l.key} variant='caption' component='div' color='text.secondary' sx={{ minHeight: 22, lineHeight: '22px' }}>{l.net || '—'}</Typography>)
                              : <Typography variant='body2' color='text.disabled'>—</Typography>}
                          </TableCell>
                          <TableCell>{v.href && <IconButton size="small" component={Link} href={v.href} aria-label={T.open}><i className="ri-arrow-right-up-line"/></IconButton>}</TableCell>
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
          page={currentPage}
          onPageChange={(_, p) => setPage(p)}
          rowsPerPage={perPage}
          onRowsPerPageChange={e => { setPerPage(Number(e.target.value)); setPage(0) }}
          rowsPerPageOptions={[10, 20, 50, 100]}
          labelRowsPerPage={T.rows}
        />
      </Panel>

      <Typography variant='caption' color='text.secondary'>{T.note}</Typography>
    </Box>
}
