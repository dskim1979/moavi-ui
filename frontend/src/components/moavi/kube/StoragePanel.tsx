'use client'

// MOAVI 쿠버네티스 — 앱의 데이터를 Proxmox 저장소에: 연결, 저장소 종류, 만든 디스크, 이미 있는 앱의 데이터 옮기기
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useState } from 'react'

import useSWR from 'swr'
import { Alert, Box, Button, Checkbox, Chip, Dialog, DialogActions, DialogContent, FormControlLabel, LinearProgress, MenuItem, Switch, TextField, Typography } from '@mui/material'

import AppDialogTitle from '@/components/ui/AppDialogTitle'
import type { MoveView } from '@/lib/moavi/kube/move'
import type { ClassRow, Options, StorageView } from '@/lib/moavi/kube/storage'

import type { PanelProps } from './MoaviKube'
import { api, ApiError, BASE, Confirm, explain, Loading, Rows, Section, size, State, useT, PVE_LIST } from './shared'

type T = ReturnType<typeof useT>
type View = StorageView & MoveView
const SAYS: Record<string, [string, string]> = {
  busy: ['다른 저장소 작업이 진행 중입니다.', 'Another storage task is running.'],
  pveRights: ['이 연결의 Proxmox 토큰에는 계정과 권한을 만들 권한이 없습니다. 관리자 권한의 토큰으로 연결을 바꾸세요.', 'The Proxmox token of this connection may not create accounts and rights. Use a token with administrator rights.'],
  pve: ['Proxmox 에서 작업하지 못했습니다.', 'Proxmox refused the task.'],
  address: ['이 주소의 Proxmox 에 접속할 수 없습니다. 다른 주소를 고르세요.', 'Proxmox does not answer at this address. Choose another.'],
  certificate: ['이 주소의 Proxmox 인증서를 확인할 수 없습니다. 인증서에 이 주소가 들어 있는지 보고 다른 주소를 고르세요.', 'The Proxmox certificate at this address cannot be verified. Check that it names this address, or choose another.'],
  noNodes: ['이 연결의 VM 으로 도는 노드가 없습니다.', 'No node of this cluster is a VM of this connection.'],
  foreign: ['Proxmox 저장소 드라이버가 이미 다른 방법으로 설치되어 있습니다. 그것을 지운 뒤에 연결하세요.', 'The Proxmox storage driver was already installed in another way. Remove it first.'],
  noStorage: ['쓸 수 있는 저장소를 고르세요.', 'Choose a storage that can be used.'],
  notThere: ['노드가 도는 서버에 없는 저장소입니다.', 'This storage is not on the servers of the nodes.'],
  className: ['같은 이름의 저장소 종류가 다른 설정으로 있습니다. 이름을 바꾸세요.', 'A storage class with this name exists with other settings. Change the name.'],
  noClass: ['그 저장소 종류가 없습니다.', 'This storage class does not exist.'],
  otherConnection: ['이미 다른 Proxmox 연결을 쓰고 있습니다.', 'Another Proxmox connection is in use.'],
  regions: ['노드에 붙은 지역 이름표가 서로 다릅니다. 다른 도구가 붙인 것이라 바꾸지 않았습니다.', 'The region labels of the nodes differ. Another tool set them, so they were left as they are.'],
  zoneTaken: ['노드의 구역 이름표를 다른 도구가 쓰고 있습니다. 이름표를 지우고 다시 하세요.', 'Another tool uses the zone label of this node. Remove the label and try again.'],
  scsi: ['이 VM 의 SCSI 컨트롤러로는 디스크를 붙일 수 없습니다. VirtIO SCSI 로 바꾸세요.', 'Disks cannot be attached with the SCSI controller of this VM. Change it to VirtIO SCSI.'],
  inUse: ['쓰고 있는 디스크가 있습니다. 앱과 디스크를 먼저 지우세요.', 'Disks are in use. Remove the apps and their disks first.'],
  noLink: ['연결되어 있지 않습니다.', 'Not connected.'],
  driver: ['드라이버가 노드에서 시작되지 않았습니다. 노드가 ghcr.io 와 registry.k8s.io 에서 이미지를 받을 수 있는지 확인하세요.', 'The driver did not start on these nodes. Check that they can pull images from ghcr.io and registry.k8s.io.'],
  helm: ['드라이버를 설치하지 못했습니다. 노드가 ghcr.io 와 registry.k8s.io 에서 이미지를 받을 수 있는지 확인하세요.', 'The driver could not be installed. Check that the nodes can pull images from ghcr.io and registry.k8s.io.'],
  chart: ['받은 드라이버가 MOAVI 가 확인한 것과 달라 설치하지 않았습니다.', 'The driver that was downloaded is not the one MOAVI checked, so it was not installed.'],
  check: ['시험 디스크를 만들어 붙이지 못했습니다.', 'The test disk could not be made and attached.'],
  checkLeft: ['시험 디스크를 지우지 못했습니다. Proxmox 저장소에서 지워 주세요.', 'The test disk could not be deleted. Delete it in the Proxmox storage.'],
  cluster: ['클러스터가 작업을 거절했습니다.', 'The cluster refused the task.'],
  failed: ['작업하지 못했습니다.', 'The task failed.'],
}
const MOVE_SAYS: Record<string, [string, string]> = {
  busy: ['다른 옮기기가 진행 중입니다.', 'Another move is running.'],
  noLink: ['Proxmox 저장소 연결을 먼저 마치세요.', 'Finish connecting Proxmox storage first.'],
  noClaim: ['그 디스크가 없거나 앱에 묶여 있지 않습니다.', 'The disk does not exist or is not bound.'],
  noClass: ['MOAVI 가 만든 Proxmox 저장소 종류만 고를 수 있습니다.', 'Choose a Proxmox storage class made by MOAVI.'],
  same: ['이미 그 저장소에 있습니다.', 'It is already there.'],
  block: ['파일 시스템이 없는 디스크(Block)는 옮길 수 없습니다.', 'Block volumes cannot be moved.'],
  shared: ['여러 노드가 함께 쓰는 디스크는 옮길 수 없습니다.', 'Disks shared by several nodes cannot be moved.'],
  nodeOff: ['이 디스크가 있는 노드는 Proxmox 저장소를 쓸 수 없는 노드입니다.', 'The node with this disk cannot use Proxmox storage.'],
  managed: ['다른 관리 프로그램이 이 앱을 돌리고 있어 MOAVI 가 멈출 수 없습니다. 그 프로그램의 설정에서 저장소를 바꾸세요.', 'Another controller runs this app, so MOAVI cannot stop it. Change the storage in its own settings.'],
  otherUser: ['MOAVI 가 멈출 수 없는 파드가 이 디스크를 쓰고 있습니다.', 'A pod that MOAVI cannot stop uses this disk.'],
  noOwner: ['이 디스크를 쓰는 앱(Deployment·StatefulSet)이 없습니다.', 'No Deployment or StatefulSet uses this disk.'],
  stopApp: ['앱이 멈추지 않았습니다.', 'The app did not stop.'],
  copy: ['데이터를 복사하지 못했습니다. 앱은 원래 디스크로 다시 켰습니다.', 'The data could not be copied. The app was started again on its old disk.'],
  swap: ['새 디스크로 바꿔 끼우지 못했습니다. 앱은 멈춰 있습니다. 이어서 하기를 누르세요.', 'The new disk could not be put in place. The app is stopped: choose Continue.'],
  startApp: ['새 디스크로 앱을 켰지만 준비되지 않았습니다. 앱의 상태를 보세요.', 'The app was started on the new disk but is not ready. Check the app.'],
  noOld: ['그 예전 디스크가 없습니다.', 'That old disk does not exist.'],
  oldInUse: ['다시 쓰이고 있는 디스크라 지우지 않았습니다.', 'The disk is in use again, so it was not deleted.'],
  noMove: ['이어서 할 옮기기가 없습니다.', 'There is no move to continue.'],
  cluster: ['클러스터가 작업을 거절했습니다.', 'The cluster refused the task.'],
  failed: ['옮기지 못했습니다.', 'The move failed.'],
}
const say = (code: string, text: string, t: T, from = SAYS) => `${t(...(from[code] ?? from.failed))}${text && text !== code ? ` (${text})` : ''}`
const said = (e: unknown, t: T) => { const x = e as ApiError; return x.code?.startsWith('storage.') ? say(x.code.slice(8), x.body?.detail ?? '', t) : x.code?.startsWith('move.') ? say(x.code.slice(5), x.body?.detail ?? '', t, MOVE_SAYS) : explain(e, t) }
const MOVE_STEPS: Record<string, [string, string]> = { stop: ['앱 멈추기', 'Stopping the app'], copy: ['새 디스크에 복사', 'Copying to the new disk'], swap: ['새 디스크로 바꿔 끼우기', 'Putting the new disk in place'], start: ['앱 다시 켜기', 'Starting the app'] }
const MOVE_ORDER = ['stop', 'copy', 'swap', 'start']
const STEPS: Record<string, [string, string]> = { pve: ['Proxmox 계정과 권한', 'Proxmox account and rights'], nodes: ['노드 이름표', 'Node labels'], install: ['드라이버 설치', 'Installing the driver'], driver: ['노드마다 시작', 'Starting on each node'], check: ['시험 디스크를 만들어 보고 지우기', 'Making and deleting a test disk'], classes: ['저장소 종류 만들기', 'Creating the storage classes'], uninstall: ['드라이버 지우기', 'Removing the driver'] }
const ORDER: Record<string, string[]> = { setup: ['pve', 'nodes', 'install', 'driver', 'check', 'classes'], sync: ['pve', 'nodes', 'driver'], remove: ['uninstall', 'pve'] }
const DOING: Record<string, [string, string]> = { setup: ['Proxmox 저장소를 연결하는 중', 'Connecting Proxmox storage'], sync: ['바뀐 노드에 맞추는 중', 'Matching the changed nodes'], remove: ['연결을 끊는 중', 'Disconnecting'] }
/** 저장소 이름으로 쿠버네티스에서 쓸 수 있는 이름을 지음 */
const className = (storage: string) => `proxmox-${storage.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')}`

