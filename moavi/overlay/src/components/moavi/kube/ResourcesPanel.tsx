'use client'

// MOAVI 쿠버네티스 — 자원 목록과 상세(YAML·이벤트·이력·로그·파일·터미널), 조작
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useEffect, useRef, useState } from 'react'

import { useSearchParams } from 'next/navigation'
import { Alert, Autocomplete, Box, Button, Checkbox, Drawer, FormControlLabel, IconButton, Tab, Tabs, TextField, Typography } from '@mui/material'

import { NamespacePick } from './CorePanels'
import type { Cluster, PanelProps } from './MoaviKube'
import PodTerminal from './PodTerminal'
import { api, BAD_TEXT, BASE, Confirm, DiffView, Loading, Problem, Rows, runAction, State, useAgo, useT, useView } from './shared'
import YamlDialog from './YamlDialog'

/** API 서버가 주는 표의 제목. 없는 것은 원래 말 그대로 */
const HEAD: Record<string, string> = {
  Name: '이름', Ready: '준비', Status: '상태', Restarts: '재시작', Age: '지난 시간', 'Up-to-date': '최신', Available: '사용 가능', Type: '종류', 'Cluster-IP': '내부 IP', 'External-IP': '외부 IP', 'Port(s)': '포트', Ports: '포트', Hosts: '호스트', Address: '주소', Class: '클래스',
  Roles: '역할', Version: '버전', Data: '값 개수', Desired: '원하는 수', Current: '지금 수', Completions: '완료', Duration: '걸린 시간', Schedule: '예약', Suspend: '멈춤', Active: '실행 중', 'Last Schedule': '마지막 실행', Volume: '볼륨', Capacity: '용량', 'Access Modes': '접근 방식', StorageClass: '스토리지 클래스', 'Reclaim Policy': '회수 방식', Claim: '요청', Reason: '이유', Reference: '대상', Targets: '목표', 'Last Seen': '마지막', Object: '대상', Message: '내용',
}
/** 상태 글자의 색. 모르는 말은 색을 넣지 않음 */
const levelOf = (s: string) => (/^(Running|Ready|Active|Bound|Available|True|Normal|Complete)$/.test(s) ? 'ok' : /^(Completed|Succeeded|Suspended|Released)$/.test(s) ? 'idle' : /^(Pending|ContainerCreating|PodInitializing|Terminating|Init:\d+\/\d+|Ready,.*|Warning)$/.test(s) ? 'warn' : /Error|BackOff|Failed|Lost|NotReady|OOMKilled|Evicted|Unknown|ErrImage|InvalidImage/.test(s) ? 'bad' : null)
function Cell({ head, text, done }: { head: string; text: string; done: boolean }) {
  if (head === 'Status' || head === 'Type') { const l = levelOf(text); return l ? <State level={l}>{text}</State> : text }
  const m = head === 'Ready' ? /^(\d+)\/(\d+)$/.exec(text) : null

  return m && !done && Number(m[1]) < Number(m[2]) ? <Box component='span' sx={{ fontWeight: 600, ...(m[1] === '0' ? BAD_TEXT : { color: 'warning.main' }) }}>{text}</Box> : text
}

interface Ref { kind: string; ns: string | null; name: string }

