'use client'

// MOAVI 쿠버네티스 — 성능, 보안, 배포(Helm·GitOps), 백업(Velero)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useState } from 'react'

import useSWR, { useSWRConfig } from 'swr'
import { Alert, Box, Button, Checkbox, Chip, Dialog, DialogContent, FormControlLabel, Link as MuiLink, MenuItem, Tab, Tabs, TextField, ToggleButton, ToggleButtonGroup, Typography, useTheme } from '@mui/material'
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip as ChartTooltip, XAxis, YAxis } from 'recharts'

import AppDialogTitle from '@/components/ui/AppDialogTitle'

import AppInstall, { AppDetail, type AppRef } from './AppInstall'
import AppLogo from './AppLogo'
import AppSetDialog from './AppSets'
import { NamespacePick, useNamespaces } from './CorePanels'
import { releaseState } from './helmText'
import CisTab from './CisPanel'
import RbacPanel from './RbacPanel'
import type { PanelProps } from './MoaviKube'
import { api, type ApiError, BASE, Confirm, cores, Loading, Problem, Rows, runAction, Section, size, State, useAgo, useT, useView } from './shared'

const LINES = ['#1e88e5', '#43a047', '#fb8c00', '#8e24aa', '#e53935', '#00897b', '#6d4c41', '#3949ab', '#c0ca33', '#546e7a']

function Chart({ title, series, format }: { title: string; series: { name: string; points: [number, number][] }[]; format: (n: number) => string }) {
  const t = useT()
  const theme = useTheme()
  const rows = new Map<number, Record<string, number>>()
  series.forEach((s, i) => { for (const [at, v] of s.points) rows.set(at, { ...(rows.get(at) ?? { at }), [`s${i}`]: v }) })

  return (
    <Section title={title}>
      {!series.length ? <Typography color='text.secondary'>{t('자료가 없습니다.', 'No data.')}</Typography> : (
        <ResponsiveContainer width='100%' height={240}>
          <LineChart data={[...rows.values()].sort((a, b) => a.at - b.at)}>
            <CartesianGrid strokeDasharray='3 3' opacity={0.3} />
            <XAxis dataKey='at' tickFormatter={v => new Date(v).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} minTickGap={40} fontSize={11} />
            <YAxis tickFormatter={format} width={70} fontSize={11} />
            <ChartTooltip labelFormatter={v => new Date(Number(v)).toLocaleString()} formatter={(v: any) => format(Number(v))}
              // 기본은 흰 바탕이라 어두운 테마에서 글자가 보이지 않음: 테마의 바탕·글자색으로
              contentStyle={{ background: theme.palette.background.paper, color: theme.palette.text.primary, border: `1px solid ${theme.palette.divider}`, borderRadius: 8, fontSize: 12 }}
              labelStyle={{ color: theme.palette.text.primary }} itemStyle={{ color: theme.palette.text.primary }} />
            <Legend wrapperStyle={{ fontSize: 11 }} />
            {series.map((s, i) => <Line key={s.name} type='monotone' dataKey={`s${i}`} name={s.name} stroke={LINES[i % LINES.length]} dot={false} isAnimationActive={false} />)}
          </LineChart>
        </ResponsiveContainer>
      )}
    </Section>
  )
}

export function MetricsPanel({ cluster, go }: PanelProps) {
  const t = useT()
  const [ns, setNs] = useState('')
  const [range, setRange] = useState('6h')
  const { data: d, error, isLoading } = useView(cluster.id, 'metrics', { ns, range }, 60_000)
  const part = (used: number, of: number) => (of > 0 ? ` (${Math.round((used / of) * 100)}%)` : '')

  return (
    <Box>
      <Box sx={{ display: 'flex', gap: 3, mb: 2 }}>
        <NamespacePick id={cluster.id} value={ns} onChange={setNs} />
        <ToggleButtonGroup exclusive size='small' value={range} onChange={(_, v) => v && setRange(v)} aria-label={t('기간', 'Range')}>{[['1h', t('1시간', '1h')], ['6h', t('6시간', '6h')], ['24h', t('하루', '24h')], ['7d', t('7일', '7d')]].map(([v, l]) => <ToggleButton key={v} value={v}>{l}</ToggleButton>)}</ToggleButtonGroup>
      </Box>
      <Loading on={isLoading} />
      <Problem error={error} />
      {d && !d.series && <Alert severity='info' sx={{ mb: 4 }}>{t('클러스터에서 Prometheus·Thanos 를 찾지 못했거나 답을 받지 못해 지난 추이는 보여 줄 수 없습니다.', 'No Prometheus or Thanos answered in the cluster, so there are no past trends.')}</Alert>}
      {d?.series && <Box sx={{ display: 'grid', gap: 4, gridTemplateColumns: { xs: '1fr', lg: '1fr 1fr' } }}><Chart title='CPU' series={d.series.cpu} format={cores} /><Chart title={t('메모리', 'Memory')} series={d.series.memory} format={size} /><Chart title={t('네트워크 받음 (초당)', 'Network received (per second)')} series={d.series.received} format={size} /><Chart title={t('네트워크 보냄 (초당)', 'Network sent (per second)')} series={d.series.sent} format={size} /></Box>}
      {d?.source && <Typography variant='caption' color='text.secondary' component='p' sx={{ mt: 2, mb: 4 }}>{t('지난 추이를 가져온 곳', 'Trends from')}: {d.source.name}{d.source.thanos && t(' · Thanos 가 여러 클러스터의 지표를 모으고 있으면 다른 클러스터의 값이 섞여 보일 수 있습니다.', ' · If this Thanos collects several clusters, values of other clusters may be mixed in.')}</Typography>}
      {d && !d.live && <Alert severity='info'>{t('metrics-server 가 없어 지금 사용량을 볼 수 없습니다.', 'There is no metrics-server, so current use is not known.')}</Alert>}
      {d?.live && <Section title={t('지금 사용량', 'Current use')}><Rows rows={d.pods as any[]} keyOf={r => `${r.namespace}/${r.name}`} empty='—' onPick={r => go('resources', { kind: 'Pod', ns: r.namespace, name: r.name })} columns={[
        { head: t('파드', 'Pod'), cell: r => `${r.namespace}/${r.name}` }, { head: 'CPU', cell: r => `${cores(r.cpu)}${part(r.cpu, r.asked.cpu)}` }, { head: t('CPU 예약', 'CPU requested'), cell: r => (r.asked.cpu ? cores(r.asked.cpu) : '—') },
        { head: t('메모리', 'Memory'), cell: r => <State level={r.limit.memory && r.memory / r.limit.memory > 0.9 ? 'bad' : 'ok'}>{size(r.memory)}{part(r.memory, r.limit.memory)}</State> }, { head: t('메모리 한도', 'Memory limit'), cell: r => (r.limit.memory ? size(r.limit.memory) : t('없음', 'none')) },
      ]} /></Section>}
    </Box>
  )
}

