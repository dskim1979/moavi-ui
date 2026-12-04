'use client'

// MOAVI Proxmox 로 복제 — VMware VM 은 그대로 운영하고 Proxmox 에 꺼진 예비본을 주기적으로 맞춰 둠
//  ReplicaDialog: 대상 클러스터·노드·스토리지(블록)·브리지·예약(매일 02:00 등, 백업처럼) → POST /api/v1/migrations { migrationType: warm, cutoverMode: manual, replica: true }
//  ReplicaPanel: VM 화면의 'Proxmox 복제' 탭 — 상태 · 지금 복제 · 주기 · 장애 시 켜기 · 이관으로 전환 · 끝내기
//  엔진은 웜 이관 그대로 (lib/migration/warm/replica.ts) — 전환 없이 차이만, 재시작돼도 이어서
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/vmware/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useEffect, useMemo, useState } from 'react'

import useSWR from 'swr'
import {
  Alert, Box, Button, Card, Checkbox, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, LinearProgress,
  MenuItem, TextField, Typography,
} from '@mui/material'

import { useRBAC } from '@/contexts/RBACContext'
import { useToast } from '@/contexts/ToastContext'

import { DEFAULT_REPLICA_SCHEDULE, describeReplicaSchedule, type ReplicaSchedule } from '@/lib/migration/warm/replica-schedule'

import { useKo } from './MoaviVmwareParts'
import { fmtBytes } from './vmwareModel'

export const REPLICA_GREEN = '#0F6E56'
const EVERY_HOURS = [1, 2, 3, 4, 6, 8, 12, 24]
const browserTz = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Seoul' } catch { return 'Asia/Seoul' } }
const BLOCK_TYPES = new Set(['lvm', 'lvmthin', 'zfspool', 'rbd', 'iscsidirect', 'zfs'])

export type Replica = {
  id: string; status: string; currentStep: string | null; error: string | null; progress: number | null
  targetConnectionId: string; targetNode: string; targetStorage: string; targetVmid: number | null; syncIntervalSec: number | null
  startedAt: string; completedAt: string | null; firstCopyAt: string | null; lastSyncAt: string | null; lastSyncBytes: number | null; passes: number
  lastError: string | null; lastErrorAt: string | null; hasCopy: boolean; diskBytes: number; failover: { at: string; networkDown: boolean } | null
  running: boolean; retryScheduled: boolean; schedule: ReplicaSchedule | null; nextRunAt: string | null; startAt?: string | null
}

