'use client'

// MOAVI 쿠버네티스 — 앱, 네임스페이스
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useState } from 'react'

import { Box, Button, Checkbox, Dialog, DialogContent, FormControlLabel, MenuItem, TextField, Typography } from '@mui/material'

import AppDialogTitle from '@/components/ui/AppDialogTitle'

import type { PanelProps } from './MoaviKube'
import { Confirm, Dot, Loading, Problem, Rows, runAction, Section, State, Tags, useAgo, useT, useView } from './shared'

const ORDER = ['Ingress', 'Service', 'CronJob', 'Deployment', 'StatefulSet', 'DaemonSet', 'Job', 'Pod', 'PersistentVolumeClaim']
const COLUMN: Record<string, number> = { Ingress: 0, Service: 1, CronJob: 1, Deployment: 2, StatefulSet: 2, DaemonSet: 2, Job: 2, Pod: 3, PersistentVolumeClaim: 4 }

/** 왼쪽에서 오른쪽으로: 외부 주소 → 서비스 → 워크로드 → 파드 → 디스크 */
export function Graph({ graph, only, onPick }: { graph: { nodes: any[]; edges: [string, string][] }; only?: string[]; onPick: (n: any) => void }) {
  const [W, H, GAP] = [210, 44, 12]
  const keep = only ? new Set(only) : null
  const columns: any[][] = [[], [], [], [], []]
  for (const n of [...graph.nodes].sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind) || a.name.localeCompare(b.name))) if (!keep || keep.has(n.id)) columns[COLUMN[n.kind] ?? 2].push(n)
  const used = columns.filter(c => c.length)
  const at = new Map<string, { x: number; y: number }>()
  used.forEach((c, x) => c.forEach((n, y) => at.set(n.id, { x: x * (W + 60), y: y * (H + GAP) })))
  const height = Math.max(1, ...used.map(c => c.length)) * (H + GAP)

  return (
    <Box sx={{ overflow: 'auto', maxHeight: 560 }}>
      <svg width={used.length * (W + 60)} height={height} role='img' aria-label='graph' style={{ display: 'block' }}>
        {graph.edges.map(([a, b]) => { const [p, q] = [at.get(a), at.get(b)]; return p && q ? <path key={`${a}|${b}`} d={`M${p.x + W},${p.y + H / 2} C${p.x + W + 30},${p.y + H / 2} ${q.x - 30},${q.y + H / 2} ${q.x},${q.y + H / 2}`} fill='none' stroke='currentColor' opacity={0.3} /> : null })}
        {used.flat().map(n => { const p = at.get(n.id)!; return (
          <foreignObject key={n.id} x={p.x} y={p.y} width={W} height={H}>
            <Box component='button' type='button' onClick={() => onPick(n)} title={`${n.kind} ${n.name}`} sx={{ width: '100%', height: H, px: 2, textAlign: 'left', color: 'text.primary', bgcolor: 'background.paper', border: 1, borderColor: 'divider', borderRadius: 1, cursor: 'pointer', font: 'inherit', '&:hover': { borderColor: 'primary.main' } }}>
              <Typography variant='caption' color='text.secondary' noWrap component='div' sx={{ lineHeight: 1.3 }}><Dot level={n.level} /> {n.kind}{n.note ? ` · ${n.note}` : ''}</Typography>
              <Typography variant='body2' noWrap sx={{ lineHeight: 1.3 }}>{n.name}</Typography>
            </Box>
          </foreignObject>
        ) })}
      </svg>
    </Box>
  )
}

export function useNamespaces(id: string) {
  return (useView(id, 'namespaces').data?.rows ?? []).map((r: any) => r.name as string)
}
export function NamespacePick({ id, value, onChange, all = true }: { id: string; value: string; onChange: (v: string) => void; all?: boolean }) {
  const t = useT()
  const names = useNamespaces(id)

  return (
    <TextField select size='small' label={t('네임스페이스', 'Namespace')} value={names.includes(value) || (all && !value) ? value : ''} onChange={e => onChange(e.target.value)} sx={{ minWidth: 190 }} slotProps={{ select: { displayEmpty: all }, inputLabel: { shrink: true } }}>
      {all && <MenuItem value=''>{t('전체', 'All')}</MenuItem>}
      {names.map((n: string) => <MenuItem key={n} value={n}>{n}</MenuItem>)}
    </TextField>
  )
}

