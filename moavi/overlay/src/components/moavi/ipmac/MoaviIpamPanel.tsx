'use client'

// MOAVI IP 관리 — 서브넷 등록, IP 예약·할당·해제 (네트워크 구성 › IP·MAC 관리 › 서브넷·예약)
//  MOAVI 안의 관리 대장 — 하이퍼바이저·VM 설정은 바꾸지 않음. 실제로 쓰이는 주소(IP·MAC 관리 표와 같은 자료)와 견줘
//  등록 안 된 주소 · 여럿이 같이 쓰는 주소 · 예약과 다른 곳이 쓰는 주소를 표시
//  고치기는 네트워크(VNet) 편집 권한. 모든 변경은 감사 로그. Standard 이상 (Community 는 안내만, API 도 403)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/ipmac/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { Fragment, useCallback, useEffect, useMemo, useState } from 'react'

import {
  Alert, Autocomplete, Box, Button, Card, Chip, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, IconButton,
  LinearProgress, MenuItem, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, TextField, Tooltip, Typography,
} from '@mui/material'

import { useConfirm } from '@/components/common/useConfirm'
import { Features, useLicense } from '@/contexts/LicenseContext'
import { ipamCsv, subnetView, seenFrom, type IpamEntry, type IpamRow, type IpamSubnet, type IpamSubnetView, type IpamVmRef } from '@/lib/moavi/ipam/usage'
import { KIND_LABEL, type IpMacData, type IpMacVm } from '@/lib/moavi/ipmac/rows'

