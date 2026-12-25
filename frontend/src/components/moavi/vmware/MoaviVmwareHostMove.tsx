'use client'

// MOAVI VMware 호스트 이동 (vMotion) 창 — 'Proxmox 로 이관' 과 다른 메뉴. vCenter 안에서 VM 을 다른 ESXi 호스트·데이터스토어로
//  호스트마다 연결·유지보수·여유 메모리·vMotion 켜짐 → 그 호스트에서 쓸 수 있는 데이터스토어(여유 용량) → 사전 검사 통과 → 이동
//  진행은 작업 센터에 (창을 닫아도 MoaviHostMoveWatcher 가 따라감). 검증: vCenter 7.0.3
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/vmware/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useEffect, useMemo, useState } from 'react'

import { Alert, Box, Button, Chip, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, Radio, Table, TableBody, TableCell, TableHead, TableRow, TextField, Typography } from '@mui/material'

import { useProxCenterTasks } from '@/contexts/ProxCenterTasksContext'
import { useToast } from '@/contexts/ToastContext'

import { useKo } from './MoaviVmwareParts'
import { fmtBytes } from './vmwareModel'

export const HOST_MOVE_TASK_PREFIX = 'moavi-vmw-move-'
export const hostMoveUrl = (connId: string, vm: string) => `/api/v1/moavi/hv/${encodeURIComponent(connId)}/vms/${encodeURIComponent(vm)}/host-move`

type Host = { mor: string; name: string; cluster: string | null; connection: string; maintenance: boolean; memFreeBytes: number; memTotalBytes: number; vmotion: boolean; current: boolean; blockers: string[]; datastores: string[] }
type Ds = { mor: string; name: string; type: string; free: number; capacity: number; accessible: boolean }
type Options = { vm: { mor: string; name: string; power: string; host: string; hostName: string; memMb: number; datastores: string[] }; hosts: Host[]; datastores: Ds[]; running: { task: string | null; host: string } | null }
type Check = { ok: boolean; errors: string[]; warnings: string[] }

const TXT = {
  ko: {
    title: '호스트 이동 (vMotion)', vm: 'VM', from: '지금 호스트', host: '호스트', cluster: '클러스터', conn: '연결', maint: '유지보수', free: '여유 메모리', vmotion: 'vMotion',
    on: '켜짐', off: '꺼짐', yes: '예', no: '아니오', connected: '연결됨', current: '지금 호스트', datastore: '데이터스토어', dsFree: (f: string, c: string) => `여유 ${f} / ${c}`,
    noDs: '이 호스트에서 쓸 수 있는 데이터스토어가 없습니다', check: '사전 검사', checking: '검사 중…', move: '이동', cancel: '닫기', passed: '사전 검사를 통과했습니다',
    failed: '사전 검사를 통과하지 못했습니다', warnings: '경고 (이동은 할 수 있음)', needCheck: '대상을 바꾸면 사전 검사를 다시 해야 합니다',
    vmotionOff: 'vMotion 용 VMkernel 이 지정되지 않음 — 사전 검사에서 확인됩니다', running: '이 VM 은 이미 옮기는 중입니다', started: (v: string, h: string) => `${v} 을(를) ${h} 로 옮기기 시작했습니다 — 진행은 작업 센터에`,
    note: '켜진 VM 을 멈추지 않고 옮깁니다. 공유 스토리지가 없으면 디스크도 함께 복사하므로 오래 걸립니다. 검증: vCenter 7.0.3',
    poweredOff: 'VM 이 꺼져 있습니다 — 꺼진 VM 의 이동은 검증하지 않았습니다', taskDetail: (f: string, h: string, d: string) => `${f} → ${h} · ${d}`,
  },
  en: {
    title: 'Move to another host (vMotion)', vm: 'VM', from: 'Current host', host: 'Host', cluster: 'Cluster', conn: 'Connection', maint: 'Maintenance', free: 'Free memory', vmotion: 'vMotion',
    on: 'on', off: 'off', yes: 'yes', no: 'no', connected: 'connected', current: 'current host', datastore: 'Datastore', dsFree: (f: string, c: string) => `${f} free of ${c}`,
    noDs: 'No datastore usable from this host', check: 'Pre-check', checking: 'Checking…', move: 'Move', cancel: 'Close', passed: 'The pre-check passed',
    failed: 'The pre-check failed', warnings: 'Warnings (the move can go ahead)', needCheck: 'Run the pre-check again after changing the target',
    vmotionOff: 'No VMkernel adapter is selected for vMotion — the pre-check will tell', running: 'This VM is already being moved', started: (v: string, h: string) => `Moving ${v} to ${h} — follow it in the Task Center`,
    note: 'Moves a running VM without stopping it. Without shared storage the disks are copied too, which takes long. Verified: vCenter 7.0.3',
    poweredOff: 'The VM is powered off — moving a powered-off VM has not been verified', taskDetail: (f: string, h: string, d: string) => `${f} → ${h} · ${d}`,
  },
}

