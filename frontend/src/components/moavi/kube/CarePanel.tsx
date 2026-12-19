'use client'

// MOAVI 쿠버네티스 — MOAVI 가 만든 클러스터의 관리: 버전 올리기, 노드 빼기, 자동 복구, etcd 백업과 되돌리기
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useState } from 'react'

import useSWR from 'swr'
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, FormControlLabel, MenuItem, Switch, TextField, Typography } from '@mui/material'

import AppDialogTitle from '@/components/ui/AppDialogTitle'
import { distOf } from '@/lib/moavi/kube/build/distro'
import { backupPlan, type BackupPlan, type PublicPlan, type Snapshot } from '@/lib/moavi/kube/build/care-plan'
import type { LiveNode } from '@/lib/moavi/kube/build/care'

import { useBuilds } from './BuildProgress'
import { buildText } from './buildText'
import { BUILDS } from './BuildWizard'
import Bundles from './Bundles'
import type { PanelProps } from './MoaviKube'
import { api, ApiError, Confirm, explain, Loading, Rows, Section, size, State, useAgo, useT } from './shared'

interface Care { nodes: LiveNode[]; version: string; versions: string[]; unread: boolean; offline: boolean; backup: PublicPlan | null }
interface Leaving { moves: number; blocked: { pod: string; why: string }[]; volumes: string[]; ready: boolean; lastWorker: boolean }

const once = { revalidateOnFocus: false, shouldRetryOnError: false }
/** 만들기 쪽 오류를 사람이 읽을 말로 */
const said = (e: unknown, t: ReturnType<typeof useT>) => {
  const x = e as ApiError
  if (!x.code?.startsWith('build.')) return explain(e, t)
  const code = x.code.slice(6)

  return `${x.body?.node ? `${x.body.node}: ` : ''}${buildText(code, t)}${x.body?.detail && x.body.detail !== code ? ` (${x.body.detail})` : ''}`
}
const Said = ({ error }: { error: unknown }) => { const t = useT(); return error ? <Alert severity='error' sx={{ my: 2 }}>{said(error, t)}</Alert> : null }
const HEAL_MINUTES = [5, 10, 15, 30, 60]

/** 자동 복구 켜기·끄기와 마지막으로 한 일 */
function Heal({ heal, can, onRun }: { heal?: { on: boolean; minutes: number; last?: { at: string; node: string; did: string; why?: string } }; can: boolean; onRun: (body: object) => Promise<unknown> }) {
  const t = useT()
  const ago = useAgo()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const on = !!heal?.on
  const minutes = heal?.minutes ?? 10
  const set = async (next: { on: boolean; minutes: number }) => { setBusy(true); setError(null); try { await onRun({ action: 'heal', ...next }) } catch (e) { setError(e) } finally { setBusy(false) } }
  const last = heal?.last

  return (
    <Section title={t('자동 복구', 'Auto repair')} note={t('작업 노드만', 'Workers only')}>
      <Typography variant='body2' color='text.secondary' sx={{ mb: 3, maxWidth: 860 }}>{t(`작업 노드가 ${minutes}분 넘게 응답하지 않으면 VM 을 다시 시작하고, 그 뒤 ${minutes}분이 더 지나도 그대로면 VM 을 지우고 같은 이름·주소로 새로 만듭니다. 작업 노드의 40% 넘게 한꺼번에 멈추면 서버나 네트워크 문제로 보고 기다립니다. 관리 노드는 손대지 않습니다.`, `When a worker does not answer for ${minutes} minutes its VM is restarted. If it still does not answer ${minutes} minutes later, the VM is deleted and made again with the same name and address. If more than 40% of the workers stop at once, MOAVI waits: that looks like a server or network problem. Management nodes are never touched.`)}</Typography>
      <Said error={error} />
      <Box sx={{ display: 'flex', gap: 4, alignItems: 'center', flexWrap: 'wrap' }}>
        <FormControlLabel control={<Switch checked={on} disabled={!can || busy} onChange={e => void set({ on: e.target.checked, minutes })} />} label={on ? t('켜짐', 'On') : t('꺼짐', 'Off')} />
        <TextField select size='small' sx={{ width: 200 }} disabled={!can || busy} label={t('기다리는 시간', 'Wait')} value={minutes} onChange={e => void set({ on, minutes: Number(e.target.value) })}>{HEAL_MINUTES.map(m => <MenuItem key={m} value={m}>{t(`${m}분`, `${m} minutes`)}</MenuItem>)}</TextField>
        {last && <State level={last.did === 'hold' ? 'warn' : 'ok'}>{last.did === 'restart' ? t(`${last.node} VM 을 다시 시작함`, `Restarted the VM of ${last.node}`) : last.did === 'replace' ? t(`${last.node} 를 새 VM 으로 바꿈`, `Replaced ${last.node} with a new VM`) : t(`여러 노드가 한꺼번에 멈춰 기다림 (${last.why})`, `Waiting: several nodes stopped at once (${last.why})`)} · {ago(last.at)}</State>}
      </Box>
    </Section>
  )
}

