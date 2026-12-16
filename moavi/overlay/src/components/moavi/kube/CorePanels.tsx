'use client'

// MOAVI 쿠버네티스 — 개요, 서버 연결, 앱, 네임스페이스
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useState } from 'react'

import Link from 'next/link'
import useSWR from 'swr'
import { Alert, Box, Button, Checkbox, Chip, Dialog, DialogContent, FormControlLabel, MenuItem, TextField, Typography } from '@mui/material'

import AppDialogTitle from '@/components/ui/AppDialogTitle'

import type { PanelProps } from './MoaviKube'
import { api, BASE, Confirm, cores, Dot, Loading, Meter, Problem, Rows, runAction, Section, size, State, Tags, useAgo, useT, useView, type ApiError } from './shared'

export function OverviewPanel({ cluster, go }: PanelProps) {
  const t = useT()
  const ago = useAgo()
  const { data: d, error, isLoading } = useView(cluster.id, 'overview', {}, 30_000)
  const expires = d?.accessExpires ? Math.floor((Date.parse(d.accessExpires) - Date.now()) / 86_400_000) : null

  return (
    <Box>
      <Loading on={isLoading} />
      <Problem error={error} />
      {expires !== null && expires < 30 && <Alert severity={expires < 7 ? 'error' : 'warning'} sx={{ mb: 2 }}>{t(`MOAVI 가 쓰는 접속 인증서가 ${expires}일 뒤 만료됩니다. 설정에서 접속 정보를 바꾸세요.`, `The certificate MOAVI uses expires in ${expires} day(s). Replace the credentials under Settings.`)}</Alert>}
      {d && (
        <>
          <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 2, mb: 2 }}>
            {([[t('노드', 'Nodes'), `${d.nodes.filter((n: any) => n.status === 'Ready').length}/${d.nodes.length}`], [t('파드 (정상/전체)', 'Pods (healthy/all)'), `${d.counts.running}/${d.counts.pods}`], [t('워크로드', 'Workloads'), d.counts.workloads], [t('네임스페이스', 'Namespaces'), d.counts.namespaces], [t('볼륨', 'Volumes'), d.counts.volumes]] as const).map(([label, value]) => (
              <Box key={label} sx={{ border: 1, borderColor: 'divider', borderRadius: 1, p: 1.5 }}><Typography variant='caption' color='text.secondary'>{label}</Typography><Typography variant='h5'>{value}</Typography></Box>
            ))}
          </Box>
          <Section title={t(`확인이 필요한 것 ${d.problems.length}개`, `${d.problems.length} thing(s) to look at`)}>
            <Rows rows={d.problems as any[]} keyOf={(_, i) => String(i)} empty={t('문제가 없습니다.', 'Nothing is wrong.')} max={320} onPick={r => go('resources', { kind: r.kind, name: r.name, ...(r.namespace ? { ns: r.namespace } : {}) })}
              columns={[
                { head: t('상태', 'State'), cell: r => <State level={r.level}>{r.reason}{r.count > 1 ? ` ×${r.count}` : ''}</State> }, { head: t('대상', 'Object'), cell: r => `${r.kind} ${r.namespace ? `${r.namespace}/` : ''}${r.name}` },
                { head: t('내용', 'Message'), cell: r => <Typography variant='body2' color='text.secondary' noWrap title={r.message}>{r.message}</Typography> }, { head: t('언제부터', 'Since'), cell: r => ago(r.since) },
              ]} />
          </Section>
          <Section title={t('노드', 'Nodes')}>
            <Rows rows={d.nodes as any[]} keyOf={r => r.name} empty={t('노드가 없습니다.', 'No nodes.')} onPick={r => go('resources', { kind: 'Node', name: r.name })}
              columns={[
                { head: t('이름', 'Name'), cell: r => r.name }, { head: t('상태', 'State'), cell: r => <State level={r.level}>{r.status}{r.unschedulable ? t(' · 배치 중지', ' · cordoned') : ''}{r.pressures.length ? ` · ${r.pressures.join(', ')}` : ''}</State> }, { head: t('역할', 'Role'), cell: r => r.roles.join(', ') || 'worker' },
                { head: t('CPU 예약', 'CPU requested'), cell: r => <Meter value={r.asked.cpu} of={r.cpu} text={`${cores(r.asked.cpu)} / ${cores(r.cpu)}`} /> }, { head: t('메모리 예약', 'Memory requested'), cell: r => <Meter value={r.asked.memory} of={r.memory} text={`${size(r.asked.memory)} / ${size(r.memory)}`} /> },
                ...(d.metrics ? [{ head: t('지금 사용', 'In use now'), cell: (r: any) => (r.used ? `${cores(r.used.cpu)} · ${size(r.used.memory)}` : '—') }] : []),
                { head: t('파드', 'Pods'), cell: r => `${r.asked.pods}/${r.pods}` }, { head: t('버전', 'Version'), cell: r => r.version }, { head: 'IP', cell: r => r.ip },
              ]} />
          </Section>
        </>
      )}
    </Box>
  )
}