const TXT = {
  ko: {
    title: 'Proxmox 로 복제', intro: '원본 VM 은 끄지 않습니다. 첫 복제는 전체, 그다음부터는 바뀐 부분만 복사합니다. Proxmox 쪽 VM 은 꺼진 채 대기합니다.',
    cluster: '대상 클러스터', node: '대상 노드', storage: '대상 스토리지 (블록)', bridge: '네트워크 브리지', interval: '복제 예약', kinds: { daily: '매일', weekly: '매주', every: '몇 시간마다' } as Record<string, string>, at: '시각', addTime: '시각 추가', hoursEvery: (h: number) => `${h}시간마다`, days: ['일', '월', '화', '수', '목', '금', '토'], tzNote: (tz: string) => `시간대 ${tz}`, firstNow: '첫 복제 뒤로는 예약대로 바뀐 부분만 복사합니다.', firstRun: '첫 복제', firstRunNow: '지금 바로 시작', firstRunSchedule: '첫 예약 시각에 시작', waiting: (t: string) => `첫 복제 대기 — ${t} 에 시작`, scheduleTitle: '복제 예약 바꾸기', save: '저장', convert: '장애 시 켤 때 게스트 변환 (VirtIO 드라이버)',
    every: (s: number) => (s < 3600 ? `${s / 60}분마다` : s === 86400 ? '하루에 한 번' : `${s / 3600}시간마다`), free: (s: string) => `남은 ${s}`,
    cancel: '취소', start: '복제 시작', nodeChecking: '대상 노드 점검 중…', nodeReady: '대상 노드 준비됨', nodeNotReady: '대상 노드에 복제 도구가 없습니다', autoPrep: '복제를 시작하면 없는 도구를 자동으로 설치하고 이어서 진행합니다 (몇 분 더 걸림). 미리 설치하려면 아래 버튼.', prepare: '이 노드 준비', preparing: '설치 중… (몇 분 걸릴 수 있음)', prepareHint: 'nbdkit VDDK 플러그인과 OpenVDDK 를 이 Proxmox 노드에 설치합니다 (인터넷·Debian contrib 필요).', osOld: '이 노드는 Proxmox VE 9(Debian 13) 미만이라 자동 준비가 안 됩니다 — 노드를 업그레이드하거나 다른 노드를 고르세요.',
    needs: '원본 디스크의 변경 추적(CBT)을 씁니다 — VMware 는 ESXi·vCenter 6.5 이상·첫 복제 때 스냅샷 없음, XCP-ng 는 풀 마스터(XAPI) 연결과 NBD 사용 설정이 필요합니다.', noBlock: '이 노드에 블록 스토리지(LVM·ZFS·Ceph)가 없습니다',
    none: '아직 Proxmox 복제본이 없습니다', noneHint: '복제를 시작하면 원본을 그대로 둔 채 Proxmox 에 예비본을 만들어 둡니다.',
    st: { waiting: '첫 복제 대기', first: '첫 복제 중', protect: '보호 중', retry: '다시 시도 대기', failing: '장애 시 켜는 중', failedOver: 'Proxmox 에서 실행 중 (장애 전환)', migrated: '이관 완료', cutover: '이관 전환 중', failed: '실패', cancelled: '끝냄' } as Record<string, string>,
    last: '마지막 복제', next: '다음 복제', copied: '마지막 복사량', target: 'Proxmox VM', ago: (s: string) => `${s} 전`, after: (s: string) => `${s} 뒤`, soon: '곧',
    syncNow: '지금 복제', changeInterval: '예약 바꾸기', failover: '장애 시 Proxmox 에서 켜기', cutoverBtn: '이관으로 전환', end: '복제 끝내기', newReplica: '새로 복제',
    failoverTitle: '장애 시 Proxmox 에서 켜기', failoverText: (t: string) => `원본 하이퍼바이저에는 손대지 않고, 마지막 복제본(${t})으로 Proxmox VM 을 켭니다. 그 뒤의 변경은 들어 있지 않습니다.`,
    networkDown: '네트워크 연결을 끊은 채로 켜기 (원본 VM 이 아직 살아 있으면 같은 IP 가 둘이 됩니다)', cutoverTitle: '이관으로 전환', cutoverText: '원본 VM 을 끄고, 마지막 차이까지 복사한 뒤 Proxmox 에서 켭니다. 복제가 이관으로 끝납니다.',
    endTitle: '복제 끝내기', endText: '주기 복제를 멈춥니다.', removeTarget: 'Proxmox 쪽 예비본(VM·디스크)도 지우기', run: '실행', done: '요청했습니다',
    err: '마지막 오류', firstCopyAt: '첫 복제', disk: '디스크', schedule: '예약',
  },
  en: {
    title: 'Replicate to Proxmox', intro: 'The source VM keeps running. The first sync copies everything, later ones only what changed. The Proxmox VM stays powered off.',
    cluster: 'Target cluster', node: 'Target node', storage: 'Target storage (block)', bridge: 'Network bridge', interval: 'Schedule', kinds: { daily: 'Daily', weekly: 'Weekly', every: 'Every few hours' } as Record<string, string>, at: 'Time', addTime: 'Add time', hoursEvery: (h: number) => `every ${h} h`, days: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], tzNote: (tz: string) => `time zone ${tz}`, firstNow: 'After the first copy, only changes are copied on schedule.', firstRun: 'First copy', firstRunNow: 'Start now', firstRunSchedule: 'At the first scheduled time', waiting: (t: string) => `Waiting — first copy at ${t}`, scheduleTitle: 'Change the schedule', save: 'Save', convert: 'Convert the guest on failover (VirtIO drivers)',
    every: (s: number) => (s < 3600 ? `${s / 60} min` : s === 86400 ? 'once a day' : `${s / 3600} h`), free: (s: string) => `${s} free`,
    cancel: 'Cancel', start: 'Start replica', nodeChecking: 'Checking the target node…', nodeReady: 'Target node ready', nodeNotReady: 'The target node lacks the replica tools', autoPrep: 'Starting the replica installs the missing tools first and goes on (a few more minutes). To install them now, use the button below.', prepare: 'Prepare this node', preparing: 'Installing… (can take a few minutes)', prepareHint: 'Installs the nbdkit VDDK plugin and OpenVDDK on this Proxmox node (needs internet and Debian contrib).', osOld: 'This node runs Proxmox VE below 9 (Debian 13), automatic preparation is not possible — upgrade it or pick another node.',
    needs: 'Uses changed block tracking on the source disks — VMware needs ESXi/vCenter 6.5+ and no snapshot for the first copy, XCP-ng needs a pool master (XAPI) connection with NBD enabled.', noBlock: 'No block storage (LVM, ZFS, Ceph) on this node',
    none: 'No Proxmox replica yet', noneHint: 'A replica keeps a standby copy on Proxmox while the source keeps running.',
    st: { waiting: 'Waiting for first copy', first: 'First copy', protect: 'Protected', retry: 'Waiting to retry', failing: 'Failing over', failedOver: 'Running on Proxmox (failed over)', migrated: 'Migrated', cutover: 'Cutting over', failed: 'Failed', cancelled: 'Ended' } as Record<string, string>,
    last: 'Last sync', next: 'Next sync', copied: 'Last copied', target: 'Proxmox VM', ago: (s: string) => `${s} ago`, after: (s: string) => `in ${s}`, soon: 'soon',
    syncNow: 'Sync now', changeInterval: 'Change schedule', failover: 'Fail over to Proxmox', cutoverBtn: 'Turn into migration', end: 'End replica', newReplica: 'New replica',
    failoverTitle: 'Fail over to Proxmox', failoverText: (t: string) => `Starts the Proxmox VM from the last replica (${t}) without touching the source hypervisor. Later changes are not in it.`,
    networkDown: 'Start with network links down (two VMs with the same IP if the source VM is still up)', cutoverTitle: 'Turn into migration', cutoverText: 'Powers the source VM off, copies the last changes and starts it on Proxmox. The replica ends as a migration.',
    endTitle: 'End replica', endText: 'Stops the periodic sync.', removeTarget: 'Also remove the copy on Proxmox (VM and disks)', run: 'Run', done: 'Requested',
    err: 'Last error', firstCopyAt: 'First copy', disk: 'Disks', schedule: 'Schedule',
  },
}
const useL = () => TXT[useKo() ? 'ko' : 'en']

