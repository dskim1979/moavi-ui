'use client'

// MOAVI SDN 편집: 존 → VNet → 서브넷을 한 나무로 보고 만들기·고치기·지우기
//  바꾼 것은 '대기'로 쌓이고 위쪽 '적용'을 눌러야 서버에 반영. 고객 vDC 것은 잠금
//  여는 곳: 인벤토리 클러스터 > SDN > 구성 편집
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/sdn/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useCallback, useEffect, useState } from 'react'

import { useLocale } from 'next-intl'
import {
  Alert, Box, Button, Checkbox, Chip, Dialog, DialogActions, DialogContent, FormControlLabel, IconButton, LinearProgress, MenuItem, Stack, TextField, Tooltip, Typography,
} from '@mui/material'

import AppDialogTitle from '@/components/ui/AppDialogTitle'
import { useRBAC } from '@/contexts/RBACContext'

const T = {
  ko: {
    addZone: '존 만들기', addVnet: 'VNet 추가', addSubnet: '서브넷 추가', edit: '고치기', remove: '지우기', discard: '대기 중인 변경 버리기', empty: '만들어진 SDN 존이 없습니다.',
    hint: '존은 네트워크를 나누는 방식, VNet은 VM이 연결하는 네트워크, 서브넷은 그 IP 범위입니다. 바꾼 내용은 위쪽의 적용을 눌러야 서버에 반영됩니다.',
    managed: '고객 vDC', managedHint: '고객 vDC가 쓰는 항목이라 vDC 화면에서 바꿉니다', state: { new: '추가 대기', changed: '변경 대기', deleted: '삭제 대기' } as Record<string, string>,
    zone: '존', vnet: 'VNet', subnet: '서브넷', save: '저장', cancel: '닫기', required: '필수',
    types: { simple: 'Simple — 서버 안에서만', vlan: 'VLAN — 스위치의 VLAN 사용', qinq: 'QinQ — VLAN 안의 VLAN', vxlan: 'VXLAN — 서버끼리 터널로 연결', evpn: 'EVPN — BGP 라우팅까지' } as Record<string, string>,
    f: {
      id: '이름 (영문 소문자·숫자 8자까지)', type: '방식', bridge: '서버의 브리지', serviceTag: '바깥 VLAN 번호', peers: '서버 IP (쉼표로 구분)', controller: 'EVPN 컨트롤러', vrfVxlan: 'VRF VXLAN 번호',
      exitNodes: '외부로 나가는 서버 (쉼표로 구분)', mtu: 'MTU (비우면 기본값)', nodes: '쓸 서버 (비우면 전체)', dhcp: 'DHCP 자동 할당 (dnsmasq 설치 필요)', tag: 'VLAN·VXLAN 번호', alias: '설명', vlanAware: 'VM이 VLAN 번호를 직접 지정',
      isolatePorts: '같은 네트워크의 VM끼리 통신 막기', cidr: 'IP 범위 (예: 10.0.10.0/24)', gateway: '게이트웨이', snat: '외부로 나갈 때 서버 IP 사용 (SNAT)', dhcpStart: 'DHCP 시작 IP', dhcpEnd: 'DHCP 끝 IP',
    } as Record<string, string>,
    confirm: (s: string) => `${s} 을(를) 지울까요? 적용하기 전에는 되돌릴 수 있습니다.`, confirmDiscard: '아직 적용하지 않은 SDN 변경을 모두 버릴까요? 다른 관리자가 만든 변경도 함께 사라집니다.',
    inUse: (n: number) => `VM 네트워크 카드 ${n}개가 쓰고 있어 지울 수 없습니다.`, wrong: '값을 확인하세요', noController: '등록된 EVPN 컨트롤러가 없습니다. Proxmox에서 먼저 만들어야 합니다.',
  },
  en: {
    addZone: 'New zone', addVnet: 'Add VNet', addSubnet: 'Add subnet', edit: 'Edit', remove: 'Delete', discard: 'Discard pending changes', empty: 'No SDN zone yet.',
    hint: 'A zone is how networks are separated, a VNet is what a VM connects to, a subnet is its IP range. Changes reach the nodes only after Apply above.',
    managed: 'Customer vDC', managedHint: 'Used by a customer vDC: change it on the vDC page', state: { new: 'To be added', changed: 'To be changed', deleted: 'To be deleted' } as Record<string, string>,
    zone: 'Zone', vnet: 'VNet', subnet: 'Subnet', save: 'Save', cancel: 'Close', required: 'required',
    types: { simple: 'Simple — inside one node', vlan: 'VLAN — VLANs of the switch', qinq: 'QinQ — VLAN in VLAN', vxlan: 'VXLAN — tunnels between nodes', evpn: 'EVPN — with BGP routing' } as Record<string, string>,
    f: {
      id: 'Name (up to 8 lowercase letters and digits)', type: 'Type', bridge: 'Bridge of the nodes', serviceTag: 'Outer VLAN', peers: 'Node addresses (comma separated)', controller: 'EVPN controller', vrfVxlan: 'VRF VXLAN ID',
      exitNodes: 'Exit nodes (comma separated)', mtu: 'MTU (empty for default)', nodes: 'Nodes (empty for all)', dhcp: 'Automatic DHCP (needs dnsmasq)', tag: 'VLAN / VXLAN ID', alias: 'Description', vlanAware: 'Guests set their own VLAN',
      isolatePorts: 'Block traffic between guests of this network', cidr: 'IP range (e.g. 10.0.10.0/24)', gateway: 'Gateway', snat: 'Leave with the address of the node (SNAT)', dhcpStart: 'First DHCP address', dhcpEnd: 'Last DHCP address',
    } as Record<string, string>,
    confirm: (s: string) => `Delete ${s}? It can be undone until you apply.`, confirmDiscard: 'Discard every SDN change that is not applied yet? Changes of other administrators go too.',
    inUse: (n: number) => `${n} network card(s) still use it.`, wrong: 'Check the values', noController: 'No EVPN controller. Create one in Proxmox first.',
  },
}