const CHECK: Record<string, [string, string]> = {
  privileged: ['호스트 전체 권한으로 실행', 'Runs privileged'], 'host-namespace': ['서버의 네트워크·프로세스를 함께 씀', 'Shares the host network or processes'], 'host-path': ['서버의 폴더를 직접 붙임', 'Mounts a host folder'], 'dangerous-capability': ['위험한 커널 권한', 'Dangerous capability'],
  'cluster-admin': ['클러스터 전체 관리자 권한', 'Cluster administrator rights'], 'anonymous-access': ['로그인 없이 접근 가능', 'Open without a login'], 'wildcard-role': ['모든 자원에 모든 권한', 'Every right on every resource'], 'run-as-root': ['root 로 실행될 수 있음', 'May run as root'],
  'privilege-escalation': ['권한 상승 허용', 'Allows privilege escalation'], 'no-network-policy': ['네트워크 정책 없음', 'No network policy'], 'pod-security-off': ['파드 보안 수준 미설정', 'No pod security level'], 'default-token': ['기본 계정의 토큰이 자동으로 붙음', 'Default account token mounted'],
  'no-limits': ['메모리 한도 없음', 'No memory limit'], 'latest-tag': ['버전이 정해지지 않은 이미지', 'Image without a fixed version'], 'writable-root': ['파일 시스템 쓰기 가능', 'Writable root file system'],
}