const TXT = {
  ko: {
    intro: 'MOAVI 안의 IP 관리 대장입니다. 서브넷을 등록하고 IP 를 예약·할당하면, 지금 실제로 쓰이는 주소와 견줘 겹침과 등록 안 된 주소를 보여 줍니다. 하이퍼바이저나 VM 설정은 바꾸지 않습니다.',
    readOnly: '보기만 할 수 있습니다. 서브넷 등록과 IP 예약·할당·해제는 네트워크(VNet) 편집 권한이 필요합니다.',
    notHere: 'IP 관리는 기본(provider) 테넌트에서만 쓸 수 있습니다.',
    needStandard: '서브넷·예약(IP 예약·할당)은 Standard 이상 라이선스에서 사용할 수 있습니다. 주소 목록은 지금처럼 볼 수 있습니다.',
    addSubnet: '서브넷 추가', editSubnet: '서브넷 고치기', reserve: 'IP 예약', csv: 'CSV 내려받기', refresh: '새로 고침',
    empty: '등록한 서브넷이 없습니다. 서브넷을 추가하면 그 안의 주소 사용 현황이 보입니다.',
    colName: '이름', colCidr: '서브넷', colGw: '게이트웨이', colVlan: 'VLAN', colUse: '사용', colReserved: '예약', colAssigned: '할당',
    colSeenOnly: '등록 안 됨', colProblem: '문제', colFree: '남음', colIp: 'IP', colState: '상태', colLabel: '용도', colMac: 'MAC',
    colVm: '할당한 VM', colSeen: '지금 쓰는 곳', colNote: '메모',
    reserved: '예약', assigned: '할당', unregistered: '등록 안 됨',
    conflict: '다른 곳이 사용', dup: '여럿이 같이 사용',
    conflictTip: '예약·할당한 것과 다른 MAC 이나 다른 VM 이 이 주소를 쓰고 있습니다.',
    dupTip: '둘 이상의 VM·노드가 이 주소를 같이 쓰고 있습니다.',
    notSeen: '지금 쓰는 곳 없음',
    noRows: '이 서브넷에서 예약했거나 지금 쓰이는 주소가 없습니다.',
    next: (ip: string | null) => (ip ? `다음 빈 주소 ${ip}` : '빈 주소 없음'),
    assign: '할당', unassign: '할당 풀기', edit: '고치기', release: '해제', adopt: '예약으로 등록', del: '지우기',
    name: '이름', cidr: '서브넷 (예: 192.168.10.0/24)', gateway: '게이트웨이 (선택)', vlan: 'VLAN (선택)', note: '메모 (선택)',
    ip: 'IP 주소', label: '용도 (예: 웹서버 예정)', mac: 'MAC (선택)', vm: '할당할 VM (선택 — 고르면 할당, 비우면 예약)',
    save: '저장', cancel: '취소', saving: '저장 중',
    confirmDelSubnet: (s: IpamSubnet, n: number) => `서브넷 ${s.name} (${s.cidr}) 을 지웁니다.${n ? ` 그 안의 예약·할당 ${n}개도 함께 해제됩니다.` : ''} VM 설정은 바뀌지 않습니다.`,
    confirmRelease: (e: IpamEntry) => `${e.ip}${e.label ? ` (${e.label})` : ''} 의 ${e.state === 'assigned' ? '할당' : '예약'}을 해제합니다. VM 설정은 바뀌지 않습니다.`,
    confirmUnassign: (e: IpamEntry) => `${e.ip} 를 ${e.vm?.name ?? ''} 에서 풀어 예약 상태로 돌립니다.`,
    releaseTitle: 'IP 해제', unassignTitle: '할당 풀기', delTitle: '서브넷 지우기',
    host: '노드', fail: '불러오지 못했습니다',
    usage: (used: number, size: number) => `${used.toLocaleString()} / ${size.toLocaleString()}`,
  },
  en: {
    intro: 'MOAVI keeps this IP register. Register subnets and reserve or assign IPs, and MOAVI compares them with the addresses in use to show overlaps and unregistered addresses. Hypervisor and VM settings are not changed.',
    readOnly: 'Read only. Registering subnets and reserving, assigning or releasing IPs needs the network (VNet) edit permission.',
    notHere: 'IP management is only available in the default (provider) tenant.',
    needStandard: 'Subnets and IP reservations need a Standard license or higher. The address list stays available.',
    addSubnet: 'Add subnet', editSubnet: 'Edit subnet', reserve: 'Reserve IP', csv: 'Download CSV', refresh: 'Refresh',
    empty: 'No subnet registered. Add one to see how its addresses are used.',
    colName: 'Name', colCidr: 'Subnet', colGw: 'Gateway', colVlan: 'VLAN', colUse: 'Used', colReserved: 'Reserved', colAssigned: 'Assigned',
    colSeenOnly: 'Unregistered', colProblem: 'Issues', colFree: 'Free', colIp: 'IP', colState: 'State', colLabel: 'Purpose', colMac: 'MAC',
    colVm: 'Assigned VM', colSeen: 'In use by', colNote: 'Note',
    reserved: 'Reserved', assigned: 'Assigned', unregistered: 'Unregistered',
    conflict: 'Used by another', dup: 'Shared',
    conflictTip: 'A different MAC or VM than the reservation uses this address.',
    dupTip: 'Two or more VMs or nodes use this address.',
    notSeen: 'not in use',
    noRows: 'No address of this subnet is reserved or in use.',
    next: (ip: string | null) => (ip ? `Next free ${ip}` : 'No free address'),
    assign: 'Assign', unassign: 'Unassign', edit: 'Edit', release: 'Release', adopt: 'Register as reserved', del: 'Delete',
    name: 'Name', cidr: 'Subnet (e.g. 192.168.10.0/24)', gateway: 'Gateway (optional)', vlan: 'VLAN (optional)', note: 'Note (optional)',
    ip: 'IP address', label: 'Purpose (e.g. future web server)', mac: 'MAC (optional)', vm: 'VM to assign (optional — pick to assign, leave empty to reserve)',
    save: 'Save', cancel: 'Cancel', saving: 'Saving',
    confirmDelSubnet: (s: IpamSubnet, n: number) => `Delete subnet ${s.name} (${s.cidr}).${n ? ` Its ${n} reservations and assignments are released too.` : ''} VM settings are not changed.`,
    confirmRelease: (e: IpamEntry) => `Release the ${e.state === 'assigned' ? 'assignment' : 'reservation'} of ${e.ip}${e.label ? ` (${e.label})` : ''}. VM settings are not changed.`,
    confirmUnassign: (e: IpamEntry) => `Unassign ${e.ip} from ${e.vm?.name ?? ''} and keep it reserved.`,
    releaseTitle: 'Release IP', unassignTitle: 'Unassign', delTitle: 'Delete subnet',
    host: 'node', fail: 'Could not load',
    usage: (used: number, size: number) => `${used.toLocaleString()} / ${size.toLocaleString()}`,
  },
}