function Logs({ cluster, pod, container }: { cluster: Cluster; pod: Ref; container: string }) {
  const t = useT()
  const [text, setText] = useState('')
  const [error, setError] = useState<unknown>(null)
  const [follow, setFollow] = useState(true)
  const [previous, setPrevious] = useState(false)
  const [filter, setFilter] = useState('')
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let live = true
    let timer: ReturnType<typeof setTimeout>
    const load = async () => {
      try {
        const q = new URLSearchParams({ do: 'logs', ns: pod.ns ?? '', pod: pod.name, container, tail: '1000', ...(previous ? { previous: '1' } : {}) })
        const r = await api<{ text: string }>(`${BASE}/${cluster.id}/pod?${q}`)
        if (!live) return
        setText(r.text)
        setError(null)
      } catch (e) { if (live) setError(e) }
      if (live && follow && !previous) timer = setTimeout(load, 3000)
    }
    void load()

    return () => { live = false; clearTimeout(timer) }
  }, [cluster.id, pod.ns, pod.name, container, follow, previous])
  useEffect(() => { if (follow && box.current) box.current.scrollTop = box.current.scrollHeight }, [text, follow])
  const lines = text.split('\n').filter(l => !filter || l.toLowerCase().includes(filter.toLowerCase()))

  return (
    <Box>
      <Box sx={{ display: 'flex', gap: 2, alignItems: 'center', flexWrap: 'wrap', mb: 2 }}>
        <TextField size='small' label={t('찾기', 'Find')} value={filter} onChange={e => setFilter(e.target.value)} />
        <FormControlLabel control={<Checkbox checked={follow} onChange={e => setFollow(e.target.checked)} />} label={t('계속 보기', 'Follow')} />
        <FormControlLabel control={<Checkbox checked={previous} onChange={e => setPrevious(e.target.checked)} />} label={t('재시작 전 로그', 'Before the restart')} />
        <Button size='small' onClick={() => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text])); a.download = `${pod.name}-${container}.log`; a.click(); URL.revokeObjectURL(a.href) }}>{t('받기', 'Download')}</Button>
      </Box>
      <Problem error={error} />
      <Box ref={box} component='pre' tabIndex={0} aria-label={t('로그', 'Logs')} sx={{ m: 0, p: 2, height: '60vh', overflow: 'auto', fontSize: 12, bgcolor: '#0c0c0c', color: '#ddd', borderRadius: 1, whiteSpace: 'pre-wrap', wordBreak: 'break-all' }}>{lines.join('\n') || t('로그가 없습니다.', 'No logs.')}</Box>
    </Box>
  )
}

function Files({ cluster, pod, container }: { cluster: Cluster; pod: Ref; container: string }) {
  const t = useT()
  const [path, setPath] = useState('/')
  const [rows, setRows] = useState<any[] | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  const url = (what: string, p: string) => `${BASE}/${cluster.id}/pod?${new URLSearchParams({ do: what, ns: pod.ns ?? '', pod: pod.name, container, path: p })}`
  const load = async (p: string) => {
    setBusy(true)
    setError(null)
    try { const r = await api<any>(url('files', p)); setRows(r.rows); setPath(p) } catch (e) { setError(e) } finally { setBusy(false) }
  }
  useEffect(() => { void load('/') }, [container]) // eslint-disable-line react-hooks/exhaustive-deps
  const join = (name: string) => `${path.replace(/\/+$/, '')}/${name}`
  const upload = async (f: File) => {
    setBusy(true)
    setError(null)
    try {
      if (f.size > 32 * 1024 * 1024) throw new Error(t('32MB 이하 파일만 올릴 수 있습니다.', 'Files up to 32 MB can be uploaded.'))
      const data = await new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1] ?? ''); r.onerror = () => rej(r.error); r.readAsDataURL(f) })
      await api(`${BASE}/${cluster.id}/pod`, { method: 'POST', body: JSON.stringify({ do: 'upload', ns: pod.ns, pod: pod.name, container, path: join(f.name), data }) })
      await load(path)
    } catch (e) { setError(e) } finally { setBusy(false) }
  }

  return (
    <Box>
      <Box sx={{ display: 'flex', gap: 2, alignItems: 'center', mb: 2 }}>
        <IconButton size='small' aria-label={t('위 폴더', 'Parent folder')} disabled={path === '/'} onClick={() => load(path.replace(/\/+$/, '').replace(/\/[^/]*$/, '') || '/')}><i className='ri-arrow-up-line' /></IconButton>
        <TextField size='small' fullWidth label={t('폴더', 'Folder')} value={path} onChange={e => setPath(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') void load(path) }} />
        <Button component='label' size='small' disabled={busy}>{t('올리기', 'Upload')}<input hidden type='file' onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void upload(f) }} /></Button>
      </Box>
      <Loading on={busy} />
      <Problem error={error} />
      {rows && <Rows rows={rows} keyOf={r => r.name} empty={t('빈 폴더입니다.', 'Empty folder.')} max='55vh' onPick={r => { if (r.dir || r.link) void load(join(r.name)) }} columns={[
        { head: t('이름', 'Name'), cell: r => <><i className={r.dir ? 'ri-folder-line' : r.link ? 'ri-link' : 'ri-file-line'} /> {r.name}</> }, { head: t('크기', 'Size'), cell: r => (r.dir ? '' : r.size.toLocaleString()) }, { head: t('권한', 'Mode'), cell: r => r.mode }, { head: t('바뀐 때', 'Changed'), cell: r => r.modified },
        { head: '', cell: r => !r.dir && <Button size='small' href={url('download', join(r.name))} onClick={e => e.stopPropagation()}>{t('받기', 'Download')}</Button> },
      ]} />}
    </Box>
  )
}

