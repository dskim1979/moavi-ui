'use client'

// MOAVI 컨테이너(LXC) 다른 클러스터로 옮기기: 막는 항목을 먼저 보여 주고, 저장소·네트워크마다 대상을 고름
//  여는 곳: 마이그레이션 창 > 다른 클러스터 탭 (컨테이너일 때)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/move/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useEffect, useState } from 'react'

import { useLocale } from 'next-intl'
import {
  Alert, Box, Button, Checkbox, Dialog, DialogActions, DialogContent, FormControlLabel, LinearProgress, MenuItem, Stack, TextField, Typography,
} from '@mui/material'

import AppDialogTitle from '@/components/ui/AppDialogTitle'
import { useTaskTracker } from '@/hooks/useTaskTracker'
import type { MoveBlocker } from '@/lib/moavi/containerMove'
import { openTaskViewer } from '@/lib/tasks/taskViewer'
import { formatBytes } from '@/utils/format'

const T = {
  ko: {
    intro: '컨테이너는 끈 상태로 복사해 다른 클러스터로 옮길 수 있습니다.', open: '컨테이너 옮기기', title: '컨테이너를 다른 클러스터로 옮기기',
    cluster: '대상 클러스터', node: '대상 서버', offline: '꺼짐', vmid: '대상에서 쓸 번호', storage: (s: string) => `저장소 ${s} →`, bridge: (s: string) => `네트워크 ${s} →`, free: '남음',
    stop: '이 컨테이너는 켜져 있습니다. 시작하면 먼저 끄고, 복사가 모두 끝난 뒤 대상에서 켭니다. 그동안 서비스가 멈춥니다.',
    agree: '복사하는 동안 서비스가 멈추는 것을 확인했습니다', remove: '성공하면 원본 컨테이너 삭제',
    kept: '원본은 꺼진 채로 남습니다. 두 곳에서 함께 켜면 IP와 MAC 주소가 겹칩니다.', removed: '복사가 성공하면 Proxmox가 원본과 그 디스크를 지웁니다. 되돌릴 수 없습니다.',
    limit: '전송 속도 제한 (MiB/s, 비우면 제한 없음)', start: '옮기기 시작', cancel: '닫기', none: '옮길 수 있는 다른 클러스터가 없습니다.', first: '먼저 정리할 것',
    noStorage: '이 서버에는 컨테이너 디스크를 둘 저장소가 없습니다.', task: '컨테이너 옮기기',
    block: {
      locked: '다른 작업이 컨테이너를 쓰고 있습니다', hostBound: '서버의 폴더나 장치를 직접 쓰는 항목은 옮길 수 없습니다', ha: 'HA 관리에서 빼야 합니다', replication: '복제 작업을 지워야 합니다',
      snapshots: '스냅샷을 지워야 합니다', vdc: '고객 vDC 안의 컨테이너는 옮길 수 없습니다',
    },
    err: {
      vmidUsed: (n: string) => `대상 클러스터에서 이미 ${n}번을 쓰고 있습니다. 다른 번호를 넣어 주세요.`,
      owner: () => '두 클러스터를 모두 가진 관리자나 테넌트만 컨테이너를 옮길 수 있습니다.',
      mapping: () => '저장소와 네트워크마다 대상을 모두 골라 주세요.',
      sameCluster: () => '대상은 다른 클러스터여야 합니다.',
      blocked: () => '아직 옮길 수 없습니다. 먼저 정리할 것을 확인해 주세요.',
    } as Record<string, (n: string) => string>,
  },
  en: {
    intro: 'A container can be moved to another cluster by copying it while it is stopped.', open: 'Move container', title: 'Move container to another cluster',
    cluster: 'Target cluster', node: 'Target node', offline: 'offline', vmid: 'Number on the target', storage: (s: string) => `Storage ${s} →`, bridge: (s: string) => `Network ${s} →`, free: 'free',
    stop: 'This container is running. It is stopped first and started on the target once everything is copied. The service is down until then.',
    agree: 'I understand the service is down during the copy', remove: 'Delete the source container on success',
    kept: 'The source stays, stopped. Starting both gives duplicate IP and MAC addresses.', removed: 'Proxmox deletes the source and its disks once the copy succeeds. This cannot be undone.',
    limit: 'Transfer limit (MiB/s, empty for none)', start: 'Start move', cancel: 'Close', none: 'No other cluster to move to.', first: 'Clear these first',
    noStorage: 'This node has no storage for container disks.', task: 'Move container',
    block: {
      locked: 'Another task holds the container', hostBound: 'Entries that use a folder or device of the server cannot be moved', ha: 'Remove it from HA', replication: 'Remove its replication jobs',
      snapshots: 'Delete its snapshots', vdc: 'A container of a customer vDC cannot be moved',
    },
    err: {
      vmidUsed: (n: string) => `Number ${n} is already used on the target cluster. Enter another number.`,
      owner: () => 'Only the provider or the tenant that owns both clusters can move a container.',
      mapping: () => 'Choose a target for every storage and network.',
      sameCluster: () => 'The target must be another cluster.',
      blocked: () => 'The container cannot be moved yet. Check the items to clear first.',
    } as Record<string, (n: string) => string>,
  },
}