function Connect({ url, view, connections, onRun, onClose }: { url: string; view: View; connections: { id: string; name: string }[]; onRun: (body: object) => Promise<unknown>; onClose: () => void }) {
  const t = useT()
  const [connection, setConnection] = useState(view.link?.connectionId ?? connections[0]?.id ?? '')
  const { data: o, error: unread, isLoading } = useSWR<Options, ApiError>(connection ? `${url}?options=${encodeURIComponent(connection)}` : null, (u: string) => api<Options>(u), { revalidateOnFocus: false, shouldRetryOnError: false })
  const [picked, setPicked] = useState<string[]>([])
  const [address, setAddress] = useState(view.link?.url ?? '')
  const [fs, setFs] = useState('ext4')
  const [keep, setKeep] = useState(false)
  const [first, setFirst] = useState(!view.classes.some(c => c.ours && c.isDefault))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const have = new Set(view.classes.filter(c => c.ours).map(c => c.storage))
  const at = o?.urls.includes(address) ? address : o?.urls[0] ?? ''
  const chosen = picked.filter(p => o?.storages.some(s => s.name === p))
  const local = o?.storages.filter(s => chosen.includes(s.name) && !s.shared) ?? []
  const save = async () => {
    setBusy(true)
    setError(null)
    const classes = chosen.map(storage => ({ name: className(storage), storage, fs, keep }))
    try { await onRun({ op: 'setup', connectionId: connection, url: at, classes, makeDefault: first && classes.length ? classes[0].name : null }); onClose() } catch (e) { setError(e) } finally { setBusy(false) }
  }

  return (
    <Dialog open onClose={busy ? undefined : onClose} maxWidth='md' fullWidth>
      <AppDialogTitle onClose={busy ? undefined : onClose} icon={<i className='ri-hard-drive-3-line' />}>{view.link ? t('저장소 더하기', 'Add storage') : t('Proxmox 저장소 연결', 'Connect Proxmox storage')}</AppDialogTitle>
      <DialogContent>
        <Loading on={busy || isLoading} />
        {(error ?? unread) ? <Alert severity='error' sx={{ my: 2 }}>{said(error ?? unread, t)}</Alert> : null}
        <Box sx={{ display: 'grid', gap: 4, gridTemplateColumns: '1fr 1fr', my: 3 }}>
          <TextField select size='small' label={t('Proxmox 연결', 'Proxmox connection')} value={connection} disabled={!!view.link} onChange={e => { setConnection(e.target.value); setPicked([]) }}>{connections.map(c => <MenuItem key={c.id} value={c.id}>{c.name}</MenuItem>)}</TextField>
          <TextField select size='small' label={t('클러스터가 접속할 Proxmox 주소', 'Proxmox address for the cluster')} value={at} disabled={!o} onChange={e => setAddress(e.target.value)} helperText={t('디스크를 만들고 붙일 때 쓰는 주소입니다. 이 서버가 멈추면 다른 주소로 바꾸세요.', 'Used to make and attach disks. If this server fails, choose another.')}>{(o?.urls ?? []).map(u => <MenuItem key={u} value={u}>{u}</MenuItem>)}</TextField>
        </Box>
        {o && <Rows rows={o.storages} keyOf={s => s.name} max={300} empty={t('쓸 수 있는 저장소가 없습니다.', 'There is no storage that can be used.')} columns={[
          { head: '', width: 48, cell: s => <Checkbox size='small' checked={have.has(s.name) || chosen.includes(s.name)} disabled={have.has(s.name)} slotProps={{ input: { 'aria-label': s.name } }} onChange={e => setPicked(p => (e.target.checked ? [...p, s.name] : p.filter(x => x !== s.name)))} /> },
          { head: t('저장소', 'Storage'), cell: s => s.name }, { head: t('종류', 'Type'), cell: s => s.type },
          { head: t('범위', 'Reach'), cell: s => <State level={s.shared ? 'ok' : 'warn'}>{s.shared ? t('모든 서버가 함께 씀', 'Shared by all servers') : t('서버마다 따로', 'Local to each server')}</State> },
          { head: t('서버', 'Servers'), cell: s => s.hosts.join(', ') }, { head: t('빈 공간', 'Free'), cell: s => `${size(s.free)} / ${size(s.total)}` },
        ]} />}
        {!!local.length && <Alert severity='warning' sx={{ mt: 3 }}>{t(`${local.map(s => s.name).join(', ')}: 같은 물리 서버에 있는 노드끼리만 앱이 옮겨 갈 수 있습니다. 서버가 고장 나면 데이터도 함께 잃습니다.`, `${local.map(s => s.name).join(', ')}: apps can only move between nodes on the same physical server. If the server fails, the data is lost with it.`)}</Alert>}
        <Box sx={{ display: 'flex', gap: 5, alignItems: 'center', flexWrap: 'wrap', mt: 4 }}>
          <TextField select size='small' sx={{ width: 170 }} label={t('파일 시스템', 'File system')} value={fs} onChange={e => setFs(e.target.value)}><MenuItem value='ext4'>ext4</MenuItem><MenuItem value='xfs'>xfs</MenuItem></TextField>
          <FormControlLabel control={<Switch checked={first} onChange={e => setFirst(e.target.checked)} />} label={t('앱의 기본 저장소로', 'Default for apps')} />
          <FormControlLabel control={<Switch checked={keep} onChange={e => setKeep(e.target.checked)} />} label={t('앱을 지워도 디스크 남기기', 'Keep disks when apps are deleted')} />
        </Box>
        <Typography variant='body2' color='text.secondary' component='div' sx={{ mt: 4 }}>
          {t('연결하면 MOAVI 가 하는 일', 'What MOAVI does')}
          <Box component='ul' sx={{ m: 0, pl: 5 }}>
            <li>{t('Proxmox 에 이 클러스터 전용 계정을 만들고, 이 클러스터의 노드 VM 과 고른 저장소에만 권한을 줍니다.', 'Creates a Proxmox account for this cluster, with rights on its node VMs and the chosen storage only.')}</li>
            <li>{t('노드에 물리 서버 이름표를 붙이고 공개 드라이버(proxmox-csi-plugin)를 설치합니다.', 'Labels each node with its server and installs the open driver proxmox-csi-plugin.')}</li>
            <li>{t('저장소마다 1 GB 시험 디스크를 만들어 붙여 보고 지웁니다.', 'Makes, attaches and deletes a 1 GB test disk on each storage.')}</li>
          </Box>
        </Typography>
      </DialogContent>
      <DialogActions><Button onClick={onClose} disabled={busy}>{t('취소', 'Cancel')}</Button><Button variant='contained' disabled={busy || !at || (!chosen.length && (!view.link || at === view.link.url))} onClick={save}>{view.link ? t('적용', 'Apply') : t('연결', 'Connect')}</Button></DialogActions>
    </Dialog>
  )
}