/** 서비스에 나눠 줄 외부 주소 (MetalLB) */
function Lb({ lb, offline, k3s, can, onRun }: { lb?: { from: string; to: string }; offline: boolean; k3s: boolean; can: boolean; onRun: (body: object) => Promise<unknown> }) {
  const t = useT()
  const [edit, setEdit] = useState(false)
  const [from, setFrom] = useState(lb?.from ?? '')
  const [to, setTo] = useState(lb?.to ?? '')

  return (
    <Section title={t('외부 주소 (로드밸런서)', 'External addresses (load balancer)')} action={can && <Button size='small' variant={lb ? 'text' : 'contained'} onClick={() => setEdit(true)}>{lb ? t('범위 바꾸기', 'Change the range') : t('정하기', 'Set up')}</Button>}>
      <Typography variant='body2' color='text.secondary' sx={{ mb: 3, maxWidth: 860 }}>{k3s ? t('LoadBalancer 서비스마다 이 범위에서 주소를 하나씩 줍니다. k3s 에 들어 있는 servicelb 는 노드 주소를 함께 써서 서비스마다 주소를 줄 수 없으므로, 처음 정할 때 끄고 MetalLB 로 바꿉니다 (관리 노드를 하나씩 다시 시작, 앱은 멈추지 않음).', 'Each LoadBalancer service gets its own address from this range. The servicelb of k3s shares the node addresses, so the first time it is turned off and MetalLB takes over (management nodes restart one at a time; apps keep running).') : t('LoadBalancer 서비스마다 이 범위에서 주소를 하나씩 줍니다 (MetalLB). RKE2 에는 따로 끌 기본 로드밸런서가 없어 노드를 다시 시작하지 않습니다.', 'Each LoadBalancer service gets its own address from this range (MetalLB). RKE2 has no built-in load balancer to turn off, so no node restarts.')}</Typography>
      {offline && !lb && <Alert severity='info' sx={{ mb: 3 }}>{t('인터넷 없이 설치한 클러스터: MOAVI 에 올린 설치 묶음의 MetalLB 를 노드마다 보내 설치합니다. MetalLB 가 든 묶음이 필요합니다 (설치 묶음 관리에서 확인).', 'Installed without internet: MetalLB is sent to each node from a bundle uploaded to MOAVI. A bundle that holds MetalLB is needed (see bundle management).')}</Alert>}
      <State level={lb ? 'ok' : 'idle'}>{lb ? `MetalLB · ${lb.from} – ${lb.to}` : t('정하지 않음 (노드 주소를 함께 씀)', 'Not set (services share the node addresses)')}</State>
      {edit && <Confirm title={t('외부 주소 범위', 'External address range')} button={t('적용', 'Apply')} onClose={() => setEdit(false)} onRun={() => onRun({ action: 'lb', from: from.trim(), to: to.trim() })}
        text={t(`노드와 같은 네트워크에서 다른 장비가 쓰지 않는 범위를 고르세요 (64개까지). 적용하기 전에 범위의 주소마다 ping 으로 비어 있는지 봅니다.${lb || !k3s ? '' : '\n처음이라 servicelb 를 끄고 관리 노드를 하나씩 다시 시작합니다. 이미 노드 주소로 받은 서비스는 이 범위의 주소로 바뀝니다.'}`, `Choose addresses in the network of the nodes that nothing else uses (up to 64). Each is pinged before it is used.${lb || !k3s ? '' : '\nThe first time servicelb is turned off and the management nodes restart one at a time. Services that had node addresses get addresses from this range.'}`)}>
        <Box sx={{ display: 'flex', gap: 3 }}><TextField size='small' label={t('시작 주소', 'First address')} placeholder='192.168.0.240' value={from} onChange={e => setFrom(e.target.value)} /><TextField size='small' label={t('끝 주소', 'Last address')} placeholder='192.168.0.249' value={to} onChange={e => setTo(e.target.value)} /></Box>
      </Confirm>}
    </Section>
  )
}