export function SecurityPanel({ cluster, go, canManage }: PanelProps) {
  const t = useT()
  const [tab, setTab] = useState('audit')
  const [check, setCheck] = useState('')
  const [image, setImage] = useState<any>(null)
  const audit = useView(cluster.id, tab === 'audit' || tab === 'rbac' ? 'security' : null)
  const vulns = useView(cluster.id, tab === 'vulns' ? 'vulnerabilities' : null)
  const certs = useView(cluster.id, tab === 'certs' ? 'certificates' : null)
  const findings: any[] = audit.data?.findings ?? []
  const counts = new Map<string, number>()
  for (const f of findings) counts.set(f.check, (counts.get(f.check) ?? 0) + 1)
  const word: Record<string, string> = { high: t('높음', 'High'), medium: t('중간', 'Medium'), low: t('낮음', 'Low') }
  const sev = (f: any) => <State level={f.severity}>{word[f.severity]}</State>

  return (
    <Box>
      <Tabs value={tab} onChange={(_, v) => setTab(v)} sx={{ mb: 4 }}><Tab value='audit' label={t('설정 점검', 'Configuration')} /><Tab value='vulns' label={t('취약점', 'Vulnerabilities')} /><Tab value='rbac' label={t('누가 무엇을', 'Who can do what')} /><Tab value='certs' label={t('인증서', 'Certificates')} /><Tab value='cis' label={t('CIS 노드 점검', 'CIS node check')} /></Tabs>
      {tab === 'cis' && <CisTab clusterId={cluster.id} canManage={!!canManage} />}
      <Loading on={audit.isLoading || vulns.isLoading || certs.isLoading} />
      <Problem error={tab === 'vulns' ? vulns.error : tab === 'certs' ? certs.error : audit.error} />
      {tab === 'audit' && audit.data && (
        <>
          <Typography variant='body2' color='text.secondary' sx={{ mb: 2 }}>{t('파드 보안 표준과 NSA/CISA 강화 지침 가운데 API 로 확인할 수 있는 항목입니다. 노드 안의 파일 설정은 CIS 노드 점검 탭에서 봅니다.', 'The items of the Pod Security Standards and the NSA/CISA guide that the API can show. File settings inside the nodes are on the CIS node check tab.')}</Typography>
          <Box sx={{ display: 'flex', gap: 2, flexWrap: 'wrap', mb: 4 }}><Chip label={`${t('전체', 'All')} ${audit.data.total}`} color={check ? 'default' : 'primary'} onClick={() => setCheck('')} />{[...counts].map(([c, n]) => <Chip key={c} label={`${t(...CHECK[c])} ${n}`} color={check === c ? 'primary' : 'default'} onClick={() => setCheck(c)} />)}</Box>
          <Rows rows={findings.filter(f => !check || f.check === check)} keyOf={(_, i) => String(i)} empty={t('걸린 항목이 없습니다.', 'Nothing was found.')} onPick={r => { const [kind, name] = r.target.split('/'); go('resources', { kind, name, ...(r.namespace && kind !== 'Namespace' ? { ns: r.namespace } : {}) }) }}
            columns={[{ head: t('위험', 'Severity'), cell: sev }, { head: t('항목', 'Check'), cell: r => t(...CHECK[r.check]) }, { head: t('대상', 'Object'), cell: r => `${r.namespace ? `${r.namespace}/` : ''}${r.target}` }, { head: t('내용', 'Detail'), cell: r => r.detail }]} />
        </>
      )}
      {tab === 'rbac' && <RbacPanel clusterId={cluster.id} canManage={!!canManage} />}
      {tab === 'rbac' && audit.data && <Typography variant='subtitle2' sx={{ mb: 2 }}>{t('사용자가 넣은 권한 연결 모두', 'Every binding added by users')}</Typography>}
      {tab === 'rbac' && audit.data && <Rows rows={audit.data.access as any[]} keyOf={(_, i) => String(i)} empty='—' max='65vh' columns={[{ head: t('누가', 'Who'), cell: r => `${r.kind} ${r.who}` }, { head: t('역할', 'Role'), cell: r => <State level={r.role === 'cluster-admin' ? 'bad' : 'idle'}>{r.role}</State> }, { head: t('범위', 'Scope'), cell: r => (r.scope === '*' ? t('클러스터 전체', 'Whole cluster') : r.scope) }, { head: t('연결 이름', 'Binding'), cell: r => r.binding }]} />}
      {tab === 'vulns' && vulns.data && (!vulns.data.installed ? <Alert severity='info'>{t('이 클러스터에는 Trivy Operator 가 없습니다. 설치하면 이미지 취약점을 여기서 볼 수 있습니다.', 'This cluster has no Trivy Operator. With it installed, image vulnerabilities show up here.')}</Alert> : vulns.data.denied ? <Alert severity='warning'>{t('취약점 보고를 읽을 권한이 없습니다.', 'These credentials may not read the vulnerability reports.')}</Alert>
        : <Rows rows={vulns.data.images as any[]} keyOf={r => r.image} empty={t('보고가 없습니다.', 'No reports yet.')} max='65vh' onPick={setImage} columns={[{ head: t('이미지', 'Image'), cell: r => r.image }, { head: t('심각', 'Critical'), cell: r => <State level={r.critical ? 'bad' : 'ok'}>{r.critical}</State> }, { head: t('높음', 'High'), cell: r => r.high }, { head: t('중간', 'Medium'), cell: r => r.medium }, { head: t('낮음', 'Low'), cell: r => r.low }, { head: t('쓰는 곳', 'Used by'), cell: r => r.workloads.join(', ') }]} />)}
      {tab === 'certs' && certs.data && (
        <>
          {certs.data.denied && <Alert severity='warning'>{t('시크릿을 읽을 권한이 없어 인증서를 확인할 수 없습니다.', 'These credentials may not read Secrets, so certificates cannot be checked.')}</Alert>}
          {certs.data.failing.map((c: any) => <Alert key={`${c.namespace}/${c.name}`} severity='error' sx={{ mb: 2 }}><b>{c.namespace}/{c.name}</b> — {c.message}</Alert>)}
          <Rows rows={certs.data.rows as any[]} keyOf={r => `${r.namespace}/${r.name}`} empty={t('인증서가 없습니다.', 'No certificates.')} max='65vh' columns={[{ head: t('남은 날', 'Days left'), cell: r => <State level={r.level}>{r.daysLeft}</State> }, { head: t('이름', 'Name'), cell: r => `${r.namespace}/${r.name}` }, { head: t('주소', 'Addresses'), cell: r => r.names.join(', ') || r.subject }, { head: t('발급', 'Issuer'), cell: r => r.issuer }, { head: t('자동 갱신', 'Renewal'), cell: r => (r.auto ? 'cert-manager' : t('직접', 'manual')) }]} />
        </>
      )}
      {image && <Dialog open onClose={() => setImage(null)} maxWidth='lg' fullWidth><AppDialogTitle onClose={() => setImage(null)}>{image.image}</AppDialogTitle><DialogContent><Rows rows={image.top as any[]} keyOf={(r, i) => `${r.id}-${i}`} empty='—' columns={[{ head: 'CVE', cell: r => (r.url ? <MuiLink href={r.url} target='_blank' rel='noreferrer noopener'>{r.id}</MuiLink> : r.id) }, { head: t('위험', 'Severity'), cell: r => r.severity }, { head: t('패키지', 'Package'), cell: r => `${r.pkg} ${r.installed}` }, { head: t('고친 버전', 'Fixed in'), cell: r => r.fixed || '—' }, { head: t('내용', 'Title'), cell: r => r.title }]} /></DialogContent></Dialog>}
    </Box>
  )
}

