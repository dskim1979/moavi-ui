'use client'

// MOAVI 쿠버네티스 — 현황: 개요(문제 먼저, 사용률, 노드·앱)와 서버 연결(물리 서버 → VM → 노드 → 앱, 서버가 멈추면 무엇이 멈추는지)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useState, type ReactNode } from 'react'

import Link from 'next/link'
import useSWR from 'swr'
import { Alert, Box, Button, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material'

import type { AppUse } from '@/lib/moavi/kube/model'
import { hostOf, splitExample, whatIf, type Impact, type NodePlace } from '@/lib/moavi/kube/placement'

import type { Cluster, PanelProps } from './MoaviKube'
import OutageAlerts from './OutageAlerts'
import { api, BAD_TEXT, BASE, cores, Dot, Loading, Meter, Problem, Rows, Section, size, State, useAgo, useT, useView, type ApiError } from './shared'

type T = (ko: string, en: string) => string
const wrap = (min: number) => ({ display: 'grid', gap: 3, gridTemplateColumns: `repeat(auto-fit, minmax(min(${min}px, 100%), 1fr))` })
const tile = { bgcolor: 'action.hover', borderRadius: 2, p: 4, minWidth: 0 }

export const usePlacement = (id: string | null) => useSWR<any, ApiError>(id ? `${BASE}/${id}/placement` : null, (url: string) => api(url), { refreshInterval: 60_000, revalidateOnFocus: false, shouldRetryOnError: false })

/** 머리글의 '확인할 것' 개수. 화면이 부르는 것과 같은 요청이라 한 번만 나감 */
export function useToCheck(cluster: Cluster | undefined, on: boolean): number | null {
  const id = cluster && on ? cluster.id : null
  const view = useView(id ?? '', id ? 'overview' : null, {}, 30_000)
  const placement = usePlacement(id)

  return id && view.data ? view.data.problems.length + (placement.data?.risks ?? []).filter((r: any) => r.level === 'bad').length : null
}

const RISK: Record<string, [string, string, string, string]> = {
  'single-host': ['서버 한 대가 멈추면 전체가 멈춥니다', 'If one server stops, everything stops', '노드가 모두 이 서버에 있습니다. 앱을 여러 개로 늘려 두어도 함께 멈춥니다.', 'Every node is on this server. Replicated apps stop with it too.'],
  'control-plane': ['관리 노드가 모두 서버 한 대에 있습니다', 'Every control plane node is on one server', '이 서버가 멈추면 배포와 복구를 할 수 없습니다.', 'If it stops, nothing can be deployed or recovered.'],
  quorum: ['서버 한 대가 멈추면 클러스터를 관리할 수 없습니다', 'Losing one server stops cluster management', '남은 관리 노드가 과반수가 되지 않습니다.', 'The remaining control plane nodes lose the majority.'],
  workload: ['여러 개로 늘린 앱이 서버 한 대에 몰려 있습니다', 'Replicated apps sit on one server', '이 서버가 멈추면 아래 앱이 모두 멈춥니다.', 'If it stops, all of these apps stop.'],
}

const WHY: [RegExp, string, string][] = [
  [/CrashLoopBackOff/, '켜지면 곧 꺼져서 되풀이해 다시 시작하고 있습니다.', 'It stops soon after starting and keeps being restarted.'], [/OOMKilled/, '메모리 한도를 넘어 멈췄습니다.', 'It went over its memory limit.'],
  [/ImagePull|ErrImage|InvalidImage/, '컨테이너 이미지를 받지 못했습니다.', 'The container image could not be pulled.'], [/ConfigError/, '필요한 설정(ConfigMap·Secret)을 찾지 못했습니다.', 'A ConfigMap or Secret it needs is missing.'],
  [/^(Error|ExitCode)/, '오류로 꺼졌습니다.', 'It stopped with an error.'], [/^Pending$/, '놓을 노드를 찾지 못했습니다.', 'No node can take it.'], [/^Terminating$/, '지우는 중인데 끝나지 않습니다.', 'It is being deleted but does not finish.'],
  [/^Running$/, '켜져 있지만 준비 확인을 통과하지 못했습니다.', 'It runs but does not pass its readiness check.'], [/Evicted/, '노드의 자원이 모자라 내보내졌습니다.', 'The node ran short of resources and removed it.'], [/^Init/, '준비 단계를 끝내지 못했습니다.', 'Its init step does not finish.'],
]
const PRESSURE: Record<string, [string, string]> = { MemoryPressure: ['의 메모리가 모자랍니다', ' is short of memory'], DiskPressure: ['의 디스크가 모자랍니다', ' is short of disk'], PIDPressure: ['의 프로세스 수가 한도에 가깝습니다', ' is short of process IDs'], NetworkUnavailable: ['의 네트워크가 준비되지 않았습니다', ' has no network'] }

/** 쿠버네티스의 말을 사람이 읽을 한 문장으로. 모르는 것은 원래 말을 아래 줄에 그대로 보여 줌 */
export function say(p: any, t: T): { title: string; text: string } {
  if (p.kind === 'Node') return { title: PRESSURE[p.reason] ? t(`${p.name} 노드${PRESSURE[p.reason][0]}`, `Node ${p.name}${PRESSURE[p.reason][1]}`) : t(`${p.name} 노드가 응답하지 않습니다`, `Node ${p.name} does not answer`), text: '' }
  if (p.kind === 'PersistentVolumeClaim') return { title: t(`${p.name} 디스크를 쓸 수 없습니다`, `Volume ${p.name} cannot be used`), text: p.reason === 'Lost' ? t('연결된 디스크가 사라졌습니다.', 'The volume behind it is gone.') : t('디스크가 아직 만들어지지 않았습니다.', 'The volume has not been created yet.') }
  if (p.kind !== 'Pod') return { title: p.level === 'bad' ? t(`${p.name} 앱이 실행되지 않습니다`, `${p.name} is not running`) : t(`${p.name} 앱이 일부만 실행 중입니다`, `${p.name} runs only in part`), text: p.reason === 'ProgressDeadlineExceeded' ? t('배포가 제시간에 끝나지 않았습니다.', 'The rollout did not finish in time.') : '' }
  const why = WHY.find(([re]) => re.test(p.reason))
  const name = p.owner?.name ?? p.name

  return { title: p.count > 1 ? t(`${name} 앱의 파드 ${p.count}개에 문제가 있습니다`, `${p.count} pods of ${name} have a problem`) : p.level === 'bad' ? t(`${name} 앱이 실행되지 않습니다`, `${name} is not running`) : t(`${name} 앱이 준비되지 않았습니다`, `${name} is not ready`), text: why ? t(why[1], why[2]) : '' }
}

function LastLog({ id, p }: { id: string; p: any }) {
  const t = useT()
  const q = new URLSearchParams({ do: 'logs', ns: p.namespace, pod: p.name, container: p.container, tail: '1' })
  const { data } = useSWR<{ text: string }, ApiError>(`${BASE}/${id}/pod?${q}`, (url: string) => api(url), { revalidateOnFocus: false, shouldRetryOnError: false })
  const line = data?.text?.trim().replace(/^\d{4}-\S+Z /, '').slice(0, 300)

  return line ? <Box sx={{ px: 3, py: 2, borderRadius: 1, bgcolor: 'action.hover', fontFamily: 'monospace', fontSize: 13, overflowWrap: 'anywhere' }}>{t('마지막 로그', 'Last log line')}: {line}</Box> : null
}

const Issue = ({ level, title, children, actions }: { level: string; title: string; children: ReactNode; actions?: ReactNode }) => {
  const color = level === 'bad' ? 'error' : level === 'ok' ? 'success' : 'warning'

  return (
    <Box component='article' sx={{ p: 5, borderRadius: 2, border: 1, borderColor: `${color}.mainOpacity`, bgcolor: `${color}.lightOpacity`, display: 'flex', flexDirection: 'column', gap: 2.5, minWidth: 0 }}>
      <Typography variant='h6' component='h3' fontWeight={700} sx={{ overflowWrap: 'anywhere' }}>{title}</Typography>
      {children}
      {actions && <Box sx={{ display: 'flex', gap: 2, flexWrap: 'wrap', mt: 'auto' }}>{actions}</Box>}
    </Box>
  )
}

/** 파란 막대 = 지금 쓰는 양, 세로 선 = 앱이 예약한 양 */
function UseBar({ used, asked, of, label, height = 10 }: { used: number | null; asked: number; of: number; label: string; height?: number }) {
  const pct = (n: number) => (of > 0 ? Math.min(100, (n / of) * 100) : 0)
  const p = pct(used ?? 0)

  return (
    <Box role='img' aria-label={label} sx={{ position: 'relative', height, borderRadius: height, bgcolor: 'action.disabledBackground' }}>
      {used !== null && <Box sx={{ position: 'absolute', inset: 0, right: 'auto', width: `${p}%`, minWidth: 4, borderRadius: height, bgcolor: p > 90 ? 'error.main' : p > 75 ? 'warning.main' : 'primary.main' }} />}
      <Box sx={{ position: 'absolute', left: `calc(${pct(asked)}% - 1px)`, top: -4, bottom: -4, width: 2, bgcolor: 'text.primary' }} />
    </Box>
  )
}

function Cells({ ok, bad, max = 24, px = 18 }: { ok: number; bad: number; max?: number; px?: number }) {
  const list = [...Array(bad).fill(false), ...Array(ok).fill(true)] as boolean[]

  return (
    <Box aria-hidden sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1 }}>
      {list.slice(0, max).map((good, i) => <Box key={i} sx={{ width: px, height: px, borderRadius: 1, ...(good ? { bgcolor: 'success.main' } : { border: 3, borderColor: 'error.main' }) }} />)}
      {list.length > max && <Typography variant='caption'>+{list.length - max}</Typography>}
    </Box>
  )
}