const EVERY: [BackupPlan['every'], string, string][] = [['6h', '6시간마다', 'Every 6 hours'], ['12h', '12시간마다', 'Every 12 hours'], ['24h', '하루 한 번 (새벽 3시)', 'Once a day (18:00 UTC)']]

function RemoveNode({ url, node, vm, onRun, onClose }: { url: string; node: string; vm: number; onRun: (body: object) => Promise<unknown>; onClose: () => void }) {
  const t = useT()
  const { data: d, error, isLoading } = useSWR<Leaving, ApiError>(`${url}?leaving=${encodeURIComponent(node)}`, (u: string) => api<Leaving>(u), once)
  const [force, setForce] = useState(false)
  const [deleteVm, setDeleteVm] = useState(true)

  return (
    <Confirm danger typed={node} title={t(`${node} 빼기`, `Remove ${node}`)} button={t('빼기', 'Remove')} onClose={onClose} onRun={() => onRun({ action: 'remove', node, force, deleteVm })}
      text={t('이 노드의 파드를 다른 노드로 옮긴 뒤 클러스터에서 뺍니다.', 'Its pods move to other nodes, then it leaves the cluster.')}>
      <Loading on={isLoading} />
      <Said error={error} />
      {d && <Typography variant='body2' sx={{ mb: 2 }}>{t(`옮길 파드 ${d.moves}개`, `${d.moves} pod(s) to move`)}</Typography>}
      {d?.lastWorker && <Alert severity='warning' sx={{ mb: 2 }}>{t('마지막 작업 노드입니다. 빼면 앱이 관리 노드에서 돕니다.', 'This is the last worker. Apps will run on the management nodes.')}</Alert>}
      {d && !d.ready && <Alert severity='warning' sx={{ mb: 2 }}>{t('지금 응답하지 않는 노드입니다. 이 노드에만 있던 자료는 옮기지 못합니다.', 'This node does not respond. Data that is only on it cannot be moved.')}</Alert>}
      {!!d?.volumes.length && <Alert severity='error' sx={{ mb: 2 }}>{t('이 노드의 디스크에만 있는 저장 공간입니다. 노드를 빼면 쓸 수 없고 앱이 다시 뜨지 못합니다', 'These volumes are only on the disk of this node. Without it their apps cannot start')}: {d.volumes.join(', ')}</Alert>}
      {!!d?.blocked.length && <Alert severity='warning' sx={{ mb: 2 }}>{t('옮기지 못하고 지워지거나 임시 자료를 잃는 파드', 'Pods that are lost, or lose temporary data')}: {d.blocked.map(b => b.pod).join(', ')}<FormControlLabel sx={{ display: 'flex', mt: 1 }} control={<Switch checked={force} onChange={e => setForce(e.target.checked)} />} label={t('지워질 파드가 있어도 빼기', 'Remove even if pods are lost')} /></Alert>}
      <FormControlLabel control={<Switch checked={deleteVm} onChange={e => setDeleteVm(e.target.checked)} />} label={t(`VM ${vm} 과 디스크도 지우기 (되돌릴 수 없음)`, `Also delete VM ${vm} and its disks (cannot be undone)`)} />
    </Confirm>
  )
}