export function DeployPanel({ cluster, canManage, go }: PanelProps) {
  const t = useT()
  const ago = useAgo()
  const [tab, setTab] = useState('helm')
  const [open, setOpen] = useState<AppRef | null>(null)
  /** 설치·바꾸기 창. 이름이 비면 새로 설치 */
  const [change, setChange] = useState<AppRef | null>(null)
  /** 한 번에 설치 창: 처음 골라 둘 앱들 */
  const [together, setTogether] = useState<string[] | null>(null)
  const { mutate: mutateAny } = useSWRConfig()
  const [sync, setSync] = useState<any>(null)
  const [suspend, setSuspend] = useState<any>(null)
  const helm = useView(cluster.id, tab === 'helm' ? 'helm' : null, {}, 30_000)
  const git = useView(cluster.id, tab === 'git' ? 'gitops' : null, {}, 30_000)
  const status = (s: string) => { const [level, text] = releaseState(s, t); return <State level={level}>{text}</State> }

  return (
    <Box>
      <Tabs value={tab} onChange={(_, v) => setTab(v)} sx={{ mb: 4 }}><Tab value='helm' label={t('설치한 앱', 'Installed apps')} /><Tab value='git' label='GitOps' /></Tabs>
      {tab === 'helm' && canManage && <Box sx={{ display: 'flex', justifyContent: 'flex-end', mb: 3 }}><Button variant='outlined' startIcon={<i className='ri-stack-line' />} sx={{ mr: 3 }} onClick={() => setTogether([])}>{t('한 번에 설치', 'Install together')}</Button><Button variant='contained' startIcon={<i className='ri-add-line' />} onClick={() => setChange({ namespace: '', name: '' })}>{t('앱 설치', 'Install an app')}</Button></Box>}
      <Loading on={helm.isLoading || git.isLoading} />
      <Problem error={tab === 'helm' ? helm.error : git.error} />
      {tab === 'helm' && helm.data && (helm.data.denied ? <Alert severity='warning'>{t('시크릿을 읽을 권한이 없어 Helm 릴리스를 볼 수 없습니다.', 'These credentials may not read Secrets, where Helm keeps its releases.')}</Alert>
        : <Rows rows={helm.data.releases as any[]} keyOf={r => `${r.namespace}/${r.name}`} empty={t('설치한 앱이 없습니다. Helm 으로 설치한 앱이 여기에 나옵니다.', 'No apps yet. Apps installed with Helm are listed here.')} max='65vh' onPick={setOpen} columns={[{ head: t('이름', 'Name'), cell: r => <Box sx={{ display: 'flex', gap: 2.5, alignItems: 'center' }}><AppLogo chart={r.chart || r.name} size={28} />{r.name}</Box> }, { head: t('네임스페이스', 'Namespace'), cell: r => r.namespace }, { head: t('상태', 'State'), cell: r => status(r.status) }, { head: t('차트', 'Chart'), cell: r => `${r.chart} ${r.chartVersion}` }, { head: t('앱 버전', 'App version'), cell: r => r.appVersion }, { head: t('개정', 'Revision'), cell: r => r.revision }, { head: t('바뀐 때', 'Updated'), cell: r => ago(r.updated) }]} />)}
      {tab === 'git' && git.data && (!git.data.argo && !git.data.flux ? <Alert severity='info'>{t('이 클러스터에는 Argo CD 나 Flux 가 없습니다.', 'This cluster has neither Argo CD nor Flux.')}</Alert>
        : <Rows rows={git.data.items as any[]} keyOf={r => `${r.kind}/${r.namespace}/${r.name}`} empty={t('동기화 대상이 없습니다.', 'Nothing is synchronised.')} max='65vh' columns={[{ head: t('이름', 'Name'), cell: r => <><State level={r.level}>{r.name}</State><Typography variant='caption' color='text.secondary' component='div'>{r.tool} · {r.kind} · {r.namespace}</Typography></> }, { head: t('상태', 'State'), cell: r => `${r.health} · ${r.sync}` }, { head: t('출처', 'Source'), cell: r => <>{r.source}<Typography variant='caption' color='text.secondary' component='div'>{r.revision}</Typography></> }, { head: t('오류', 'Error'), cell: r => <span title={r.message}>{r.message}</span> }, { head: t('바뀐 때', 'Updated'), cell: r => ago(r.updated) },
          ...(canManage ? [{ head: '', cell: (r: any) => <Box sx={{ whiteSpace: 'nowrap' }}><Button size='small' disabled={r.tool === 'Flux' && r.suspended} onClick={() => setSync(r)}>{t('지금 동기화', 'Sync now')}</Button>{r.tool === 'Flux' && <Button size='small' onClick={() => setSuspend(r)}>{r.suspended ? t('다시 켜기', 'Resume') : t('멈추기', 'Suspend')}</Button>}</Box> }] : [])]} />)}
      {open && !change && <AppDetail key={`${open.namespace}/${open.name}`} id={cluster.id} app={open} canManage={canManage} onChange={() => setChange(open)} onClose={() => { setOpen(null); void helm.mutate() }} onGone={() => { setOpen(null); void helm.mutate() }} onShow={(kind, name) => go('resources', { kind, name, ns: open.namespace })} />}
      {change && <AppInstall id={cluster.id} installed={((helm.data?.releases ?? []) as any[]).map(r => r.chart)} app={change.name ? change : undefined} onTogether={charts => { setChange(null); setTogether(charts) }} onClose={() => setChange(null)} onDone={a => { setChange(null); setOpen(a); void helm.mutate() }} />}
      {together && <AppSetDialog id={cluster.id} installed={((helm.data?.releases ?? []) as any[]).filter(r => r.status === 'deployed').map(r => r.chart)} start={together} onClose={() => setTogether(null)} onStarted={() => { setTogether(null); void mutateAny(`${BASE}/${cluster.id}/apps`) }} />}
      {sync && <Confirm title={t('지금 동기화', 'Sync now')} text={t('Git 에 있는 내용대로 클러스터를 맞춥니다. 손으로 바꾼 것은 되돌아갈 수 있습니다.', 'Brings the cluster in line with Git. Manual changes may be reverted.')} button={t('동기화', 'Sync')} onClose={() => setSync(null)} onRun={async () => { await runAction(cluster.id, 'gitSync', { tool: sync.tool, kind: sync.kind, ns: sync.namespace, name: sync.name }); await git.mutate() }} />}
      {suspend && <Confirm title={suspend.suspended ? t('동기화 다시 켜기', 'Resume') : t('동기화 멈추기', 'Suspend')} button={t('적용', 'Apply')} onClose={() => setSuspend(null)} onRun={async () => { await runAction(cluster.id, 'gitSuspend', { kind: suspend.kind, ns: suspend.namespace, name: suspend.name, on: !suspend.suspended }); await git.mutate() }} />}
    </Box>
  )
}

