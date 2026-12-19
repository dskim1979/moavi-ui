'use client'

// MOAVI 쿠버네티스 만들기·손보기 — 진행 상황 카드 (끝난 것은 보이지 않음)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useEffect, useRef, useState } from 'react'

import useSWR from 'swr'
import { Alert, Box, Button, LinearProgress, Typography } from '@mui/material'

import { jobParts, STEP_LIST } from './buildSteps'
import { buildText } from './buildText'
import { BUILDS } from './BuildWizard'
import { api, ApiError, Confirm, Problem, Section, State, useAgo, useT } from './shared'
import { distOf } from '@/lib/moavi/kube/build/distro'
import type { BuildPublic } from '@/lib/moavi/kube/build/store'

export const useBuilds = (on: boolean) => useSWR<BuildPublic[], ApiError>(on ? BUILDS : null, (url: string) => api<BuildPublic[]>(url), { refreshInterval: d => (d?.some(b => b.status === 'running' && !b.stalled) ? 3000 : 60_000), keepPreviousData: true })

const NODE_TEXT: Record<string, [string, string, string]> = { wait: ['기다림', 'Waiting', 'idle'], vm: ['VM 켜짐', 'VM started', 'warn'], boot: ['설치 준비됨', 'Ready to install', 'warn'], joined: ['설치됨', 'Installed', 'warn'], ready: ['정상', 'Ready', 'ok'] }