function BackupDialog({ now, onRun, onClose }: { now: PublicPlan | null; onRun: (body: object) => Promise<unknown>; onClose: () => void }) {
  const t = useT()
  const [every, setEvery] = useState<BackupPlan['every']>(now?.every ?? '12h')
  const [keep, setKeep] = useState(String(now?.keep ?? 5))
  const [out, setOut] = useState(!!now?.s3)
  const [s3, setS3] = useState({ endpoint: now?.s3?.endpoint ?? '', bucket: now?.s3?.bucket ?? '', folder: now?.s3?.folder ?? '', region: now?.s3?.region ?? '', accessKey: '', secretKey: '', ca: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const plan = { every, keep: Number(keep), s3: out ? { ...s3, ca: s3.ca.trim() || null } : null }
  const good = backupPlan.safeParse(plan).success
  const field = (k: keyof typeof s3, label: string, more: object = {}) => <TextField key={k} size='small' label={label} value={s3[k]} onChange={e => setS3(x => ({ ...x, [k]: k === 'ca' ? e.target.value : e.target.value.trim() }))} slotProps={{ htmlInput: { spellCheck: false, autoComplete: 'off' } }} {...more} />
  const save = async () => { setBusy(true); setError(null); try { await onRun({ action: 'backup', plan }); onClose() } catch (e) { setError(e) } finally { setBusy(false) } }

  return (
    <Dialog open onClose={busy ? undefined : onClose} maxWidth='sm' fullWidth>
      <AppDialogTitle onClose={busy ? undefined : onClose} icon={<i className='ri-history-line' />}>{t('etcd 자동 백업', 'Automatic etcd backup')}</AppDialogTitle>
      <DialogContent>
        <Loading on={busy} />
        <Said error={error} />
        <Box sx={{ display: 'flex', gap: 4, my: 3 }}>
          <TextField select size='small' sx={{ flex: 1 }} label={t('주기', 'How often')} value={every} onChange={e => setEvery(e.target.value as BackupPlan['every'])}>{EVERY.map(([v, ko, en]) => <MenuItem key={v} value={v}>{t(ko, en)}</MenuItem>)}</TextField>
          <TextField size='small' sx={{ width: 160 }} label={t('남길 개수', 'How many to keep')} value={keep} onChange={e => setKeep(e.target.value.replace(/\D/g, ''))} error={!(Number(keep) >= 1 && Number(keep) <= 60)} />
        </Box>
        <FormControlLabel control={<Switch checked={out} onChange={e => setOut(e.target.checked)} />} label={t('S3 저장소에도 보관', 'Also keep them in S3 storage')} />
        <Typography variant='body2' color='text.secondary' sx={{ mb: 3 }}>{t('백업은 관리 노드의 디스크에 쌓입니다. 관리 노드를 모두 잃을 때를 대비하려면 S3(MinIO 포함)에도 두세요.', 'Backups stay on the disks of the management nodes. Keep them in S3 (MinIO works) too, in case you lose all of those.')}</Typography>
        {out && <Box sx={{ display: 'grid', gap: 4, gridTemplateColumns: '1fr 1fr' }}>
          {field('endpoint', t('S3 주소', 'S3 address'), { placeholder: 'minio.example.com:9000' })}{field('bucket', t('버킷', 'Bucket'))}
          {field('folder', t('폴더 (선택)', 'Folder (optional)'))}{field('region', t('지역 (선택)', 'Region (optional)'))}
          {field('accessKey', t('접근 키', 'Access key'))}{field('secretKey', t('비밀 키', 'Secret key'), { type: 'password' })}
          {field('ca', t('인증 기관 인증서 (사설 인증서일 때)', 'CA certificate (for a private one)'), { multiline: true, minRows: 2, maxRows: 5, sx: { gridColumn: '1 / -1' } })}
        </Box>}
        <Typography variant='caption' color='text.secondary' component='p' sx={{ display: 'block', mt: 3 }}>{t('관리 노드의 쿠버네티스를 하나씩 다시 시작합니다. 앱은 계속 돌지만, 관리 노드가 1대면 그동안 1~2분 배포를 바꿀 수 없습니다.', 'Kubernetes restarts on each management node in turn. Apps go on. With one management node, deployments cannot be changed for a minute or two.')}</Typography>
      </DialogContent>
      <DialogActions><Button onClick={onClose} disabled={busy}>{t('취소', 'Cancel')}</Button><Button variant='contained' disabled={busy || !good} onClick={save}>{t('저장', 'Save')}</Button></DialogActions>
    </Dialog>
  )
}

export default function CarePanel({ cluster, canManage }: PanelProps) {
  const t = useT()
  const ago = useAgo()
  const builds = useBuilds(true)
  const b = builds.data?.find(x => x.clusterId === cluster.id)
  const url = b ? `${BUILDS}/${b.id}` : null
  const idle = b?.status === 'done'
  // 일이 도는 동안에는 노드가 하나씩 바뀌는 것이 보이게 10초마다, 끝나면 한 번 더 읽음
  const care = useSWR<Care, ApiError>(url ? [url, b?.startedAt, idle] : null, ([u]: [string]) => api<Care>(u), { ...once, keepPreviousData: true, refreshInterval: b?.status === 'running' ? 10_000 : 0 })
  const shots = useSWR<Snapshot[], ApiError>(url && idle ? [url, 'snapshots', b?.startedAt] : null, ([u]: [string]) => api<Snapshot[]>(`${u}?snapshots=1`), once)
  const [to, setTo] = useState('')
  const [open, setOpen] = useState<null | { what: 'upgrade' | 'backup' | 'now' } | { what: 'remove' | 'restore' | 'get'; name: string }>(null)
  const [bundles, setBundles] = useState(false)
  const post = async (body: object) => {
    const r = await api(url!, { method: 'POST', body: JSON.stringify(body) })
    await builds.mutate()

    return r
  }
  /** 확인 창이 우리 오류 문구를 그대로 보이게 */
  const run = (body: object) => post(body).catch(e => { throw new Error(said(e, t)) })
  if (!b) return builds.data ? <Alert severity='info'>{t('MOAVI 에서 만든 클러스터만 여기서 관리할 수 있습니다.', 'Only clusters created in MOAVI can be managed here.')}</Alert> : <Loading on />
  const d = care.data
  const host = new URL(distOf(b?.input).channels).host
  const can = canManage && idle
  const next = d?.versions.includes(to) ? to : d?.versions.at(-1) ?? ''
  const live = new Map(d?.nodes.map(n => [n.name, n]))
  const servers = b.input.nodes.filter(n => n.role === 'server').length

  return (
    <Box>
      {!idle && <Alert severity='info' sx={{ mb: 4 }}>{t('위의 작업이 끝나면 다시 쓸 수 있습니다.', 'Available again once the work above is done.')}</Alert>}
      <Loading on={care.isLoading} />
      <Said error={care.error} />
      <Section title={t('쿠버네티스 버전', 'Kubernetes version')} note={d?.version}>
        {!d ? null : d.versions.length ? (
          <Box sx={{ display: 'flex', gap: 3, alignItems: 'center', flexWrap: 'wrap' }}>
            <TextField select size='small' sx={{ width: 240 }} label={t('올릴 버전', 'Upgrade to')} value={next} onChange={e => setTo(e.target.value)}>{d.versions.map(v => <MenuItem key={v} value={v}>{v}</MenuItem>)}</TextField>
            <Button variant='contained' disabled={!can} onClick={() => setOpen({ what: 'upgrade' })}>{t('올리기', 'Upgrade')}</Button>
          </Box>
        ) : <Typography variant='body2' color='text.secondary'>{d.unread ? t(`새 버전 목록을 읽지 못했습니다. MOAVI 서버가 인터넷(${host})에 나갈 수 있는지 확인하세요.`, `The list of versions could not be read. Check that MOAVI can reach ${host}.`) : d.offline ? t('더 새로운 버전의 설치 묶음이 없습니다.', 'There is no bundle of a newer version.') : t('지금이 최신입니다.', 'This is the latest.')}</Typography>}
        {d?.offline && <Box sx={{ mt: 3 }}>{bundles ? <Bundles /> : <Button size='small' onClick={() => setBundles(true)}>{t('설치 묶음 관리', 'Manage bundles')}</Button>}</Box>}
      </Section>
      <Section title={t('노드', 'Nodes')} note={t('관리 노드는 뺄 수 없습니다', 'Management nodes cannot be removed')}>
        <Rows rows={b.input.nodes} keyOf={n => n.name} empty='' columns={[
          { head: t('노드', 'Node'), cell: n => n.name }, { head: t('역할', 'Role'), cell: n => (n.role === 'server' ? t('관리 노드', 'Management') : t('작업 노드', 'Worker')) },
          { head: t('상태', 'State'), cell: n => { const x = live.get(n.name); return d ? <State level={x?.ready ? 'ok' : 'bad'}>{x?.ready ? t('정상', 'Ready') : x ? t('응답 없음', 'Not ready') : t('클러스터에 없음', 'Not in the cluster')}</State> : '—' } },
          { head: t('버전', 'Version'), cell: n => live.get(n.name)?.version ?? '—' }, { head: t('처음 배치', 'Placed on'), cell: n => `${n.host} · VM ${n.vmid}` }, { head: t('주소', 'Address'), cell: n => n.ip },
          { head: '', cell: n => n.role === 'worker' && canManage && <Button size='small' color='error' disabled={!can} aria-label={t(`${n.name} 빼기`, `Remove ${n.name}`)} onClick={() => setOpen({ what: 'remove', name: n.name })}>{t('빼기', 'Remove')}</Button> },
        ]} />
      </Section>
      <Heal heal={b.heal} can={!!canManage} onRun={post} />
      <Lb lb={b.lb} offline={!!b.input.offline} k3s={distOf(b.input).id === 'k3s'} can={!!can} onRun={run} />
      <Section title={t('etcd 백업', 'etcd backup')} action={canManage && <Box sx={{ display: 'flex', gap: 2 }}><Button size='small' disabled={!can} onClick={() => setOpen({ what: 'backup' })}>{t('자동 백업 설정', 'Schedule')}</Button><Button size='small' variant='contained' disabled={!can} onClick={() => setOpen({ what: 'now' })}>{t('지금 백업', 'Back up now')}</Button></Box>}>
        <Typography variant='body2' color='text.secondary' sx={{ mb: 3 }}>{t('클러스터의 모든 설정(배포, 시크릿, 권한)을 담습니다. 앱의 데이터는 들어 있지 않으므로 VM 백업이나 Velero 로 따로 보호하세요.', 'Holds all settings of the cluster (workloads, secrets, rights), not the data of the apps: protect those with VM backups or Velero.')}</Typography>
        {d && <Typography variant='body2' sx={{ mb: 3 }}><State level={d.backup?.s3 ? 'ok' : 'warn'}>{d.backup ? t(...(EVERY.find(x => x[0] === d.backup!.every)!.slice(1) as [string, string])) : t('12시간마다 (기본값)', 'Every 12 hours (default)')} · {t(`${d.backup?.keep ?? 5}개 보관`, `keep ${d.backup?.keep ?? 5}`)} · {d.backup?.s3 ? `S3 ${d.backup.s3.endpoint}/${d.backup.s3.bucket}` : t('관리 노드에만 있음', 'only on the management nodes')}</State></Typography>}
        <Said error={shots.error} />
        <Loading on={shots.isLoading} />
        {shots.data && <Rows rows={shots.data} keyOf={s => s.name} max={360} empty={t('아직 백업이 없습니다.', 'No backup yet.')} columns={[
          { head: t('백업', 'Backup'), cell: s => s.name }, { head: t('만든 때', 'Made'), cell: s => `${new Date(s.at).toLocaleString()} (${ago(s.at)})` }, { head: t('크기', 'Size'), cell: s => size(s.size) },
          { head: '', cell: s => canManage && <Box sx={{ display: 'flex', gap: 1 }}><Button size='small' disabled={!can} aria-label={t(`${s.name} 내려받기`, `Download ${s.name}`)} onClick={() => setOpen({ what: 'get', name: s.name })}>{t('내려받기', 'Download')}</Button><Button size='small' color='error' disabled={!can} aria-label={t(`${s.name} 되돌리기`, `Restore ${s.name}`)} onClick={() => setOpen({ what: 'restore', name: s.name })}>{t('되돌리기', 'Restore')}</Button></Box> },
        ]} />}
      </Section>
      {open?.what === 'upgrade' && <Confirm title={t(`${next} 로 올리기`, `Upgrade to ${next}`)} button={t('올리기', 'Upgrade')} onClose={() => setOpen(null)} onRun={() => run({ action: 'upgrade', to: next })}
        text={t(`먼저 etcd 를 백업하고, 관리 노드부터 한 대씩 올립니다. 컨테이너는 멈추지 않고 계속 돕니다.${servers === 1 ? '\n관리 노드가 1대라 그 노드를 올리는 몇 분 동안은 배포를 바꿀 수 없습니다.' : ''}\n올린 뒤에는 낮은 버전으로 되돌릴 수 없습니다.`, `etcd is backed up first, then one node at a time, management nodes first. Containers keep running.${servers === 1 ? '\nWith one management node, deployments cannot be changed for a few minutes.' : ''}\nGoing back to an older version is not possible.`)} />}
      {open?.what === 'now' && <Confirm title={t('지금 백업', 'Back up now')} button={t('백업', 'Back up')} text={t('첫 관리 노드에 etcd 백업을 만듭니다. 앱에는 영향이 없습니다.', 'Makes an etcd backup on the first management node. Apps are not affected.')} onClose={() => setOpen(null)} onRun={async () => { await run({ action: 'snapshot' }); await shots.mutate() }} />}
      {open?.what === 'get' && <Confirm title={t('백업 내려받기', 'Download the backup')} button={t('내려받기', 'Download')} onClose={() => setOpen(null)} onRun={async () => { window.location.href = `${url}?download=${encodeURIComponent(open.name)}` }}
        text={t('이 파일에는 클러스터의 비밀번호·인증서가 모두 들어 있습니다. 안전한 곳에만 보관하세요. 내려받은 기록은 감사 로그에 남습니다.', 'The file holds every password and certificate of the cluster. Keep it somewhere safe. The download is in the audit log.')} />}
      {open?.what === 'restore' && <Confirm danger typed={b.input.name} title={t('백업 시점으로 되돌리기', 'Restore this backup')} button={t('되돌리기', 'Restore')} onClose={() => setOpen(null)} onRun={() => run({ action: 'restore', snapshot: open.name })}
        text={t(`${open.name}\n\n이 백업 뒤에 바꾼 배포·설정·시크릿이 모두 사라집니다. 앱의 데이터는 되돌아가지 않습니다.\n지금 상태를 먼저 백업한 뒤 되돌리고, 그동안(보통 몇 분) 클러스터를 바꿀 수 없으며 노드의 쿠버네티스가 다시 시작됩니다.`, `${open.name}\n\nWorkloads, settings and secrets changed after this backup are lost. The data of apps does not go back.\nThe present state is backed up first. The cluster cannot be changed for a few minutes and Kubernetes restarts on every node.`)} />}
      {open?.what === 'remove' && <RemoveNode url={url!} node={open.name} vm={b.input.nodes.find(n => n.name === open.name)!.vmid} onRun={run} onClose={() => setOpen(null)} />}
      {open?.what === 'backup' && d && <BackupDialog now={d.backup} onRun={post} onClose={() => setOpen(null)} />}
    </Box>
  )
}