function BackupDialog({ id, home, onClose }: { id: string; home: string; onClose: (changed: boolean) => void }) {
  const t = useT()
  const names = useNamespaces(id)
  const [name, setName] = useState('')
  const [picked, setPicked] = useState<string[]>([])
  const [days, setDays] = useState('30')
  const [repeat, setRepeat] = useState('')
  const [time, setTime] = useState('02:00')
  const [h, m] = time.split(':').map(Number)
  const cron = repeat === 'daily' ? `${m} ${h} * * *` : repeat === 'weekly' ? `${m} ${h} * * 0` : undefined

  return (
    <Confirm title={t('백업 만들기', 'Create a backup')} button={repeat ? t('일정 만들기', 'Create schedule') : t('지금 백업', 'Back up now')} onClose={() => onClose(false)} onRun={async () => { await runAction(id, 'backup', { home, name, namespaces: picked, days: Number(days), ...(cron ? { cron } : {}) }); onClose(true) }}>
      <Box sx={{ display: 'grid', gap: 4, mt: 2 }}>
        <TextField size='small' label={t('이름 (영문 소문자·숫자·-)', 'Name (a-z, 0-9, -)')} value={name} onChange={e => setName(e.target.value)} />
        <TextField select size='small' label={t('네임스페이스 (고르지 않으면 전체)', 'Namespaces (none: all)')} value={picked} onChange={e => setPicked(e.target.value as unknown as string[])} slotProps={{ select: { multiple: true } }}>{names.map((n: string) => <MenuItem key={n} value={n}>{n}</MenuItem>)}</TextField>
        <TextField size='small' type='number' label={t('보관 일수', 'Days to keep')} value={days} onChange={e => setDays(e.target.value)} />
        <TextField select size='small' label={t('반복', 'Repeat')} value={repeat} onChange={e => setRepeat(e.target.value)} slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}><MenuItem value=''>{t('한 번만', 'Once')}</MenuItem><MenuItem value='daily'>{t('매일', 'Every day')}</MenuItem><MenuItem value='weekly'>{t('매주 일요일', 'Every Sunday')}</MenuItem></TextField>
        {repeat && <TextField size='small' type='time' label={t('시각 (클러스터의 시간대, 보통 UTC)', 'Time (time zone of the cluster, usually UTC)')} value={time} onChange={e => setTime(e.target.value)} slotProps={{ inputLabel: { shrink: true } }} />}
      </Box>
    </Confirm>
  )
}