interface View {
  source: { name: string; running: boolean; storages: string[]; bridges: string[] }
  blockers: MoveBlocker[]
  target?: { nodes: { node: string; online: boolean }[]; storages: { storage: string; type: string; avail: number }[]; bridges: string[]; vmid: number }
}
interface Props { connId: string; node: string; vmid: string }

async function readJson(url: string, init?: RequestInit) {
  const res = await fetch(url, init)
  const json = await res.json().catch(() => null)
  if (!res.ok) throw Object.assign(new Error(json?.error || `HTTP ${res.status}`), { code: json?.code, vmid: json?.vmid })

  return json?.data
}

/** 알려진 서버 코드는 이 화면의 말로, 모르는 것은 서버 문구 그대로 */
function explain(L: (typeof T)['ko'], e: unknown) {
  const err = e as Error & { code?: string; vmid?: number }
  const known = err.code ? L.err[err.code] : undefined

  return known ? known(String(err.vmid ?? '')) : err.message
}

/** 같은 이름이 있으면 그것을, 하나뿐이면 그 하나를 미리 고름 */
function prefill(sources: string[], targets: string[], current: Record<string, string>) {
  return Object.fromEntries(sources.map(s => {
    if (targets.includes(current[s])) return [s, current[s]]
    if (targets.includes(s)) return [s, s]

    return [s, targets.length === 1 ? targets[0] : '']
  }))
}