function DrainDialog({ id, name, onClose }: { id: string; name: string; onClose: () => void }) {
  const t = useT()
  const [state, setState] = useState<any>(null)
  const [running, setRunning] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const stop = useRef(false)
  useEffect(() => () => { stop.current = true }, [])
  const go = async (force: boolean) => {
    stop.current = false
    setRunning(true)
    setError(null)
    try {
      for (;;) {
        const r = await runAction(id, 'drain', { name, force })
        if (stop.current) return
        setState(r)
        if (r.done || r.needsForce) break
        await new Promise(res => setTimeout(res, 5000))
        if (stop.current) return
      }
    } catch (e) { if (!stop.current) setError(e) } finally { setRunning(false) }
  }
  const blocked = state?.needsForce

  return (
    <Drawer anchor='right' open onClose={onClose} slotProps={{ paper: { sx: { width: { xs: '100%', sm: 520 }, p: 6 } } }}>
      <Typography variant='h6'>{t(`${name} 비우기`, `Drain ${name}`)}</Typography>
      <Typography variant='body2' color='text.secondary' sx={{ my: 2 }}>{t('새 파드가 배치되지 않게 하고, 있는 파드를 다른 노드로 옮깁니다. 서비스가 허용한 만큼씩만 옮기므로 오래 걸릴 수 있습니다. 창을 닫으면 더 옮기지 않고, 배치 중지는 그대로 남습니다.', 'Stops new pods from landing here and moves the existing ones to other nodes, only as fast as the disruption budgets allow. Closing this panel stops the draining; the node stays cordoned.')}</Typography>
      <Loading on={running} />
      <Problem error={error} />
      {state?.done && <Alert severity='success'>{t('비웠습니다. 이제 서버를 정비해도 됩니다.', 'Drained. The server can be serviced now.')}</Alert>}
      {blocked && <Alert severity='warning' sx={{ mb: 2 }}>{t('아래 파드는 옮기면 데이터가 사라지거나 다시 만들어지지 않습니다.', 'Moving these pods loses their local data, or they are not created again.')}</Alert>}
      {(blocked ? state.blocked : state?.waiting ?? []).map((w: any) => <Typography key={w.pod} variant='body2'>{w.pod} — {w.why === 'unmanaged' ? t('다시 만들어지지 않음', 'not recreated') : w.why === 'local-data' ? t('임시 데이터 삭제', 'local data lost') : w.why === 'PodDisruptionBudget' ? t('서비스 유지를 위해 기다리는 중', 'waiting for the disruption budget') : w.why === 'Terminating' ? t('종료 중', 'stopping') : w.why}</Typography>)}
      <Box sx={{ display: 'flex', gap: 2, mt: 4 }}>
        {!state?.done && <Button variant='contained' color={blocked ? 'error' : 'primary'} disabled={running} onClick={() => go(!!blocked)}>{blocked ? t('그래도 비우기', 'Drain anyway') : t('비우기 시작', 'Start draining')}</Button>}
        <Button onClick={onClose}>{t('닫기', 'Close')}</Button>
      </Box>
    </Drawer>
  )
}