type Row = Record<string, any>
interface Data { zones: Row[]; vnets: Row[]; controllers: { controller: string; type: string }[] }
type Kind = 'zone' | 'vnet' | 'subnet'
interface Form { kind: Kind; create: boolean; v: Record<string, any> }

const FLAGS = new Set(['dhcp', 'vlanAware', 'isolatePorts', 'snat'])
const NUMBERS = new Set(['tag', 'mtu', 'vrfVxlan'])
const LISTS = new Set(['peers', 'exitNodes', 'nodes'])
const ZONE_FIELDS: Record<string, string[]> = {
  simple: ['dhcp'], vlan: ['bridge'], qinq: ['bridge', 'tag'], vxlan: ['peers'], evpn: ['controller', 'vrfVxlan', 'exitNodes'],
}
const REQUIRED = new Set(['id', 'type', 'bridge', 'peers', 'controller', 'vrfVxlan', 'cidr'])

function fieldsOf(f: Form): string[] {
  if (f.kind === 'zone') return ['id', 'type', ...ZONE_FIELDS[f.v.type], 'mtu', 'nodes']
  if (f.kind === 'vnet') return ['id', 'alias', ...(f.v.zoneType === 'simple' ? [] : ['tag']), 'vlanAware', 'isolatePorts']

  return ['cidr', 'gateway', 'snat', 'dhcpStart', 'dhcpEnd']
}

/** 화면 값 → 요청. 안 보이는 칸의 값은 보내지 않음 */
export function toItem(f: Form): Record<string, unknown> {
  const item: Record<string, unknown> = { kind: f.kind }
  if (f.kind === 'vnet') item.zone = f.v.zone
  if (f.kind === 'subnet') item.vnet = f.v.vnet
  for (const key of fieldsOf(f)) {
    const raw = f.v[key]
    if (FLAGS.has(key)) item[key] = !!raw
    else if (raw === undefined || raw === null || String(raw).trim() === '') continue
    else if (NUMBERS.has(key)) item[key] = Number(raw)
    else if (LISTS.has(key)) item[key] = String(raw).split(/[\s,;]+/).filter(Boolean)
    else item[key] = String(raw).trim()
  }

  return item
}

const dhcpRange = (raw: unknown, key: string) => new RegExp(`${key}=([^,]+)`).exec(Array.isArray(raw) ? String(raw[0]) : String(raw ?? ''))?.[1] ?? ''

interface Props { connId: string; onChanged?: () => void }