export function AppsPanel({ cluster, go }: PanelProps) {
  const t = useT()
  const [ns, setNs] = useState('')
  const [open, setOpen] = useState<any>(null)
  const { data, error, isLoading } = useView(cluster.id, 'apps', { ns }, 30_000)
  const graph = useView(cluster.id, open ? 'graph' : null, { ns: open?.namespace })

  return (
    <Box>
      <NamespacePick id={cluster.id} value={ns} onChange={setNs} />
      <Loading on={isLoading} />
      <Problem error={error} />
      {data && <Rows rows={data.apps as any[]} keyOf={r => r.key} empty={t('앱이 없습니다.', 'No apps.')} onPick={setOpen} max='70vh'
        columns={[
          { head: t('앱', 'App'), cell: r => <State level={r.level}><b>{r.name}</b></State> }, { head: t('네임스페이스', 'Namespace'), cell: r => r.namespace }, { head: t('버전', 'Version'), cell: r => r.version }, { head: t('관리 도구', 'Managed by'), cell: r => r.manager || '—' },
          { head: t('워크로드 / 파드', 'Workloads / pods'), cell: r => `${r.workloads} / ${r.pods}` }, { head: t('외부 주소', 'Address'), cell: r => r.hosts.join(', ') || '—' },
        ]} />}
      {open && (
        <Dialog open onClose={() => setOpen(null)} maxWidth='xl' fullWidth>
          <AppDialogTitle onClose={() => setOpen(null)}>{open.name} · {open.namespace}</AppDialogTitle>
          <DialogContent><Loading on={graph.isLoading} /><Problem error={graph.error} />{graph.data && <Graph graph={graph.data} only={open.members} onPick={n => go('resources', { kind: n.kind, ns: n.namespace, name: n.name })} />}</DialogContent>
        </Dialog>
      )}
    </Box>
  )
}

function NamespaceDialog({ id, row, onClose }: { id: string; row: any | null; onClose: (changed: boolean) => void }) {
  const t = useT()
  const mine = row?.quotas.find((q: any) => q.name === 'moavi-quota')?.hard ?? {}
  const [name, setName] = useState(row?.name ?? '')
  const [level, setLevel] = useState(row?.level ?? 'baseline')
  const [quota, setQuota] = useState({ cpu: mine['requests.cpu'] ?? '', memory: mine['requests.memory'] ?? '', pods: mine.pods ?? '', storage: mine['requests.storage'] ?? '' })

  return (
    <Confirm title={row ? t(`${row.name} 설정`, `${row.name} settings`) : t('네임스페이스 만들기', 'Create a namespace')} button={row ? t('저장', 'Save') : t('만들기', 'Create')} onClose={() => onClose(false)}
      onRun={async () => { await runAction(id, 'namespace', { name, level, quota, create: !row }); onClose(true) }}>
      <Box sx={{ display: 'grid', gap: 4, mt: 2 }}>
        {!row && <TextField size='small' label={t('이름 (영문 소문자·숫자·-)', 'Name (a-z, 0-9, -)')} value={name} onChange={e => setName(e.target.value)} />}
        <TextField select size='small' label={t('파드 보안 수준', 'Pod security level')} value={level} onChange={e => setLevel(e.target.value)} slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }} helperText={t('수준을 올려도 이미 도는 파드는 멈추지 않지만, 다시 만들어질 때 거부될 수 있습니다.', 'Running pods keep running when the level is raised, but may be refused when they are created again.')}>
          <MenuItem value=''>{t('정하지 않음', 'Not set')}</MenuItem><MenuItem value='privileged'>{t('제한 없음 (privileged)', 'No limits (privileged)')}</MenuItem><MenuItem value='baseline'>{t('기본 (baseline)', 'Basic (baseline)')}</MenuItem><MenuItem value='restricted'>{t('엄격 (restricted)', 'Strict (restricted)')}</MenuItem>
        </TextField>
        <Typography variant='body2' color='text.secondary'>{t('할당량 (비우면 제한 없음)', 'Quota (empty: no limit)')}</Typography>
        <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 3 }}>
          {([['cpu', 'CPU', '4'], ['memory', t('메모리', 'Memory'), '8Gi'], ['pods', t('파드 수', 'Pods'), '50'], ['storage', t('디스크', 'Storage'), '100Gi']] as const).map(([key, label, hint]) => <TextField key={key} size='small' label={label} placeholder={hint} value={quota[key]} onChange={e => setQuota({ ...quota, [key]: e.target.value.trim() })} />)}
        </Box>
      </Box>
    </Confirm>
  )
}