const fetchJson = async (url: string) => {
  const r = await fetch(url)
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(j?.error || String(r.status))
  return j
}

function span(ms: number, ko: boolean) {
  const m = Math.max(0, Math.round(ms / 60000))
  if (m < 60) return ko ? `${m}분` : `${m} min`
  const h = Math.floor(m / 60)
  if (h < 48) return ko ? `${h}시간 ${m % 60}분` : `${h} h ${m % 60} min`
  return ko ? `${Math.floor(h / 24)}일` : `${Math.floor(h / 24)} d`
}

/** 상태 → 이름 · 색 */
export function replicaPhase(r: Replica): { key: string; color: string } {
  if (r.status === 'completed') return { key: r.currentStep === 'failover' ? 'failedOver' : 'migrated', color: r.currentStep === 'failover' ? '#A32D2D' : '#1668E3' }
  if (r.status === 'failed') return { key: 'failed', color: '#E24B4A' }
  if (r.status === 'cancelled') return { key: 'cancelled', color: '#888' }
  if (r.currentStep === 'failover' || (r.currentStep === 'guest_conversion' && r.failover)) return { key: 'failing', color: '#A32D2D' }
  if (r.status === 'cutover' || r.status === 'verify') return { key: r.failover ? 'failing' : 'cutover', color: '#1668E3' }
  if (!r.hasCopy && r.currentStep === 'replica_waiting') return { key: 'waiting', color: '#888' }
  if (!r.hasCopy) return { key: 'first', color: '#1668E3' }
  if (r.currentStep === 'replica_retry' || r.lastError) return { key: 'retry', color: '#EF9F27' }
  return { key: 'protect', color: REPLICA_GREEN }
}

/** 복제 예약 고르기 — 매일(시각 여러 개) · 매주(요일·시각) · 몇 시간마다 */
export function SchedulePicker({ value, onChange }: { value: ReplicaSchedule; onChange: (s: ReplicaSchedule) => void }) {
  const L = useL()
  const tz = value.kind === 'every' ? browserTz() : value.tz
  const [newTime, setNewTime] = useState('14:00')
  const kind = value.kind
  return (
    <Box data-testid='rep-schedule' sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
      <Box sx={{ display: 'flex', gap: 0.75, flexWrap: 'wrap' }}>
        {(['daily', 'weekly', 'every'] as const).map(k => (
          <Button key={k} size='small' variant={kind === k ? 'contained' : 'outlined'} onClick={() => onChange(k === 'daily' ? { kind: 'daily', times: ['02:00'], tz } : k === 'weekly' ? { kind: 'weekly', days: [6], time: '02:00', tz } : { kind: 'every', hours: 4 })}
            sx={{ textTransform: 'none', fontSize: 12, ...(kind === k && { bgcolor: REPLICA_GREEN, '&:hover': { bgcolor: '#085041' } }) }} data-testid={`rep-kind-${k}`}>{L.kinds[k]}</Button>
        ))}
      </Box>
      {value.kind === 'daily' && (
        <Box sx={{ display: 'flex', gap: 0.75, flexWrap: 'wrap', alignItems: 'center' }}>
          {value.times.map(t => (
            <Box key={t} sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5, px: 1, py: 0.25, borderRadius: 3, bgcolor: '#E1F5EE', color: '#085041', fontSize: 12, fontWeight: 600 }}>
              {t}
              {value.times.length > 1 && <Box component='span' role='button' aria-label='remove' onClick={() => onChange({ ...value, times: value.times.filter(x => x !== t) })} sx={{ cursor: 'pointer', opacity: 0.7 }}>×</Box>}
            </Box>
          ))}
          <TextField size='small' type='time' value={newTime} onChange={e => setNewTime(e.target.value)} sx={{ width: 120 }} inputProps={{ 'data-testid': 'rep-time' }} />
          <Button size='small' onClick={() => newTime && onChange({ ...value, times: [...new Set([...value.times, newTime])].sort() })} sx={{ textTransform: 'none', fontSize: 12 }}>{L.addTime}</Button>
        </Box>
      )}
      {value.kind === 'weekly' && (
        <Box sx={{ display: 'flex', gap: 0.5, flexWrap: 'wrap', alignItems: 'center' }}>
          {L.days.map((d, i) => {
            const on = value.days.includes(i)
            return (
              <Button key={d} size='small' variant={on ? 'contained' : 'outlined'} onClick={() => { const days = on ? value.days.filter(x => x !== i) : [...value.days, i].sort(); if (days.length) onChange({ ...value, days }) }}
                sx={{ minWidth: 36, px: 0.5, fontSize: 12, ...(on && { bgcolor: REPLICA_GREEN, '&:hover': { bgcolor: '#085041' } }) }}>{d}</Button>
            )
          })}
          <TextField size='small' type='time' value={value.time} onChange={e => e.target.value && onChange({ ...value, time: e.target.value })} sx={{ width: 120, ml: 1 }} />
        </Box>
      )}
      {value.kind === 'every' && (
        <TextField select size='small' value={value.hours} onChange={e => onChange({ kind: 'every', hours: Number(e.target.value) })} sx={{ width: 160 }}>
          {EVERY_HOURS.map(h => <MenuItem key={h} value={h}>{L.hoursEvery(h)}</MenuItem>)}
        </TextField>
      )}
      <Typography sx={{ fontSize: 11, color: 'text.secondary' }}>{value.kind === 'every' ? '' : L.tzNote(tz)}</Typography>
    </Box>
  )
}