const RISK: Record<string, [string, string]> = {
  'single-host': ['클러스터 전체가 서버 한 대에 있습니다. 이 서버가 멈추면 모두 멈춥니다.', 'The whole cluster is on one server. If it stops, everything stops.'],
  'control-plane': ['컨트롤 플레인 노드가 모두 이 서버에 있습니다.', 'Every control plane node is on this server.'],
  quorum: ['이 서버가 멈추면 남은 컨트롤 플레인이 과반수가 되지 않아 클러스터를 관리할 수 없습니다.', 'If this server stops, the remaining control plane nodes lose the majority.'],
  workload: ['여러 개로 늘린 워크로드의 파드가 모두 이 서버에 있습니다.', 'Every pod of these replicated workloads is on this server.'],
}

export function PlacementPanel({ cluster }: PanelProps) {
  const t = useT()
  const { data: d, error, isLoading } = useSWR<any, ApiError>(`${BASE}/${cluster.id}/placement`, (url: string) => api(url), { refreshInterval: 60_000, revalidateOnFocus: false, shouldRetryOnError: false })
  const hosts = new Map<string, any[]>()
  for (const p of d?.places ?? []) { const key = p.vm ? `${p.vm.cluster} / ${p.vm.host}` : ''; hosts.set(key, [...(hosts.get(key) ?? []), p]) }

  return (
    <Box>
      <Loading on={isLoading} />
      <Problem error={error} />
      {d?.unreadable.length > 0 && <Alert severity='warning' sx={{ mb: 2 }}>{t('읽지 못한 Proxmox 연결', 'Proxmox connections that could not be read')}: {d.unreadable.join(', ')}</Alert>}
      {d?.risks.map((r: any, i: number) => (
        <Alert key={i} severity={r.level === 'bad' ? 'error' : 'warning'} sx={{ mb: 1 }}><b>{r.host}</b> — {t(...RISK[r.code])}<Box sx={{ mt: 0.5, maxHeight: 120, overflow: 'auto' }}>{r.names.join(', ')}</Box></Alert>
      ))}
      {d && !d.risks.length && d.places.some((p: any) => p.vm) && <Alert severity='success' sx={{ mb: 2 }}>{t('서버 한 대가 멈춰도 클러스터와 늘려 둔 워크로드가 이어집니다.', 'The cluster and its replicated workloads survive the loss of one server.')}</Alert>}
      <Box sx={{ display: 'grid', gap: 2, mt: 2, gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))' }}>
        {[...hosts].sort(([a], [b]) => Number(!a) - Number(!b) || a.localeCompare(b)).map(([host, list]) => (
          <Section key={host} title={<><i className={host ? 'ri-server-line' : 'ri-question-line'} /> {host || t('연결된 VM 을 찾지 못한 노드', 'Nodes with no matching VM')}</>}>
            {list.map(p => (
              <Box key={p.node} sx={{ display: 'flex', alignItems: 'center', gap: 1, py: 0.75, borderTop: 1, borderColor: 'divider' }}>
                <Dot level={p.ready ? 'ok' : 'bad'} label={p.ready ? 'Ready' : 'NotReady'} />
                <Box sx={{ flex: 1, minWidth: 0 }}>
                  <Typography variant='body2' noWrap fontWeight={600}>{p.node} {p.controlPlane && <Chip size='small' label={t('컨트롤 플레인', 'control plane')} />}</Typography>
                  {p.vm && <Typography variant='caption' component={Link} href={`/infrastructure/inventory?vmid=${p.vm.vmid}&connId=${p.vm.connectionId}&node=${encodeURIComponent(p.vm.host)}&type=qemu`} color='primary'>VM {p.vm.vmid} · {p.vm.name}{p.vm.sure ? '' : t(' (이름으로 추정)', ' (by name)')}</Typography>}
                </Box>
                <Typography variant='caption'>{t(`파드 ${p.pods}개`, `${p.pods} pod(s)`)}</Typography>
              </Box>
            ))}
          </Section>
        ))}
      </Box>
    </Box>
  )
}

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
            <Box component='button' type='button' onClick={() => onPick(n)} title={`${n.kind} ${n.name}`} sx={{ width: '100%', height: H, px: 1, textAlign: 'left', color: 'text.primary', bgcolor: 'background.paper', border: 1, borderColor: 'divider', borderRadius: 1, cursor: 'pointer', font: 'inherit', '&:hover': { borderColor: 'primary.main' } }}>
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
      <Box sx={{ display: 'grid', gap: 2, mt: 1 }}>
        {!row && <TextField size='small' label={t('이름 (영문 소문자·숫자·-)', 'Name (a-z, 0-9, -)')} value={name} onChange={e => setName(e.target.value)} />}
        <TextField select size='small' label={t('파드 보안 수준', 'Pod security level')} value={level} onChange={e => setLevel(e.target.value)} slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }} helperText={t('수준을 올려도 이미 도는 파드는 멈추지 않지만, 다시 만들어질 때 거부될 수 있습니다.', 'Running pods keep running when the level is raised, but may be refused when they are created again.')}>
          <MenuItem value=''>{t('정하지 않음', 'Not set')}</MenuItem><MenuItem value='privileged'>{t('제한 없음 (privileged)', 'No limits (privileged)')}</MenuItem><MenuItem value='baseline'>{t('기본 (baseline)', 'Basic (baseline)')}</MenuItem><MenuItem value='restricted'>{t('엄격 (restricted)', 'Strict (restricted)')}</MenuItem>
        </TextField>
        <Typography variant='body2' color='text.secondary'>{t('할당량 (비우면 제한 없음)', 'Quota (empty: no limit)')}</Typography>
        <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1.5 }}>
          {([['cpu', 'CPU', '4'], ['memory', t('메모리', 'Memory'), '8Gi'], ['pods', t('파드 수', 'Pods'), '50'], ['storage', t('디스크', 'Storage'), '100Gi']] as const).map(([key, label, hint]) => <TextField key={key} size='small' label={label} placeholder={hint} value={quota[key]} onChange={e => setQuota({ ...quota, [key]: e.target.value.trim() })} />)}
        </Box>
      </Box>
    </Confirm>
  )
}

