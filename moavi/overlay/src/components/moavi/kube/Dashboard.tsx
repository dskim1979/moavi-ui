'use client'

// MOAVI 쿠버네티스 — 대시보드: 모든 클러스터를 입체로, 고른 클러스터의 사용률·추이·앱 지도, 지금 손볼 것
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useEffect, useRef, useState, type ReactNode } from 'react'

import useSWR from 'swr'
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip as ChartTooltip, XAxis, YAxis } from 'recharts'
import { Box, Button, IconButton, ToggleButton, ToggleButtonGroup, Tooltip, Typography, useTheme } from '@mui/material'

import type { DashApp, DashCluster, DashState, Use } from '@/lib/moavi/kube/dashboard'

import { ClusterScene, Ring, TONES } from './ClusterScene'
import FleetCompare from './FleetCompare'
import FleetSearch from './FleetSearch'
import { api, BAD_TEXT, cores, Dot, Loading, Problem, Section, size, useAgo, useT, type ApiError } from './shared'
import { say } from './StatusPanels'

type T = (ko: string, en: string) => string
type Go = (id: string, tab?: string, params?: Record<string, string>) => void
const URL_ = '/api/v1/moavi/kube/dashboard'

export const levelOf = (s: DashState | null): 'down' | 'bad' | 'warn' | 'ok' => (!s ? 'down' : s.problemCount.bad || s.nodes.some(n => n.level === 'bad') ? 'bad' : s.problemCount.warn || s.nodes.some(n => n.level === 'warn') ? 'warn' : 'ok')
const RANK = { down: 0, bad: 1, warn: 2, ok: 3 }
const WORD: Record<string, [string, string]> = { down: ['연결할 수 없음', 'Not reachable'], bad: ['문제 있음', 'Has problems'], warn: ['주의', 'Needs a look'], ok: ['정상', 'Healthy'] }
const pct = (u: Use) => (u.of > 0 ? (u.used / u.of) * 100 : null)
const heat = (p: number | null) => (p === null ? 'idle' : p > 90 ? 'bad' : p > 75 ? 'warn' : 'ok')

/** 무대: 밝은 화면에서도 어두운 판 위에 그림 */
const STAGE = { position: 'relative', borderRadius: 3, color: '#fff', overflow: 'hidden', border: '1px solid rgba(124,212,255,.22)', background: 'radial-gradient(120% 90% at 18% 0%, #1d4a94 0%, #102a5c 42%, #081633 100%)', '& .moavi-kube-pulse': { animation: 'moavi-kube-pulse 1.8s ease-in-out infinite' }, '@keyframes moavi-kube-pulse': { '50%': { opacity: 0.35 } }, '@media (prefers-reduced-motion: reduce)': { '& .moavi-kube-pulse': { animation: 'none' } } }

function Kpi({ icon, from, to, label, value, of, note, alarm }: { icon: string; from: string; to: string; label: string; value: number; of?: number; note?: string; alarm?: boolean }) {
  return (
    <Box sx={{ display: 'flex', gap: 3.5, alignItems: 'center', p: 4, borderRadius: 3, border: 1, borderColor: alarm ? 'error.main' : 'divider', bgcolor: 'background.paper', backgroundImage: `linear-gradient(135deg, ${from}26, transparent 62%)`, minWidth: 0 }}>
      <Box aria-hidden sx={{ width: 46, height: 46, borderRadius: 2.5, display: 'grid', placeItems: 'center', flexShrink: 0, color: '#fff', fontSize: 24, background: `linear-gradient(135deg, ${from}, ${to})`, boxShadow: `0 6px 16px ${from}55` }}><i className={icon} /></Box>
      <Box sx={{ minWidth: 0 }}>
        <Typography variant='body2' color='text.secondary' noWrap>{label}</Typography>
        <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 1 }}><Box component='span' sx={{ fontSize: 28, lineHeight: 1.15, fontWeight: 700, color: 'text.primary' }}>{value.toLocaleString()}</Box>{of !== undefined && <Typography component='span' color='text.secondary'>/ {of.toLocaleString()}</Typography>}</Box>
        {note && <Typography variant='caption' noWrap component='div' sx={{ display: 'block', ...(alarm ? BAD_TEXT : { color: 'text.secondary' }) }}>{note}</Typography>}
      </Box>
    </Box>
  )
}