/** Velero 저장 위치(S3). 설치할 때 정하지 않아도 되도록 여기서 만들고 바꿈. 키는 다시 보여 주지 않음 */
function LocationDialog({ id, home, current, onClose }: { id: string; home: string; current: any; onClose: (changed: boolean) => void }) {
  const t = useT()
  const [url, setUrl] = useState<string>(current?.url ?? '')
  const [bucket, setBucket] = useState<string>(current?.bucket ?? '')
  const [prefix, setPrefix] = useState<string>(current?.prefix ?? '')
  const [region, setRegion] = useState<string>(current?.region || 'us-east-1')
  const [insecure, setInsecure] = useState<boolean>(!!current?.insecure)
  const [access, setAccess] = useState('')
  const [secret, setSecret] = useState('')
  const urlBad = !!url && !/^https?:\/\/[A-Za-z0-9.-]+(:\d{1,5})?(\/[A-Za-z0-9._~/-]*)?$/.test(url)
  const bucketBad = !!bucket && !/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(bucket)
  const keyBad = (v: string) => !!v && !/^[A-Za-z0-9+/=_.:@-]{1,256}$/.test(v)
  const keysOk = current ? !access === !secret : !!access && !!secret

  return (
    <Confirm title={current ? t(`저장 위치 ${current.name} 바꾸기`, `Change storage location ${current.name}`) : t('저장 위치 설정', 'Set the storage location')}
      text={t('백업을 담을 S3 저장소입니다 (MinIO 등 S3 호환이면 됩니다). 저장하면 Velero 가 바로 연결을 확인하고, 연결되면 백업을 만들 수 있습니다.', 'The S3 storage that holds the backups (MinIO or any S3-compatible store). Velero checks the connection right away; once it is available, backups can be made.')}
      button={t('저장', 'Save')} onClose={() => onClose(false)}
      onRun={async () => {
        if (!url || urlBad || !bucket || bucketBad || keyBad(access) || keyBad(secret) || !keysOk) throw new Error(t('입력한 값을 확인하세요.', 'Check the values.'))
        await runAction(id, 'backupLocation', { home, name: current?.name ?? 'default', url, bucket, ...(prefix ? { prefix } : {}), region, insecure, ...(access ? { access, secret } : {}) })
        onClose(true)
      }}>
      <Box sx={{ display: 'grid', gap: 4, mt: 2 }}>
        <TextField size='small' label={t('S3 주소', 'S3 address')} placeholder='http://minio.example.com:9000' value={url} error={urlBad} helperText={urlBad ? t('http:// 나 https:// 로 시작하는 주소', 'An address starting with http:// or https://') : undefined} onChange={e => setUrl(e.target.value.trim())} slotProps={{ inputLabel: { shrink: true } }} />
        <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 3 }}>
          <TextField size='small' label={t('버킷', 'Bucket')} placeholder='kube-backup' value={bucket} error={bucketBad} helperText={bucketBad ? t('영문 소문자·숫자·-·. (3~63자)', 'a-z, 0-9, - and . (3 to 63)') : undefined} onChange={e => setBucket(e.target.value.trim())} slotProps={{ inputLabel: { shrink: true } }} />
          <TextField size='small' label={t('폴더 (선택)', 'Folder (optional)')} placeholder={t('클러스터 이름 등', 'e.g. the cluster name')} value={prefix} onChange={e => setPrefix(e.target.value.trim())} slotProps={{ inputLabel: { shrink: true } }} />
        </Box>
        <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 3 }}>
          <TextField size='small' label={t('액세스 키', 'Access key')} value={access} error={keyBad(access)} placeholder={current ? t('비우면 그대로', 'Empty: keep') : ''} onChange={e => setAccess(e.target.value.trim())} slotProps={{ inputLabel: { shrink: true }, htmlInput: { autoComplete: 'off', spellCheck: false } }} />
          <TextField size='small' type='password' label={t('비밀 키', 'Secret key')} value={secret} error={keyBad(secret)} placeholder={current ? t('비우면 그대로', 'Empty: keep') : ''} onChange={e => setSecret(e.target.value.trim())} slotProps={{ inputLabel: { shrink: true }, htmlInput: { autoComplete: 'new-password' } }} />
        </Box>
        <TextField size='small' label={t('리전', 'Region')} value={region} onChange={e => setRegion(e.target.value.trim())} helperText={t('MinIO 는 보통 us-east-1 그대로', 'Usually us-east-1 for MinIO')} />
        <FormControlLabel control={<Checkbox checked={insecure} onChange={e => setInsecure(e.target.checked)} />} label={t('인증서를 확인하지 않음 (자체 서명 https 일 때만)', 'Skip certificate checks (self-signed https only)')} />
      </Box>
    </Confirm>
  )
}

const VM_WHY: Record<string, [string, string]> = { ok: ['최근 백업 있음', 'Backed up recently'], old: ['마지막 백업이 오래됨', 'Last backup is old'], none: ['백업 파일 없음', 'No backup found'], nojob: ['백업 작업에 없음', 'In no backup job'], novm: ['VM 을 찾지 못함', 'VM not found'] }