function MoveDialog({ connId, node, vmid, onClose, onStarted }: Props & { onClose: () => void; onStarted: () => void }) {
  const L = T[useLocale() === 'en' ? 'en' : 'ko']
  const { trackTask } = useTaskTracker()
  const [clusters, setClusters] = useState<{ id: string; name: string }[] | null>(null)
  const [cluster, setCluster] = useState('')
  const [targetNode, setTargetNode] = useState('')
  const [view, setView] = useState<View | null>(null)
  const [storageMap, setStorageMap] = useState<Record<string, string>>({})
  const [bridgeMap, setBridgeMap] = useState<Record<string, string>>({})
  const [targetVmid, setTargetVmid] = useState('')
  const [limit, setLimit] = useState('')
  const [deleteSource, setDeleteSource] = useState(false)
  const [agreed, setAgreed] = useState(false)
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    readJson('/api/v1/connections?type=pve')
      .then(rows => setClusters((rows || []).filter((c: any) => c.id !== connId && c.type === 'pve').map((c: any) => ({ id: c.id, name: c.name || c.id }))))
      .catch(e => { setClusters([]); setError((e as Error).message) })
  }, [connId])

  useEffect(() => {
    const ctl = new AbortController()
    const qs = new URLSearchParams({ connectionId: connId, node, vmid })
    if (cluster) qs.set('targetConnectionId', cluster)
    if (cluster && targetNode) qs.set('targetNode', targetNode)
    setLoading(true)
    setError('')
    readJson(`/api/v1/moavi/container-move?${qs}`, { signal: ctl.signal })
      .then((v: View) => {
        setView(v)
        if (!v.target) return
        setStorageMap(m => prefill(v.source.storages, v.target!.storages.map(s => s.storage), m))
        setBridgeMap(m => prefill(v.source.bridges, v.target!.bridges, m))
        setTargetVmid(x => x || String(v.target!.vmid))
      })
      .catch(e => { if (!ctl.signal.aborted) setError(explain(L, e)) })
      .finally(() => { if (!ctl.signal.aborted) setLoading(false) })

    return () => ctl.abort()
  }, [connId, node, vmid, cluster, targetNode, L])

  const start = async () => {
    setBusy(true)
    setError('')
    try {
      const mib = Number(limit)
      const { upid } = await readJson('/api/v1/moavi/container-move', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          connectionId: connId, node, vmid: Number(vmid), targetConnectionId: cluster, targetNode, targetVmid: Number(targetVmid), storageMap, bridgeMap, deleteSource,
          ...(mib > 0 ? { bwlimitKib: Math.round(mib * 1024) } : {}),
        }),
      })
      const description = `${L.task} ${vmid}`
      trackTask({ upid, connId, node, description, timeoutMs: 12 * 3600_000 })
      openTaskViewer({ upid, connectionId: connId, description })
      onStarted()
    } catch (e) {
      setError(explain(L, e))
      setBusy(false)
    }
  }

  const source = view?.source
  const target = targetNode ? view?.target : undefined
  const blocked = !!view?.blockers.length
  const mapped = !!source && source.storages.every(s => storageMap[s]) && source.bridges.every(b => bridgeMap[b])
  const ready = !!target && mapped && !blocked && Number(targetVmid) >= 100 && (!source?.running || agreed)

  return (
    <Dialog open onClose={busy ? undefined : onClose} maxWidth='sm' fullWidth>
      <AppDialogTitle onClose={busy ? undefined : onClose} icon={<i className='ri-share-forward-box-line' />}>{L.title} — {vmid}{source ? ` · ${source.name}` : ''}</AppDialogTitle>
      <DialogContent>
        <Box sx={{ height: 4, mb: 1 }}>{(loading || busy || !clusters) && <LinearProgress />}</Box>
        <Stack spacing={2}>
          {error && <Alert severity='error'>{error}</Alert>}
          {blocked && (
            <Alert severity='warning'>
              <Typography variant='body2' sx={{ fontWeight: 600 }}>{L.first}</Typography>
              {view!.blockers.map(b => <Typography key={b.code} variant='body2'>· {L.block[b.code]}{'detail' in b ? `: ${b.detail}` : ''}</Typography>)}
            </Alert>
          )}
          {clusters?.length === 0 && !error && <Alert severity='info'>{L.none}</Alert>}
          <TextField select size='small' label={L.cluster} value={cluster} disabled={busy || blocked} onChange={e => { setCluster(e.target.value); setTargetNode(''); setTargetVmid('') }}>
            {(clusters ?? []).map(c => <MenuItem key={c.id} value={c.id}>{c.name}</MenuItem>)}
          </TextField>
          {view?.target && cluster && (
            <TextField select size='small' label={L.node} value={targetNode} disabled={busy} onChange={e => setTargetNode(e.target.value)}>
              {view.target.nodes.map(n => <MenuItem key={n.node} value={n.node} disabled={!n.online}>{n.node}{n.online ? '' : ` (${L.offline})`}</MenuItem>)}
            </TextField>
          )}
          {source && target && (
            <>
              {target.storages.length === 0 && !loading && <Alert severity='error'>{L.noStorage}</Alert>}
              {source.storages.map(s => (
                <TextField key={s} select size='small' label={L.storage(s)} value={storageMap[s] || ''} disabled={busy} onChange={e => setStorageMap(m => ({ ...m, [s]: e.target.value }))}>
                  {target.storages.map(x => <MenuItem key={x.storage} value={x.storage}>{x.storage} · {x.type} · {formatBytes(x.avail)} {L.free}</MenuItem>)}
                </TextField>
              ))}
              {source.bridges.map(b => (
                <TextField key={b} select size='small' label={L.bridge(b)} value={bridgeMap[b] || ''} disabled={busy} onChange={e => setBridgeMap(m => ({ ...m, [b]: e.target.value }))}>
                  {target.bridges.map(x => <MenuItem key={x} value={x}>{x}</MenuItem>)}
                </TextField>
              ))}
              <Box sx={{ display: 'flex', gap: 2 }}>
                <TextField size='small' fullWidth type='number' label={L.vmid} value={targetVmid} disabled={busy} onChange={e => setTargetVmid(e.target.value)} />
                <TextField size='small' fullWidth type='number' label={L.limit} value={limit} disabled={busy} onChange={e => setLimit(e.target.value)} />
              </Box>
              <div>
                <FormControlLabel control={<Checkbox size='small' checked={deleteSource} disabled={busy} onChange={e => setDeleteSource(e.target.checked)} />} label={L.remove} />
                <Typography variant='caption' component='p' color={deleteSource ? 'error' : 'text.secondary'}>{deleteSource ? L.removed : L.kept}</Typography>
              </div>
              {source.running && (
                <Alert severity='warning'>
                  {L.stop}
                  <FormControlLabel control={<Checkbox size='small' checked={agreed} disabled={busy} onChange={e => setAgreed(e.target.checked)} />} label={L.agree} />
                </Alert>
              )}
            </>
          )}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>{L.cancel}</Button>
        <Button variant='contained' onClick={start} disabled={!ready || loading || busy}>{L.start}</Button>
      </DialogActions>
    </Dialog>
  )
}

/** 마이그레이션 창의 '다른 클러스터' 탭에 놓는 안내 + 버튼 */
export default function MoaviContainerMove({ connId, node, vmid, onStarted }: Props & { onStarted?: () => void }) {
  const L = T[useLocale() === 'en' ? 'en' : 'ko']
  const [open, setOpen] = useState(false)

  return (
    <>
      <Alert severity='info' action={<Button size='small' variant='contained' onClick={() => setOpen(true)} sx={{ whiteSpace: 'nowrap' }}>{L.open}</Button>}>{L.intro}</Alert>
      {open && <MoveDialog connId={connId} node={node} vmid={vmid} onClose={() => setOpen(false)} onStarted={() => { setOpen(false); onStarted?.() }} />}
    </>
  )
}