const ROLES: Record<string, [string, string]> = { view: ['보기', 'View'], edit: ['개발', 'Develop'], admin: ['관리', 'Manage'] }
const WHO: Record<string, [string, string]> = { User: ['사용자', 'User'], Group: ['그룹', 'Group'], Access: ['개인 접속 계정', 'Personal access'], ServiceAccount: ['서비스 계정', 'Service account'] }

/** 프로젝트(네임스페이스) 구성원: 누가 어떤 역할로 이 안을 다루는지 */
function Members({ id, ns, canManage, onClose }: { id: string; ns: string; canManage: boolean; onClose: () => void }) {
  const t = useT()
  const { data, error, isLoading, mutate } = useView(id, 'members', { ns })
  const [kind, setKind] = useState('User')
  const [who, setWho] = useState('')
  const [role, setRole] = useState('edit')
  const [busy, setBusy] = useState(false)
  const [fail, setFail] = useState<unknown>(null)
  const change = async (v: { kind: string; who: string; role: string; on: boolean }) => {
    setBusy(true); setFail(null)
    try { await runAction(id, 'member', { ns, ...v }); if (v.on) setWho(''); await mutate() } catch (e) { setFail(e) } finally { setBusy(false) }
  }
  const rows = (data?.rows ?? []) as any[]
  const accounts = (data?.accounts ?? []) as string[]

  return (
    <Dialog open onClose={busy ? undefined : onClose} maxWidth='md' fullWidth>
      <AppDialogTitle onClose={busy ? undefined : onClose} icon={<i className='ri-team-line' />}>{t(`${ns} 구성원`, `Members of ${ns}`)}</AppDialogTitle>
      <DialogContent>
        <Loading on={isLoading || busy} />
        <Problem error={error ?? fail} />
        <Typography variant='body2' color='text.secondary' sx={{ mb: 3 }}>{t('보기는 읽기만, 개발은 앱을 배포·수정, 관리는 이 네임스페이스 안의 권한까지 다룹니다. 사용자·그룹 이름은 클러스터의 로그인(OIDC 등)이 알려 주는 이름입니다.', 'View reads only, Develop deploys and changes apps, Manage also handles rights inside this namespace. User and group names are the ones the cluster login (OIDC etc.) reports.')}</Typography>
        <Rows rows={rows} keyOf={(r, i) => `${r.binding}/${r.kind}/${r.name}/${i}`} empty={t('아직 구성원이 없습니다.', 'No members yet.')} columns={[
          { head: t('구성원', 'Member'), cell: r => r.name }, { head: t('종류', 'Kind'), cell: r => t(...(WHO[r.access ? 'Access' : r.kind] ?? [r.kind, r.kind])) },
          { head: t('역할', 'Role'), cell: r => (ROLES[r.role] ? t(...ROLES[r.role]) : r.role) }, { head: t('연결 이름', 'Binding'), cell: r => r.binding },
          { head: '', cell: r => canManage && r.ours && (r.kind !== 'ServiceAccount' || r.access) ? <Button size='small' color='error' disabled={busy} aria-label={t(`${r.name} 빼기`, `Remove ${r.name}`)} onClick={() => void change({ kind: r.access ? 'Access' : r.kind, who: r.name, role: r.role, on: false })}>{t('빼기', 'Remove')}</Button> : null },
        ]} />
        {canManage && <Box sx={{ display: 'flex', gap: 3, mt: 4, alignItems: 'center', flexWrap: 'wrap' }}>
          <TextField select size='small' sx={{ width: 170 }} label={t('종류', 'Kind')} value={kind} onChange={e => { setKind(e.target.value); setWho('') }}>{['User', 'Group', 'Access'].map(x => <MenuItem key={x} value={x} disabled={x === 'Access' && !accounts.length}>{t(...WHO[x])}</MenuItem>)}</TextField>
          {kind === 'Access' ? <TextField select size='small' sx={{ width: 240 }} label={t('계정', 'Account')} value={who} onChange={e => setWho(e.target.value)}>{accounts.map(a => <MenuItem key={a} value={a}>{a}</MenuItem>)}</TextField>
            : <TextField size='small' sx={{ width: 240 }} label={kind === 'User' ? t('사용자 이름', 'User name') : t('그룹 이름', 'Group name')} value={who} onChange={e => setWho(e.target.value)} />}
          <TextField select size='small' sx={{ width: 130 }} label={t('역할', 'Role')} value={role} onChange={e => setRole(e.target.value)}>{Object.entries(ROLES).map(([k, v]) => <MenuItem key={k} value={k}>{t(...v)}</MenuItem>)}</TextField>
          <Button variant='contained' disabled={busy || !who.trim()} onClick={() => void change({ kind, who: who.trim(), role, on: true })}>{t('더하기', 'Add')}</Button>
        </Box>}
      </DialogContent>
    </Dialog>
  )
}