/** 노드 VM 자체의 백업 (Proxmox 백업 작업). Velero 와 따로 봄 */
function NodeVmBackups({ id }: { id: string }) {
  const t = useT()
  const ago = useAgo()
  const { data, error, isLoading } = useSWR<{ rows: any[]; unreadable: string[] }, ApiError>(`/api/v1/moavi/kube/clusters/${id}/vmbackup`, (u: string) => api(u), { revalidateOnFocus: false, shouldRetryOnError: false })
  const rows: any[] = Array.isArray(data?.rows) ? data.rows : []
  const bad = rows.filter(r => r.level === 'bad')

  return (
    <Section title={t('노드 VM 백업', 'Node VM backups')}>
      <Loading on={isLoading} />
      <Problem error={error} />
      {data && <>
        {!!data.unreadable?.length && <Alert severity='warning' sx={{ mb: 2 }}>{t(`읽지 못한 Proxmox 연결: ${data.unreadable.join(', ')}`, `Proxmox connections not read: ${data.unreadable.join(', ')}`)}</Alert>}
        {bad.length ? <Alert severity='error' sx={{ mb: 2 }}>{t(`노드 ${bad.length}대의 VM 이 백업으로 지켜지지 않습니다. 앱 데이터는 Velero 로, 노드 VM 은 백업 메뉴의 작업으로 지키세요.`, `${bad.length} node VM(s) are not protected by a backup. Protect app data with Velero and the node VMs with a job in the Backup menu.`)}</Alert>
          : rows.length ? <Alert severity='success' sx={{ mb: 2 }}>{t('모든 노드 VM 이 최근에 백업되었습니다.', 'Every node VM was backed up recently.')}</Alert> : null}
        <Rows rows={rows} keyOf={r => r.node} empty={t('노드가 없습니다.', 'No nodes.')} columns={[
          { head: t('노드', 'Node'), cell: r => <State level={r.level}>{r.node}{r.controlPlane ? ' ★' : ''}</State> }, { head: 'VM', cell: r => (r.vmid ? `${r.vmid} · ${r.host}` : '—') },
          { head: t('백업 작업', 'Backup job'), cell: r => (r.inJob === null ? '—' : r.inJob ? t('들어 있음', 'Included') : t('없음', 'None')) },
          { head: t('마지막 백업', 'Last backup'), cell: r => (r.last ? `${ago(r.last)} · ${r.storage}` : '—') }, { head: t('판단', 'Verdict'), cell: r => t(...VM_WHY[r.why]) },
        ]} />
      </>}
    </Section>
  )
}