export function NamespacesPanel({ cluster, canManage }: PanelProps) {
  const t = useT()
  const ago = useAgo()
  const { data, error, isLoading, mutate } = useView(cluster.id, 'namespaces')
  const [edit, setEdit] = useState<any>(undefined)
  const [remove, setRemove] = useState<any>(null)
  const [isolate, setIsolate] = useState<any>(null)
  const [on, setOn] = useState(true)
  const own = /^(default|kube-system|kube-public|kube-node-lease)$/

  return (
    <Section title={t('네임스페이스', 'Namespaces')} action={canManage && <Button size='small' variant='contained' onClick={() => setEdit(null)}>{t('만들기', 'Create')}</Button>}>
      <Loading on={isLoading} />
      <Problem error={error} />
      {data && <Rows rows={data.rows as any[]} keyOf={r => r.name} empty='—' max='70vh' columns={[
        { head: t('이름', 'Name'), cell: r => <State level={r.phase === 'Active' ? 'ok' : 'warn'}>{r.name}</State> }, { head: t('파드', 'Pods'), cell: r => r.pods }, { head: t('파드 보안', 'Pod security'), cell: r => r.level || t('정하지 않음', 'Not set') },
        { head: t('할당량 사용', 'Quota use'), cell: r => <Tags items={r.quotas.flatMap((q: any) => Object.entries(q.hard).map(([k, v]) => `${k.replace('requests.', '')} ${q.used[k] ?? 0}/${v}`))} /> }, { head: t('만든 때', 'Created'), cell: r => ago(r.createdAt) },
        ...(canManage ? [{ head: '', cell: (r: any) => <Box sx={{ whiteSpace: 'nowrap' }}><Button size='small' onClick={() => setEdit(r)}>{t('설정', 'Settings')}</Button><Button size='small' onClick={() => { setOn(true); setIsolate(r) }}>{t('접근 제한', 'Isolation')}</Button><Button size='small' color='error' disabled={own.test(r.name)} onClick={() => setRemove(r)}>{t('삭제', 'Delete')}</Button></Box> }] : []),
      ]} />}
      {edit !== undefined && <NamespaceDialog id={cluster.id} row={edit} onClose={changed => { setEdit(undefined); if (changed) void mutate() }} />}
      {remove && <Confirm danger typed={remove.name} title={t('네임스페이스 삭제', 'Delete the namespace')} text={t(`${remove.name} 안의 파드 ${remove.pods}개와 설정, 시크릿, 볼륨 요청이 모두 지워집니다. 되돌릴 수 없습니다.`, `The ${remove.pods} pod(s), configuration, secrets and volume claims of ${remove.name} are all deleted. This cannot be undone.`)} button={t('삭제', 'Delete')} onClose={() => setRemove(null)} onRun={async () => { await runAction(cluster.id, 'remove', { kind: 'Namespace', name: remove.name }); await mutate() }} />}
      {isolate && <Confirm title={t(`${isolate.name} 접근 제한`, `Isolate ${isolate.name}`)} button={t('적용', 'Apply')} onClose={() => setIsolate(null)} onRun={() => runAction(cluster.id, 'isolate', { ns: isolate.name, on })}
        text={t('다른 네임스페이스와 외부에서 이 네임스페이스의 파드로 들어오는 접속을 막습니다. 외부 주소(Ingress)로 공개한 서비스도 끊깁니다. 나가는 접속은 막지 않습니다.', 'Blocks connections into the pods of this namespace from other namespaces and from outside. Services published through an Ingress are cut off too. Outgoing connections are not blocked.')}>
        <FormControlLabel control={<Checkbox checked={on} onChange={e => setOn(e.target.checked)} />} label={t('제한 켜기 (끄면 MOAVI 가 만든 제한을 없앰)', 'Turn isolation on (off removes the rule MOAVI made)')} />
      </Confirm>}
    </Section>
  )
}