function Detail({ cluster, target, show, canManage, canExec, onClose, onChanged, onOpen }: { cluster: Cluster; target: Ref; show: string | null; canManage: boolean; canExec: boolean; onClose: () => void; onChanged: () => void; onOpen: (r: Ref) => void }) {
  const t = useT()
  const ago = useAgo()
  const { data: d, error, isLoading, mutate } = useView(cluster.id, 'object', { kind: target.kind, ns: target.ns, name: target.name }, 15_000)
  const kind = d?.kind ?? target.kind
  const rolls = ['Deployment', 'StatefulSet', 'DaemonSet'].includes(kind)
  const [picked, setTab] = useState(show ?? 'info')
  const [container, setContainer] = useState('')
  const [ask, setAsk] = useState<null | 'restart' | 'scale' | 'remove' | 'rollback' | 'key' | 'run' | 'suspend' | 'cordon'>(null)
  const [n, setN] = useState('1')
  const [revision, setRevision] = useState<any>(null)
  const [key, setKey] = useState({ key: '', value: '' })
  const [edit, setEdit] = useState(false)
  const [drain, setDrain] = useState(false)
  // 주소로 받은 탭은 볼 수 있는 것만 (파드 안 보기는 권한이 있을 때)
  const tab = picked === 'logs' && !(kind === 'Pod' && canExec) ? 'info' : picked
  const history = useView(cluster.id, tab === 'history' ? 'history' : null, { kind, ns: target.ns, name: target.name })
  const at = { kind: target.kind, ns: target.ns, name: target.name }
  const where = [target.ns, target.name].filter(Boolean).join('/')
  const done = async () => { await mutate(); onChanged() }
  const c = container || d?.containers?.[0] || ''
  const tabs = [['info', t('정보', 'Details')], ['yaml', 'YAML'], ...(rolls ? [['history', t('배포 이력', 'History')]] : []), ...(kind === 'Pod' && canExec ? [['logs', t('로그', 'Logs')], ...(cluster.readOnly ? [] : [['shell', t('터미널', 'Terminal')], ['files', t('파일', 'Files')]])] : [])]

  return (
    <Drawer anchor='right' open onClose={onClose} slotProps={{ paper: { sx: { width: { xs: '100%', md: '70vw' }, maxWidth: 1200, p: 6 } } }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 2 }}><Box sx={{ flex: 1, minWidth: 0 }}><Typography variant='caption' color='text.secondary'>{kind}{target.ns ? ` · ${target.ns}` : ''}</Typography><Typography variant='h6' noWrap>{target.name}</Typography></Box><IconButton aria-label={t('닫기', 'Close')} onClick={onClose}><i className='ri-close-line' /></IconButton></Box>
      <Loading on={isLoading} />
      <Problem error={error} />
      {canManage && d && (
        <Box sx={{ display: 'flex', gap: 2, flexWrap: 'wrap', my: 2 }}>
          {rolls && <Button size='small' variant='outlined' onClick={() => setAsk('restart')}>{t('다시 시작', 'Restart')}</Button>}
          {['Deployment', 'StatefulSet', 'ReplicaSet'].includes(kind) && <Button size='small' variant='outlined' onClick={() => { setN(String(d.replicas ?? 1)); setAsk('scale') }}>{t('개수 조절', 'Scale')}</Button>}
          {kind === 'CronJob' && <><Button size='small' variant='outlined' onClick={() => setAsk('run')}>{t('지금 실행', 'Run now')}</Button><Button size='small' variant='outlined' onClick={() => setAsk('suspend')}>{d.suspended ? t('예약 다시 켜기', 'Resume') : t('예약 멈추기', 'Suspend')}</Button></>}
          {kind === 'Node' && <><Button size='small' variant='outlined' onClick={() => setAsk('cordon')}>{d.unschedulable ? t('배치 다시 허용', 'Uncordon') : t('배치 중지', 'Cordon')}</Button><Button size='small' variant='outlined' color='warning' onClick={() => setDrain(true)}>{t('비우기', 'Drain')}</Button></>}
          {kind === 'Secret' && <Button size='small' variant='outlined' onClick={() => setAsk('key')}>{t('값 바꾸기', 'Set key')}</Button>}
          {kind !== 'Secret' && <Button size='small' variant='outlined' onClick={() => setEdit(true)}>{t('YAML 편집', 'Edit YAML')}</Button>}
          {kind !== 'Node' && <Button size='small' variant='outlined' color='error' onClick={() => setAsk('remove')}>{t('삭제', 'Delete')}</Button>}
        </Box>
      )}
      <Tabs value={tab} onChange={(_, v) => setTab(v)} variant='scrollable' sx={{ borderBottom: 1, borderColor: 'divider', mb: 4 }}>{tabs.map(([v, label]) => <Tab key={v} value={v} label={label} />)}</Tabs>
      {d?.containers?.length > 1 && ['logs', 'shell', 'files'].includes(tab) && <TextField select size='small' label={t('컨테이너', 'Container')} value={c} onChange={e => setContainer(e.target.value)} slotProps={{ select: { native: true } }} sx={{ mb: 2 }}>{d.containers.map((x: string) => <option key={x} value={x}>{x}</option>)}</TextField>}
      {d && tab === 'info' && (
        <Box>
          <Typography variant='body2' color='text.secondary'>{t('만든 때', 'Created')} {ago(d.createdAt)}</Typography>
          {d.owner && target.ns && <Button size='small' onClick={() => onOpen({ kind: d.owner.kind, ns: target.ns, name: d.owner.name })}>{d.owner.kind} {d.owner.name}</Button>}
          {d.secretKeys && <Typography variant='body2' sx={{ my: 2 }}>{t('들어 있는 값 (내용은 보여 주지 않습니다)', 'Keys (values are never shown)')}: {d.secretKeys.join(', ') || '—'}</Typography>}
          {d.pods.length > 0 && <><Typography variant='subtitle2' sx={{ mt: 4 }}>{t('파드', 'Pods')}</Typography><Rows rows={d.pods as any[]} keyOf={r => r.name} empty='' max={260} onPick={r => onOpen({ kind: 'Pod', ns: target.ns, name: r.name })} columns={[{ head: t('이름', 'Name'), cell: r => r.name }, { head: t('상태', 'State'), cell: r => <State level={r.level}>{r.phase}</State> }, { head: t('준비', 'Ready'), cell: r => r.ready }, { head: t('재시작', 'Restarts'), cell: r => r.restarts }, { head: t('노드', 'Node'), cell: r => r.node }]} /></>}
          <Typography variant='subtitle2' sx={{ mt: 4 }}>{t('이벤트', 'Events')}</Typography>
          <Rows rows={d.events as any[]} keyOf={(_, i) => String(i)} empty={t('최근 이벤트가 없습니다.', 'No recent events.')} max={320} columns={[{ head: t('언제', 'When'), cell: r => ago(r.at) }, { head: t('이유', 'Reason'), cell: r => <State level={r.type === 'Warning' ? 'warn' : 'ok'}>{r.reason}{r.count > 1 ? ` ×${r.count}` : ''}</State> }, { head: t('내용', 'Message'), cell: r => r.message }]} />
        </Box>
      )}
      {d && tab === 'yaml' && <Box component='pre' sx={{ m: 0, p: 2, fontSize: 12, overflow: 'auto', maxHeight: '70vh', bgcolor: 'action.hover', borderRadius: 1 }}>{d.yaml}</Box>}
      {tab === 'history' && <Box><Loading on={history.isLoading} /><Problem error={history.error} />{history.data?.revisions.map((r: any) => (
        <Box key={r.revision} sx={{ border: 1, borderColor: 'divider', borderRadius: 1, p: 3, mb: 2 }}>
          <Box sx={{ display: 'flex', gap: 2, alignItems: 'center' }}><Typography sx={{ flex: 1 }} fontWeight={600}>{t(`개정 ${r.revision}`, `Revision ${r.revision}`)}{r.current ? t(' (지금)', ' (current)') : ''} · {ago(r.createdAt)}</Typography>{canManage && !r.current && <Button size='small' onClick={() => { setRevision(r); setAsk('rollback') }}>{t('이 개정으로 되돌리기', 'Roll back to this')}</Button>}</Box>
          <Typography variant='body2' color='text.secondary'>{r.images.join(', ')}{r.cause ? ` · ${r.cause}` : ''}</Typography>
          {r.changed.length > 0 && <Box sx={{ mt: 2 }}><DiffView lines={r.changed} /></Box>}
        </Box>
      ))}</Box>}
      {d && c && tab === 'logs' && <Logs key={c} cluster={cluster} pod={target} container={c} />}
      {d && c && tab === 'shell' && <PodTerminal key={c} clusterId={cluster.id} ns={target.ns!} pod={target.name} container={c} />}
      {d && c && tab === 'files' && <Files key={c} cluster={cluster} pod={target} container={c} />}

      {ask === 'restart' && <Confirm title={t('다시 시작', 'Restart')} text={t('파드를 하나씩 새로 만듭니다. 여러 개로 늘려 둔 서비스는 끊기지 않습니다.', 'Pods are replaced one after another. Replicated services keep running.')} button={t('다시 시작', 'Restart')} onClose={() => setAsk(null)} onRun={async () => { await runAction(cluster.id, 'restart', at); await done() }} />}
      {ask === 'scale' && <Confirm title={t('개수 조절', 'Scale')} text={Number(n) === 0 ? t('0 으로 하면 서비스가 멈춥니다.', 'With 0 the service stops.') : undefined} button={t('적용', 'Apply')} onClose={() => setAsk(null)} onRun={async () => { await runAction(cluster.id, 'scale', { ...at, replicas: Number(n) }); await done() }}><TextField size='small' type='number' label={t('파드 개수', 'Pods')} value={n} onChange={e => setN(e.target.value)} slotProps={{ htmlInput: { min: 0, max: 1000 } }} sx={{ mt: 2 }} /></Confirm>}
      {ask === 'rollback' && <Confirm title={t(`개정 ${revision.revision} 으로 되돌리기`, `Roll back to revision ${revision.revision}`)} text={revision.images.join('\n')} button={t('되돌리기', 'Roll back')} onClose={() => setAsk(null)} onRun={async () => { await runAction(cluster.id, 'rollback', { ...at, revision: revision.revision }); await done(); await history.mutate() }} />}
      {ask === 'run' && <Confirm title={t('지금 실행', 'Run now')} text={t('예약과 별개로 한 번 실행합니다.', 'Runs once, apart from the schedule.')} button={t('실행', 'Run')} onClose={() => setAsk(null)} onRun={async () => { await runAction(cluster.id, 'runNow', { ns: target.ns, name: target.name }); await done() }} />}
      {ask === 'suspend' && <Confirm title={d.suspended ? t('예약 다시 켜기', 'Resume') : t('예약 멈추기', 'Suspend')} button={t('적용', 'Apply')} onClose={() => setAsk(null)} onRun={async () => { await runAction(cluster.id, 'suspend', { ...at, on: !d.suspended }); await done() }} />}
      {ask === 'cordon' && <Confirm title={d.unschedulable ? t('배치 다시 허용', 'Uncordon') : t('배치 중지', 'Cordon')} text={d.unschedulable ? undefined : t('도는 파드는 그대로 두고 새 파드만 배치되지 않게 합니다.', 'Running pods stay; no new pods land on this node.')} button={t('적용', 'Apply')} onClose={() => setAsk(null)} onRun={async () => { await runAction(cluster.id, 'cordon', { name: target.name, on: !d.unschedulable }); await done() }} />}
      {ask === 'remove' && <Confirm danger typed={kind === 'Pod' ? undefined : target.name} title={t(`${kind} 삭제 — ${where}`, `Delete ${kind} — ${where}`)} text={kind === 'Pod' ? t(`"${where}" 파드를 삭제할까요? 관리하는 워크로드가 있으면 새 파드가 만들어집니다.`, `Delete the pod "${where}"? If a workload manages it, a new pod is created.`) : t('이 자원이 만든 것도 함께 지워집니다. 되돌릴 수 없습니다.', 'What this object created is deleted with it. This cannot be undone.')} button={t('삭제', 'Delete')} onClose={() => setAsk(null)} onRun={async () => { await runAction(cluster.id, 'remove', at); onChanged(); onClose() }} />}
      {ask === 'key' && <Confirm title={t('시크릿 값 바꾸기', 'Set a key of the Secret')} text={t('이 시크릿을 쓰는 파드는 다시 시작해야 새 값을 읽는 경우가 많습니다.', 'Pods that use this Secret often need a restart to read the new value.')} button={t('저장', 'Save')} onClose={() => setAsk(null)} onRun={async () => { await runAction(cluster.id, 'secretKey', { ns: target.ns, name: target.name, ...key }); setKey({ key: '', value: '' }); await done() }}><TextField size='small' fullWidth sx={{ my: 2 }} label={t('이름', 'Key')} value={key.key} onChange={e => setKey({ ...key, key: e.target.value })} /><TextField size='small' fullWidth type='password' autoComplete='new-password' label={t('새 값', 'New value')} value={key.value} onChange={e => setKey({ ...key, value: e.target.value })} /></Confirm>}
      {edit && <YamlDialog clusterId={cluster.id} initial={d.yaml} onClose={changed => { setEdit(false); if (changed) void done() }} />}
      {drain && <DrainDialog id={cluster.id} name={target.name} onClose={() => { setDrain(false); void done() }} />}
    </Drawer>
  )
}