function Trends({ c, canManage, go, full }: { c: DashCluster; canManage: boolean; go: Go; full: boolean }) {
  const t = useT()
  const theme = useTheme()
  const [range, setRange] = useState('6h')
  const { data: d, error, isLoading } = useSWR<{ from: 'prometheus' | 'seen' | 'starting'; cpu: [number, number][]; memory: [number, number][] }, ApiError>(`${URL_}?trend=${c.id}&range=${range}`, (url: string) => api(url), { refreshInterval: 60_000, revalidateOnFocus: false, shouldRetryOnError: false })
  // '지금'은 위의 원형과 같은 값으로: 모니터링 앱은 재는 방법이 달라 몇 % 차이가 남
  const now = (use: { used: number; of: number } | undefined, points: [number, number][]) => (c.state?.metrics && use?.of ? (use.used / use.of) * 100 : points[points.length - 1]?.[1])
  const chart = (label: string, points: [number, number][], color: string, at?: number) => (
    <Box sx={{ minWidth: 0 }}>
      <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 2, mb: 1 }}><Typography variant='body2' fontWeight={600}>{label}</Typography>{at !== undefined && <Typography variant='body2' color='text.secondary'>{t('지금', 'now')} {Math.round(at)}%</Typography>}</Box>
      <ResponsiveContainer width='100%' height={full ? 190 : 150}>
        <AreaChart data={points.map(([at, v]) => ({ at, v }))} margin={{ top: 6, right: 8, left: 0, bottom: 0 }}>
          <defs><linearGradient id={`moavi-kube-${color.slice(1)}`} x1='0' y1='0' x2='0' y2='1'><stop offset='0' stopColor={color} stopOpacity={0.45} /><stop offset='1' stopColor={color} stopOpacity={0.02} /></linearGradient></defs>
          <CartesianGrid vertical={false} strokeOpacity={0.18} />
          <XAxis dataKey='at' type='number' domain={['dataMin', 'dataMax']} tickFormatter={v => new Date(v).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false, ...(points[points.length - 1][0] - points[0][0] < 600_000 ? { second: '2-digit' } : {}) })} minTickGap={50} fontSize={11} tick={{ fill: '#8a98b3' }} tickLine={false} axisLine={false} />
          <YAxis domain={[0, 100]} ticks={[0, 50, 100]} tickFormatter={v => `${v}%`} width={42} fontSize={11} tick={{ fill: '#8a98b3' }} tickLine={false} axisLine={false} />
          <ChartTooltip labelFormatter={v => new Date(Number(v)).toLocaleString()} formatter={(v: any) => [`${Number(v).toFixed(1)}%`, label]} contentStyle={{ background: theme.palette.background.paper, color: theme.palette.text.primary, border: `1px solid ${theme.palette.divider}`, borderRadius: 8, fontSize: 12 }} labelStyle={{ color: theme.palette.text.primary }} itemStyle={{ color: theme.palette.text.primary }} />
          <Area type='monotone' dataKey='v' stroke={color} strokeWidth={2} fill={`url(#moavi-kube-${color.slice(1)})`} isAnimationActive={false} />
        </AreaChart>
      </ResponsiveContainer>
    </Box>
  )
  const some = !!d && (d.cpu.length > 1 || d.memory.length > 1)

  return (
    <Section title={t('사용률 추이', 'Use over time')} note={c.name} action={<ToggleButtonGroup exclusive size='small' value={range} onChange={(_, v) => v && setRange(v)} aria-label={t('기간', 'Range')}>{[['1h', t('1시간', '1h')], ['6h', t('6시간', '6h')], ['24h', t('하루', '24h')]].map(([v, l]) => <ToggleButton key={v} value={v}>{l}</ToggleButton>)}</ToggleButtonGroup>}>
      <Loading on={isLoading} />
      <Problem error={error} />
      {some && <Box sx={{ display: 'grid', gap: 5, gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' } }}>{chart('CPU', d.cpu, '#2f9bf0', now(c.state?.cpu, d.cpu))}{chart(t('메모리', 'Memory'), d.memory, '#00a888', now(c.state?.memory, d.memory))}</Box>}
      {d && !some && <Typography color='text.secondary' sx={{ py: 6, textAlign: 'center' }}>{c.state?.metrics ? t('지금부터 기록합니다. 잠시 뒤 선이 나타납니다.', 'Recording from now on. A line appears shortly.') : t('이 클러스터는 사용량을 알려 주지 않습니다.', 'This cluster does not report its use.')}</Typography>}
      {some && d.from === 'prometheus' && c.state?.metrics && <Typography variant='caption' component='p' color='text.secondary' sx={{ display: 'block', mt: 2 }}>{t('선은 모니터링 앱(Prometheus)이 서버 전체를 잰 값입니다. 재는 방법이 달라 지금 사용률과 몇 % 다를 수 있습니다.', 'The line is what the monitoring app (Prometheus) measured for the whole server. It is measured differently, so it can be a few % off the use shown as now.')}</Typography>}
      {d?.from === 'starting' && <Typography variant='caption' component='p' color='text.secondary' sx={{ display: 'block', mt: 2 }}>{t('모니터링 앱이 자료를 모으기 시작했습니다. 쌓일 때까지는 대시보드를 열어 둔 동안의 기록을 보여 줍니다.', 'The monitoring app has just started collecting. Until it has enough, this shows what was seen while a dashboard was open.')}</Typography>}
      {d?.from === 'seen' && <Box sx={{ display: 'flex', gap: 2, alignItems: 'center', flexWrap: 'wrap', mt: 2 }}><Typography variant='caption' color='text.secondary'>{t('대시보드를 열어 둔 동안의 기록입니다. 모니터링 앱(Prometheus)을 설치하면 지난 추이도 나옵니다.', 'Only what was seen while a dashboard was open. Install the monitoring app (Prometheus) to see the past too.')}</Typography>{canManage && !c.readOnly && c.state && <Button size='small' onClick={() => go(c.id, 'deploy')}>{t('앱 설치로', 'Install apps')}</Button>}</Box>}
    </Section>
  )
}

const OPENS = /^(Deployment|StatefulSet|DaemonSet|ReplicaSet|Job|Pod)$/
const CELLS = 40

/** 네임스페이스마다 앱, 앱마다 파드 한 칸씩 */
function AppMap({ c, s, go, max }: { c: DashCluster; s: DashState; go: Go; max: number | string }) {
  const t = useT()
  const spaces = new Map<string, DashApp[]>()
  for (const a of s.apps) spaces.set(a.namespace, [...(spaces.get(a.namespace) ?? []), a])

  return (
    <Section title={t('앱 지도', 'App map')} note={t(`${c.name} · 한 칸이 파드 하나, 빨간 칸은 문제`, `${c.name} · one cell is one pod, red: a problem`)} action={<Button size='small' onClick={() => go(c.id, 'topology')}>{t('구성도 보기', 'Open the map')}</Button>}>
      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 3, maxHeight: max, overflow: 'auto' }}>
        {[...spaces].map(([ns, apps]) => (
          <Box key={ns} sx={{ flex: '1 1 auto', maxWidth: '100%', borderRadius: 2, p: 3, bgcolor: 'action.hover' }}>
            <Typography variant='caption' fontWeight={700} component='h3' sx={{ display: 'block', mb: 2, color: 'text.secondary' }}>{ns}</Typography>
            <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1.5 }}>
              {apps.map(a => {
                const cells = [...Array(a.bad).fill(false), ...Array(a.ok).fill(true)] as boolean[]
                const text = a.bad ? t(`${a.name}: 정상 ${a.ok}, 문제 ${a.bad}`, `${a.name}: ${a.ok} healthy, ${a.bad} with a problem`) : t(`${a.name}: 파드 ${a.ok}개 정상`, `${a.name}: ${a.ok} healthy`)
                const can = OPENS.test(a.kind)

                return (
                  <Tooltip key={`${a.kind}/${a.name}`} title={text}>
                    <Box component='button' type='button' aria-label={text} disabled={!can} onClick={() => go(c.id, 'resources', { kind: a.kind, ns: a.namespace, name: a.name })}
                      sx={{ border: 1, borderColor: a.bad ? 'error.main' : 'transparent', bgcolor: 'transparent', borderRadius: 1.5, p: 1, display: 'flex', flexWrap: 'wrap', gap: '3px', maxWidth: 176, cursor: can ? 'pointer' : 'default', '&:hover': can ? { bgcolor: 'action.selected' } : {} }}>
                      {cells.slice(0, CELLS).map((good, i) => <Box key={i} component='span' sx={{ width: 14, height: 14, borderRadius: '4px', background: good ? `linear-gradient(135deg, ${TONES.ok[0]}, ${TONES.ok[1]})` : `linear-gradient(135deg, ${TONES.bad[1]}, ${TONES.bad[2]})` }} />)}
                      {cells.length > CELLS && <Box component='span' sx={{ fontSize: 11, color: 'text.secondary' }}>+{cells.length - CELLS}</Box>}
                    </Box>
                  </Tooltip>
                )
              })}
            </Box>
          </Box>
        ))}
        {!s.apps.length && <Typography color='text.secondary'>{t('실행 중인 앱이 없습니다.', 'No app is running.')}</Typography>}
      </Box>
      {s.appCount > s.apps.length && <Button size='small' sx={{ mt: 2 }} onClick={() => go(c.id, 'apps')}>{t(`앱 ${s.appCount}개 모두 보기`, `Show all ${s.appCount} apps`)}</Button>}
    </Section>
  )
}