export default function MoaviSdnEditor({ connId, onChanged }: Props) {
  const L = T[useLocale() === 'en' ? 'en' : 'ko']
  const canManage = useRBAC().hasPermissionOn('connection.manage', 'connection', connId)
  const [data, setData] = useState<Data | null>(null)
  const [error, setError] = useState('')
  const [form, setForm] = useState<Form | null>(null)
  const [formError, setFormError] = useState('')
  const [wrong, setWrong] = useState<string[]>([])
  const [ask, setAsk] = useState<{ text: string; method: string; item?: object } | null>(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    const res = await fetch(`/api/v1/moavi/sdn?connectionId=${encodeURIComponent(connId)}`, { cache: 'no-store' }).catch(() => null)
    const json = await res?.json().catch(() => null)
    if (res?.ok) { setData(json.data); setError('') } else setError(json?.error || `HTTP ${res?.status ?? '—'}`)
  }, [connId])
  useEffect(() => { setData(null); void load() }, [load])

  const send = async (method: string, body: object) => {
    setBusy(true)
    try {
      const res = await fetch('/api/v1/moavi/sdn', { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ connectionId: connId, ...body }) })
      const json = await res.json().catch(() => null)
      if (!res.ok) return { error: json?.code === 'inUse' ? L.inUse(json.guests) : json?.fields ? L.wrong : json?.error || `HTTP ${res.status}`, fields: json?.fields as string[] | undefined }
      await load()
      onChanged?.()

      return { error: '' }
    } catch (e) {
      return { error: (e as Error).message }
    } finally {
      setBusy(false)
    }
  }
  const openForm = (kind: Kind, create: boolean, v: Record<string, any>) => { setForm({ kind, create, v }); setFormError(''); setWrong([]) }
  const save = async () => {
    const r = await send('POST', { create: form!.create, item: toItem(form!) })
    setFormError(r.error)
    setWrong(r.fields ?? [])
    if (!r.error) setForm(null)
  }
  const confirm = async () => {
    const r = await send(ask!.method, ask!.item ? { item: ask!.item } : {})
    setAsk(null)
    setError(r.error)
  }

  const line = (key: string, depth: number, icon: string, title: string, detail: string, row: Row, o: { locked: boolean; add?: [string, () => void]; edit: () => void; remove: () => void }) => {
    const gone = row.state === 'deleted'

    return (
      <Box key={key} sx={{ display: 'flex', alignItems: 'center', gap: 1, pl: 1 + depth * 3, pr: 1, py: 0.75, borderBottom: 1, borderColor: 'divider', opacity: gone ? 0.6 : 1 }}>
        <i className={icon} />
        <Typography variant='body2' sx={{ fontWeight: depth === 0 ? 600 : 400, textDecoration: gone ? 'line-through' : 'none' }}>{title}</Typography>
        <Typography variant='caption' color='text.secondary' noWrap sx={{ flex: 1, minWidth: 0 }}>{detail}</Typography>
        {row.state && <Chip size='small' color='warning' variant='outlined' label={L.state[row.state] ?? row.state} />}
        {o.locked && <Tooltip title={L.managedHint}><Chip size='small' variant='outlined' label={L.managed} /></Tooltip>}
        {canManage && !o.locked && !gone && (
          <>
            {o.add && <Button size='small' onClick={o.add[1]}>{o.add[0]}</Button>}
            <IconButton size='small' aria-label={`${title} ${L.edit}`} onClick={o.edit}><i className='ri-pencil-line' /></IconButton>
            <IconButton size='small' aria-label={`${title} ${L.remove}`} onClick={o.remove}><i className='ri-delete-bin-line' /></IconButton>
          </>
        )}
      </Box>
    )
  }

  const zoneRow = (z: Row) => line(`z${z.zone}`, 0, 'ri-grid-line', z.zone, [L.types[z.type] ?? z.type, z.bridge, z.peers, z.nodes].filter(Boolean).join(' · '), z, {
    locked: z.managed, add: [L.addVnet, () => openForm('vnet', true, { zone: z.zone, zoneType: z.type })],
    edit: () => openForm('zone', false, { ...z, id: z.zone, controller: z.controller, vrfVxlan: z['vrf-vxlan'], exitNodes: z.exitnodes, dhcp: z.dhcp === 'dnsmasq' }),
    remove: () => setAsk({ text: L.confirm(`${L.zone} ${z.zone}`), method: 'DELETE', item: { kind: 'zone', id: z.zone } }),
  })
  const vnetRow = (v: Row, z: Row) => line(`v${v.vnet}`, 1, 'ri-share-line', v.vnet, [v.tag, v.alias].filter(Boolean).join(' · '), v, {
    locked: v.managed || z.managed, add: [L.addSubnet, () => openForm('subnet', true, { vnet: v.vnet })],
    edit: () => openForm('vnet', false, { ...v, id: v.vnet, zoneType: z.type, vlanAware: !!v.vlanaware, isolatePorts: !!v['isolate-ports'] }),
    remove: () => setAsk({ text: L.confirm(`${L.vnet} ${v.vnet}`), method: 'DELETE', item: { kind: 'vnet', id: v.vnet } }),
  })
  const subnetRow = (s: Row, v: Row, z: Row) => line(`s${v.vnet}${s.subnet}`, 2, 'ri-router-line', s.cidr ?? s.subnet, [s.gateway, s.snat ? 'SNAT' : ''].filter(Boolean).join(' · '), s, {
    locked: v.managed || z.managed,
    edit: () => openForm('subnet', false, { vnet: v.vnet, cidr: s.cidr ?? s.subnet, gateway: s.gateway, snat: !!s.snat, dhcpStart: dhcpRange(s['dhcp-range'], 'start-address'), dhcpEnd: dhcpRange(s['dhcp-range'], 'end-address') }),
    remove: () => setAsk({ text: L.confirm(`${L.subnet} ${s.cidr ?? s.subnet}`), method: 'DELETE', item: { kind: 'subnet', vnet: v.vnet, subnetId: s.subnet } }),
  })

  const input = (key: string) => {
    const value = form!.v[key]
    const set = (x: unknown) => setForm(f => f && ({ ...f, v: { ...f.v, [key]: x } }))
    const label = key === 'tag' && form!.kind === 'zone' ? L.f.serviceTag : L.f[key]
    if (FLAGS.has(key)) return <FormControlLabel key={key} control={<Checkbox size='small' checked={!!value} onChange={e => set(e.target.checked)} />} label={label} />
    const options = key === 'type' ? Object.entries(L.types) : key === 'controller' ? data!.controllers.filter(c => c.type === 'evpn').map(c => [c.controller, c.controller]) : null
    const fixed = !form!.create && (key === 'id' || key === 'type' || key === 'cidr')

    return (
      <TextField
        key={key} size='small' label={label} value={value ?? ''} select={!!options} type={NUMBERS.has(key) ? 'number' : 'text'} disabled={fixed || busy} error={wrong.includes(key)}
        required={REQUIRED.has(key) || (key === 'tag' && form!.kind === 'zone')} onChange={e => set(e.target.value)} helperText={options?.length === 0 ? L.noController : undefined}
      >
        {options?.map(([v, name]) => <MenuItem key={v} value={v}>{name}</MenuItem>)}
      </TextField>
    )
  }

  const pending = !!data && [...data.zones, ...data.vnets, ...data.vnets.flatMap(v => v.subnets as Row[])].some(r => r.state)

  return (
    <Box sx={{ p: 2 }}>
      <Box sx={{ display: 'flex', gap: 1, alignItems: 'flex-start', mb: 1.5 }}>
        <Typography variant='body2' color='text.secondary' sx={{ flex: 1 }}>{L.hint}</Typography>
        {canManage && pending && <Button size='small' color='warning' disabled={busy} onClick={() => setAsk({ text: L.confirmDiscard, method: 'PATCH' })}>{L.discard}</Button>}
        {canManage && <Button size='small' variant='contained' disabled={!data} onClick={() => openForm('zone', true, { type: 'vlan' })} sx={{ whiteSpace: 'nowrap' }}>{L.addZone}</Button>}
      </Box>
      {error && <Alert severity='error' sx={{ mb: 1.5 }}>{error}</Alert>}
      {!data && !error && <LinearProgress />}
      {data?.zones.length === 0 && <Typography sx={{ py: 4, textAlign: 'center', color: 'text.secondary' }}>{L.empty}</Typography>}
      {data?.zones.map(z => (
        <Box key={z.zone}>
          {zoneRow(z)}
          {data.vnets.filter(v => v.zone === z.zone).map(v => <Box key={v.vnet}>{vnetRow(v, z)}{(v.subnets as Row[]).map(s => subnetRow(s, v, z))}</Box>)}
        </Box>
      ))}

      {form && (
        <Dialog open onClose={busy ? undefined : () => setForm(null)} maxWidth='sm' fullWidth>
          <AppDialogTitle onClose={busy ? undefined : () => setForm(null)} icon={<i className='ri-node-tree' />}>{L[form.kind]}{form.kind === 'vnet' ? ` — ${L.zone} ${form.v.zone}` : form.kind === 'subnet' ? ` — ${form.v.vnet}` : ''}</AppDialogTitle>
          <DialogContent>
            <Stack spacing={2} sx={{ pt: 1 }}>
              {formError && <Alert severity='error'>{formError}</Alert>}
              {fieldsOf(form).map(input)}
            </Stack>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setForm(null)} disabled={busy}>{L.cancel}</Button>
            <Button variant='contained' onClick={save} disabled={busy}>{L.save}</Button>
          </DialogActions>
        </Dialog>
      )}
      {ask && (
        <Dialog open onClose={busy ? undefined : () => setAsk(null)} maxWidth='xs' fullWidth>
          <DialogContent><Typography>{ask.text}</Typography></DialogContent>
          <DialogActions>
            <Button onClick={() => setAsk(null)} disabled={busy}>{L.cancel}</Button>
            <Button color='error' variant='contained' onClick={confirm} disabled={busy}>{ask.method === 'PATCH' ? L.discard : L.remove}</Button>
          </DialogActions>
        </Dialog>
      )}
    </Box>
  )
}
