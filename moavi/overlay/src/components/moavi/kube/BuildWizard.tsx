'use client'

// MOAVI 쿠버네티스 만들기 — 마법사(구성 → 노드와 네트워크 → 배치)와 작업 노드 더하기
//  배치 단계에서 "이 서버가 멈추면" 무엇이 남는지 만들기 전에 보여 줌
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useMemo, useState } from 'react'

import useSWR from 'swr'
import { Alert, Box, Button, ButtonBase, Checkbox, Dialog, DialogActions, DialogContent, FormControlLabel, LinearProgress, MenuItem, Step, StepLabel, Stepper, Switch, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, TextField, Typography } from '@mui/material'

import AppDialogTitle from '@/components/ui/AppDialogTitle'
import { DIST, type Distro } from '@/lib/moavi/kube/build/distro'
import { ACCORDION_IMAGES, IMAGES, inSubnet, ipNum, ipRun, losses, MAX_NODES, mirrorInput, planProblem, SSH_KEY, spread, type BuildInput, type NodeSize, type PlanNode, type Role } from '@/lib/moavi/kube/build/plan'
import type { Options } from '@/lib/moavi/kube/build/pve'
import type { BuildPublic } from '@/lib/moavi/kube/build/store'

import Bundles, { useBundles } from './Bundles'
import { choiceReady, SetPicker, startChoice, wantedOf, type Choice } from './AppSets'
import { buildText } from './buildText'
import { helmError } from './helmText'
import { api, ApiError, Dot, explain, Loading, Problem, useT, PVE_LIST } from './shared'

export const BUILDS = '/api/v1/moavi/kube/builds'
const GB = 1024 ** 3
const NAME = /^[a-z0-9]([-a-z0-9]{0,38}[a-z0-9])?$/
type Shape = { servers: 1 | 3; workers: number }

const useOptions = (connection: string) => useSWR<Options, ApiError>(connection ? `${BUILDS}?connection=${encodeURIComponent(connection)}` : null, (url: string) => api<Options>(url), { revalidateOnFocus: false, shouldRetryOnError: false })

/** 쓰이지 않는 VM 번호를 앞에서부터 */
export function freeVmids(from: number, used: number[], n: number): number[] {
  const taken = new Set(used)
  const out: number[] = []
  for (let i = Math.max(100, from); out.length < n; i++) if (!taken.has(i)) out.push(i)

  return out
}

function Field({ label, value, onChange, error, help, width = 180, number }: { label: string; value: string | number; onChange: (v: string) => void; error?: boolean; help?: string; width?: number | string; number?: boolean }) {
  return <TextField size='small' label={label} value={value} error={error} helperText={help} onChange={e => onChange(e.target.value.trim())} sx={{ width }} slotProps={{ htmlInput: { spellCheck: false, autoComplete: 'off', inputMode: number ? 'numeric' : undefined } }} />
}

function SizeRow({ title, value, onChange }: { title: string; value: NodeSize; onChange: (v: NodeSize) => void }) {
  const t = useT()
  const set = (k: keyof NodeSize, by = 1) => (v: string) => onChange({ ...value, [k]: Math.round(Number(v.replace(/[^\d]/g, '')) * by) })

  return (
    <Box sx={{ display: 'flex', gap: 3, alignItems: 'center', flexWrap: 'wrap' }}>
      <Typography variant='body2' fontWeight={600} sx={{ width: 90 }}>{title}</Typography>
      <Field number width={110} label={`${title} CPU`} value={value.cores || ''} onChange={set('cores')} error={value.cores < 2 || value.cores > 64} />
      <Field number width={130} label={`${title} ${t('메모리 (GB)', 'memory (GB)')}`} value={value.memory / 1024 || ''} onChange={set('memory', 1024)} error={value.memory < 2048} />
      <Field number width={130} label={`${title} ${t('디스크 (GB)', 'disk (GB)')}`} value={value.disk || ''} onChange={set('disk')} error={value.disk < 20 || value.disk > 4096} />
    </Box>
  )
}