function One({ b, canManage, reload }: { b: BuildPublic; canManage: boolean; reload: () => void }) {
  const t = useT()
  const ago = useAgo()
  const [error, setError] = useState<unknown>(null)
  const [removing, setRemoving] = useState(false)
  const { job } = b
  const list: [string, string][] = job ? jobParts(job, b.input.nodes, t, !!b.input.offline, !b.lb && distOf(b.input).id === 'k3s') : STEP_LIST.slice(0, b.input.purpose ? 3 : undefined).map(([id, ko, en]) => [id, t(ko, en)])
  const at = job ? list.findIndex(([id]) => !job.done.includes(id)) : list.findIndex(([id]) => id === b.step)
  const passed = (id: string, i: number) => (job ? job.done.includes(id) : i < at)
  const stopped = b.status === 'failed' || b.stalled
  const post = async (action: string) => { setError(null); try { await api(`${BUILDS}/${b.id}`, { method: 'POST', body: JSON.stringify({ action }) }); reload() } catch (e) { setError(e) } }
  const name = b.input.name
  const title = job?.kind === 'upgrade' ? t(`${name} 을(를) ${job.to} 로 올리는 중`, `Upgrading ${name} to ${job.to}`) : job?.kind === 'remove' ? t(`${name} 에서 ${job.node} 빼는 중`, `Removing ${job.node} from ${name}`) : job?.kind === 'lb' ? t(`${name} 의 외부 주소를 정하는 중`, `Setting the external addresses of ${name}`) : job?.kind === 'harden' ? t(`${name} 의 관리 노드 보안 설정을 고치는 중 (CIS)`, `Fixing the management node settings of ${name} (CIS)`) : job?.kind === 'replace' ? t(`${name} 의 ${job.node} 를 새 VM 으로 바꾸는 중 (자동 복구)`, `Replacing ${job.node} of ${name} with a new VM (auto repair)`) : job?.kind === 'backup' ? t(`${name} 의 자동 백업을 정하는 중`, `Setting the backup of ${name}`)
    : job?.kind === 'restore' ? t(`${name} 을(를) 백업 시점으로 되돌리는 중`, `Restoring ${name}`) : b.input.purpose ? t(`아코디언용 서버 ${name} 준비 중`, `Preparing servers for Accordion: ${name}`) : b.clusterId ? t(`${name} 에 노드 더하는 중`, `Adding nodes to ${name}`) : t(`${name} 만드는 중`, `Creating ${name}`)

  return (
    <Section title={title} note={`${t('시작', 'Started')} ${ago(b.startedAt ?? b.createdAt)}`}
      action={stopped && canManage ? <Box sx={{ display: 'flex', gap: 2 }}><Button size='small' onClick={() => setRemoving(true)}>{job ? t('그만두기', 'Give up') : t('기록 지우기', 'Remove record')}</Button><Button size='small' variant='contained' onClick={() => post('resume')}>{t('이어서 하기', 'Continue')}</Button></Box> : undefined}>
      {stopped ? null : <LinearProgress variant='determinate' value={Math.max(4, ((at < 0 ? list.length : at) / list.length) * 100)} aria-label={t('진행률', 'Progress')} sx={{ mb: 3 }} />}
      <Problem error={error} />
      {b.status === 'failed' && b.error && <Alert severity='error' sx={{ mb: 3 }}>{b.error.node && <strong>{b.error.node}: </strong>}{buildText(b.error.code, t)}{b.error.text && b.error.text !== b.error.code && <Box component='pre' sx={{ m: 0, mt: 2, fontSize: 12, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{b.error.text}</Box>}</Alert>}
      {b.stalled && <Alert severity='warning' sx={{ mb: 3 }}>{t('진행이 멈췄습니다 (MOAVI 를 다시 시작한 경우). 이어서 하면 하던 곳부터 계속합니다.', 'It stopped (MOAVI was restarted). Continue picks up where it was.')}</Alert>}
      <Box component='ol' sx={{ display: 'flex', flexWrap: 'wrap', gap: 3, listStyle: 'none', p: 0, m: 0, mb: job ? 0 : 4 }}>
        {list.map(([id, label], i) => <Box component='li' key={id} aria-current={i === at ? 'step' : undefined} sx={{ color: i === at ? 'text.primary' : 'text.secondary', fontWeight: i === at ? 700 : 400, fontSize: 14 }}><State level={passed(id, i) ? 'ok' : i !== at ? 'idle' : stopped ? 'bad' : 'warn'}>{label}</State></Box>)}
      </Box>
      {!job && <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))' }}>
        {b.input.nodes.map(n => {
          const [ko, en, level] = NODE_TEXT[b.nodes[n.name]?.state ?? 'wait']

          return <Box key={n.name} sx={{ bgcolor: 'action.hover', borderRadius: 1, p: 3 }}><Typography variant='body2' fontWeight={600}>{n.name}</Typography><Typography variant='caption' color='text.secondary' component='p'>{n.host} · VM {n.vmid} · {n.ip}</Typography><Typography variant='body2' component='div'><State level={b.error?.node === n.name ? 'bad' : level}>{t(ko, en)}</State></Typography></Box>
        })}
      </Box>}
      {removing && job && <Confirm danger title={t('그만두기', 'Give up')} button={t('그만두기', 'Give up')} onClose={() => setRemoving(false)} onRun={async () => { await api(`${BUILDS}/${b.id}`, { method: 'POST', body: JSON.stringify({ action: 'dismiss' }) }); reload() }}
        text={job.kind === 'restore' && job.done.length ? t('되돌리는 도중입니다. 멈춘 관리 노드가 있으면 그대로 남습니다. 가능하면 이어서 하세요.', 'The restore is half done. Management nodes that were stopped stay stopped. Continue if you can.')
          : t('이미 끝난 부분은 되돌리지 않고, 남은 일만 하지 않습니다. 클러스터와 노드는 그대로 씁니다.', 'What is done stays done; the rest is left out. The cluster and its nodes stay in use.')} />}
      {removing && !job && <Confirm danger title={t('만들기 기록 지우기', 'Remove the record')} button={t('지우기', 'Remove')} onClose={() => setRemoving(false)} onRun={async () => { await api(`${BUILDS}/${b.id}`, { method: 'DELETE' }); reload() }}
        text={t('기록과 노드 접속 키만 지웁니다. 이미 만든 VM 은 그대로 남으므로 필요 없으면 인벤토리에서 지우세요. 이 뒤로는 이어서 하거나 노드를 더할 수 없습니다.', 'Only the record and the key to the nodes are removed. The VMs stay: delete them in the inventory if you do not need them. It can no longer be continued, nor get more workers.')} />}
    </Section>
  )
}

export default function BuildProgress({ builds, canManage, reload, onDone }: { builds: BuildPublic[]; canManage: boolean; reload: () => void; onDone: () => void }) {
  // 만들기가 끝나면 클러스터 목록을 바로 새로 읽음
  const open = builds.filter(b => b.status !== 'done')
  const before = useRef(open.length)
  useEffect(() => { if (open.length < before.current) onDone(); before.current = open.length }, [open.length, onDone])

  return <>{open.map(b => <One key={b.id} b={b} canManage={canManage} reload={reload} />)}</>
}