const Big = ({ label, value, unit, bar, lines }: { label: string; value: string; unit: string; bar: ReactNode; lines: string[] }) => (
  <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
    <Typography variant='body2' color='text.secondary'>{label}</Typography>
    <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 1.5 }}><Box component='span' sx={{ fontSize: 36, lineHeight: 1, fontWeight: 600 }}>{value}</Box><Typography component='span' color='text.secondary'>{unit}</Typography></Box>
    {bar}
    <Typography variant='caption' color='text.secondary' sx={{ whiteSpace: 'pre-line' }}>{lines.join('\n')}</Typography>
  </Box>
)

const share = (n: number, of: number) => (of > 0 ? ((n / of) * 100).toFixed((n / of) * 100 < 99.95 ? 1 : 0) : '0')
const CARDS = 12
const OPENS = /^(Deployment|StatefulSet|DaemonSet|ReplicaSet|Job|Pod)$/

export function OverviewPanel({ cluster, canExec, go }: PanelProps) {
  const t = useT()
  const ago = useAgo()
  const { data: d, error, isLoading } = useView(cluster.id, 'overview', {}, 30_000)
  const placement = usePlacement(cluster.id)
  const expires = d?.accessExpires ? Math.floor((Date.parse(d.accessExpires) - Date.now()) / 86_400_000) : null
  if (!d) return <><Loading on={isLoading} /><Problem error={error} /></>

  const risks = (placement.data?.risks ?? []).filter((r: any) => r.level === 'bad')
  const nodes = d.nodes as any[]
  const apps = [...(d.apps as AppUse[])].map(a => ({ ...a, ok: a.at.reduce((n, x) => n + x.ok, 0), bad: a.at.reduce((n, x) => n + x.bad, 0) })).map(a => ({ ...a, short: Math.max(a.bad, a.want - a.ok) })).sort((a, b) => Number(b.short > 0) - Number(a.short > 0) || a.namespace.localeCompare(b.namespace) || a.name.localeCompare(b.name))
  const onNode = (name: string) => (d.apps as AppUse[]).flatMap(a => a.at).filter(x => x.node === name).reduce((n, x) => ({ ok: n.ok + x.ok, bad: n.bad + x.bad }), { ok: 0, bad: 0 })
  const sum = (f: (n: any) => number) => nodes.reduce((n, x) => n + f(x), 0)
  const [cpu, memory] = [{ of: sum(n => n.cpu), asked: sum(n => n.asked.cpu), used: d.metrics ? sum(n => n.used?.cpu ?? 0) : null }, { of: sum(n => n.memory), asked: sum(n => n.asked.memory), used: d.metrics ? sum(n => n.used?.memory ?? 0) : null }]
  const big = (label: string, u: typeof cpu, f: (n: number) => string) => <Big label={label} value={share(u.used ?? u.asked, u.of)} unit={u.used === null ? t('% 예약', '% requested') : '%'} bar={<UseBar {...u} label={`${label} ${share(u.used ?? u.asked, u.of)}%`} />}
    lines={[u.used === null ? t('지금 사용량은 metrics-server 가 있어야 보입니다', 'Current use needs metrics-server') : t(`${f(u.used)} / ${f(u.of)} 사용`, `${f(u.used)} / ${f(u.of)} in use`), t(`${f(u.asked)} 예약`, `${f(u.asked)} requested`)]} />
  const ready = nodes.filter(n => n.status === 'Ready').length
  const wrong = d.counts.pods - d.counts.running
  const details = (p: any) => go('resources', { kind: p.kind, name: p.name, ...(p.namespace ? { ns: p.namespace } : {}) })
  const shown = d.problems.slice(0, 4) as any[]
  const rest = d.problems.slice(4) as any[]
  const logged = canExec ? shown.find(p => p.kind === 'Pod' && p.container && /CrashLoop|Error|ExitCode|OOM/.test(p.reason)) : null

  return (
    <Box>
      <Loading on={isLoading} />
      <Problem error={error} />
      {expires !== null && expires < 30 && <Alert severity={expires < 7 ? 'error' : 'warning'} sx={{ mb: 4 }}>{t(`MOAVI 가 쓰는 접속 인증서가 ${expires}일 뒤 만료됩니다. 설정에서 접속 정보를 바꾸세요.`, `The certificate MOAVI uses expires in ${expires} day(s). Replace the credentials under Settings.`)}</Alert>}
      <Box sx={{ ...wrap(360), gap: 4, mb: 5 }}>
        {shown.map((p, i) => {
          const { title, text } = say(p, t)

          return (
            <Issue key={i} level={p.level} title={title} actions={<>
              {p.kind === 'Pod' && canExec && <Button variant='contained' onClick={() => go('resources', { kind: 'Pod', ns: p.namespace, name: p.name, show: 'logs' })}>{t('로그 보기', 'Open the log')}</Button>}
              <Button variant='outlined' color='inherit' onClick={() => details(p)}>{t('자세히 보기', 'Details')}</Button>
            </>}>
              <Typography variant='body2'>{[p.namespace, p.node, text].filter(Boolean).join(' · ')}{p.restarts > 0 ? t(` 지금까지 ${p.restarts}번 다시 시작했습니다.`, ` Restarted ${p.restarts} time(s) so far.`) : ''}</Typography>
              <Typography variant='caption' color='text.secondary' sx={{ overflowWrap: 'anywhere', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }} title={p.message}>{[p.reason, p.message, p.since && ago(p.since)].filter(Boolean).join(' · ')}</Typography>
              {p === logged && <LastLog id={cluster.id} p={p} />}
            </Issue>
          )
        })}
        {risks.map((r: any) => <Issue key={`${r.code}${r.host}`} level='warn' title={t(RISK[r.code][0], RISK[r.code][1])} actions={<Button variant='outlined' color='inherit' onClick={() => go('placement')}>{t('서버 연결 보기', 'Show the servers')}</Button>}><Typography variant='body2'>{r.host} · {t(RISK[r.code][2], RISK[r.code][3])}</Typography></Issue>)}
        {!shown.length && !risks.length && <Issue level='ok' title={t('문제가 없습니다', 'Nothing is wrong')}><Typography variant='body2'>{t('노드와 앱이 모두 정상입니다.', 'Every node and app is healthy.')}</Typography></Issue>}
      </Box>
      {rest.length > 0 && <Section title={t(`그 밖에 확인할 것 ${rest.length}개`, `${rest.length} more to check`)}><Rows rows={rest} keyOf={(_, i) => String(i)} empty='' max={300} onPick={details} columns={[{ head: t('상태', 'State'), cell: r => <State level={r.level}>{r.reason}{r.count > 1 ? ` ×${r.count}` : ''}</State> }, { head: t('대상', 'Object'), cell: r => `${r.kind} ${r.namespace ? `${r.namespace}/` : ''}${r.name}` }, { head: t('내용', 'Message'), cell: r => <Typography variant='body2' color='text.secondary' noWrap title={r.message}>{r.message}</Typography> }, { head: t('언제부터', 'Since'), cell: r => ago(r.since) }]} /></Section>}

      <Section title={t('클러스터 사용률', 'Cluster use')} note={d.metrics ? t('막대는 지금 쓰는 양, 세로 선은 앱이 예약한 양', 'Bar: in use now. Line: requested by apps') : t('세로 선은 앱이 예약한 양', 'Line: requested by apps')}>
        <Box sx={{ ...wrap(220), gap: 10, rowGap: 6 }}>
          {big('CPU', cpu, n => t(`${n.toFixed(n < 10 ? 2 : 0)}코어`, `${n.toFixed(n < 10 ? 2 : 0)} cores`))}
          {big(t('메모리', 'Memory'), memory, size)}
          <Big label={t('파드', 'Pods')} value={String(d.counts.running)} unit={t(`/ ${d.counts.pods}개 정상`, `/ ${d.counts.pods} healthy`)}
            bar={<Box sx={{ display: 'flex', gap: 0.75, height: 10 }}>{d.counts.running > 0 && <Box sx={{ flex: d.counts.running, borderRadius: 10, bgcolor: 'success.main' }} />}{wrong > 0 && <Box sx={{ flex: wrong, minWidth: 6, borderRadius: 10, bgcolor: 'error.main' }} />}</Box>}
            lines={[[wrong > 0 ? t(`문제 ${wrong}개`, `${wrong} with a problem`) : t('문제 없음', 'No problem'), d.counts.finished > 0 && t(`끝난 작업 ${d.counts.finished}개 제외`, `${d.counts.finished} finished not counted`)].filter(Boolean).join(' · '), t(`${sum(n => n.pods)}개까지 띄울 수 있음`, `Room for ${sum(n => n.pods)}`)]} />
        </Box>
      </Section>

      <Section title={t('노드', 'Nodes')} note={ready === nodes.length ? t(`${ready}대 모두 정상`, `All ${ready} ready`) : t(`${nodes.length}대 중 ${ready}대 정상`, `${ready} of ${nodes.length} ready`)}>
        {nodes.length <= CARDS ? (
          <Box sx={wrap(270)}>
            {nodes.map(n => {
              const pods = onNode(n.name)
              const vm = placement.data?.places?.find((p: any) => p.node === n.name)?.vm
              const row = (label: string, used: number | null, asked: number, of: number, text: string) => <Box><Box sx={{ display: 'flex', justifyContent: 'space-between', mb: 2 }}><Typography variant='caption' color='text.secondary'>{label}</Typography><Typography variant='caption'>{text}</Typography></Box><UseBar used={used} asked={asked} of={of} label={`${n.name} ${label} ${text}`} height={8} /></Box>

              return (
                <Box key={n.name} component='button' type='button' onClick={() => go('resources', { kind: 'Node', name: n.name })} sx={{ ...tile, font: 'inherit', color: 'inherit', textAlign: 'left', border: 1, borderColor: n.level === 'ok' ? 'transparent' : n.level === 'warn' ? 'warning.main' : 'error.main', cursor: 'pointer', display: 'flex', flexDirection: 'column', gap: 3.5, '&:hover': { borderColor: 'primary.main' } }}>
                  <Box sx={{ width: '100%' }}>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 2 }}><Dot level={n.level} label={n.status} /><Typography fontWeight={600} noWrap>{n.name}</Typography><Typography variant='caption' color='text.secondary' sx={{ ml: 'auto', flexShrink: 0 }}>{n.roles.includes('control-plane') ? t('관리 노드', 'Control plane') : t('작업 노드', 'Worker')}</Typography></Box>
                    <Typography variant='caption' color='text.secondary'>{[n.ip, vm && `VM ${vm.vmid}`, n.status !== 'Ready' && n.status, n.unschedulable && t('배치 중지', 'cordoned'), ...n.pressures].filter(Boolean).join(' · ')}</Typography>
                  </Box>
                  {row('CPU', n.used?.cpu ?? null, n.asked.cpu, n.cpu, n.used ? `${cores(n.used.cpu)} · ${Math.round((n.used.cpu / (n.cpu || 1)) * 100)}%` : t(`${cores(n.asked.cpu)} 예약`, `${cores(n.asked.cpu)} requested`))}
                  {row(t('메모리', 'Memory'), n.used?.memory ?? null, n.asked.memory, n.memory, n.used ? `${size(n.used.memory)} · ${Math.round((n.used.memory / (n.memory || 1)) * 100)}%` : t(`${size(n.asked.memory)} 예약`, `${size(n.asked.memory)} requested`))}
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 2 }}><Cells {...pods} px={16} /><Typography variant='caption' sx={{ ml: 'auto', flexShrink: 0, ...(pods.bad ? BAD_TEXT : { color: 'text.secondary' }) }}>{t(`파드 ${pods.ok + pods.bad}개`, `${pods.ok + pods.bad} pod(s)`)}{pods.bad ? t(` · 문제 ${pods.bad}`, ` · ${pods.bad} bad`) : ''}</Typography></Box>
                </Box>
              )
            })}
          </Box>
        ) : (
          <Rows rows={nodes} keyOf={r => r.name} empty='' onPick={r => go('resources', { kind: 'Node', name: r.name })}
            columns={[
              { head: t('이름', 'Name'), cell: r => r.name }, { head: t('상태', 'State'), cell: r => <State level={r.level}>{r.status}{r.unschedulable ? t(' · 배치 중지', ' · cordoned') : ''}{r.pressures.length ? ` · ${r.pressures.join(', ')}` : ''}</State> }, { head: t('역할', 'Role'), cell: r => (r.roles.includes('control-plane') ? t('관리 노드', 'Control plane') : t('작업 노드', 'Worker')) },
              { head: t('CPU 예약', 'CPU requested'), cell: r => <Meter value={r.asked.cpu} of={r.cpu} text={`${cores(r.asked.cpu)} / ${cores(r.cpu)}`} /> }, { head: t('메모리 예약', 'Memory requested'), cell: r => <Meter value={r.asked.memory} of={r.memory} text={`${size(r.asked.memory)} / ${size(r.memory)}`} /> },
              ...(d.metrics ? [{ head: t('지금 사용', 'In use now'), cell: (r: any) => (r.used ? `${cores(r.used.cpu)} · ${size(r.used.memory)}` : '—') }] : []),
              { head: t('파드', 'Pods'), cell: r => `${r.asked.pods}/${r.pods}` }, { head: 'IP', cell: r => r.ip },
            ]} />
        )}
      </Section>

      <Section title={t('앱', 'Apps')} note={t('네모 하나가 파드 하나 · 빨간 테두리는 문제', 'One square is one pod · red outline: a problem')} action={apps.length > CARDS && <Button size='small' onClick={() => go('apps')}>{t(`앱 ${apps.length}개 모두 보기`, `Show all ${apps.length} apps`)}</Button>}>
        {!apps.length && <Typography color='text.secondary'>{t('실행 중인 앱이 없습니다.', 'No app is running.')}</Typography>}
        <Box sx={wrap(210)}>
          {apps.slice(0, CARDS).map(a => {
            const can = OPENS.test(a.kind)

            return (
              <Box key={`${a.kind}/${a.namespace}/${a.name}`} {...(can ? { component: 'button', type: 'button', onClick: () => go('resources', { kind: a.kind, ns: a.namespace, name: a.name }) } : {})} sx={{ ...tile, font: 'inherit', color: 'inherit', textAlign: 'left', border: 1, borderColor: 'transparent', display: 'flex', flexDirection: 'column', gap: 2.5, ...(can ? { cursor: 'pointer', '&:hover': { borderColor: 'primary.main' } } : {}) }}>
                <Box sx={{ width: '100%', minWidth: 0 }}><Typography fontWeight={600} noWrap title={a.name}>{a.name}</Typography><Typography variant='caption' color='text.secondary' noWrap component='div'>{a.namespace}</Typography></Box>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, width: '100%' }}><Cells ok={a.ok} bad={a.short} max={10} /><Typography variant='caption' sx={{ ml: 'auto', flexShrink: 0, ...(a.short ? BAD_TEXT : { color: 'text.secondary' }) }}>{t(`${a.ok}/${a.ok + a.short} 실행`, `${a.ok}/${a.ok + a.short} running`)}</Typography></Box>
              </Box>
            )
          })}
        </Box>
      </Section>
    </Box>
  )
}