const MONO = { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', fontSize: '0.8rem' }

type IpamPayload = { subnets: IpamSubnet[]; entries: IpamEntry[]; canManage: boolean; available: boolean; licensed?: boolean }
type SubnetForm = { id?: string; name: string; cidr: string; gateway: string; vlan: string; note: string }
type IpForm = { id?: string; assign?: boolean; subnetId: string; ip: string; label: string; mac: string; vm: IpMacVm | null; note: string }

const vmRefOf = (v: IpMacVm | null): IpamVmRef | null => (v ? { key: v.key, name: v.name, kind: v.kind, connId: v.connId } : null)

export default function MoaviIpamPanel({ data, en, onPick }: { data: IpMacData; en: boolean; onPick: (q: string) => void }) {
  const T = en ? TXT.en : TXT.ko
  const { confirm, confirmDialog } = useConfirm()
  const { hasFeature, loading: licLoading } = useLicense()
  const licensed = licLoading || hasFeature(Features.VMWARE_MIGRATION)
  const [st, setSt] = useState<IpamPayload | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [open, setOpen] = useState<Set<string>>(new Set())
  const [subForm, setSubForm] = useState<SubnetForm | null>(null)
  const [ipForm, setIpForm] = useState<IpForm | null>(null)
  const [busy, setBusy] = useState(false)
  const [formErr, setFormErr] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/v1/moavi/ipam', { cache: 'no-store' })
      const j = await res.json().catch(() => null)
      if (!res.ok) throw new Error(j?.error || `HTTP ${res.status}`)
      setSt(j)
      setError(null)
    } catch (e: any) {
      setError(e?.message || String(e))
    }
  }, [])

  useEffect(() => { if (licensed) load() }, [load, licensed])

  const seen = useMemo(() => seenFrom(data), [data])
  const views = useMemo(() => (st?.subnets ?? []).map(s => subnetView(s, st!.entries, seen)), [st, seen])
  const vmOptions = useMemo(() => data.vms.filter(v => !v.template).sort((a, b) => a.name.localeCompare(b.name)), [data])
  const vmByKey = useMemo(() => new Map(data.vms.map(v => [v.key, v])), [data])
  const canManage = !!st?.canManage

  const call = async (method: string, url: string, body?: unknown) => {
    const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })
    const j = await res.json().catch(() => null)
    if (!res.ok) throw new Error(j?.error || `HTTP ${res.status}`)
    return j
  }

  const submit = async (fn: () => Promise<unknown>, done: () => void) => {
    setBusy(true)
    setFormErr(null)
    try {
      await fn()
      done()
      await load()
    } catch (e: any) {
      setFormErr(e?.message || String(e))
    } finally {
      setBusy(false)
    }
  }

  const act = async (fn: () => Promise<unknown>) => {
    try {
      await fn()
      await load()
    } catch (e: any) {
      setError(e?.message || String(e))
    }
  }

  const saveSubnet = () => subForm && submit(() => {
    const body = { name: subForm.name, cidr: subForm.cidr, gateway: subForm.gateway || null, vlan: subForm.vlan || null, note: subForm.note }
    return subForm.id ? call('PUT', `/api/v1/moavi/ipam?type=subnet&id=${encodeURIComponent(subForm.id)}`, body) : call('POST', '/api/v1/moavi/ipam?type=subnet', body)
  }, () => setSubForm(null))

  const saveIp = () => ipForm && submit(() => {
    const body = { label: ipForm.label, mac: ipForm.mac || null, vm: vmRefOf(ipForm.vm), note: ipForm.note }
    return ipForm.id
      ? call('PUT', `/api/v1/moavi/ipam?type=ip&id=${encodeURIComponent(ipForm.id)}`, body)
      : call('POST', '/api/v1/moavi/ipam?type=ip', { ...body, subnetId: ipForm.subnetId, ip: ipForm.ip })
  }, () => setIpForm(null))

  const delSubnet = async (v: IpamSubnetView) => {
    const n = v.reserved + v.assigned
    if (!(await confirm({ title: T.delTitle, message: T.confirmDelSubnet(v.subnet, n) }))) return
    act(() => call('DELETE', `/api/v1/moavi/ipam?type=subnet&id=${encodeURIComponent(v.subnet.id)}`))
  }
  const release = async (e: IpamEntry) => {
    if (!(await confirm({ title: T.releaseTitle, message: T.confirmRelease(e), confirmLabel: T.release }))) return
    act(() => call('DELETE', `/api/v1/moavi/ipam?type=ip&id=${encodeURIComponent(e.id)}`))
  }
  const unassign = async (e: IpamEntry) => {
    if (!(await confirm({ title: T.unassignTitle, message: T.confirmUnassign(e), confirmLabel: T.unassign, color: 'warning' }))) return
    act(() => call('PUT', `/api/v1/moavi/ipam?type=ip&id=${encodeURIComponent(e.id)}`, { vm: null }))
  }

  const newIp = (v: IpamSubnetView, ip?: string, row?: IpamRow): IpForm => {
    const vmSeen = row?.seen.length === 1 && !row.seen[0].host ? vmByKey.get(row.seen[0].ownerKey) ?? null : null
    return { subnetId: v.subnet.id, ip: ip ?? v.next ?? '', label: '', mac: row?.seen.length === 1 ? row.seen[0].mac ?? '' : '', vm: vmSeen, note: '' }
  }
  const editIp = (e: IpamEntry, assign = false): IpForm => ({
    id: e.id, assign, subnetId: e.subnetId, ip: e.ip, label: e.label, mac: e.mac ?? '',
    vm: e.vm ? vmByKey.get(e.vm.key) ?? ({ key: e.vm.key, name: e.vm.name, kind: e.vm.kind, connId: e.vm.connId, connectionName: '', macs: [] } as any) : null,
    note: e.note,
  })

  const downloadCsv = () => {
    const blob = new Blob([ipamCsv(views, en)], { type: 'text/csv;charset=utf-8' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `moavi-ip-subnets-${new Date().toISOString().slice(0, 10)}.csv`
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  }

  const toggle = (id: string) => setOpen(prev => {
    const next = new Set(prev)
    if (next.has(id)) next.delete(id); else next.add(id)
    return next
  })

  if (!licensed || st?.licensed === false) return <Alert severity='info' icon={<i className='ri-lock-line' />}>{T.needStandard}</Alert>
  if (!st && !error) return <Box sx={{ display: 'flex', justifyContent: 'center', py: 6 }}><CircularProgress size={24} /></Box>
  if (st && !st.available) return <Alert severity='info'>{T.notHere}</Alert>

  const stateChip = (r: IpamRow) => {
    if (!r.entry) return <Chip size='small' variant='outlined' label={T.unregistered} sx={{ height: 20, fontSize: '0.7rem' }} />
    return <Chip size='small' color={r.entry.state === 'assigned' ? 'primary' : 'default'} label={r.entry.state === 'assigned' ? T.assigned : T.reserved} sx={{ height: 20, fontSize: '0.7rem' }} />
  }
  const problemChip = (r: IpamRow) => r.problem === 'conflict' || r.problem === 'dup'
    ? <Tooltip title={r.problem === 'conflict' ? T.conflictTip : T.dupTip}><Chip size='small' color='error' label={r.problem === 'conflict' ? T.conflict : T.dup} sx={{ height: 20, fontSize: '0.7rem' }} /></Tooltip>
    : null

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, flex: 1, minHeight: 0 }}>
      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, alignItems: 'center' }}>
        <Typography variant='body2' color='text.secondary' sx={{ flex: '1 1 420px' }}>{T.intro}</Typography>
        <Box sx={{ display: 'flex', gap: 1, ml: 'auto' }}>
          {canManage && (
            <Button size='small' variant='contained' startIcon={<i className='ri-add-line' />}
              onClick={() => { setFormErr(null); setSubForm({ name: '', cidr: '', gateway: '', vlan: '', note: '' }) }}>{T.addSubnet}</Button>
          )}
          <Button size='small' variant='outlined' startIcon={<i className='ri-refresh-line' />} onClick={load}>{T.refresh}</Button>
          <Button size='small' variant='outlined' startIcon={<i className='ri-download-2-line' />} onClick={downloadCsv} disabled={views.length === 0}>{T.csv}</Button>
        </Box>
      </Box>
      {st && !canManage && <Alert severity='info'>{T.readOnly}</Alert>}
      {error && <Alert severity='error' onClose={() => setError(null)}>{error}</Alert>}

      <Card sx={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
        <TableContainer sx={{ flex: 1, minHeight: 0 }}>
          <Table size='small' stickyHeader>
            <TableHead>
              <TableRow>
                <TableCell sx={{ width: 36 }} />
                <TableCell>{T.colName}</TableCell>
                <TableCell>{T.colCidr}</TableCell>
                <TableCell>{T.colGw}</TableCell>
                <TableCell align='right'>{T.colVlan}</TableCell>
                <TableCell sx={{ minWidth: 160 }}>{T.colUse}</TableCell>
                <TableCell align='right'>{T.colReserved}</TableCell>
                <TableCell align='right'>{T.colAssigned}</TableCell>
                <TableCell align='right'>{T.colSeenOnly}</TableCell>
                <TableCell align='right'>{T.colProblem}</TableCell>
                <TableCell align='right'>{T.colFree}</TableCell>
                <TableCell align='right' />
              </TableRow>
            </TableHead>
            <TableBody>
              {views.length === 0 && (
                <TableRow><TableCell colSpan={12} align='center' sx={{ py: 6, color: 'text.secondary' }}>{T.empty}</TableCell></TableRow>
              )}
              {views.map(v => {
                const isOpen = open.has(v.subnet.id)
                return (
                  <Fragment key={v.subnet.id}>
                    <TableRow hover sx={{ cursor: 'pointer', '& td': { borderBottomColor: 'divider' } }} onClick={() => toggle(v.subnet.id)}>
                      <TableCell sx={{ px: 0.5 }}><i className={isOpen ? 'ri-arrow-down-s-line' : 'ri-arrow-right-s-line'} /></TableCell>
                      <TableCell>
                        <Typography variant='body2' sx={{ fontWeight: 600 }}>{v.subnet.name}</Typography>
                        {v.subnet.note && <Typography variant='caption' color='text.secondary'>{v.subnet.note}</Typography>}
                      </TableCell>
                      <TableCell sx={MONO}>{v.subnet.cidr}</TableCell>
                      <TableCell sx={MONO}>{v.subnet.gateway ?? '-'}</TableCell>
                      <TableCell align='right'>{v.subnet.vlan ?? '-'}</TableCell>
                      <TableCell>
                        <Tooltip title={T.next(v.next)}>
                          <Box>
                            <LinearProgress variant='determinate' value={Math.min(100, v.usedPct)} color={v.usedPct >= 90 ? 'error' : v.usedPct >= 75 ? 'warning' : 'primary'} sx={{ height: 6, borderRadius: 3 }} />
                            <Typography variant='caption' color='text.secondary'>{T.usage(v.size - v.free, v.size)} · {v.usedPct}%</Typography>
                          </Box>
                        </Tooltip>
                      </TableCell>
                      <TableCell align='right'>{v.reserved}</TableCell>
                      <TableCell align='right'>{v.assigned}</TableCell>
                      <TableCell align='right'>{v.seenOnly}</TableCell>
                      <TableCell align='right'>{v.problems ? <Chip size='small' color='error' label={v.problems} sx={{ height: 20 }} /> : 0}</TableCell>
                      <TableCell align='right'>{v.free.toLocaleString()}</TableCell>
                      <TableCell align='right' onClick={e => e.stopPropagation()} sx={{ whiteSpace: 'nowrap' }}>
                        {canManage && (
                          <>
                            <Button size='small' disabled={!v.next} onClick={() => { setFormErr(null); setIpForm(newIp(v)) }}>{T.reserve}</Button>
                            <Tooltip title={T.editSubnet}><IconButton size='small' onClick={() => { setFormErr(null); setSubForm({ id: v.subnet.id, name: v.subnet.name, cidr: v.subnet.cidr, gateway: v.subnet.gateway ?? '', vlan: v.subnet.vlan ? String(v.subnet.vlan) : '', note: v.subnet.note }) }}><i className='ri-edit-line' /></IconButton></Tooltip>
                            <Tooltip title={T.del}><IconButton size='small' color='error' onClick={() => delSubnet(v)}><i className='ri-delete-bin-line' /></IconButton></Tooltip>
                          </>
                        )}
                      </TableCell>
                    </TableRow>
                    {isOpen && (
                      <TableRow>
                        <TableCell colSpan={12} sx={{ p: 0, bgcolor: 'background.default' }}>
                          {v.rows.length === 0 ? (
                            <Typography variant='body2' color='text.secondary' sx={{ p: 2 }}>{T.noRows}</Typography>
                          ) : (
                            <Table size='small'>
                              <TableHead>
                                <TableRow>
                                  <TableCell sx={{ pl: 6 }}>{T.colIp}</TableCell>
                                  <TableCell>{T.colState}</TableCell>
                                  <TableCell>{T.colLabel}</TableCell>
                                  <TableCell>{T.colMac}</TableCell>
                                  <TableCell>{T.colVm}</TableCell>
                                  <TableCell>{T.colSeen}</TableCell>
                                  <TableCell>{T.colNote}</TableCell>
                                  <TableCell />
                                </TableRow>
                              </TableHead>
                              <TableBody>
                                {v.rows.map(r => (
                                  <TableRow key={r.ip} hover sx={{ verticalAlign: 'top' }}>
                                    <TableCell sx={{ ...MONO, pl: 6 }}>
                                      <Box component='span' sx={{ cursor: 'pointer', '&:hover': { textDecoration: 'underline' } }} onClick={() => onPick(r.ip)}>{r.ip}</Box>
                                    </TableCell>
                                    <TableCell><Box sx={{ display: 'flex', gap: 0.5, flexWrap: 'wrap' }}>{stateChip(r)}{problemChip(r)}</Box></TableCell>
                                    <TableCell>{r.entry?.label || '-'}</TableCell>
                                    <TableCell sx={MONO}>{r.entry?.mac || '-'}</TableCell>
                                    <TableCell>{r.entry?.vm ? `${r.entry.vm.name} · ${KIND_LABEL[r.entry.vm.kind]}` : '-'}</TableCell>
                                    <TableCell>
                                      {r.seen.length === 0 ? <Typography variant='caption' color='text.secondary'>{T.notSeen}</Typography> : r.seen.map((s, i) => (
                                        <Typography key={i} variant='body2' sx={{ lineHeight: 1.6 }}>
                                          {s.owner}{s.host ? ` (${T.host})` : ''} · {KIND_LABEL[s.kind]}{s.mac ? <Box component='span' sx={{ ...MONO, ml: 0.5, color: 'text.secondary' }}>{s.mac}</Box> : null}
                                        </Typography>
                                      ))}
                                    </TableCell>
                                    <TableCell><Typography variant='caption'>{r.entry?.note || ''}</Typography></TableCell>
                                    <TableCell align='right' sx={{ whiteSpace: 'nowrap' }}>
                                      {canManage && !r.entry && <Button size='small' onClick={() => { setFormErr(null); setIpForm(newIp(v, r.ip, r)) }}>{T.adopt}</Button>}
                                      {canManage && r.entry && (
                                        <>
                                          {r.entry.state === 'reserved'
                                            ? <Button size='small' onClick={() => { setFormErr(null); setIpForm(editIp(r.entry!, true)) }}>{T.assign}</Button>
                                            : <Button size='small' color='warning' onClick={() => unassign(r.entry!)}>{T.unassign}</Button>}
                                          <Tooltip title={T.edit}><IconButton size='small' onClick={() => { setFormErr(null); setIpForm(editIp(r.entry!)) }}><i className='ri-edit-line' /></IconButton></Tooltip>
                                          <Button size='small' color='error' onClick={() => release(r.entry!)}>{T.release}</Button>
                                        </>
                                      )}
                                    </TableCell>
                                  </TableRow>
                                ))}
                              </TableBody>
                            </Table>
                          )}
                        </TableCell>
                      </TableRow>
                    )}
                  </Fragment>
                )
              })}
            </TableBody>
          </Table>
        </TableContainer>
      </Card>

      <Dialog open={!!subForm} onClose={() => !busy && setSubForm(null)} maxWidth='xs' fullWidth>
        <DialogTitle>{subForm?.id ? T.editSubnet : T.addSubnet}</DialogTitle>
        <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: '12px !important' }}>
          {formErr && <Alert severity='error'>{formErr}</Alert>}
          {subForm && (
            <>
              <TextField size='small' label={T.name} value={subForm.name} onChange={e => setSubForm({ ...subForm, name: e.target.value })} autoFocus required />
              <TextField size='small' label={T.cidr} value={subForm.cidr} onChange={e => setSubForm({ ...subForm, cidr: e.target.value })} required InputProps={{ sx: MONO }} />
              <TextField size='small' label={T.gateway} value={subForm.gateway} onChange={e => setSubForm({ ...subForm, gateway: e.target.value })} InputProps={{ sx: MONO }} />
              <TextField size='small' label={T.vlan} value={subForm.vlan} onChange={e => setSubForm({ ...subForm, vlan: e.target.value.replace(/\D/g, '') })} />
              <TextField size='small' label={T.note} value={subForm.note} onChange={e => setSubForm({ ...subForm, note: e.target.value })} />
            </>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setSubForm(null)} disabled={busy}>{T.cancel}</Button>
          <Button variant='contained' onClick={saveSubnet} disabled={busy || !subForm?.name.trim() || !subForm?.cidr.trim()}>{busy ? T.saving : T.save}</Button>
        </DialogActions>
      </Dialog>

      <Dialog open={!!ipForm} onClose={() => !busy && setIpForm(null)} maxWidth='sm' fullWidth>
        <DialogTitle>{ipForm?.id ? `${ipForm.ip} — ${ipForm.assign ? T.assign : T.edit}` : ipForm?.vm ? T.assign : T.reserve}</DialogTitle>
        <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: '12px !important' }}>
          {formErr && <Alert severity='error'>{formErr}</Alert>}
          {ipForm && (
            <>
              <TextField size='small' label={T.ip} value={ipForm.ip} disabled={!!ipForm.id} onChange={e => setIpForm({ ...ipForm, ip: e.target.value.trim() })} required InputProps={{ sx: MONO }} />
              <TextField size='small' label={T.label} value={ipForm.label} onChange={e => setIpForm({ ...ipForm, label: e.target.value })} autoFocus />
              <Autocomplete
                size='small'
                options={vmOptions}
                value={ipForm.vm}
                isOptionEqualToValue={(a, b) => a.key === b.key}
                getOptionLabel={o => o.name}
                renderOption={(props, o) => (
                  <li {...props} key={o.key}>
                    <Box>
                      <Typography variant='body2'>{o.name}{o.vmid ? ` (${o.vmid})` : ''}</Typography>
                      <Typography variant='caption' color='text.secondary'>{KIND_LABEL[o.kind]} · {o.connectionName}{o.ips.length ? ` · ${o.ips.slice(0, 3).join(', ')}` : ''}</Typography>
                    </Box>
                  </li>
                )}
                onChange={(_e, vm) => setIpForm({ ...ipForm, vm, mac: vm && !ipForm.mac && vm.macs.length === 1 ? vm.macs[0] : ipForm.mac })}
                renderInput={p => <TextField {...p} label={T.vm} />}
              />
              <TextField
                size='small' select={!!ipForm.vm && ipForm.vm.macs.length > 1} label={T.mac} value={ipForm.mac}
                onChange={e => setIpForm({ ...ipForm, mac: e.target.value })} InputProps={{ sx: MONO }}
              >
                {ipForm.vm && ipForm.vm.macs.length > 1 && [<MenuItem key='' value=''>-</MenuItem>, ...ipForm.vm.macs.map(m => <MenuItem key={m} value={m} sx={MONO}>{m}</MenuItem>)]}
              </TextField>
              <TextField size='small' label={T.note} value={ipForm.note} onChange={e => setIpForm({ ...ipForm, note: e.target.value })} />
            </>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setIpForm(null)} disabled={busy}>{T.cancel}</Button>
          <Button variant='contained' onClick={saveIp} disabled={busy || !ipForm?.ip}>{busy ? T.saving : T.save}</Button>
        </DialogActions>
      </Dialog>
      {confirmDialog}
    </Box>
  )
}