/** 고른 호스트에서 쓸 수 있는 데이터스토어 */
export function usableDatastores(o: Pick<Options, 'hosts' | 'datastores'>, host: string): Ds[] {
  const h = o.hosts.find(x => x.mor === host)
  if (!h) return []
  const set = new Set(h.datastores)
  return o.datastores.filter(d => set.has(d.mor) && d.accessible)
}

/** 처음 고를 데이터스토어 — VM 이 지금 쓰는 것이 있으면 그것, 없으면 여유가 가장 큰 것 */
export function defaultDatastore(list: Ds[], current: string[]): string {
  return list.find(d => current.includes(d.mor))?.mor ?? [...list].sort((a, b) => b.free - a.free)[0]?.mor ?? ''
}

export default function MoaviVmwareHostMove({ connId, vm, open, onClose }: { connId: string; vm: { mor: string; name: string }; open: boolean; onClose: () => void }) {
  const ko = useKo()
  const L = TXT[ko ? 'ko' : 'en']
  const { addTask } = useProxCenterTasks()
  const { showToast } = useToast()
  const [opts, setOpts] = useState<Options | null>(null)
  const [loadErr, setLoadErr] = useState<string | null>(null)
  const [host, setHost] = useState('')
  const [ds, setDs] = useState('')
  const [check, setCheck] = useState<(Check & { key: string }) | null>(null)
  const [busy, setBusy] = useState<'check' | 'move' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const url = hostMoveUrl(connId, vm.mor)

  useEffect(() => {
    if (!open) return
    setOpts(null); setLoadErr(null); setHost(''); setDs(''); setCheck(null); setError(null)
    let gone = false
    fetch(url, { cache: 'no-store' }).then(async r => {
      const j = await r.json().catch(() => ({}))
      if (gone) return
      if (!r.ok) setLoadErr(j?.error || `HTTP ${r.status}`)
      else setOpts(j.data)
    }).catch(e => !gone && setLoadErr(String(e?.message || e)))
    return () => { gone = true }
  }, [open, url])

  const dsList = useMemo(() => (opts && host ? usableDatastores(opts, host) : []), [opts, host])
  const key = `${host}|${ds}`
  const passed = !!check && check.ok && check.key === key

  const pickHost = (mor: string) => {
    setHost(mor)
    setDs(opts ? defaultDatastore(usableDatastores(opts, mor), opts.vm.datastores) : '')
    setCheck(null); setError(null)
  }

  const runCheck = async () => {
    setBusy('check'); setError(null); setCheck(null)
    try {
      const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'check', host, datastore: ds }) })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) setError(j?.error || `HTTP ${r.status}`)
      else setCheck({ ...j.data, key })
    } catch (e) { setError(String((e as Error)?.message || e)) } finally { setBusy(null) }
  }

  const runMove = async () => {
    if (!opts) return
    setBusy('move'); setError(null)
    try {
      const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'move', host, datastore: ds }) })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) { setError(j?.error || `HTTP ${r.status}`); return }
      const d = j.data as { task: string; vm: string; from: string; to: string }
      const dsName = dsList.find(x => x.mor === ds)?.name ?? ds
      addTask({
        id: `${HOST_MOVE_TASK_PREFIX}${connId}-${d.task}`, type: 'generic', label: `${L.title}: ${d.vm}`, detail: L.taskDetail(d.from, d.to, dsName),
        progress: 0, status: 'running', createdAt: Date.now(), statusUrl: `${url}?task=${encodeURIComponent(d.task)}&host=${encodeURIComponent(host)}`,
      })
      showToast(L.started(d.vm, d.to), 'success')
      onClose()
    } catch (e) { setError(String((e as Error)?.message || e)) } finally { setBusy(null) }
  }

  const chosen = opts?.hosts.find(h => h.mor === host)
  return (
    <Dialog open={open} onClose={() => !busy && onClose()} maxWidth='md' fullWidth>
      <DialogTitle sx={{ fontSize: 16, display: 'flex', alignItems: 'center', gap: 1 }}><i className='ri-arrow-left-right-line' />{L.title} — {vm.name}</DialogTitle>
      <DialogContent>
        {!opts && !loadErr && <Box sx={{ py: 4, display: 'flex', justifyContent: 'center' }}><CircularProgress size={24} /></Box>}
        {loadErr && <Alert severity='error' sx={{ fontSize: 12 }}>{loadErr}</Alert>}
        {opts && (
          <>
            <Typography sx={{ fontSize: 12.5, color: 'text.secondary', mb: 1 }}>{L.from}: <b>{opts.vm.hostName}</b> · {L.note}</Typography>
            {opts.running && <Alert severity='info' sx={{ fontSize: 12, mb: 1 }}>{L.running}</Alert>}
            {opts.vm.power !== 'poweredOn' && <Alert severity='warning' sx={{ fontSize: 12, mb: 1 }}>{L.poweredOff}</Alert>}
            <Table size='small' data-testid='hostmove-hosts'>
              <TableHead><TableRow>
                <TableCell padding='checkbox' />
                {[L.host, L.cluster, L.conn, L.maint, L.free, L.vmotion].map(h => <TableCell key={h} sx={{ fontSize: 12 }}>{h}</TableCell>)}
              </TableRow></TableHead>
              <TableBody>
                {opts.hosts.map(h => {
                  const can = h.blockers.length === 0
                  return (
                    <TableRow key={h.mor} hover={can} onClick={() => can && pickHost(h.mor)} sx={{ cursor: can ? 'pointer' : 'default', opacity: can ? 1 : 0.55 }} data-testid={`hostmove-host-${h.mor}`}>
                      <TableCell padding='checkbox'><Radio size='small' checked={host === h.mor} disabled={!can} /></TableCell>
                      <TableCell sx={{ fontSize: 12.5 }}>{h.name}{h.current && <Chip size='small' label={L.current} sx={{ ml: 1, height: 18, fontSize: 10.5 }} />}</TableCell>
                      <TableCell sx={{ fontSize: 12.5 }}>{h.cluster ?? '—'}</TableCell>
                      <TableCell sx={{ fontSize: 12.5, color: h.connection === 'connected' ? undefined : 'error.main' }}>{h.connection === 'connected' ? L.connected : h.connection}</TableCell>
                      <TableCell sx={{ fontSize: 12.5, color: h.maintenance ? 'warning.main' : undefined }}>{h.maintenance ? L.yes : L.no}</TableCell>
                      <TableCell sx={{ fontSize: 12.5 }}>{fmtBytes(h.memFreeBytes)} / {fmtBytes(h.memTotalBytes)}</TableCell>
                      <TableCell sx={{ fontSize: 12.5, color: h.vmotion ? 'success.main' : 'warning.main' }}>{h.vmotion ? L.on : L.off}</TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
            {chosen && !chosen.vmotion && <Alert severity='warning' sx={{ fontSize: 12, mt: 1 }}>{L.vmotionOff}</Alert>}
            {host && (
              dsList.length ? (
                <TextField select size='small' fullWidth label={L.datastore} value={ds} onChange={e => { setDs(e.target.value); setCheck(null) }} sx={{ mt: 2 }} inputProps={{ 'data-testid': 'hostmove-ds' }}>
                  {dsList.map(d => <MenuItem key={d.mor} value={d.mor} sx={{ fontSize: 13 }}>{d.name} ({d.type}) — {L.dsFree(fmtBytes(d.free), fmtBytes(d.capacity))}</MenuItem>)}
                </TextField>
              ) : <Alert severity='warning' sx={{ fontSize: 12, mt: 2 }}>{L.noDs}</Alert>
            )}
            {check && check.key === key && (
              <Box sx={{ mt: 2 }} data-testid='hostmove-check'>
                <Alert severity={check.ok ? 'success' : 'error'} sx={{ fontSize: 12 }}>
                  {check.ok ? L.passed : L.failed}
                  {check.errors.map(e => <div key={e}>• {e}</div>)}
                </Alert>
                {check.warnings.length > 0 && <Alert severity='warning' sx={{ fontSize: 12, mt: 1 }}>{L.warnings}{check.warnings.map(w => <div key={w}>• {w}</div>)}</Alert>}
              </Box>
            )}
            {check && check.key !== key && <Typography sx={{ fontSize: 12, color: 'text.secondary', mt: 1 }}>{L.needCheck}</Typography>}
            {error && <Alert severity='error' sx={{ mt: 1.5, fontSize: 12 }}>{error}</Alert>}
          </>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={!!busy}>{L.cancel}</Button>
        <Button variant='outlined' onClick={runCheck} disabled={!!busy || !host || !ds || !!opts?.running} data-testid='hostmove-check-btn'>
          {busy === 'check' ? <><CircularProgress size={14} sx={{ mr: 1 }} />{L.checking}</> : L.check}
        </Button>
        <Button variant='contained' onClick={runMove} disabled={!!busy || !passed || !!opts?.running} data-testid='hostmove-move-btn'>
          {busy === 'move' ? <CircularProgress size={16} color='inherit' /> : L.move}
        </Button>
      </DialogActions>
    </Dialog>
  )
}