/** 복제 시작 창 */
export function ReplicaDialog({ open, onClose, connId, vm, onStarted }: { open: boolean; onClose: () => void; connId: string; vm: { mor: string; name: string }; onStarted?: () => void }) {
  const L = useL()
  const [cluster, setCluster] = useState('')
  const [node, setNode] = useState('')
  const [storage, setStorage] = useState('')
  const [bridge, setBridge] = useState('')
  const [schedule, setSchedule] = useState<ReplicaSchedule>(() => DEFAULT_REPLICA_SCHEDULE(browserTz()))
  const [convert, setConvert] = useState(true)
  const [firstRun, setFirstRun] = useState<'now' | 'schedule'>('now')
  const [prep, setPrep] = useState<{ busy: boolean; error?: string }>({ busy: false })
  // 대상 노드에 복제 도구가 있는지 (기존 이관과 같은 점검 — VMware 는 VDDK, XCP-ng 는 NBD)
  const checkKey = open && cluster && node ? ['rep-preflight', connId, vm.mor, cluster, node, storage] : null
  const check = useSWR<any>(checkKey, async () => {
    const r = await fetch('/api/v1/migrations/preflight', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'warm-check', sourceConnectionId: connId, sourceVmId: vm.mor, targetConnectionId: cluster, targetNode: node, ...(storage && { targetStorage: storage }) }) })
    const j = await r.json().catch(() => ({}))
    if (!r.ok) throw new Error(j?.error || String(r.status))
    return j
  }, { revalidateOnFocus: false })
  const nodeOk = check.data?.ok === true
  // 도구가 없어도 자동 설치가 되는 노드면 시작 가능 (엔진이 시작할 때 설치하고 이어서)
  const autoPrep = !!check.data && !nodeOk && !check.data.osUnsupported && !check.data.source?.blocked && (check.data.kind === 'nbd' || check.data.vddkSetupAvailable !== false)
  const canStart = (nodeOk && !check.data?.source?.blocked) || autoPrep
  const prepareNode = async () => {
    setPrep({ busy: true })
    try {
      const r = await fetch('/api/v1/migrations/warm-node-setup', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ targetConnectionId: cluster, targetNode: node }) })
      const j = await r.json().catch(() => ({}))
      if (!r.ok || !j.ok) { setPrep({ busy: false, error: j?.error || (j?.missing?.length ? j.missing.join(', ') : String(r.status)) }); return }
      setPrep({ busy: false })
      void check.mutate()
    } catch (e) {
      setPrep({ busy: false, error: e instanceof Error ? e.message : String(e) })
    }
  }
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const conns = useSWR<any>(open ? '/api/v1/connections?type=pve' : null, fetchJson)
  const nodes = useSWR<any>(open && cluster ? `/api/v1/connections/${encodeURIComponent(cluster)}/nodes` : null, fetchJson)
  const storages = useSWR<any>(open && cluster ? `/api/v1/connections/${encodeURIComponent(cluster)}/storage` : null, fetchJson)
  const nets = useSWR<any>(open && cluster && node ? `/api/v1/connections/${encodeURIComponent(cluster)}/network-choices?node=${encodeURIComponent(node)}` : null, fetchJson)
  const clusterList: any[] = (conns.data?.data ?? []).filter((c: any) => (c.type ?? 'pve') === 'pve')
  const nodeList: any[] = (nodes.data?.data ?? []).filter((n: any) => n.status !== 'offline')
  const storageList = useMemo(() => (storages.data?.data ?? []).filter((s: any) => BLOCK_TYPES.has(String(s.type)) && String(s.content ?? 'images').includes('images') && (!Array.isArray(s.nodes) || !node || s.nodes.includes(node))), [storages.data, node])
  const bridgeList: any[] = (nets.data?.data ?? []).filter((c: any) => c.kind === 'bridge' || c.kind === 'vnet' || c.kind === 'shared')

  useEffect(() => { if (open && !cluster && clusterList[0]) setCluster(clusterList[0].id) }, [open, clusterList, cluster])
  useEffect(() => { if (nodeList.length && !nodeList.some(n => (n.node ?? n.name) === node)) setNode(nodeList[0].node ?? nodeList[0].name) }, [nodeList, node])
  useEffect(() => { if (storageList.length && !storageList.some((s: any) => s.storage === storage)) setStorage(storageList[0].storage) }, [storageList, storage])
  useEffect(() => { if (bridgeList.length && !bridgeList.some(b => b.name === bridge)) setBridge(bridgeList.find(b => b.name === 'vmbr0')?.name ?? bridgeList[0].name) }, [bridgeList, bridge])

  const start = async () => {
    setBusy(true)
    setError(null)
    try {
      const r = await fetch('/api/v1/migrations', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sourceConnectionId: connId, sourceVmId: vm.mor, sourceVmName: vm.name, targetConnectionId: cluster, targetNode: node, targetStorage: storage, networkBridge: bridge,
          migrationType: 'warm', cutoverMode: 'manual', syncIntervalSec: 3600, replicaSchedule: schedule, replicaFirstRun: firstRun, replica: true, startAfterMigration: true, convertGuest: convert,
        }),
      })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) { setError(j?.error || String(r.status)); return }
      onStarted?.()
      onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  const sel = { size: 'small' as const, fullWidth: true, select: true }
  return (
    <Dialog open={open} onClose={() => !busy && onClose()} maxWidth='sm' fullWidth>
      <DialogTitle sx={{ fontSize: 16, display: 'flex', alignItems: 'center', gap: 1 }}><i className='ri-shield-check-line' style={{ color: REPLICA_GREEN }} />{L.title} — {vm.name}</DialogTitle>
      <DialogContent>
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, columnGap: 2, rowGap: 2.5, pt: 1.5 }}>
          <TextField {...sel} label={L.cluster} value={cluster} onChange={e => { setCluster(e.target.value); setNode(''); setStorage(''); setBridge('') }} inputProps={{ 'data-testid': 'rep-cluster' }}>
            {clusterList.map(c => <MenuItem key={c.id} value={c.id}>{c.name}</MenuItem>)}
          </TextField>
          <TextField {...sel} label={L.node} value={node} onChange={e => setNode(e.target.value)}>
            {nodeList.map(n => <MenuItem key={n.node ?? n.name} value={n.node ?? n.name}>{n.node ?? n.name}</MenuItem>)}
          </TextField>
          <TextField {...sel} label={L.storage} value={storage} onChange={e => setStorage(e.target.value)} helperText={storages.data && !storageList.length ? L.noBlock : ' '}>
            {storageList.map((s: any) => <MenuItem key={s.storage} value={s.storage}>{s.storage} · {s.type}{s.avail ? ` · ${L.free(fmtBytes(Number(s.avail)))}` : ''}</MenuItem>)}
          </TextField>
          <TextField {...sel} label={L.bridge} value={bridge} onChange={e => setBridge(e.target.value)} helperText=' '>
            {bridgeList.map(b => <MenuItem key={b.name} value={b.name}>{b.displayName || b.label || b.name}</MenuItem>)}
          </TextField>
        </Box>
        <Typography sx={{ fontSize: 12, fontWeight: 700, mt: 2.5, mb: 1 }}>{L.interval}</Typography>
        <SchedulePicker value={schedule} onChange={setSchedule} />
        <Typography sx={{ fontSize: 12, fontWeight: 700, mt: 2.5, mb: 1 }}>{L.firstRun}</Typography>
        <Box sx={{ display: 'flex', gap: 0.75, flexWrap: 'wrap' }}>
          {(['now', 'schedule'] as const).map(k => (
            <Button key={k} size='small' variant={firstRun === k ? 'contained' : 'outlined'} disabled={k === 'schedule' && schedule.kind === 'every'} onClick={() => setFirstRun(k)}
              sx={{ textTransform: 'none', fontSize: 12, ...(firstRun === k && { bgcolor: REPLICA_GREEN, '&:hover': { bgcolor: '#085041' } }) }} data-testid={`rep-first-${k}`}>{k === 'now' ? L.firstRunNow : L.firstRunSchedule}</Button>
          ))}
        </Box>
        <FormControlLabel sx={{ mt: 1.5 }} control={<Checkbox size='small' checked={convert} onChange={e => setConvert(e.target.checked)} />} label={<Typography sx={{ fontSize: 12 }}>{L.convert}</Typography>} />
        <Alert severity='success' icon={<i className='ri-shield-check-line' />} sx={{ mt: 2, fontSize: 12, bgcolor: '#E1F5EE', color: '#085041' }}>{L.intro} {L.firstNow}</Alert>
        <Box data-testid='rep-node-check' sx={{ mt: 2, p: 1.25, borderRadius: 1.5, border: 1, borderColor: nodeOk ? '#5DCAA5' : check.data || check.error ? '#EF9F27' : 'divider', bgcolor: nodeOk ? '#E1F5EE' : 'transparent' }}>
          {!check.data && !check.error && <Typography sx={{ fontSize: 12, color: 'text.secondary', display: 'flex', alignItems: 'center', gap: 1 }}><CircularProgress size={12} />{L.nodeChecking}</Typography>}
          {check.error && <Typography sx={{ fontSize: 12, color: 'error.main' }}>{String(check.error.message || check.error)}</Typography>}
          {nodeOk && <Typography sx={{ fontSize: 12, color: '#085041', fontWeight: 600 }}>✓ {L.nodeReady} ({node})</Typography>}
          {check.data && !nodeOk && (
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
              <Typography sx={{ fontSize: 12, fontWeight: 600, color: '#854F0B' }}>{L.nodeNotReady} ({node}){check.data.missing?.length ? ` — ${check.data.missing.join(', ')}` : ''}</Typography>
              {autoPrep && <Typography sx={{ fontSize: 12 }} data-testid='rep-autoprep'>{L.autoPrep}</Typography>}
              {check.data.osUnsupported ? <Typography sx={{ fontSize: 12 }}>{L.osOld}</Typography> : check.data.kind === 'vddk' && check.data.vddkSetupAvailable !== false ? (
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                  <Button size='small' variant='contained' disabled={prep.busy} onClick={prepareNode} sx={{ textTransform: 'none', bgcolor: REPLICA_GREEN, '&:hover': { bgcolor: '#085041' } }} data-testid='rep-prepare'>
                    {prep.busy ? <><CircularProgress size={12} color='inherit' sx={{ mr: 1 }} />{L.preparing}</> : L.prepare}
                  </Button>
                  <Typography sx={{ fontSize: 11, color: 'text.secondary' }}>{L.prepareHint}</Typography>
                </Box>
              ) : check.data.error ? <Typography sx={{ fontSize: 11, whiteSpace: 'pre-wrap', fontFamily: 'monospace' }}>{check.data.error}</Typography> : null}
              {prep.error && <Alert severity='error' sx={{ fontSize: 12 }}>{prep.error}</Alert>}
            </Box>
          )}
          {check.data?.source?.message && <Typography sx={{ fontSize: 11, mt: 0.75, color: check.data.source.blocked ? 'error.main' : '#854F0B' }}>{check.data.source.message}</Typography>}
        </Box>
        <Typography sx={{ fontSize: 11, color: 'text.secondary', mt: 1.5 }}>{L.needs}</Typography>
        {error && <Alert severity='error' sx={{ mt: 1.5, fontSize: 12 }}>{error}</Alert>}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>{L.cancel}</Button>
        <Button variant='contained' onClick={start} disabled={busy || !cluster || !node || !storage || !canStart} sx={{ bgcolor: REPLICA_GREEN, '&:hover': { bgcolor: '#085041' } }} data-testid='rep-start'>
          {busy ? <CircularProgress size={16} color='inherit' /> : L.start}
        </Button>
      </DialogActions>
    </Dialog>
  )
}