export function BackupPanel({ cluster, canManage }: PanelProps) {
  const t = useT()
  const ago = useAgo()
  const { data: d, error, isLoading, mutate } = useView(cluster.id, 'backups', {}, 15_000)
  const [add, setAdd] = useState(false)
  const [restore, setRestore] = useState<any>(null)
  const [from, setFrom] = useState('')
  const [into, setInto] = useState('')
  const [remove, setRemove] = useState<any>(null)
  const [install, setInstall] = useState(false)
  /** null: 닫힘 · false: 새로 · 저장 위치: 바꾸기 */
  const [where, setWhere] = useState<any>(null)
  const vmPart = <NodeVmBackups id={cluster.id} />
  if (d && !d.installed) return <Box>{vmPart}<Alert severity='info' action={canManage && <Button size='small' onClick={() => setInstall(true)}>{t('Velero 설치', 'Install Velero')}</Button>}>{t('이 클러스터에는 Velero 가 없습니다. 설치하면 앱 단위 백업과 복원을 여기서 할 수 있습니다. 저장소는 설치한 뒤에 정해도 됩니다. 노드 VM 자체의 백업은 보호·복구 메뉴에서 합니다.', 'This cluster has no Velero. With it installed, apps can be backed up and restored here; the storage can be chosen afterwards. The node VMs themselves are backed up from the Protection menu.')}</Alert>
    {install && <AppSetDialog id={cluster.id} installed={[]} start={['velero']} onClose={() => setInstall(false)} onStarted={() => { setInstall(false); void mutate() }} />}</Box>

  return (
    <Box>
      <Loading on={isLoading} />
      <Problem error={error} />
      {vmPart}
      {d && <>
        {d.denied && <Alert severity='warning' sx={{ mb: 4 }}>{t('백업을 읽을 권한이 없습니다.', 'These credentials may not read the backups.')}</Alert>}
        {d.locations.filter((l: any) => l.phase !== 'Available').map((l: any) => <Alert key={l.name} severity='error' sx={{ mb: 2 }}>{t(`저장 위치 ${l.name} 을(를) 쓸 수 없습니다.`, `Storage location ${l.name} is not available.`)} {l.message}</Alert>)}
        {!d.locations.length && <Alert severity='warning' sx={{ mb: 4 }} action={canManage && <Button size='small' variant='contained' onClick={() => setWhere(false)}>{t('저장 위치 설정', 'Set storage')}</Button>}>{t('Velero 는 설치되어 있지만 백업을 담을 저장소가 없습니다. S3 저장소(MinIO 등)를 정하면 바로 백업할 수 있습니다.', 'Velero is installed but has no storage for the backups. Choose an S3 store (such as MinIO) and backups can start right away.')}</Alert>}
        {!!d.locations.length && <Section title={t('저장 위치', 'Storage locations')}><Rows rows={d.locations as any[]} keyOf={r => r.name} empty='' columns={[
          { head: t('이름', 'Name'), cell: r => <State level={r.phase === 'Available' ? 'ok' : 'bad'}>{r.name}{r.isDefault ? t(' (기본)', ' (default)') : ''}</State> },
          { head: t('주소', 'Address'), cell: r => r.url || r.provider }, { head: t('버킷', 'Bucket'), cell: r => [r.bucket, r.prefix].filter(Boolean).join('/') },
          { head: t('상태', 'State'), cell: r => (r.phase === 'Available' ? t('연결됨', 'Available') : r.phase) },
          ...(canManage ? [{ head: '', cell: (r: any) => (r.provider === 'aws' ? <Button size='small' onClick={() => setWhere(r)}>{t('바꾸기', 'Change')}</Button> : null) }] : []),
        ]} /></Section>}
        <Section title={t('백업', 'Backups')} action={canManage && <Button size='small' variant='contained' disabled={!d.locations.length} onClick={() => setAdd(true)}>{t('백업 만들기', 'Create a backup')}</Button>}>
          <Rows rows={d.backups as any[]} keyOf={r => r.name} empty={t('백업이 없습니다.', 'No backups.')} max={420} columns={[{ head: t('이름', 'Name'), cell: r => r.name }, { head: t('상태', 'State'), cell: r => <State level={r.level}>{r.phase}{r.errors ? t(` · 오류 ${r.errors}`, ` · ${r.errors} error(s)`) : ''}{r.warnings ? t(` · 경고 ${r.warnings}`, ` · ${r.warnings} warning(s)`) : ''}</State> }, { head: t('네임스페이스', 'Namespaces'), cell: r => r.namespaces.join(', ') }, { head: t('시작', 'Started'), cell: r => ago(r.started) }, { head: t('보관 기한', 'Expires'), cell: r => (r.expires ? new Date(r.expires).toLocaleDateString() : '—') },
            ...(canManage ? [{ head: '', cell: (r: any) => <Box sx={{ whiteSpace: 'nowrap' }}><Button size='small' disabled={!/Completed|PartiallyFailed/.test(r.phase)} onClick={() => { setFrom(''); setInto(''); setRestore(r) }}>{t('복원', 'Restore')}</Button><Button size='small' color='error' onClick={() => setRemove(r)}>{t('삭제', 'Delete')}</Button></Box> }] : [])]} />
        </Section>
        <Section title={t('일정', 'Schedules')}><Rows rows={d.schedules as any[]} keyOf={r => r.name} empty={t('일정이 없습니다.', 'No schedules.')} columns={[{ head: t('이름', 'Name'), cell: r => <State level={r.errors.length ? 'bad' : r.paused ? 'idle' : 'ok'}>{r.name}</State> }, { head: t('주기', 'Schedule'), cell: r => r.cron }, { head: t('네임스페이스', 'Namespaces'), cell: r => r.namespaces.join(', ') }, { head: t('마지막 백업', 'Last backup'), cell: r => ago(r.last) }, ...(canManage ? [{ head: '', cell: (r: any) => <Button size='small' color='error' onClick={() => setRemove({ ...r, schedule: true })}>{t('삭제', 'Delete')}</Button> }] : [])]} /></Section>
        <Section title={t('복원 기록', 'Restores')}><Rows rows={d.restores as any[]} keyOf={r => r.name} empty={t('복원한 적이 없습니다.', 'No restores.')} columns={[{ head: t('백업', 'Backup'), cell: r => r.backup }, { head: t('상태', 'State'), cell: r => <State level={r.phase === 'Completed' ? (r.warnings ? 'warn' : 'ok') : /Fail/.test(r.phase) ? 'bad' : 'warn'}>{r.phase}</State> }, { head: t('경고 / 오류', 'Warnings / errors'), cell: r => `${r.warnings} / ${r.errors}` }, { head: t('시작', 'Started'), cell: r => ago(r.started) }, { head: t('이유', 'Reason'), cell: r => r.reason }]} /></Section>
      </>}
      {where !== null && d && <LocationDialog id={cluster.id} home={d.namespace} current={where || null} onClose={changed => { setWhere(null); if (changed) void mutate() }} />}
      {add && <BackupDialog id={cluster.id} home={d.namespace} onClose={changed => { setAdd(false); if (changed) void mutate() }} />}
      {remove && <Confirm danger typed={remove.name} title={remove.schedule ? t('일정 삭제', 'Delete the schedule') : t('백업 삭제', 'Delete the backup')} text={remove.schedule ? t('앞으로 이 일정으로 백업하지 않습니다. 이미 만든 백업은 남습니다.', 'No more backups run on this schedule. Existing backups stay.') : t('저장 위치의 백업 파일까지 지웁니다. 되돌릴 수 없습니다.', 'The files in the storage location are deleted too. This cannot be undone.')} button={t('삭제', 'Delete')} onClose={() => setRemove(null)} onRun={async () => { await runAction(cluster.id, 'backupDelete', { home: d.namespace, name: remove.name, schedule: !!remove.schedule }); await mutate() }} />}
      {restore && <Confirm title={t(`${restore.name} 복원`, `Restore ${restore.name}`)} text={t('이미 있는 자원은 덮어쓰지 않고 건너뜁니다. 지금 것을 두고 옆에 되살리려면 네임스페이스 하나를 적고 새 이름을 정하세요.', 'Objects that exist are skipped, not overwritten. To bring a copy up next to the current one, give one namespace and a new name.')} button={t('복원', 'Restore')} onClose={() => setRestore(null)} onRun={async () => { await runAction(cluster.id, 'restore', { home: d.namespace, backup: restore.name, namespaces: from ? [from] : [], ...(into ? { into } : {}) }); await mutate() }}>
        <Box sx={{ display: 'grid', gap: 3, mt: 2 }}><TextField size='small' label={t('되살릴 네임스페이스 (비우면 전체)', 'Namespace to restore (empty: all)')} value={from} onChange={e => setFrom(e.target.value.trim())} /><TextField size='small' disabled={!from} label={t('새 이름으로 (선택)', 'Into a new name (optional)')} value={into} onChange={e => setInto(e.target.value.trim())} /></Box>
      </Confirm>}
    </Box>
  )
}
