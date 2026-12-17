'use client'

// MOAVI 쿠버네티스 — 맨텍 아코디언과 함께 쓰기
//  AccordionServers: 아코디언을 설치할 VM 을 준비하고, 설치 화면에 적을 노드 정보를 정리
//  AccordionPanel  : 등록한 아코디언 클러스터의 콘솔 열기, 알림, 자체 백업 상태
//  Ready           : 둘이 함께 쓰는 것. 마스터를 서로 다른 서버에 두는 분산 규칙과 방화벽 규칙 묶음 (기존 DRS·방화벽 API 로 만듦)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useState } from 'react'

import Link from 'next/link'
import useSWR from 'swr'
import { Alert, Box, Button, Link as MuiLink, Typography } from '@mui/material'

import type { AccView } from '@/lib/moavi/kube/accordion'
import type { BuildPublic } from '@/lib/moavi/kube/build/store'
import type { NodePlace } from '@/lib/moavi/kube/placement'

import { BUILDS } from './BuildWizard'
import type { PanelProps } from './MoaviKube'
import { usePlacement } from './StatusPanels'
import { api, ApiError, BASE, Confirm, Loading, Problem, Rows, Section, State, useAgo, useT } from './shared'

interface ReadyNode { name: string; ip: string; vmid: number; master: boolean }

/** 아코디언 매뉴얼의 노드 사이 포트 (Calico·Cilium 포함). 노드끼리만 */
export const BETWEEN: [string, string | undefined, string][] = [
  ['tcp', '22,6443,8443,2379:2380,10250,10255:10259', 'SSH, Kubernetes, etcd'], ['tcp', '9100,5000:5001,30000:30003,31000', 'Accordion, registry, metrics'], ['tcp', '179,4240,4244:4245,4250,9962:9965', 'Calico, Cilium'],
  ['udp', '4789,6081,8472,51871', 'Calico, Cilium'], ['ipencap', undefined, 'Calico IP-in-IP'], ['icmp', undefined, 'Ping'],
]
const OPEN: [string, string][] = [['80,443', 'Ingress'], ['30000,31000', 'Accordion console']]