export function NamespacesPanel({ cluster, canManage }: PanelProps) {
  const t = useT()
  const ago = useAgo()
  const { data, error, isLoading, mutate } = useView(cluster.id, 'namespaces')
  const [edit, setEdit] = useState<any>(undefined)
  const [remove, setRemove] = useState<any>(null)
  const [isolate, setIsolate] = useState<any>(null)
  const [people, setPeople] = useState<string | null>(null)
  const [on, setOn] = useState(true)
  const own = /^(default|kube-system|kube-public|kube-node-lease)$/

  return (
    <Section title={t('네임스페이스', 'Namespaces')} action={canManage && <Button size='small' variant='contained' onClick={() => setEdit(null)}>{t('만들기', 'Create')}</Button>}>
      <Loading on={isLoading} />
      <Problem error={error} />
      {data && <Rows rows={data.rows as any[]} keyOf={r => r.name} empty='—' max='70vh' columns={[
        { head: t('이름', 'Name'), cell: r => <State level={r.phase === 'Active' ? 'ok' : 'warn'}>{r.name}</State> }, { head: t('파드', 'Pods'), cell: r => r.pods }, { head: t('파드 보안', 'Pod security'), cell: r => r.level || t('정하지 않음', 'Not set') },
        { head: t('할당량 사용', 'Quota use'), cell: r => <Tags items={r.quotas.flatMap((q: any) => Object.entries(q.hard).map(([k, v]) => `${k.replace('requests.', '')} ${q.used[k] ?? 0}/${v}`))} /> }, { head: t('만든 때', 'Created'), cell: r => ago(r.createdAt) },
        ...(canManage ? [{ head: '', cell: (r: any) => <Box sx={{ whiteSpace: 'nowrap' }}><Button size='small' onClick={() => setPeople(r.name)}>{t('구성원', 'Members')}</Button><Button size='small' onClick={() => setEdit(r)}>{t('설정', 'Settings')}</Button><Button size='small' onClick={() => { setOn(true); setIsolate(r) }}>{t('접근 제한', 'Isolation')}</Button><Button size='small' color='error' disabled={own.test(r.name)} onClick={() => setRemove(r)}>{t('삭제', 'Delete')}</Button></Box> }] : []),
      ]} />}
      {people && <Members id={cluster.id} ns={people} canManage={canManage} onClose={() => setPeople(null)} />}
      {edit !== undefined && <NamespaceDialog id={cluster.id} row={edit} onClose={changed => { setEdit(undefined); if (changed) void mutate() }} />}
      {remove && <Confirm danger typed={remove.name} title={t('네임스페이스 삭제', 'Delete the namespace')} text={t(`${remove.name} 안의 파드 ${remove.pods}개와 설정, 시크릿, 볼륨 요청이 모두 지워집니다. 되돌릴 수 없습니다.`, `The ${remove.pods} pod(s), configuration, secrets and volume claims of ${remove.name} are all deleted. This cannot be undone.`)} button={t('삭제', 'Delete')} onClose={() => setRemove(null)} onRun={async () => { await runAction(cluster.id, 'remove', { kind: 'Namespace', name: remove.name }); await mutate() }} />}
      {isolate && <Confirm title={t(`${isolate.name} 접근 제한`, `Isolate ${isolate.name}`)} button={t('적용', 'Apply')} onClose={() => setIsolate(null)} onRun={() => runAction(cluster.id, 'isolate', { ns: isolate.name, on })}
        text={t('다른 네임스페이스와 외부에서 이 네임스페이스의 파드로 들어오는 접속을 막습니다. 외부 주소(Ingress)로 공개한 서비스도 끊깁니다. 나가는 접속은 막지 않습니다.', 'Blocks connections into the pods of this namespace from other namespaces and from outside. Services published through an Ingress are cut off too. Outgoing connections are not blocked.')}>
        <FormControlLabel control={<Checkbox checked={on} onChange={e => setOn(e.target.checked)} />} label={t('제한 켜기 (끄면 MOAVI 가 만든 제한을 없앰)', 'Turn isolation on (off removes the rule MOAVI made)')} />
      </Confirm>}
    </Section>
  )
}