const Badge = ({ color, children }: { color: 'success' | 'warning' | 'error'; children: ReactNode }) => <Box component='span' sx={{ px: 2.5, py: 0.5, borderRadius: 10, fontSize: 13, fontWeight: 600, flexShrink: 0, bgcolor: `${color}.mainOpacity`, color: 'text.primary' }}>{children}</Box>

function Result({ host, impact }: { host: string; impact: Impact }) {
  const t = useT()
  const after: Record<string, string> = {
    moves: t('다른 노드에서 다시 뜰 때까지 멈춤', 'Stopped until it starts on another node'), stays: t('데이터를 가진 앱이라 저절로 옮겨지지 않을 수 있음', 'Holds data: may not move by itself'),
    gone: t('다시 만들어 주는 것이 없음', 'Nothing creates it again'), none: t('옮겨 갈 수 없음', 'Has nowhere to go'),
  }
  const item = (key: string, name: string, sub: string, color: 'success' | 'warning' | 'error', state: string, note: string) => (
    <Box key={key} sx={tile}><Box sx={{ display: 'flex', alignItems: 'center', gap: 2 }}><Typography fontWeight={600} noWrap title={name} sx={{ flex: 1 }}>{name}</Typography><Badge color={color}>{state}</Badge></Box><Typography variant='caption' color='text.secondary' component='div'>{[sub, note].filter(Boolean).join(' · ')}</Typography></Box>
  )
  const [stop, on] = [t('멈춤', 'Stops'), t('계속 됨', 'Goes on')]

  return (
    <Section title={t(`${host} 서버가 멈추면`, `If ${host} stops`)} note={t('실제로 멈추지 않고 계산만 한 결과', 'A calculation only: nothing is stopped')}>
      <Box aria-live='polite' sx={{ ...wrap(250), maxHeight: 480, overflow: 'auto' }}>
        {impact.manage !== 'unknown' && item('manage', t('클러스터 관리', 'Cluster management'), '', impact.manage === 'ok' ? 'success' : 'error', impact.manage === 'ok' ? on : stop, impact.manage === 'ok' ? t(`관리 노드 ${impact.total}대 중 ${impact.left}대 남음`, `${impact.left} of ${impact.total} control plane nodes left`) : t('배포와 자동 복구를 할 수 없음', 'No deployments and no automatic recovery'))}
        {impact.stopped.map(a => item(`s${a.kind}/${a.namespace}/${a.name}`, a.name, a.namespace, 'error', stop, after[a.after]))}
        {impact.reduced.map(a => item(`r${a.kind}/${a.namespace}/${a.name}`, a.name, a.namespace, 'warning', on, t(`파드 ${a.total}개 중 ${a.left}개로 계속`, `${a.left} of ${a.total} pods go on`)))}
      </Box>
      <Typography variant='body2' color='text.secondary' sx={{ mt: 3 }}>{impact.same > 0 ? t(`영향 없는 앱 ${impact.same}개. `, `${impact.same} app(s) not affected. `) : ''}{t('Proxmox HA 가 VM 을 다른 서버에서 다시 켜는 것은 계산에 넣지 않았습니다.', 'Proxmox HA restarting the VMs on another server is not counted.')}</Typography>
    </Section>
  )
}