type Confirm = { kind: 'failover' | 'cutover' | 'end' } | null

/** VM 화면의 'Proxmox 복제' 탭 */
export function ReplicaPanel({ connId, vm }: { connId: string; vm: { mor: string; name: string } }) {
  const L = useL()
  const ko = useKo()
  const { hasPermission } = useRBAC()
  const { showToast } = useToast()
  const can = hasPermission('vm.migrate')
  const key = `/api/v1/moavi/replicas?connId=${encodeURIComponent(connId)}&vmId=${encodeURIComponent(vm.mor)}`
  const { data, mutate, isLoading } = useSWR<{ data: Replica | null }>(key, fetchJson, { refreshInterval: 10_000 })
  const [startOpen, setStartOpen] = useState(false)
  const [confirm, setConfirm] = useState<Confirm>(null)
  const [editSchedule, setEditSchedule] = useState<ReplicaSchedule | null>(null)
  const [networkDown, setNetworkDown] = useState(true)
  const [removeTarget, setRemoveTarget] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const r = data?.data ?? null

  const act = async (body: Record<string, unknown>) => {
    if (!r) return
    setBusy(true)
    setError(null)
    try {
      const res = await fetch(`/api/v1/moavi/replicas/${encodeURIComponent(r.id)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) { setError(j?.error || String(res.status)); return false }
      showToast(L.done, 'success')
      setConfirm(null)
      void mutate()
      return true
    } finally {
      setBusy(false)
    }
  }
  const saveSchedule = async () => {
    if (!editSchedule) return
    if (await act({ action: 'schedule', schedule: editSchedule })) setEditSchedule(null)
  }

  if (isLoading && !data) return <Box sx={{ p: 2 }}><CircularProgress size={16} /></Box>

  const ended = !r || ['completed', 'failed', 'cancelled'].includes(r.status)
  const ph = r ? replicaPhase(r) : null
  const lastAt = r?.lastSyncAt ? Date.parse(r.lastSyncAt) : null
  const nextIn = r?.nextRunAt ? Date.parse(r.nextRunAt) - Date.now() : null
  const stat = (label: string, value: string, color?: string) => (
    <Box sx={{ bgcolor: 'action.hover', borderRadius: 1.5, px: 1.5, py: 1 }}>
      <Typography sx={{ fontSize: 11, color: 'text.secondary' }}>{label}</Typography>
      <Typography sx={{ fontSize: 15, fontWeight: 700, color }}>{value}</Typography>
    </Box>
  )

  return (
    <Card variant='outlined' sx={{ borderRadius: 2, p: 1.75 }} data-testid='rep-panel'>
      {!r || (ended && r.status !== 'completed') ? (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, flexWrap: 'wrap' }}>
          <i className='ri-shield-check-line' style={{ fontSize: 28, color: REPLICA_GREEN }} />
          <Box sx={{ flex: 1, minWidth: 200 }}>
            <Typography sx={{ fontSize: 13, fontWeight: 700 }}>{r ? `${L.st[ph!.key]}${r.error ? ` — ${r.error}` : ''}` : L.none}</Typography>
            <Typography sx={{ fontSize: 12, color: 'text.secondary' }}>{L.noneHint}</Typography>
          </Box>
          {can && <Button variant='contained' onClick={() => setStartOpen(true)} sx={{ bgcolor: REPLICA_GREEN, '&:hover': { bgcolor: '#085041' }, textTransform: 'none' }} data-testid='rep-open'>{r ? L.newReplica : L.start}</Button>}
        </Box>
      ) : (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr 1fr', md: 'repeat(4, minmax(0,1fr))' }, gap: 1 }}>
            {stat(ko ? '상태' : 'State', L.st[ph!.key], ph!.color)}
            {stat(L.last, lastAt ? L.ago(span(Date.now() - lastAt, ko)) : '-')}
            {stat(L.next, ended ? '-' : nextIn === null ? '-' : nextIn <= 60_000 ? L.soon : L.after(span(nextIn, ko)))}
            {stat(L.copied, r.lastSyncBytes != null ? fmtBytes(r.lastSyncBytes) : '-')}
          </Box>
          {ph!.key === 'waiting' && r.startAt && <Alert severity='info' sx={{ fontSize: 12 }}>{L.waiting(new Date(r.startAt).toLocaleString(ko ? 'ko-KR' : 'en-US'))}</Alert>}
          {ph!.key === 'first' && <Box><LinearProgress variant='determinate' value={Math.min(100, Math.max(0, ((r.progress ?? 0) - 10) / 0.7))} sx={{ height: 6, borderRadius: 3 }} /><Typography sx={{ fontSize: 11, color: 'text.secondary', mt: 0.5 }}>{r.currentStep}</Typography></Box>}
          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' }, gap: 0.5, fontSize: 12 }}>
            {[[L.schedule, r.schedule ? describeReplicaSchedule(r.schedule, ko) : '-'], [L.target, `${r.targetNode} · VM ${r.targetVmid ?? '-'}`], [ko ? '스토리지' : 'Storage', r.targetStorage], [L.disk, fmtBytes(r.diskBytes)], [L.firstCopyAt, r.firstCopyAt ? new Date(r.firstCopyAt).toLocaleString(ko ? 'ko-KR' : 'en-US') : '-']].map(([k, v]) => (
              <Box key={k} sx={{ display: 'flex', justifyContent: 'space-between', gap: 2 }}><Typography sx={{ fontSize: 12, color: 'text.secondary' }}>{k}</Typography><Typography sx={{ fontSize: 12 }}>{v}</Typography></Box>
            ))}
          </Box>
          {r.lastError && !ended && <Alert severity='warning' sx={{ fontSize: 12 }}>{L.err}: {r.lastError}</Alert>}
          {can && !ended && (
            <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', alignItems: 'center' }}>
              <Button size='small' variant='outlined' disabled={busy || (!r.hasCopy && ph!.key !== 'waiting')} onClick={() => act({ action: 'syncNow' })} startIcon={<i className='ri-refresh-line' />} sx={{ textTransform: 'none' }} data-testid='rep-sync'>{L.syncNow}</Button>
              <Button size='small' variant='outlined' disabled={busy} onClick={() => setEditSchedule(r.schedule ?? DEFAULT_REPLICA_SCHEDULE(browserTz()))} startIcon={<i className='ri-calendar-schedule-line' />} sx={{ textTransform: 'none' }} data-testid='rep-edit-schedule'>{L.changeInterval}</Button>
              <Box sx={{ flex: 1 }} />
              <Button size='small' variant='outlined' color='error' disabled={busy || !r.hasCopy} onClick={() => setConfirm({ kind: 'failover' })} startIcon={<i className='ri-play-line' />} sx={{ textTransform: 'none' }} data-testid='rep-failover'>{L.failover}</Button>
              <Button size='small' variant='outlined' disabled={busy || !r.hasCopy} onClick={() => setConfirm({ kind: 'cutover' })} startIcon={<i className='ri-swap-box-line' />} sx={{ textTransform: 'none' }}>{L.cutoverBtn}</Button>
              <Button size='small' color='inherit' disabled={busy} onClick={() => setConfirm({ kind: 'end' })} sx={{ textTransform: 'none' }}>{L.end}</Button>
            </Box>
          )}
          {ended && can && <Box><Button size='small' variant='outlined' onClick={() => setStartOpen(true)} sx={{ textTransform: 'none' }}>{L.newReplica}</Button></Box>}
        </Box>
      )}

      <Dialog open={!!editSchedule} onClose={() => !busy && setEditSchedule(null)} maxWidth='xs' fullWidth>
        <DialogTitle sx={{ fontSize: 16 }}>{L.scheduleTitle}</DialogTitle>
        <DialogContent>{editSchedule && <Box sx={{ mt: 0.5 }}><SchedulePicker value={editSchedule} onChange={setEditSchedule} /></Box>}{error && <Alert severity='error' sx={{ mt: 1.5, fontSize: 12 }}>{error}</Alert>}</DialogContent>
        <DialogActions>
          <Button onClick={() => setEditSchedule(null)} disabled={busy}>{L.cancel}</Button>
          <Button variant='contained' onClick={saveSchedule} disabled={busy} sx={{ bgcolor: REPLICA_GREEN, '&:hover': { bgcolor: '#085041' } }} data-testid='rep-save-schedule'>{L.save}</Button>
        </DialogActions>
      </Dialog>

      <ReplicaDialog open={startOpen} onClose={() => setStartOpen(false)} connId={connId} vm={vm} onStarted={() => { showToast(L.done, 'success'); void mutate() }} />

      <Dialog open={!!confirm} onClose={() => !busy && setConfirm(null)} maxWidth='xs' fullWidth>
        {confirm && r && (
          <>
            <DialogTitle sx={{ fontSize: 16 }}>{confirm.kind === 'failover' ? L.failoverTitle : confirm.kind === 'cutover' ? L.cutoverTitle : L.endTitle}</DialogTitle>
            <DialogContent>
              <Typography sx={{ fontSize: 13 }}>
                {confirm.kind === 'failover' ? L.failoverText(r.lastSyncAt ? new Date(r.lastSyncAt).toLocaleString(ko ? 'ko-KR' : 'en-US') : '-') : confirm.kind === 'cutover' ? L.cutoverText : L.endText}
              </Typography>
              {confirm.kind === 'failover' && <FormControlLabel sx={{ mt: 1 }} control={<Checkbox size='small' checked={networkDown} onChange={e => setNetworkDown(e.target.checked)} />} label={<Typography sx={{ fontSize: 12 }}>{L.networkDown}</Typography>} />}
              {confirm.kind === 'end' && <FormControlLabel sx={{ mt: 1 }} control={<Checkbox size='small' checked={removeTarget} onChange={e => setRemoveTarget(e.target.checked)} />} label={<Typography sx={{ fontSize: 12 }}>{L.removeTarget}</Typography>} />}
              {error && <Alert severity='error' sx={{ mt: 1.5, fontSize: 12 }}>{error}</Alert>}
            </DialogContent>
            <DialogActions>
              <Button onClick={() => setConfirm(null)} disabled={busy}>{L.cancel}</Button>
              <Button variant='contained' color={confirm.kind === 'end' ? 'inherit' : confirm.kind === 'failover' ? 'error' : 'primary'} disabled={busy} data-testid='rep-confirm'
                onClick={() => act(confirm.kind === 'failover' ? { action: 'failover', networkDown } : confirm.kind === 'cutover' ? { action: 'cutover' } : { action: 'end', removeTarget })}>
                {busy ? <CircularProgress size={16} color='inherit' /> : L.run}
              </Button>
            </DialogActions>
          </>
        )}
      </Dialog>
    </Card>
  )
}