const Line = ({ level, title, sub, right, onClick }: { level: string; title: string; sub: ReactNode; right?: string; onClick: () => void }) => (
  <Box component='button' type='button' onClick={onClick} sx={{ display: 'flex', gap: 3, alignItems: 'center', width: '100%', textAlign: 'left', font: 'inherit', color: 'inherit', bgcolor: 'transparent', border: 0, borderLeft: 3, borderColor: level === 'bad' ? 'error.main' : 'warning.main', borderRadius: 1, px: 3, py: 2, cursor: 'pointer', '&:hover': { bgcolor: 'action.hover' } }}>
    <Box sx={{ minWidth: 0, flex: 1 }}><Typography variant='body2' fontWeight={600} noWrap color='text.primary'>{title}</Typography><Typography variant='caption' color='text.secondary' noWrap component='div' sx={{ display: 'block' }}>{sub}</Typography></Box>
    {right && <Typography variant='caption' color='text.secondary' sx={{ flexShrink: 0 }}>{right}</Typography>}
  </Box>
)

const sceneLabel = (c: DashCluster, t: T) => (c.state ? t(`${c.name}: ${WORD[levelOf(c.state)][0]}, 노드 ${c.state.nodes.length}대, 파드 ${c.state.pods.used}/${c.state.pods.of}`, `${c.name}: ${WORD[levelOf(c.state)][1]}, ${c.state.nodes.length} nodes, pods ${c.state.pods.used}/${c.state.pods.of}`) : `${c.name}: ${t(...WORD.down)}`)