export function PlacementPanel({ cluster, canConfigure, reloadClusters }: PanelProps) {
  const t = useT()
  const [down, setDown] = useState<string | null>(null)
  const [split, setSplit] = useState(false)
  const { data: d, error, isLoading } = usePlacement(cluster.id)
  if (!d) return <><Loading on={isLoading} /><Problem error={error} /></>

  const apps = (d.apps ?? []) as AppUse[]
  const single = d.risks.some((r: any) => r.code === 'single-host')
  const example = split && single
  const places = example ? splitExample(d.places, i => t(`예시 서버 ${'ABC'[i]}`, `Example server ${'ABC'[i]}`)) : (d.places as NodePlace[])
  const hosts = new Map<string, NodePlace[]>()
  for (const p of places) hosts.set(hostOf(p), [...(hosts.get(hostOf(p)) ?? []), p])
  const off = down !== null && hosts.has(down) ? down : null
  const title = example ? t('노드를 서버 3대에 나눈 예시입니다', 'An example with the nodes on 3 servers')
    : single ? t(`노드 ${places.length}대가 모두 서버 한 대에 있습니다`, `All ${places.length} nodes are on one server`) : t(`노드 ${places.length}대가 서버 ${[...hosts.keys()].filter(Boolean).length}대에 있습니다`, `${places.length} node(s) on ${[...hosts.keys()].filter(Boolean).length} server(s)`)

  return (
    <Box>
      <Loading on={isLoading} />
      <Problem error={error} />
      {d.unreadable.length > 0 && <Alert severity='warning' sx={{ mb: 4 }}>{t('읽지 못한 Proxmox 연결', 'Proxmox connections that could not be read')}: {d.unreadable.join(', ')}</Alert>}
      <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 4, mb: 4 }}>
        <Box sx={{ flex: '1 1 420px' }}><Typography variant='h5' component='h2'>{title}</Typography><Typography variant='body2' color='text.secondary' sx={{ mt: 1 }}>{t("'멈추면?' 을 누르면 그 서버와 함께 멈추는 앱을 계산해 보여 줍니다. 서버를 실제로 멈추지 않습니다.", "'What if it stops?' works out which apps stop with that server. The server itself is not touched.")}</Typography></Box>
        {single && d.places.length > 1 && <ToggleButtonGroup exclusive size='small' value={split} onChange={(_, v) => { if (v !== null) { setSplit(v); setDown(null) } }} aria-label={t('배치 고르기', 'Layout')}><ToggleButton value={false} sx={{ px: 4 }}>{t('지금 배치', 'Now')}</ToggleButton><ToggleButton value sx={{ px: 4 }}>{t('나눈 배치 (예시)', 'Spread (example)')}</ToggleButton></ToggleButtonGroup>}
      </Box>
      {!example && d.risks.filter((r: any) => r.code !== 'single-host').map((r: any, i: number) => <Alert key={i} severity={r.level === 'bad' ? 'error' : 'warning'} sx={{ mb: 3 }}><b>{r.host}</b> — {t(RISK[r.code][0], RISK[r.code][1])}. {t(RISK[r.code][2], RISK[r.code][3])}<Box sx={{ mt: 1, maxHeight: 120, overflow: 'auto' }}>{r.names.join(', ')}</Box></Alert>)}
      {!d.risks.length && places.some(p => p.vm) && <Alert severity='success' sx={{ mb: 4 }}>{t('서버 한 대가 멈춰도 클러스터와 늘려 둔 앱이 이어집니다.', 'The cluster and its replicated apps survive the loss of one server.')}</Alert>}
      <Box sx={{ ...wrap(hosts.size > 1 ? 320 : 600), gap: 4, mb: 5, alignItems: 'start' }}>
        {[...hosts].sort(([a], [b]) => Number(!a) - Number(!b) || a.localeCompare(b)).map(([host, list]) => {
          const stopped = off === host

          return (
            <Box key={host} component='section' sx={{ p: 4.5, borderRadius: 3, border: 2, borderColor: stopped ? 'error.main' : 'divider', bgcolor: stopped ? 'error.lightOpacity' : 'background.paper', minWidth: 0 }}>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 3, mb: 3.5 }}>
                <Box sx={{ flex: 1, minWidth: 0 }}><Typography variant='caption' color='text.secondary'>{host ? t('물리 서버', 'Server') : t('확인 필요', 'To check')}</Typography><Typography variant='h6' component='h3' noWrap title={host}>{host || t('연결된 VM 을 찾지 못한 노드', 'Nodes with no matching VM')}</Typography></Box>
                {host && <Button variant={stopped ? 'contained' : 'outlined'} color={stopped ? 'error' : 'inherit'} aria-pressed={stopped} onClick={() => setDown(stopped ? null : host)} sx={{ flexShrink: 0 }}>{stopped ? t('되돌리기', 'Undo') : t('멈추면?', 'What if it stops?')}</Button>}
              </Box>
              <Box sx={wrap(230)}>
                {list.map(p => {
                  const here = apps.flatMap(a => { const x = a.at.find(y => y.node === p.node); return x ? [{ key: `${a.kind}/${a.namespace}/${a.name}`, title: `${a.namespace}/${a.name}`, name: a.name, n: x.ok + x.bad, bad: x.bad }] : [] }).sort((a, b) => b.bad - a.bad || a.name.localeCompare(b.name))

                  return (
                    <Box key={p.node} sx={{ ...tile, p: 3.5 }}>
                      <Typography variant='caption' color='text.secondary' component='div'>{p.vm ? <><Typography variant='caption' component={Link} href={`/infrastructure/inventory?vmid=${p.vm.vmid}&connId=${p.vm.connectionId}&node=${encodeURIComponent(d.places.find((x: any) => x.node === p.node).vm.host)}&type=qemu`} color='primary'>VM {p.vm.vmid} · {p.vm.name}</Typography>{p.vm.sure ? '' : t(' (이름으로 추정)', ' (by name)')} · </> : null}{p.controlPlane ? t('관리 노드', 'Control plane') : t('작업 노드', 'Worker')}</Typography>
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, mb: 3 }}><Typography fontWeight={600} noWrap sx={{ flex: 1 }}>{p.node}</Typography><Typography variant='caption' sx={stopped || !p.ready ? BAD_TEXT : { color: 'success.main' }}>{stopped ? t('멈춤', 'Stopped') : p.ready ? t('정상', 'Ready') : t('응답 없음', 'Not ready')}</Typography></Box>
                      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1.5 }}>
                        {here.slice(0, 14).map(a => <Box key={a.key} component='span' title={a.title} sx={{ px: 2.5, py: 1, borderRadius: 1, fontSize: 13, maxWidth: 220, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', border: 1, ...(stopped ? { borderColor: 'divider', color: 'text.secondary', textDecoration: 'line-through' } : a.bad ? { borderColor: 'error.main', bgcolor: 'error.lightOpacity' } : { borderColor: 'transparent', bgcolor: 'primary.mainOpacity' }) }}>{a.name}{a.n > 1 ? ` ×${a.n}` : ''}</Box>)}
                        {here.length > 14 && <Typography variant='caption' color='text.secondary' sx={{ alignSelf: 'center' }}>{t(`외 ${here.length - 14}개`, `+${here.length - 14} more`)}</Typography>}
                      </Box>
                    </Box>
                  )
                })}
              </Box>
            </Box>
          )
        })}
      </Box>
      {off && <Result host={off} impact={whatIf(places, apps, off)} />}
      {example && <Alert severity='info'>{t('이름이 예시인 서버는 실제로 없는 서버입니다. 서버 한 대가 멈춰도 관리가 이어지려면 관리 노드도 3대로 늘려 서로 다른 서버에 두어야 합니다.', 'The example servers do not exist. To keep management going when one server stops, run 3 control plane nodes on different servers.')}</Alert>}
      {!example && <OutageAlerts cluster={cluster} canConfigure={canConfigure} reload={reloadClusters} />}
    </Box>
  )
}