export default function ResourcesPanel({ cluster, canManage, canExec, go }: PanelProps) {
  const t = useT()
  const q = useSearchParams()
  const [kind, ns, name] = [q.get('kind') || 'Pod', q.get('ns') || '', q.get('name') || '']
  const [find, setFind] = useState('')
  const [pages, setPages] = useState<string[]>([])
  const [apply, setApply] = useState(false)
  const kinds = useView(cluster.id, 'kinds')
  const next = pages[pages.length - 1]
  const { data: d, error, isLoading, mutate } = useView(cluster.id, 'list', { kind, ns, next }, pages.length ? 0 : 15_000)
  const open = (p: Partial<{ kind: string; ns: string; name: string }>) => { const v = { kind, ns, ...p }; go('resources', Object.fromEntries(Object.entries(v).filter(([, x]) => x)) as Record<string, string>) }
  const options = [...(kinds.data?.builtin ?? []).map((k: any) => ({ key: k.key, group: t('기본 자원', 'Built in') })), ...(kinds.data?.custom ?? []).map((k: any) => ({ key: k.key, group: k.group }))]
  const shown = (d?.columns ?? []).map((c: any, i: number) => ({ ...c, i })).filter((c: any) => !c.wide)
  const rows = (d?.rows ?? []).filter((r: any) => !find || [r.name, r.namespace, ...r.cells].some((x: any) => String(x ?? '').toLowerCase().includes(find.toLowerCase())))
  const current = options.find(o => o.key === kind) ?? { key: kind, group: '' }

  return (
    <Box>
      <Box sx={{ display: 'flex', gap: 3, flexWrap: 'wrap', mb: 2 }}>
        <Autocomplete size='small' sx={{ width: 320 }} disableClearable options={options} groupBy={o => o.group} getOptionLabel={o => o.key.split('.')[0]} isOptionEqualToValue={(a, b) => a.key === b.key} value={current} onChange={(_, v) => { setPages([]); go('resources', { kind: v.key, ...(ns ? { ns } : {}) }) }} renderInput={p => <TextField {...p} label={t('종류', 'Kind')} />} />
        <NamespacePick id={cluster.id} value={ns} onChange={v => { setPages([]); go('resources', { kind, ...(v ? { ns: v } : {}) }) }} />
        <TextField size='small' label={t('찾기', 'Find')} value={find} onChange={e => setFind(e.target.value)} />
        <Box sx={{ flex: 1 }} />
        {canManage && <Button variant='outlined' onClick={() => setApply(true)}>{t('YAML 적용', 'Apply YAML')}</Button>}
      </Box>
      <Loading on={isLoading} />
      <Problem error={error} />
      {d && <Rows rows={rows as any[]} keyOf={r => `${r.namespace}/${r.name}`} empty={t('자원이 없습니다.', 'Nothing here.')} max='65vh' onPick={r => open({ ns: r.namespace ?? '', name: r.name })} columns={[...(d.namespaced && !ns ? [{ head: t('네임스페이스', 'Namespace'), cell: (r: any) => r.namespace }] : []), ...shown.map((c: any) => ({ head: HEAD[c.name] ? t(HEAD[c.name], c.name) : c.name, cell: (r: any) => <Cell head={c.name} text={r.cells[c.i]} done={r.cells.includes('Completed')} /> }))]} />}
      {(d?.next || pages.length > 0) && <Box sx={{ display: 'flex', gap: 2, mt: 2 }}><Button disabled={!pages.length} onClick={() => setPages(pages.slice(0, -1))}>{t('이전', 'Previous')}</Button><Button disabled={!d?.next} onClick={() => setPages([...pages, d.next])}>{t('다음 500개', 'Next 500')}</Button></Box>}
      {name && <Detail key={`${kind}/${ns}/${name}`} cluster={cluster} target={{ kind, ns: ns || null, name }} show={q.get('show')} canManage={canManage} canExec={canExec} onClose={() => open({ name: '' })} onChanged={() => void mutate()} onOpen={r => open({ kind: r.kind, ns: r.ns ?? '', name: r.name })} />}
      {apply && <YamlDialog clusterId={cluster.id} ns={ns} onClose={changed => { setApply(false); if (changed) void mutate() }} />}
    </Box>
  )
}