/** 기존 API 를 그대로 부름: 권한 확인과 감사 로그가 그쪽에 있음 */
async function call<R = any>(url: string, body?: object): Promise<R> {
  const r = await fetch(url, body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const j = await r.json().catch(() => null)
  if (!r.ok) throw new Error(j?.error || `HTTP ${r.status}`)

  return (j?.data ?? j) as R
}
const short = (name: string) => `acc-${name.toLowerCase().replace(/[^a-z0-9-]/g, '-')}`.slice(0, 18).replace(/-+$/, '')

export async function makeFirewall(connectionId: string, name: string, nodes: ReadyNode[]) {
  const [fw, id] = ['/api/v1/firewall', encodeURIComponent(connectionId)]
  const set = short(name)
  const [sets, groups] = await Promise.all([call<any[]>(`${fw}/ipsets/${id}`), call<any[]>(`${fw}/groups/${id}`)])
  const had = sets.find(s => s.name === set)
  if (!had) await call(`${fw}/ipsets/${id}`, { name: set, comment: `Accordion ${name} (MOAVI)` })
  const there = new Set((had?.members ?? had?.entries ?? []).map((m: any) => String(m.cidr).replace(/\/32$/, '')))
  for (const n of nodes) if (n.ip && !there.has(n.ip)) await call(`${fw}/ipsets/${id}/${set}/entries`, { cidr: n.ip, comment: n.name })
  const group = groups.find(g => g.group === set)
  if (!group) await call(`${fw}/groups/${id}`, { group: set, comment: `Accordion ${name} (MOAVI)` })
  // 만들다 끊긴 것을 다시 눌렀을 때 같은 규칙이 겹치지 않게
  const have = new Set((group?.rules ?? []).map((r: any) => `${r.proto}/${r.dport ?? ''}`))
  const rules = [...BETWEEN.map(([proto, dport, comment]) => ({ proto, dport, comment, source: `+${set}` })), ...OPEN.map(([dport, comment]) => ({ proto: 'tcp', dport, comment, source: undefined }))]
  for (const r of rules) if (!have.has(`${r.proto}/${r.dport ?? ''}`)) await call(`${fw}/groups/${id}/${set}/rules`, { type: 'in', action: 'ACCEPT', enable: 1, ...r })

  return set
}

function Ready({ connectionId, name, nodes }: { connectionId: string; name: string; nodes: ReadyNode[] }) {
  const t = useT()
  const masters = nodes.filter(n => n.master)
  const rules = useSWR<any[]>(masters.length > 1 ? '/api/v1/orchestrator/drs/rules' : null, (u: string) => call(u), { revalidateOnFocus: false, shouldRetryOnError: false })
  const kept = rules.data?.find(r => r.enabled && r.type === 'anti-affinity' && r.connection_id === connectionId && masters.every(m => (r.vmids ?? []).includes(m.vmid)))
  const [open, setOpen] = useState<'drs' | 'fw' | null>(null)
  const [made, setMade] = useState('')

  return (
    <Box sx={{ display: 'flex', gap: 3, flexWrap: 'wrap', alignItems: 'center', mt: 3 }}>
      {masters.length > 1 && (kept ? <State level='ok'>{t('마스터를 서로 다른 서버에 두는 규칙이 있음', 'A rule keeps the masters on different servers')}</State> : <Button size='small' variant='outlined' disabled={!rules.data} startIcon={<i className='ri-git-branch-line' />} onClick={() => setOpen('drs')}>{t('마스터 분산 규칙 만들기', 'Keep masters apart')}</Button>)}
      <Button size='small' variant='outlined' startIcon={<i className='ri-shield-line' />} onClick={() => setOpen('fw')}>{t('방화벽 규칙 묶음 만들기', 'Make a firewall group')}</Button>
      {made && <Alert severity='success' sx={{ width: '100%' }}>{t(`방화벽에 보안 그룹 '${made}' 이 있습니다. 관리자 PC 와 MOAVI 주소(22·6443번)를 더한 뒤 방화벽 화면에서 노드 VM 에 적용하세요.`, `Security group '${made}' is ready. Add the addresses of your PC and MOAVI (ports 22 and 6443), then apply it to the node VMs on the firewall page.`)}</Alert>}
      {open === 'drs' && <Confirm title={t('마스터 분산 규칙', 'Keep the masters apart')} button={t('만들기', 'Create')} onClose={() => setOpen(null)} onRun={async () => { await call('/api/v1/orchestrator/drs/rules', { name: `${short(name)}-masters`, type: 'anti-affinity', connectionId, enabled: true, required: true, vmids: masters.map(m => m.vmid) }); await rules.mutate() }}
        text={t(`마스터 ${masters.map(m => m.name).join(', ')} 을(를) 서로 다른 물리 서버에 두는 DRS 규칙을 만듭니다. 서버 한 대가 멈춰도 아코디언의 관리 기능이 이어집니다.`, `Creates a DRS rule that keeps ${masters.map(m => m.name).join(', ')} on different servers, so that Accordion goes on when one server stops.`)} />}
      {open === 'fw' && <Confirm title={t('방화벽 규칙 묶음', 'Firewall group')} button={t('만들기', 'Create')} onClose={() => setOpen(null)} onRun={async () => setMade(await makeFirewall(connectionId, name, nodes))}
        text={t(`아코디언 매뉴얼의 포트 표로 보안 그룹 '${short(name)}' 을 만듭니다. 노드 사이 포트는 노드 ${nodes.length}대의 주소에서만 열고, 웹(80·443)과 콘솔(30000·31000)은 모두에게 엽니다. 만들기만 하고 VM 에 적용하지는 않습니다.`, `Makes the security group '${short(name)}' from the port table of the Accordion manual. Ports between nodes open only for the ${nodes.length} nodes; web (80, 443) and the console (30000, 31000) open for all. It is not applied to any VM yet.`)} />}
    </Box>
  )
}

export function AccordionServers({ builds, canManage, onPrepare, onAdd, reload }: { builds: BuildPublic[]; canManage: boolean; onPrepare?: () => void; onAdd: () => void; reload: () => void }) {
  const t = useT()
  const [gone, setGone] = useState<BuildPublic | null>(null)
  const [copied, setCopied] = useState('')
  const list = builds.filter(b => b.input.purpose === 'accordion' && b.status === 'done')
  if (!list.length && !onPrepare) return null
  const rows = (b: BuildPublic) => b.input.nodes.map(n => ({ ...n, nic: b.nodes[n.name]?.nic ?? '' }))
  const copy = async (b: BuildPublic) => {
    await navigator.clipboard.writeText(['hostname,ip,nic,role,ssh_user,ssh_port', ...rows(b).map(n => [n.name, n.ip, n.nic, n.role === 'server' ? 'master' : 'worker', 'moavi', 22].join(','))].join('\n'))
    setCopied(b.id)
  }

  return (
    <Section title={t('아코디언과 함께 쓰기', 'Use with Accordion')} action={onPrepare && <Button size='small' variant='outlined' startIcon={<i className='ri-server-line' />} onClick={onPrepare}>{t('아코디언용 서버 준비', 'Prepare servers')}</Button>}>
      <Typography variant='body2' color='text.secondary'>{t('맨텍 아코디언을 설치할 VM 을 물리 서버에 나누어 만들고, 설치가 끝나면 아코디언에서 받은 kubeconfig 로 등록합니다.', 'Create the VMs for Mantech Accordion, spread over the servers. Once it is installed, add it with the kubeconfig from Accordion.')}</Typography>
      {list.map(b => (
        <Box key={b.id} sx={{ mt: 4, pt: 4, borderTop: 1, borderColor: 'divider' }}>
          <Box sx={{ display: 'flex', gap: 2, alignItems: 'center', flexWrap: 'wrap', mb: 2 }}><Typography fontWeight={700} sx={{ flex: 1 }}>{b.input.name}</Typography><Button size='small' onClick={() => copy(b)}>{copied === b.id ? t('복사했습니다', 'Copied') : t('노드 정보 복사 (CSV)', 'Copy node list (CSV)')}</Button>{canManage && <><Button size='small' onClick={onAdd}>{t('설치한 뒤 등록', 'Add once installed')}</Button><Button size='small' color='error' onClick={() => setGone(b)}>{t('기록 지우기', 'Remove record')}</Button></>}</Box>
          <Rows rows={rows(b)} keyOf={n => n.name} empty='' columns={[
            { head: t('호스트 이름', 'Host name'), cell: n => n.name }, { head: 'IP', cell: n => n.ip }, { head: 'NIC', cell: n => n.nic || '—' }, { head: t('역할', 'Role'), cell: n => (n.role === 'server' ? t('마스터', 'Master') : t('워커', 'Worker')) },
            { head: 'SSH', cell: () => 'moavi · 22' }, { head: t('물리 서버', 'Server'), cell: n => `${n.host} · VM ${n.vmid}` },
          ]} />
          <Typography variant='body2' color='text.secondary' sx={{ mt: 2 }}>{t("아코디언 설치 화면에 위 정보를 적고, SSH 키는 만들 때 넣은 공개키의 개인키를 쓰세요. 'moavi' 사용자는 비밀번호 없이 sudo 를 쓸 수 있습니다.", "Enter these in the Accordion installer, with the private key of the public key you gave. The user 'moavi' has sudo without a password.")}{b.input.vip ? ` ${t('부하 분산(LB)용으로 비워 둔 주소', 'Address kept for the load balancer')}: ${b.input.vip}` : ''}</Typography>
          {canManage && <Ready connectionId={b.input.connectionId} name={b.input.name} nodes={b.input.nodes.map(n => ({ name: n.name, ip: n.ip, vmid: n.vmid, master: n.role === 'server' }))} />}
        </Box>
      ))}
      {gone && <Confirm danger title={t('기록 지우기', 'Remove the record')} button={t('지우기', 'Remove')} text={t('이 목록만 지웁니다. VM 은 그대로 남습니다.', 'Only this list is removed. The VMs stay.')} onClose={() => setGone(null)} onRun={async () => { await api(`${BUILDS}/${gone.id}`, { method: 'DELETE' }); reload() }} />}
    </Section>
  )
}

export default function AccordionPanel({ cluster, canConfigure, go }: PanelProps) {
  const t = useT()
  const ago = useAgo()
  const { data: d, error, isLoading } = useSWR<AccView, ApiError>(`${BASE}/${cluster.id}/accordion`, (u: string) => api<AccView>(u), { refreshInterval: 60_000, shouldRetryOnError: false })
  const placement = usePlacement(cluster.id)
  const places = (placement.data?.places ?? []) as NodePlace[]
  const ids = [...new Set(places.flatMap(p => (p.vm ? [p.vm.connectionId] : [])))]
  const nodes: ReadyNode[] = places.flatMap(p => (p.vm ? [{ name: p.node, vmid: p.vm.vmid, master: p.controlPlane, ip: d?.nodes.find(n => n.name === p.node)?.ip ?? '' }] : []))
  const SEV: Record<string, string> = { critical: 'bad', error: 'bad', warning: 'warn' }

  return (
    <Box>
      <Loading on={isLoading} />
      <Problem error={error} />
      <Section title={t('아코디언 콘솔', 'Accordion console')} note={t('앱 배포와 정책은 아코디언에서 합니다', 'Apps and policies are managed in Accordion')}>
        {d && !d.consoles.length && <Typography variant='body2' color='text.secondary'>{t('콘솔 포트(30000·31000)가 열려 있지 않습니다.', 'The console ports (30000, 31000) are not open.')}</Typography>}
        {d?.consoles.map(c => <Box key={c.kind} sx={{ display: 'flex', gap: 3, flexWrap: 'wrap', alignItems: 'center', mb: 2 }}>
          <Button variant='contained' size='small' href={c.urls[0]} target='_blank' rel='noopener noreferrer' disabled={!c.urls.length} startIcon={<i className='ri-external-link-line' />}>{c.kind === 'host' ? t('콘솔 열기', 'Open the console') : t('멤버 콘솔 열기', 'Open the member console')}</Button>
          {c.urls.slice(1).map(u => <MuiLink key={u} href={u} target='_blank' rel='noopener noreferrer' variant='body2'>{u.replace('https://', '')}</MuiLink>)}
        </Box>)}
      </Section>
      <Section title={t('아코디언 알림', 'Alerts from Accordion')} note={d?.alerts ? t(`지금 ${d.alerts.length}개`, `${d.alerts.length} now`) : undefined}>
        {d && !d.alerts && <Typography variant='body2' color='text.secondary'>{t('아코디언의 알림 서버(Alertmanager)를 읽을 수 없습니다. 등록한 접속 정보에 서비스 프록시 권한이 있는지 확인하세요.', "Accordion's Alertmanager cannot be read. Check that the credentials may use the service proxy.")}</Typography>}
        {d?.alerts && <Rows rows={d.alerts} keyOf={(a, i) => `${a.name}${i}`} max={360} empty={t('지금 울리는 알림이 없습니다.', 'No alert right now.')} columns={[{ head: t('알림', 'Alert'), cell: a => <State level={SEV[a.severity] ?? 'idle'}>{a.name}</State> }, { head: t('네임스페이스', 'Namespace'), cell: a => a.namespace || '—' }, { head: t('내용', 'Text'), cell: a => a.text }, { head: t('시작', 'Since'), cell: a => ago(a.since) }]} />}
      </Section>
      <Section title={t('아코디언 자체 백업', "Accordion's own backups")}>
        {d && !d.backups && <Typography variant='body2' color='text.secondary'>{t('백업 작업을 읽을 권한이 없습니다.', 'No permission to read the backup jobs.')}</Typography>}
        {d?.backups && <Rows rows={d.backups} keyOf={b => b.name} empty={t('백업 작업이 없습니다.', 'No backup job.')} columns={[{ head: t('작업', 'Job'), cell: b => <State level={b.suspended ? 'idle' : !b.ok ? 'warn' : b.last && b.ok < b.last && Date.now() - Date.parse(b.last) > 3600_000 ? 'bad' : 'ok'}>{b.name}</State> }, { head: t('일정', 'Schedule'), cell: b => b.schedule }, { head: t('마지막 실행', 'Last run'), cell: b => ago(b.last) }, { head: t('마지막 성공', 'Last success'), cell: b => ago(b.ok) }]} />}
        <Typography variant='body2' color='text.secondary' sx={{ mt: 3 }}>{t('이 백업은 클러스터 안에서 돕니다. 서버나 저장소를 통째로 잃을 때를 대비해 노드 VM 도 ', 'These run inside the cluster. In case a whole server or storage is lost, also back up the node VMs on the ')}<MuiLink component={Link} href='/operations/backups'>{t('MOAVI 백업', 'MOAVI backup page')}</MuiLink>{t('으로 보호하세요.', '.')}</Typography>
      </Section>
      <Section title={t('물리 서버와의 연결', 'Servers underneath')} action={<Button size='small' onClick={() => go('placement')}>{t('서버가 멈추면?', 'What if a server stops?')}</Button>}>
        <Typography variant='body2' color='text.secondary'>{places.length ? t(`노드 ${places.length}대 중 ${nodes.length}대가 MOAVI 의 VM 과 연결되었습니다. 서버가 멈추면 영향을 받는 앱을 알리고, 아코디언의 이벤트 화면에도 남길 수 있습니다 (서버 연결 화면에서 설정).`, `${nodes.length} of ${places.length} nodes are linked to VMs in MOAVI. When a server stops, the affected apps are reported, also in the event screen of Accordion if you turn it on under Servers.`) : t('노드와 연결된 VM 을 아직 찾지 못했습니다.', 'No VM has been linked to a node yet.')}</Typography>
        {canConfigure && ids.length === 1 && d && <Ready connectionId={ids[0]} name={cluster.name} nodes={nodes} />}
      </Section>
    </Box>
  )
}