export default function Dashboard({ canManage, go }: { canManage: boolean; go: Go }) {
  const t = useT()
  const ago = useAgo()
  const box = useRef<HTMLDivElement>(null)
  const [full, setFull] = useState(false)
  const [picked, setPicked] = useState<string | null>(null)
  const [compare, setCompare] = useState(false)
  const { data, error, isLoading } = useSWR<DashCluster[], ApiError>(URL_, (url: string) => api<DashCluster[]>(url), { refreshInterval: 30_000, keepPreviousData: true })
  useEffect(() => {
    const on = () => setFull(!!box.current && document.fullscreenElement === box.current)
    document.addEventListener('fullscreenchange', on)

    return () => document.removeEventListener('fullscreenchange', on)
  }, [])
  if (!data) return <><Loading on={isLoading} /><Problem error={error} /></>

  const order = [...data].sort((a, b) => RANK[levelOf(a.state)] - RANK[levelOf(b.state)])
  // 고르기 전에는 가장 급한 것. 자료가 새로 와도 고른 것은 그대로
  const c = data.find(x => x.id === picked) ?? order.find(x => x.state) ?? order[0]
  if (!c) return null
  const up = data.flatMap(x => (x.state ? [x.state] : []))
  const sum = (f: (s: DashState) => number) => up.reduce((n, s) => n + f(s), 0)
  const [bad, warn, nodes] = [sum(s => s.problemCount.bad), sum(s => s.problemCount.warn), sum(s => s.nodes.length)]
  const ready = sum(s => s.nodes.filter(n => n.status === 'Ready').length)
  const down = data.length - up.length
  const problems = data.flatMap(x => (x.state?.problems ?? []).map(p => ({ c: x, p }))).sort((a, b) => Number(b.p.level === 'bad') - Number(a.p.level === 'bad')).slice(0, 30)
  const events = data.flatMap(x => (x.state?.events ?? []).map(e => ({ c: x, e }))).sort((a, b) => b.e.at.localeCompare(a.e.at)).slice(0, 20)
  const s = c.state
  const many = data.length > 1
  const [cpu, memory, pods] = s ? [pct(s.cpu), pct(s.memory), s.pods.of ? Math.floor(pct(s.pods)!) : null] : [null, null, null]
  const asked = s && !s.metrics ? t(' 예약', ' requested') : ''

  return (
    <Box ref={box} sx={full ? { bgcolor: 'background.default', p: 6, overflow: 'auto', height: '100%' } : undefined}>
      <Loading on={isLoading} />
      <Problem error={error} />
      {!full && <Box sx={{ display: 'flex', gap: 3, alignItems: 'flex-start' }}><Box sx={{ flex: 1 }}><FleetSearch go={go} /></Box>{many && <Button variant='outlined' startIcon={<i className='ri-git-compare-line' />} onClick={() => setCompare(true)} sx={{ flexShrink: 0, height: 40 }}>{t('클러스터 비교', 'Compare')}</Button>}</Box>}
      {compare && <FleetCompare clusters={data.map(x => ({ id: x.id, name: x.name }))} onClose={() => setCompare(false)} />}
      <Box sx={{ display: 'grid', gap: 4, gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', mb: 4 }}>
        <Kpi icon='ri-box-3-line' from='#2f9bf0' to='#1a5fc0' label={t('클러스터', 'Clusters')} value={up.length} of={data.length} note={down ? t(`${down}개 연결할 수 없음`, `${down} not reachable`) : t('모두 연결됨', 'All reachable')} alarm={down > 0} />
        <Kpi icon='ri-server-line' from='#00a888' to='#00695f' label={t('노드', 'Nodes')} value={ready} of={nodes} note={ready < nodes ? t(`${nodes - ready}대 응답 없음`, `${nodes - ready} not ready`) : t('모두 준비됨', 'All ready')} alarm={ready < nodes} />
        <Kpi icon='ri-apps-2-line' from='#8b74f0' to='#5637c9' label={t('앱', 'Apps')} value={sum(x => x.appCount)} note={t(`네임스페이스 ${sum(x => x.namespaces)}개`, `${sum(x => x.namespaces)} namespaces`)} />
        <Kpi icon='ri-checkbox-multiple-blank-line' from='#e24d8b' to='#a8235c' label={t('파드', 'Pods')} value={sum(x => x.pods.used)} of={sum(x => x.pods.of)} note={t('정상 / 전체', 'healthy / all')} />
        <Kpi icon={bad + warn + down ? 'ri-alarm-warning-line' : 'ri-shield-check-line'} from={bad + down ? '#f2504f' : warn ? '#e39a06' : '#0aac23'} to={bad + down ? '#a82329' : warn ? '#a86d00' : '#06701a'} label={t('확인할 것', 'To check')} value={bad + warn + down} note={down ? t(`심각 ${bad + down} · 주의 ${warn}`, `${bad + down} serious · ${warn} minor`) : bad + warn ? t(`심각 ${bad} · 주의 ${warn}`, `${bad} serious · ${warn} minor`) : t('문제가 없습니다', 'Nothing is wrong')} alarm={bad + down > 0} />
      </Box>

      <Box sx={{ ...STAGE, mb: 4 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 3, px: 5, pt: 4, flexWrap: 'wrap' }}>
          <Typography variant='subtitle1' component='h2' fontWeight={700} sx={{ color: '#fff' }}>{t('클러스터 한눈에', 'All clusters')}</Typography>
          <Typography variant='caption' sx={{ color: '#b9c8e6' }}>{t('기둥은 노드, 채워진 높이는 메모리 사용률, 윗면이 밝은 기둥은 관리 노드, 빨간 숫자는 문제 있는 파드', 'A column is a node, filled to its memory use. Bright top: control plane. Red number: pods with a problem')}</Typography>
          <Tooltip title={full ? t('전체 화면 끝내기', 'Leave full screen') : t('전체 화면', 'Full screen')}><IconButton size='small' sx={{ ml: 'auto', color: '#fff' }} aria-label={full ? t('전체 화면 끝내기', 'Leave full screen') : t('전체 화면', 'Full screen')} onClick={() => void (full ? document.exitFullscreen() : box.current?.requestFullscreen?.())}><i className={full ? 'ri-fullscreen-exit-line' : 'ri-fullscreen-line'} /></IconButton></Tooltip>
        </Box>
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', lg: 'minmax(0, 1fr) 400px' } }}>
          <Box sx={{ display: 'grid', gap: 3, p: 4, alignContent: 'center', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', maxHeight: full ? 'none' : 560, overflow: 'auto' }}>
            {order.map(x => {
              const level = levelOf(x.state)
              const on = x.id === c.id

              return (
                <Box key={x.id} component='button' type='button' aria-pressed={on} aria-label={sceneLabel(x, t)} onClick={() => setPicked(x.id)} onDoubleClick={() => go(x.id)}
                  sx={{ font: 'inherit', color: '#fff', textAlign: 'center', cursor: 'pointer', p: 3, borderRadius: 3, border: '1px solid', borderColor: on && many ? 'rgba(124,212,255,.7)' : 'transparent', background: on && many ? 'rgba(124,212,255,.1)' : 'transparent', transition: 'background .2s', '&:hover': { background: 'rgba(124,212,255,.14)' }, '&:focus-visible': { outline: '2px solid #7cd4ff' } }}>
                  <ClusterScene nodes={x.state?.nodes ?? null} level={level === 'down' ? 'idle' : level} label='' height={!many ? 290 : data.length < 5 ? 235 : 190} />
                  <Typography fontWeight={700} noWrap sx={{ color: '#fff' }}>{x.name}</Typography>
                  <Box sx={{ display: 'flex', gap: 1.5, alignItems: 'center', justifyContent: 'center', fontSize: 13, color: '#d5e0f5' }}><Dot level={level === 'down' ? 'bad' : level} />{t(...WORD[level])}{x.state && t(` · 노드 ${x.state.nodes.length} · 파드 ${x.state.pods.of}`, ` · ${x.state.nodes.length} nodes · ${x.state.pods.of} pods`)}</Box>
                </Box>
              )
            })}
          </Box>
          <Box sx={{ p: 5, m: 4, ml: { lg: 0 }, borderRadius: 3, background: 'rgba(5,14,34,.5)', border: '1px solid rgba(255,255,255,.1)', display: 'flex', flexDirection: 'column', gap: 4, justifyContent: 'center' }}>
            <Box><Typography variant='h6' component='h3' fontWeight={700} noWrap sx={{ color: '#fff' }}>{c.name}</Typography><Typography variant='body2' sx={{ color: '#b9c8e6' }}>{s ? [s.version, t(`네임스페이스 ${s.namespaces}개`, `${s.namespaces} namespaces`), t(`앱 ${s.appCount}개`, `${s.appCount} apps`)].join(' · ') : t('클러스터가 답하지 않습니다. 주소와 접속 정보를 확인하세요.', 'The cluster does not answer. Check its address and credentials.')}</Typography></Box>
            {s && <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 2 }}>
              <Ring label={`CPU${asked}`} value={cpu} level={heat(cpu)} note={`${cores(s.cpu.used)} / ${cores(s.cpu.of)}`} />
              <Ring label={`${t('메모리', 'Memory')}${asked}`} value={memory} level={heat(memory)} note={`${size(s.memory.used)} / ${size(s.memory.of)}`} />
              <Ring label={t('정상 파드', 'Healthy pods')} value={pods} level={s.pods.used < s.pods.of ? 'warn' : 'ok'} note={`${s.pods.used} / ${s.pods.of}`} />
            </Box>}
            <Box sx={{ display: 'flex', gap: 2 }}><Button variant='contained' fullWidth onClick={() => go(c.id)}>{t('클러스터 열기', 'Open the cluster')}</Button>{!s && canManage && <Button fullWidth sx={{ color: '#fff' }} onClick={() => go(c.id, 'settings')}>{t('접속 정보', 'Credentials')}</Button>}</Box>
          </Box>
        </Box>
      </Box>

      <Box sx={{ display: 'grid', columnGap: 4, gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: 'repeat(2, minmax(0, 1fr))' } }}>
        <Trends c={c} canManage={canManage} go={go} full={full} />
        <Section title={t('지금 손볼 것', 'To fix now')} note={problems.length + down ? t('급한 것부터', 'Most urgent first') : undefined}>
          <Box sx={{ maxHeight: 230, overflow: 'auto', display: 'flex', flexDirection: 'column', gap: 1 }}>
            {data.filter(x => !x.state).map(x => <Line key={x.id} level='bad' title={t(`${x.name} 클러스터에 연결할 수 없습니다`, `Cluster ${x.name} is not reachable`)} sub={t('주소와 접속 정보, 클러스터가 켜져 있는지 확인하세요.', 'Check its address and credentials, and whether it is running.')} onClick={() => setPicked(x.id)} />)}
            {problems.map(({ c: x, p }, i) => { const { title, text } = say(p, t); return <Line key={i} level={p.level} title={title} sub={[many && x.name, p.namespace, text || p.reason].filter(Boolean).join(' · ')} right={p.since && ago(p.since)} onClick={() => go(x.id, 'resources', { kind: p.kind, name: p.name, ...(p.namespace ? { ns: p.namespace } : {}) })} /> })}
            {!problems.length && !down && <Box sx={{ textAlign: 'center', py: 8, color: 'success.main' }}><Box component='i' className='ri-shield-check-line' sx={{ fontSize: 44 }} /><Typography color='text.secondary'>{t('모든 클러스터가 정상입니다.', 'Every cluster is healthy.')}</Typography></Box>}
          </Box>
        </Section>
        {s && <AppMap c={c} s={s} go={go} max={full ? 'none' : 300} />}
        <Section title={t('최근 경고', 'Recent warnings')} note={t('쿠버네티스가 남긴 기록', 'What Kubernetes reported')}>
          <Box sx={{ maxHeight: 300, overflow: 'auto', display: 'flex', flexDirection: 'column', gap: 1 }}>
            {events.map(({ c: x, e }, i) => <Line key={i} level='warn' title={`${e.reason} · ${e.name}`} sub={[many && x.name, e.namespace, e.message].filter(Boolean).join(' · ')} right={`${ago(e.at)}${e.count > 1 ? ` ×${e.count}` : ''}`} onClick={() => go(x.id, 'resources', { kind: e.kind, name: e.name, ...(e.kind !== 'Node' && e.namespace ? { ns: e.namespace } : {}) })} />)}
            {!events.length && <Typography color='text.secondary' sx={{ py: 8, textAlign: 'center' }}>{t('남아 있는 경고가 없습니다.', 'No warnings.')}</Typography>}
          </Box>
        </Section>
      </Box>
    </Box>
  )
}