export default function StoragePanel({ cluster, canManage }: PanelProps) {
  const t = useT()
  const url = `${BASE}/${cluster.id}/storage`
  const { data: d, error, isLoading, mutate } = useSWR<View, ApiError>(url, (u: string) => api<View>(u), { revalidateOnFocus: false, shouldRetryOnError: false, refreshInterval: x => (x?.link?.status === 'running' || x?.move?.status === 'running' ? 4000 : 0) })
  const connections = useSWR<{ id: string; name: string }[], ApiError>(canManage ? PVE_LIST : null, ([u]: readonly [string, string]) => api(u), { revalidateOnFocus: false, shouldRetryOnError: false })
  const [open, setOpen] = useState<null | 'connect' | 'remove' | { drop: string } | { main: string } | { move: { ns: string; name: string; size: string; class: string } } | { old: string }>(null)
  const [to, setTo] = useState('')
  const post = async (body: object) => { await api(url, { method: 'POST', body: JSON.stringify(body) }); await mutate() }
  const run = (body: object) => post(body).catch(e => { throw new Error(said(e, t)) })
  const l = d?.link
  const busy = l?.status === 'running' && !l.stalled
  const linked = l?.status === 'done'
  const failed = l && (l.status === 'failed' || l.stalled)
  const steps = l ? ORDER[l.doing] : []
  const left = d?.nodes.filter(n => !n.ready) ?? []
  const choices = (connections.data ?? []).filter(c => !cluster.connectionIds.length || cluster.connectionIds.includes(c.id))
  const mv = d?.move
  const moving = mv?.status === 'running' && !mv.stalled
  const moveFailed = mv && (mv.status === 'failed' || mv.stalled)
  const targets = d?.classes.filter(c => c.ours) ?? []

  return (
    <Box>
      <Loading on={isLoading} />
      {error && <Alert severity='error' sx={{ my: 2 }}>{said(error, t)}</Alert>}
      {busy && (
        <Section title={t(...DOING[l.doing])}>
          <LinearProgress variant='determinate' value={(Math.max(0, steps.indexOf(l.step)) / steps.length) * 100} aria-label={t(...DOING[l.doing])} sx={{ mb: 3 }} />
          <Box sx={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>{steps.map((s, i) => <State key={s} level={i < steps.indexOf(l.step) ? 'ok' : s === l.step ? 'warn' : 'idle'}>{t(...STEPS[s])}</State>)}</Box>
        </Section>
      )}
      {failed && <Alert severity='error' sx={{ mb: 5 }} action={canManage && <Button size='small' color='inherit' onClick={() => void post({ op: 'retry' }).catch(() => mutate())}>{t('다시 시도', 'Try again')}</Button>}>{l.error ? <>{t(...(STEPS[l.step] ?? STEPS.pve))}: {say(l.error.code, l.error.text, t)}</> : t('작업이 중간에 멈췄습니다.', 'The task stopped halfway.')}</Alert>}
      {moving && (
        <Section title={t(`${mv.ns}/${mv.claim} 을(를) ${mv.to} 로 옮기는 중`, `Moving ${mv.ns}/${mv.claim} to ${mv.to}`)} note={t('앱은 옮기는 동안 멈춥니다', 'The app is stopped while it moves')}>
          <LinearProgress variant='determinate' value={(Math.max(0, MOVE_ORDER.indexOf(mv.step)) / MOVE_ORDER.length) * 100} aria-label={t('옮기는 중', 'Moving')} sx={{ mb: 3 }} />
          <Box sx={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>{MOVE_ORDER.map((s, i) => <State key={s} level={i < MOVE_ORDER.indexOf(mv.step) ? 'ok' : s === mv.step ? 'warn' : 'idle'}>{t(...MOVE_STEPS[s])}</State>)}</Box>
        </Section>
      )}
      {moveFailed && <Alert severity='error' sx={{ mb: 5 }} action={canManage && <Button size='small' color='inherit' onClick={() => void post({ op: 'moveRetry' }).catch(() => mutate())}>{mv.newPv ? t('이어서 하기', 'Continue') : t('다시 시도', 'Try again')}</Button>}>{`${mv.ns}/${mv.claim} → ${mv.to} · `}{mv.error ? <>{t(...(MOVE_STEPS[mv.step] ?? MOVE_STEPS.stop))}: {say(mv.error.code, mv.error.text, t, MOVE_SAYS)}</> : t('옮기기가 중간에 멈췄습니다.', 'The move stopped halfway.')}</Alert>}
      {d && !l && (
        <Section title={t('Proxmox 저장소 연결', 'Proxmox storage')}>
          <Typography variant='body2' color='text.secondary' sx={{ mb: 4, maxWidth: 820 }}>{t('지금은 앱의 데이터가 노드 한 대의 디스크에만 있어, 그 노드를 빼거나 잃으면 데이터도 사라집니다. Proxmox 저장소를 연결하면 데이터가 별도의 가상 디스크로 만들어지고, 앱이 다른 노드로 옮겨 가면 디스크도 따라갑니다.', 'App data that lives on the disk of one node is lost with that node. With Proxmox storage each volume is a virtual disk of its own that follows the app to another node.')}</Typography>
          {d.foreign ? <Alert severity='info'>{t(...SAYS.foreign)}</Alert> : canManage && <Button variant='contained' disabled={!choices.length} onClick={() => setOpen('connect')}>{t('연결하기', 'Connect')}</Button>}
        </Section>
      )}
      {l && !busy && (
        <Section title={t('Proxmox 저장소 연결', 'Proxmox storage')} note={l.url} action={canManage && linked && <Box sx={{ display: 'flex', gap: 2 }}><Button size='small' color='error' onClick={() => setOpen('remove')}>{t('연결 끊기', 'Disconnect')}</Button><Button size='small' onClick={() => void post({ op: 'sync' }).catch(() => mutate())}>{t('노드에 맞추기', 'Match the nodes')}</Button><Button size='small' variant='contained' onClick={() => setOpen('connect')}>{t('저장소 더하기', 'Add storage')}</Button></Box>}>
          <State level={!linked ? 'bad' : left.length ? 'warn' : 'ok'}>{!linked ? t('연결을 마치지 못했습니다', 'Not finished') : left.length ? t(`디스크를 붙일 수 없는 노드: ${left.map(n => n.name).join(', ')}`, `Nodes without disks: ${left.map(n => n.name).join(', ')}`) : t(`노드 ${d.nodes.length}대에서 모두 쓸 수 있음`, `Ready on all ${d.nodes.length} nodes`)}</State>
          {linked && <Typography variant='caption' color='text.secondary' component='p' sx={{ mt: 2 }}>{t(`Proxmox 계정 ${l.user}. VM 을 다른 물리 서버로 옮긴 뒤에는 '노드에 맞추기'를 누르세요.`, `Proxmox account ${l.user}. After moving a VM to another server, choose 'Match the nodes'.`)}</Typography>}
          {!linked && canManage && <Box sx={{ mt: 3, display: 'flex', gap: 2 }}><Button size='small' variant='outlined' onClick={() => setOpen('connect')}>{t('설정을 바꿔 다시 하기', 'Change the settings')}</Button><Button size='small' color='error' onClick={() => setOpen('remove')}>{t('연결 끊기', 'Disconnect')}</Button></Box>}
        </Section>
      )}
      {d && <Section title={t('저장소 종류', 'Storage classes')} note={t('앱이 저장 공간을 달라고 할 때 고르는 것', 'What apps choose from when they ask for storage')}>
        <Rows rows={d.classes} keyOf={c => c.name} empty={t('저장소 종류가 없습니다.', 'No storage class.')} columns={[
          { head: t('이름', 'Name'), cell: c => <>{c.name} {c.isDefault && <Chip size='small' color='primary' label={t('기본', 'Default')} sx={{ ml: 1 }} />}</> },
          { head: t('데이터가 있는 곳', 'Where the data is'), cell: c => (c.storage && l ? `Proxmox · ${c.storage}` : /local-path/.test(c.driver) ? <State level='warn'>{t('노드 한 대의 디스크', 'Disk of one node')}</State> : c.driver) },
          { head: t('파일 시스템', 'File system'), cell: c => c.fs || '—' }, { head: t('앱을 지우면', 'When the app is deleted'), cell: c => (c.keep ? t('디스크 남김', 'Disk is kept') : t('디스크도 지움', 'Disk is deleted')) }, { head: t('디스크', 'Disks'), cell: c => c.used },
          { head: '', cell: (c: ClassRow) => canManage && linked && <Box sx={{ display: 'flex', gap: 1 }}>{!c.isDefault && <Button size='small' aria-label={t(`${c.name} 기본으로`, `Make ${c.name} the default`)} onClick={() => setOpen({ main: c.name })}>{t('기본으로', 'Make default')}</Button>}{c.ours && !c.used && <Button size='small' color='error' aria-label={t(`${c.name} 지우기`, `Delete ${c.name}`)} onClick={() => setOpen({ drop: c.name })}>{t('지우기', 'Delete')}</Button>}</Box> },
        ]} />
      </Section>}
      {d && l && <Section title={t('Proxmox 에 만든 디스크', 'Disks in Proxmox')} note={t(`${d.disks.length}개`, `${d.disks.length}`)}>
        <Rows rows={d.disks} keyOf={x => x.volume} empty={t('아직 없습니다. 이 저장소를 쓰는 앱을 설치하면 생깁니다.', 'None yet. They appear when an app uses this storage.')} columns={[
          { head: t('쓰는 곳', 'Used by'), cell: x => x.claim || t('쓰는 앱 없음', 'No app') }, { head: t('크기', 'Size'), cell: x => x.size }, { head: t('저장소 종류', 'Class'), cell: x => x.class }, { head: t('붙은 노드', 'Attached to'), cell: x => x.node || '—' },
          { head: t('상태', 'State'), cell: x => <State level={x.state === 'Bound' ? 'ok' : 'warn'}>{x.state === 'Bound' ? t('쓰는 중', 'In use') : x.state === 'Released' ? t('앱이 지워지고 남음', 'Left after its app') : x.state}</State> },
        ]} />
        <Typography variant='caption' color='text.secondary' component='p' sx={{ mt: 3 }}>{t('이 디스크는 노드 VM 의 백업에 들어가지 않습니다. 앱의 데이터는 Velero 로 따로 백업하세요.', 'These disks are not part of the backup of the node VMs. Back up app data with Velero.')}</Typography>
      </Section>}
      {d && linked && !!targets.length && <Section title={t('이미 있는 앱의 데이터 옮기기', 'Move the data of installed apps')} note={t('노드 디스크 등에 있는 데이터를 Proxmox 저장소로', 'From node disks and elsewhere to Proxmox storage')}>
        {mv?.status === 'done' && <Alert severity='success' sx={{ mb: 3 }}>{t(`${mv.ns}/${mv.claim} 을(를) ${mv.to} 로 옮겼습니다. 예전 디스크는 아래에 남겨 두었습니다.`, `${mv.ns}/${mv.claim} moved to ${mv.to}. The old disk is kept below.`)}</Alert>}
        <Rows rows={d.claims ?? []} keyOf={c => `${c.ns}/${c.name}`} empty={t('옮길 디스크가 없습니다.', 'No disk to move.')} columns={[
          { head: t('디스크 요청', 'Claim'), cell: c => `${c.ns}/${c.name}` }, { head: t('크기', 'Size'), cell: c => c.size }, { head: t('지금 저장소 종류', 'Class now'), cell: c => c.class || '—' },
          { head: '', cell: c => canManage && <Button size='small' disabled={moving} aria-label={t(`${c.ns}/${c.name} 옮기기`, `Move ${c.ns}/${c.name}`)} onClick={() => { setTo(targets.find(x => x.isDefault)?.name ?? targets[0].name); setOpen({ move: c }) }}>{t('옮기기', 'Move')}</Button> },
        ]} />
      </Section>}
      {d && !!d.old?.length && <Section title={t('옮기고 남겨 둔 예전 디스크', 'Old disks kept after a move')} note={t('앱이 새 디스크에서 잘 도는 것을 본 뒤에 지우세요', 'Delete them once the app works on its new disk')}>
        <Rows rows={d.old} keyOf={x => x.name} empty='' columns={[
          { head: t('옮기기 전', 'Was'), cell: x => x.from || '—' }, { head: t('크기', 'Size'), cell: x => x.size }, { head: t('저장소 종류', 'Class'), cell: x => x.class }, { head: t('이름', 'Name'), cell: x => x.name },
          { head: '', cell: x => canManage && x.state !== 'Bound' && <Button size='small' color='error' aria-label={t(`${x.name} 지우기`, `Delete ${x.name}`)} onClick={() => setOpen({ old: x.name })}>{t('지우기', 'Delete')}</Button> },
        ]} />
      </Section>}
      {open && typeof open === 'object' && 'move' in open && <Confirm title={t(`${open.move.ns}/${open.move.name} 옮기기`, `Move ${open.move.ns}/${open.move.name}`)} button={t('옮기기', 'Move')} onClose={() => setOpen(null)} onRun={() => run({ op: 'move', ns: open.move.ns, claim: open.move.name, to })}
        text={t(`이 디스크를 쓰는 앱을 잠시 멈추고, 데이터(${open.move.size})를 새 디스크에 복사한 뒤 다시 켭니다. 앱의 설정과 디스크 요청 이름은 그대로입니다.\n예전 디스크는 지우지 않고 남겨 둡니다.`, `The app that uses this disk is stopped, its data (${open.move.size}) is copied to a new disk, and the app is started again. Its settings and claim name stay the same.\nThe old disk is kept.`)}>
        {targets.length > 1 && <TextField select fullWidth size='small' label={t('옮길 곳', 'Move to')} value={to} onChange={e => setTo(e.target.value)}>{targets.map(c => <MenuItem key={c.name} value={c.name}>{c.name} · {c.storage}</MenuItem>)}</TextField>}
        {targets.length === 1 && <Typography variant='body2' color='text.secondary'>{t(`옮길 곳: ${targets[0].name} (Proxmox · ${targets[0].storage})`, `Move to: ${targets[0].name} (Proxmox · ${targets[0].storage})`)}</Typography>}
      </Confirm>}
      {open && typeof open === 'object' && 'old' in open && <Confirm danger title={t('예전 디스크 지우기', 'Delete the old disk')} button={t('지우기', 'Delete')} onClose={() => setOpen(null)} onRun={() => run({ op: 'dropOld', name: open.old })} text={t(`${open.old} 를 지웁니다. 되돌릴 수 없습니다.`, `Deletes ${open.old}. This cannot be undone.`)} />}
      {open === 'connect' && d && <Connect url={url} view={d} connections={choices} onRun={post} onClose={() => setOpen(null)} />}
      {open === 'remove' && <Confirm danger typed={cluster.name} title={t('저장소 연결 끊기', 'Disconnect the storage')} button={t('끊기', 'Disconnect')} onClose={() => setOpen(null)} onRun={() => run({ op: 'remove' })} text={t('드라이버와 저장소 종류, Proxmox 의 전용 계정을 지웁니다. 이 저장소를 쓰는 디스크가 있으면 끊을 수 없습니다.', 'Removes the driver, its storage classes and the Proxmox account. Not possible while disks exist.')} />}
      {open && typeof open === 'object' && 'main' in open && <Confirm title={t(`${open.main} 을(를) 기본으로`, `Make ${open.main} the default`)} button={t('바꾸기', 'Change')} onClose={() => setOpen(null)} onRun={() => run({ op: 'default', name: open.main })} text={t('앞으로 설치하는 앱이 저장소를 따로 정하지 않으면 여기에 데이터를 둡니다. 이미 설치한 앱의 데이터는 옮겨지지 않습니다.', 'Apps installed from now on keep data here unless they say otherwise. Data of installed apps does not move.')} />}
      {open && typeof open === 'object' && 'drop' in open && <Confirm danger title={t(`${open.drop} 지우기`, `Delete ${open.drop}`)} button={t('지우기', 'Delete')} onClose={() => setOpen(null)} onRun={() => run({ op: 'drop', name: open.drop })} text={t('앱이 이 저장소 종류를 더 고를 수 없습니다. Proxmox 저장소는 그대로입니다.', 'Apps can no longer choose this class. The Proxmox storage itself stays.')} />}
    </Box>
  )
}