/** 노드 표(서버를 바꿀 수 있음)와, 서버마다 멈췄을 때 남는 것 */
function Placement({ nodes, existing = [], o, sizes, onHost }: { nodes: PlanNode[]; existing?: PlanNode[]; o: Options; sizes: { server: NodeSize; worker: NodeSize }; onHost: (i: number, host: string) => void }) {
  const t = useT()
  const usable = o.hosts.filter(h => h.online && h.image)
  const tight = usable.flatMap(h => { const need = nodes.filter(n => n.host === h.name).reduce((s, n) => s + sizes[n.role].memory / 1024, 0); return need * GB > h.free ? [{ host: h.name, need, free: Math.floor(h.free / GB) }] : [] })
  const loss = losses([...existing, ...nodes])

  return (
    <Box sx={{ display: 'grid', gap: 4 }}>
      <TableContainer>
        <Table size='small'>
          <TableHead><TableRow>{[t('노드', 'Node'), t('역할', 'Role'), t('물리 서버', 'Server'), t('주소', 'Address'), t('VM 번호', 'VM ID')].map(x => <TableCell key={x}>{x}</TableCell>)}</TableRow></TableHead>
          <TableBody>
            {nodes.map((n, i) => (
              <TableRow key={n.name}>
                <TableCell>{n.name}</TableCell>
                <TableCell>{n.role === 'server' ? t('관리 노드', 'Management') : t('작업 노드', 'Worker')}</TableCell>
                <TableCell>
                  <TextField select size='small' variant='standard' value={n.host} onChange={e => onHost(i, e.target.value)} slotProps={{ htmlInput: { 'aria-label': t(`${n.name} 의 물리 서버`, `Server of ${n.name}`) } }} sx={{ minWidth: 150 }}>
                    {usable.map(h => <MenuItem key={h.name} value={h.name}>{h.name} · {t(`빈 메모리 ${Math.floor(h.free / GB)}GB`, `${Math.floor(h.free / GB)} GB free`)}</MenuItem>)}
                  </TextField>
                </TableCell>
                <TableCell>{n.ip}</TableCell>
                <TableCell>{n.vmid}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
      {tight.map(x => <Alert key={x.host} severity='warning'>{t(`${x.host} 의 빈 메모리가 모자랍니다: ${x.need}GB 필요, ${x.free}GB 남음`, `${x.host} is short of memory: needs ${x.need} GB, ${x.free} GB free`)}</Alert>)}
      <Box>
        <Typography variant='subtitle2' sx={{ mb: 2 }}>{t('서버 한 대가 멈추면', 'If one server stops')}</Typography>
        <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))' }}>
          {loss.map(l => (
            <Box key={l.host} sx={{ border: 1, borderColor: 'divider', borderRadius: 1, p: 3 }}>
              <Typography variant='body2' fontWeight={700}>{l.host}</Typography>
              <Typography variant='caption' color='text.secondary' component='p' sx={{ mb: 2 }}>{l.nodes.join(', ')}</Typography>
              <Typography variant='body2'><Dot level={l.manage ? 'ok' : 'bad'} /> {l.manage ? t('관리 기능이 이어짐', 'Management goes on') : t('관리 기능이 멈춤', 'Management stops')}</Typography>
              <Typography variant='body2'><Dot level={!l.workers ? 'bad' : l.manage ? 'ok' : 'warn'} /> {l.workers ? t(`앱을 돌릴 노드 ${l.workers}/${l.totalWorkers}개 남음`, `${l.workers} of ${l.totalWorkers} nodes left for apps`) : t('앱을 돌릴 노드가 없음', 'No node left for apps')}</Typography>
            </Box>
          ))}
        </Box>
      </Box>
    </Box>
  )
}

const Failure = ({ error }: { error: unknown }) => {
  const t = useT()
  const e = error as ApiError | null
  if (!e) return null
  const own = e.code?.startsWith('build.') ? buildText(e.code.slice(6), t) : e.code?.startsWith('helm.') ? helmError(e.code.slice(5), t)?.text : null

  return own ? <Alert severity='error' sx={{ my: 2 }}>{e.body?.node && `${e.body.node}: `}{own}{e.body?.detail && e.body.detail !== e.code!.split('.')[1] ? ` (${e.body.detail})` : ''}</Alert> : <Alert severity='error' sx={{ my: 2 }}>{explain(e, t)}</Alert>
}

/** forAccordion: VM 까지만 만들고, 쿠버네티스는 아코디언 설치 화면이 깖 */
export default function BuildWizard({ onClose, onStarted, forAccordion = false }: { onClose: () => void; onStarted: () => void; forAccordion?: boolean }) {
  const t = useT()
  const [at, setAt] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const [name, setName] = useState('')
  const [connection, setConnection] = useState('')
  const [shape, setShape] = useState<Shape>({ servers: 3, workers: 2 })
  const [serverSize, setServerSize] = useState<NodeSize>(forAccordion ? { cores: 8, memory: 16384, disk: 200 } : { cores: 2, memory: 4096, disk: 40 })
  const [workerSize, setWorkerSize] = useState<NodeSize>(forAccordion ? { cores: 8, memory: 16384, disk: 200 } : { cores: 4, memory: 8192, disk: 60 })
  const [net, setNet] = useState({ storage: '', bridge: '', vlan: '', first: '', prefix: '24', gateway: '', dns: '', vip: '' })
  const [image, setImage] = useState((forAccordion ? ACCORDION_IMAGES : IMAGES)[0][0])
  const [version, setVersion] = useState('')
  const [sshKey, setSshKey] = useState('')
  const [moved, setMoved] = useState<Record<string, string>>({})
  // 백업(Velero)은 기본으로 함께: 저장소는 만든 뒤 백업 화면에서 정함
  const [apps, setApps] = useState<Choice>(() => startChoice(['velero']))
  const [offVelero, setOffVelero] = useState(true)
  const [offline, setOffline] = useState(false)
  const [distro, setDistro] = useState<Distro>('k3s')
  const dist = DIST[distro]
  const [mirror, setMirror] = useState({ url: '', username: '', password: '', ca: '' })
  const bundles = useBundles(offline)
  // 고른 배포판의 묶음만 (k3s·RKE2 묶음을 함께 올려 둘 수 있음)
  const mine = (bundles.data ?? []).filter(b => DIST[distro].version.test(b.version))
  const bundle = mine.some(b => b.version === version) ? version : mine[0]?.version ?? ''
  const bundleVelero = mine.find(b => b.version === bundle)?.velero
  const mirrorOf = mirror.url ? { ...mirror, ca: mirror.ca.trim() || null } : null
  const { data: connections } = useSWR<{ id: string; name: string }[], ApiError>(PVE_LIST, ([url]: readonly [string, string]) => api(url), { revalidateOnFocus: false })
  const picked = connection || (connections?.length === 1 ? connections[0].id : '')
  const { data: o, error: oError, isLoading } = useOptions(picked)

  const roles: Role[] = useMemo(() => [...Array(shape.servers).fill('server'), ...Array(shape.workers).fill('worker')], [shape])
  const storages = o?.storages ?? []
  const storage = storages.some(s => s.name === net.storage) ? net.storage : storages[0]?.name ?? ''
  const bridges = o?.bridges ?? []
  const bridge = bridges.some(b => b.name === net.bridge) ? net.bridge : bridges[0]?.name ?? ''
  /** 고른 저장소와 네트워크가 둘 다 있는 서버만 */
  const usable = useMemo(() => {
    const [s, b] = [o?.storages.find(x => x.name === storage)?.hosts ?? [], o?.bridges.find(x => x.name === bridge)?.hosts ?? []]

    return o && { ...o, hosts: o.hosts.filter(h => s.includes(h.name) && b.includes(h.name)) }
  }, [o, storage, bridge])
  const prefix = Number(net.prefix)
  const dns = net.dns ? net.dns.split(/[\s,]+/).filter(Boolean) : net.gateway ? [net.gateway] : []
  const vip = shape.servers === 3 ? net.vip : ''
  const nodes: PlanNode[] = useMemo(() => {
    if (!usable) return []
    const hosts = spread(roles, usable.hosts, { server: serverSize.memory, worker: workerSize.memory })
    const ips = ipRun(net.first, roles.length, [net.gateway, vip].filter(Boolean))
    const ids = freeVmids(usable.nextVmid, usable.usedVmids, roles.length)
    let [s, w] = [0, 0]

    return roles.map((role, i) => {
      const n = `${name || 'k8s'}-${role === 'server' ? `m${++s}` : `w${++w}`}`

      return { name: n, role, host: usable.hosts.some(h => h.name === moved[n]) ? moved[n] : hosts[i], ip: ips[i], vmid: ids[i] }
    })
  }, [usable, roles, serverSize.memory, workerSize.memory, net.first, net.gateway, vip, name, moved])

  const sizeOk = [serverSize, workerSize].every(s => s.cores >= 2 && s.cores <= 64 && s.memory >= 2048 && s.disk >= 20 && s.disk <= 4096)
  const netOk = ipNum(net.gateway) !== null && prefix >= 8 && prefix <= 30 && dns.length > 0 && dns.length <= 3 && dns.every(d => ipNum(d) !== null) && (!net.vlan || (Number(net.vlan) >= 1 && Number(net.vlan) <= 4094))
  const problem = netOk && net.first && (shape.servers === 1 || vip) ? planProblem({ nodes, gateway: net.gateway, prefix, vip: vip || null }) : null
  const noHosts = !!usable && !usable.hosts.some(h => h.online && h.image)
  const ready = [
    NAME.test(name) && !!picked && !!o,
    sizeOk && netOk && !!net.first && !!storage && !!bridge && !problem && (shape.servers === 1 || !!vip) && !noHosts && (offline ? !!bundle : !version || dist.version.test(version)) && (!mirrorOf || mirrorInput.safeParse(mirrorOf).success) && (sshKey ? SSH_KEY.test(sshKey) : !forAccordion),
    nodes.every(n => n.host),
    choiceReady(apps, []),
  ]
  const set = (k: keyof typeof net) => (v: string) => setNet(x => ({ ...x, [k]: v }))
  const send = async () => {
    setBusy(true)
    setError(null)
    const wanted = offline || forAccordion ? [] : wantedOf(apps, [])
    const body: BuildInput & { apps?: typeof wanted; mirror?: typeof mirrorOf } = { name, connectionId: picked, image: image as BuildInput['image'], storage, bridge, vlan: net.vlan ? Number(net.vlan) : null, gateway: net.gateway, prefix, dns, vip: vip || null, version: offline ? bundle : version || 'stable', ...(offline ? { offline } : {}), ...(!forAccordion && distro !== 'k3s' ? { distro } : {}), ...(forAccordion ? { purpose: 'accordion' as const } : {}), ...(mirrorOf ? { mirror: mirrorOf } : {}), sshKey: sshKey || null, serverSize, workerSize, nodes, ...(wanted.length ? { apps: wanted } : {}), ...(offline && !forAccordion && bundleVelero && offVelero ? { velero: true } : {}) }
    try { await api(BUILDS, { method: 'POST', body: JSON.stringify(body) }); onStarted() } catch (e) { setError(e) } finally { setBusy(false) }
  }
  const shapes: [Shape, string, string][] = [
    [{ servers: 3, workers: 2 }, t('운영용', 'Production'), t('관리 노드 3 · 작업 노드 2. 물리 서버가 3대 이상이면 한 대가 멈춰도 이어집니다.', '3 management, 2 workers. Goes on when one of three servers stops.')],
    [{ servers: 1, workers: 2 }, t('시험용', 'Test'), t('관리 노드 1 · 작업 노드 2. 관리 노드가 멈추면 배포와 자동 복구가 멈춥니다.', '1 management, 2 workers. Deployments stop with the management node.')],
    ...(forAccordion ? [] : [[{ servers: 1, workers: 0 }, t('최소', 'Minimal'), t('노드 1대가 관리와 앱을 함께 맡습니다.', 'One node does everything.')]] as [Shape, string, string][]),
  ]
  const last = forAccordion ? 2 : 3
  const distros: [Distro, string, string, string][] = [
    ['k3s', 'ri-feather-line', 'k3s', t('가볍고 빠르게 뜹니다. 노드 자원을 적게 쓰고, 인터넷이 없는 곳에도 설치할 수 있습니다.', 'Light and quick to start. Uses few node resources and can be installed without internet access.')],
    ['rke2', 'ri-shield-check-line', 'RKE2', t('보안을 앞세운 배포판입니다. 관리 부품을 컨테이너로 돌리고 FIPS 140-2 인증 암호 모듈로 빌드되어, 공공·금융처럼 보안 심사가 있는 곳에 맞습니다. 관리 노드는 메모리 8GB 이상을 권장합니다.', 'Security-focused. Runs the control plane as containers and is built with a FIPS 140-2 validated crypto module, for audited sites such as government and finance. 8 GB memory or more per management node is advised.')],
  ]
  const pickDistro = (d: Distro) => {
    setDistro(d)
    if (d !== 'k3s') {
      // RKE2 관리 노드는 etcd·API 서버를 컨테이너로 함께 돌려 k3s 보다 무거움
      setServerSize(s => ({ ...s, cores: Math.max(s.cores, 4), memory: Math.max(s.memory, 8192) }))
    }
  }

  return (
    <Dialog open onClose={busy ? undefined : onClose} maxWidth='md' fullWidth>
      <AppDialogTitle onClose={busy ? undefined : onClose} icon={<i className='ri-magic-line' />}>{forAccordion ? t('아코디언용 서버 준비', 'Prepare servers for Accordion') : t('쿠버네티스 클러스터 만들기', 'Create a Kubernetes cluster')}</AppDialogTitle>
      <DialogContent>
        <Stepper activeStep={at} sx={{ my: 4 }}>{[t('구성', 'Layout'), t('노드와 네트워크', 'Nodes and network'), t('배치 확인', 'Placement'), t('앱 (선택)', 'Apps (optional)')].slice(0, last + 1).map(x => <Step key={x}><StepLabel>{x}</StepLabel></Step>)}</Stepper>
        <Loading on={busy || isLoading} />
        <Failure error={error} />
        {at === 0 && (
          <Box sx={{ display: 'grid', gap: 4 }}>
            <Typography variant='body2' color='text.secondary'>{forAccordion ? t('맨텍 아코디언을 설치할 VM 을 물리 서버에 나누어 만들고, 설치 화면에 적을 호스트 이름·주소·네트워크 장치 이름을 정리해 드립니다. 쿠버네티스와 아코디언은 아코디언 설치 화면에서 설치합니다.', 'MOAVI creates the VMs for Mantech Accordion, spread over the servers, and lists the host names, addresses and network devices its installer asks for. Kubernetes and Accordion are installed by the Accordion installer.')
              : t(`MOAVI 가 Proxmox 에 VM 을 만들고 ${dist.label} 쿠버네티스를 설치한 뒤 바로 등록합니다.`, `MOAVI creates the VMs on Proxmox, installs ${dist.label} Kubernetes and adds the cluster.`)}</Typography>
            <Box sx={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
              <Field width={280} label={t('클러스터 이름', 'Cluster name')} value={name} onChange={v => setName(v.toLowerCase())} error={!!name && !NAME.test(name)} help={t('영문 소문자·숫자·-', 'a-z, 0-9 and -')} />
              <TextField select size='small' sx={{ width: 280 }} label={t('Proxmox 연결', 'Proxmox connection')} value={connections ? picked : ''} onChange={e => { setConnection(e.target.value); setMoved({}) }}>{(connections ?? []).map(c => <MenuItem key={c.id} value={c.id}>{c.name}</MenuItem>)}</TextField>
            </Box>
            <Problem error={oError} />
            <Box sx={{ display: 'grid', gap: 3, gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }}>
              {shapes.map(([s, title, text]) => {
                const on = s.servers === shape.servers && s.workers === shape.workers

                return (
                  <ButtonBase key={title} aria-pressed={on} onClick={() => setShape(s)} sx={{ display: 'block', textAlign: 'left', p: 4, borderRadius: 1, border: 2, borderColor: on ? 'primary.main' : 'divider' }}>
                    <Typography fontWeight={700}>{title}</Typography><Typography variant='body2' color='text.secondary' sx={{ mt: 1 }}>{text}</Typography>
                  </ButtonBase>
                )
              })}
            </Box>
            {!forAccordion && <Box>
              <Typography variant='subtitle2' sx={{ mb: 2 }}>{t('쿠버네티스 배포판', 'Kubernetes distribution')}</Typography>
              <Box sx={{ display: 'grid', gap: 3, gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))' }}>
                {distros.map(([id, icon, title, text]) => {
                  const on = id === distro

                  return (
                    <ButtonBase key={id} aria-pressed={on} onClick={() => pickDistro(id)} sx={{ display: 'flex', gap: 3, alignItems: 'flex-start', textAlign: 'left', p: 4, borderRadius: 1, border: 2, borderColor: on ? 'primary.main' : 'divider' }}>
                      <Box component='i' className={icon} sx={{ fontSize: 26, color: on ? 'primary.main' : 'text.secondary', mt: 0.5 }} />
                      <Box><Typography fontWeight={700}>{title}</Typography><Typography variant='body2' color='text.secondary' sx={{ mt: 1 }}>{text}</Typography></Box>
                    </ButtonBase>
                  )
                })}
              </Box>
            </Box>}
            {!forAccordion && <Box>
              <FormControlLabel control={<Switch checked={offline} onChange={e => setOffline(e.target.checked)} />} label={t('인터넷이 없는 곳에 설치', 'No internet access')} />
              <Typography variant='body2' color='text.secondary'>{offline ? t(`올려 둔 ${dist.label} 설치 묶음으로 설치합니다. 노드의 운영체제 이미지는 Proxmox 저장소에 미리 올려 두세요. 앱 이미지는 사내 이미지 저장소에서 받습니다.`, `Installs from an uploaded ${dist.label} bundle. Put the system image in the Proxmox storage first. App images come from your own registry.`) : t('끄면 VM 과 Proxmox 서버가 인터넷에 연결되어 있어야 합니다.', 'When off, the VMs and the Proxmox servers need internet access.')}</Typography>
              {offline && <Box sx={{ mt: 3 }}><Bundles /></Box>}
            </Box>}
            <Box sx={{ display: 'flex', gap: 4 }}>
              <TextField select size='small' sx={{ width: 180 }} label={t('관리 노드 수', 'Management nodes')} value={shape.servers} onChange={e => setShape(s => ({ ...s, servers: Number(e.target.value) as 1 | 3 }))}>{[1, 3].map(x => <MenuItem key={x} value={x}>{x}</MenuItem>)}</TextField>
              <TextField select size='small' sx={{ width: 180 }} label={t('작업 노드 수', 'Workers')} value={shape.workers} onChange={e => setShape(s => ({ ...s, workers: Number(e.target.value) }))}>{Array.from({ length: MAX_NODES - 2 }, (_, i) => i).slice(forAccordion ? 1 : 0).map(x => <MenuItem key={x} value={x}>{x}</MenuItem>)}</TextField>
            </Box>
          </Box>
        )}
        {at === 1 && o && (
          <Box sx={{ display: 'grid', gap: 4 }}>
            <SizeRow title={t('관리 노드', 'Management')} value={serverSize} onChange={setServerSize} />
            {shape.workers > 0 && <SizeRow title={t('작업 노드', 'Worker')} value={workerSize} onChange={setWorkerSize} />}
            <Box sx={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
              <TextField select size='small' sx={{ width: 260 }} label={t('VM 디스크 저장소', 'Storage')} value={storage} onChange={e => set('storage')(e.target.value)}>{storages.map(s => <MenuItem key={s.name} value={s.name}>{s.name} · {s.shared ? t('공유', 'shared') : t(`서버 ${s.hosts.length}대`, `${s.hosts.length} servers`)} · {Math.floor(s.free / GB)}GB</MenuItem>)}</TextField>
              <TextField select size='small' sx={{ width: 200 }} label={t('네트워크', 'Network')} value={bridge} onChange={e => set('bridge')(e.target.value)}>{bridges.map(b => <MenuItem key={b.name} value={b.name}>{b.name}</MenuItem>)}</TextField>
              <Field number width={140} label={t('VLAN (선택)', 'VLAN (optional)')} value={net.vlan} onChange={set('vlan')} />
            </Box>
            <Box sx={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
              <Field label={t('첫 노드 주소', 'First address')} value={net.first} onChange={set('first')} error={!!net.first && ipNum(net.first) === null} help={t(`여기부터 ${roles.length}개를 씁니다`, `${roles.length} addresses from here`)} />
              <Field number width={110} label={t('대역 (/)', 'Prefix (/)')} value={net.prefix} onChange={set('prefix')} error={!(prefix >= 8 && prefix <= 30)} />
              <Field label={t('게이트웨이', 'Gateway')} value={net.gateway} onChange={set('gateway')} error={!!net.gateway && ipNum(net.gateway) === null} />
              <Field width={220} label='DNS' value={net.dns} onChange={v => set('dns')(v)} help={t('비우면 게이트웨이', 'Empty: the gateway')} error={dns.some(d => ipNum(d) === null)} />
              {shape.servers === 3 && <Field width={220} label={t('대표 주소', 'Shared address')} value={net.vip} onChange={set('vip')} error={!!vip && !inSubnet(vip, net.gateway, prefix)} help={t('관리 노드 셋이 함께 쓰는 빈 주소', 'A free address the three share')} />}
            </Box>
            <Alert severity='info'>{t('비어 있고 DHCP 가 나눠 주지 않는 주소를 적으세요. 만들기 전에 답하는 장치가 있는지 확인하지만, 꺼져 있는 장치는 알 수 없습니다.', 'Use free addresses outside the DHCP range. MOAVI checks that nothing answers there, but cannot see devices that are off.')}</Alert>
            {problem && <Alert severity='error'>{buildText(problem, t)}</Alert>}
            {noHosts && <Alert severity='error'>{t('쓸 수 있는 서버가 없습니다. 고른 저장소와 네트워크가 있고, 가져오기(Import)를 켠 파일 저장소가 있는 서버가 필요합니다.', 'No server fits. It needs the storage and network you picked, and a file storage with Import content.')}</Alert>}
            <Box sx={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
              <TextField select size='small' sx={{ width: 200 }} label={t('노드 운영체제', 'Node system')} value={image} onChange={e => setImage(e.target.value)} helperText={forAccordion ? t('지원 여부는 맨텍에 확인', 'Confirm support with Mantech') : undefined}>{(forAccordion ? ACCORDION_IMAGES : IMAGES).map(([id, label]) => <MenuItem key={id} value={id}>{label}</MenuItem>)}</TextField>
              {forAccordion ? null : offline ? <TextField select size='small' sx={{ width: 240 }} label={t(`${dist.label} 버전 (설치 묶음)`, `${dist.label} version (bundle)`)} value={bundle} error={!bundle} helperText={bundle ? undefined : t(`앞 단계에서 ${dist.label} 설치 묶음을 올리세요`, `Upload a ${dist.label} bundle in the first step`)} onChange={e => setVersion(e.target.value)}>{mine.map(b => <MenuItem key={b.version} value={b.version}>{b.version}</MenuItem>)}</TextField>
                : <Field width={240} label={t(`${dist.label} 버전 (선택)`, `${dist.label} version (optional)`)} value={version} onChange={setVersion} error={!!version && !dist.version.test(version)} help={version && !dist.version.test(version) ? t(`예: ${distro === 'k3s' ? 'v1.33.5+k3s1' : 'v1.33.5+rke2r1'}`, `e.g. ${distro === 'k3s' ? 'v1.33.5+k3s1' : 'v1.33.5+rke2r1'}`) : t('비우면 최신 안정판', 'Empty: latest stable')} />}
              <TextField size='small' sx={{ flex: 1, minWidth: 260 }} label={forAccordion ? t('내 SSH 공개키', 'My SSH public key') : t('내 SSH 공개키 (선택)', 'My SSH public key (optional)')} value={sshKey} onChange={e => setSshKey(e.target.value.trim())} error={!!sshKey && !SSH_KEY.test(sshKey)} helperText={forAccordion ? t("아코디언 설치 화면에는 사용자 'moavi' 와 이 키의 개인키를 적습니다", "The Accordion installer logs in as 'moavi' with the private key of this one") : t("노드에 'moavi' 사용자로 직접 접속할 때", "To log in to the nodes as 'moavi'")} slotProps={{ htmlInput: { spellCheck: false, autoComplete: 'off' } }} />
            </Box>
            {!forAccordion && <Box>
              <Typography variant='subtitle2' sx={{ mb: 2 }}>{t('사내 이미지 저장소 (선택)', 'Own image registry (optional)')}</Typography>
              <Box sx={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                <TextField size='small' sx={{ flex: 1, minWidth: 260 }} label={t('저장소 주소', 'Registry address')} placeholder='https://harbor.example.com/proxy' value={mirror.url} error={!!mirror.url && !mirrorInput.shape.url.safeParse(mirror.url).success} helperText={t('노드가 docker.io·ghcr.io·quay.io 대신 여기서 이미지를 받습니다', 'Nodes pull from here instead of docker.io, ghcr.io or quay.io')} onChange={e => setMirror(m => ({ ...m, url: e.target.value.trim() }))} slotProps={{ htmlInput: { spellCheck: false, autoComplete: 'off' } }} />
                <TextField size='small' sx={{ width: 170 }} label={t('저장소 사용자', 'Registry user')} value={mirror.username} onChange={e => setMirror(m => ({ ...m, username: e.target.value.trim() }))} slotProps={{ htmlInput: { autoComplete: 'off' } }} />
                <TextField size='small' sx={{ width: 170 }} type='password' label={t('저장소 비밀번호', 'Registry password')} value={mirror.password} onChange={e => setMirror(m => ({ ...m, password: e.target.value }))} slotProps={{ htmlInput: { autoComplete: 'new-password' } }} />
              </Box>
              {mirror.url && <TextField fullWidth multiline minRows={2} maxRows={5} size='small' sx={{ mt: 3 }} label={t('인증 기관 인증서 (사설 인증서일 때)', 'CA certificate (for a private one)')} value={mirror.ca} onChange={e => setMirror(m => ({ ...m, ca: e.target.value }))} slotProps={{ htmlInput: { spellCheck: false } }} />}
            </Box>}
          </Box>
        )}
        {at === 2 && usable && (
          <>
            <Placement nodes={nodes} o={usable} sizes={{ server: serverSize, worker: workerSize }} onHost={(i, h) => setMoved(m => ({ ...m, [nodes[i].name]: h }))} />
            <Typography variant='body2' color='text.secondary' sx={{ mt: 4 }}>{forAccordion ? t(`VM ${nodes.length}대를 만듭니다. 대표 주소는 아코디언의 부하 분산(LB) 주소로 비워 둡니다. CPU·메모리·디스크의 최소 크기는 맨텍에 확인하세요.`, `${nodes.length} VMs will be created. The shared address is kept free for the load balancer of Accordion. Confirm the minimum sizes with Mantech.`) : t(`VM ${nodes.length}대를 만듭니다. 창을 닫아도 계속 진행되고, 작업 노드를 더할 때 쓰도록 노드 접속 키를 암호화해 보관합니다.`, `${nodes.length} VMs will be created. It goes on if you close this window. The key to the nodes is kept encrypted, to add workers later.`)}</Typography>
          </>
        )}
        {at === 3 && offline && <>
          {bundleVelero ? <FormControlLabel sx={{ mb: 3 }} control={<Checkbox checked={offVelero} onChange={e => setOffVelero(e.target.checked)} />} label={t(`백업 도구 Velero ${bundleVelero} 함께 설치 (설치 묶음에 들어 있음, 저장소는 만든 뒤 백업 화면에서 정함)`, `Install the backup tool Velero ${bundleVelero} too (in the bundle; choose the storage on the Backup screen later)`)} />
            : <Alert severity='warning' sx={{ mb: 3 }}>{t('이 설치 묶음에는 Velero 가 없습니다. 묶음을 새로 만들면 백업 도구 Velero 가 함께 들어갑니다.', 'This bundle has no Velero. A newly made bundle carries the backup tool Velero.')}</Alert>}
          <Alert severity='info'>{t('인터넷이 없는 곳에서는 다른 앱은 함께 설치하지 않습니다. 클러스터를 만든 뒤 배포 화면에서 차트 파일이나 사내 저장소로 설치하세요.', 'Without internet access, other apps are not installed together. Install them later from a chart file or your own repository.')}</Alert>
        </>}
        {at === 3 && !offline && (
          <>
            <Typography variant='body2' color='text.secondary' sx={{ mb: 4 }}>{t('클러스터를 만든 뒤 이어서 설치할 앱을 고르세요. 고르지 않고 나중에 설치해도 됩니다.', 'Choose apps to install once the cluster is there. You can also leave this and install them later.')}</Typography>
            <SetPicker value={apps} installed={[]} onChange={setApps} />
          </>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={at ? () => { setError(null); setAt(at - 1) } : onClose} disabled={busy}>{at ? t('이전', 'Back') : t('취소', 'Cancel')}</Button>
        {at < last ? <Button variant='contained' disabled={!ready[at]} onClick={() => setAt(at + 1)}>{t('다음', 'Next')}</Button> : <Button variant='contained' disabled={busy || !ready.slice(0, last + 1).every((x, i) => x || (i === 3 && offline))} onClick={send}>{t('만들기', 'Create')}</Button>}
      </DialogActions>
      {busy && <LinearProgress />}
    </Dialog>
  )
}

/** MOAVI 가 만든 클러스터에 작업 노드 더하기: 크기·저장소·네트워크는 만들 때와 같음 */
export function AddWorkers({ build, onClose, onStarted }: { build: BuildPublic; onClose: () => void; onStarted: () => void }) {
  const t = useT()
  const v = build.input
  const [count, setCount] = useState(1)
  const [first, setFirst] = useState('')
  const [moved, setMoved] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const { data, error: oError, isLoading } = useOptions(v.connectionId)
  const o = useMemo(() => data && { ...data, hosts: data.hosts.filter(h => data.storages.find(s => s.name === v.storage)?.hosts.includes(h.name) && data.bridges.find(b => b.name === v.bridge)?.hosts.includes(h.name)) }, [data, v.storage, v.bridge])
  const nodes: PlanNode[] = useMemo(() => {
    if (!o) return []
    const hosts = spread(Array(count).fill('worker'), o.hosts, { server: 0, worker: v.workerSize.memory }, v.nodes)
    const ips = ipRun(first, count, [v.gateway, ...(v.vip ? [v.vip] : []), ...v.nodes.map(n => n.ip)])
    const ids = freeVmids(o.nextVmid, [...o.usedVmids, ...v.nodes.map(n => n.vmid)], count)
    const last = Math.max(0, ...v.nodes.map(n => Number(/-w(\d+)$/.exec(n.name)?.[1] ?? 0)))

    return Array.from({ length: count }, (_, i) => { const name = `${v.name}-w${last + 1 + i}`; return { name, role: 'worker' as const, host: moved[name] ?? hosts[i], ip: ips[i], vmid: ids[i] } })
  }, [o, count, first, moved, v])
  const problem = ipNum(first) !== null ? planProblem({ ...v, nodes: [...v.nodes, ...nodes] }) : null
  const send = async () => {
    setBusy(true)
    setError(null)
    try { await api(`${BUILDS}/${build.id}`, { method: 'POST', body: JSON.stringify({ action: 'add', nodes }) }); onStarted() } catch (e) { setError(e) } finally { setBusy(false) }
  }

  return (
    <Dialog open onClose={busy ? undefined : onClose} maxWidth='md' fullWidth>
      <AppDialogTitle onClose={busy ? undefined : onClose} icon={<i className='ri-add-circle-line' />}>{t(`${v.name} 에 작업 노드 더하기`, `Add workers to ${v.name}`)}</AppDialogTitle>
      <DialogContent>
        <Loading on={busy || isLoading} />
        <Problem error={oError} />
        <Failure error={error} />
        <Typography variant='body2' color='text.secondary' sx={{ my: 3 }}>{t(`만들 때와 같은 크기(CPU ${v.workerSize.cores} · 메모리 ${v.workerSize.memory / 1024}GB · 디스크 ${v.workerSize.disk}GB)와 같은 저장소·네트워크를 씁니다.`, `Same size (${v.workerSize.cores} CPU, ${v.workerSize.memory / 1024} GB memory, ${v.workerSize.disk} GB disk), storage and network as before.`)}</Typography>
        <Box sx={{ display: 'flex', gap: 4, mb: 4 }}>
          <TextField select size='small' sx={{ width: 160 }} label={t('더할 개수', 'How many')} value={count} onChange={e => setCount(Number(e.target.value))}>{Array.from({ length: Math.max(1, Math.min(10, MAX_NODES - v.nodes.length)) }, (_, i) => i + 1).map(x => <MenuItem key={x} value={x}>{x}</MenuItem>)}</TextField>
          <Field label={t('첫 노드 주소', 'First address')} value={first} onChange={setFirst} error={!!first && ipNum(first) === null} />
        </Box>
        {problem && <Alert severity='error' sx={{ mb: 4 }}>{buildText(problem, t)}</Alert>}
        {o && ipNum(first) !== null && !problem && <Placement nodes={nodes} existing={v.nodes} o={o} sizes={{ server: v.serverSize, worker: v.workerSize }} onHost={(i, h) => setMoved(m => ({ ...m, [nodes[i].name]: h }))} />}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>{t('취소', 'Cancel')}</Button>
        <Button variant='contained' disabled={busy || ipNum(first) === null || !!problem || !nodes.length || nodes.some(n => !n.host)} onClick={send}>{t('더하기', 'Add')}</Button>
      </DialogActions>
    </Dialog>
  )
}
