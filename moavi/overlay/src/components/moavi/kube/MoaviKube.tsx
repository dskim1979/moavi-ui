'use client'

// MOAVI 쿠버네티스 — 클러스터 목록·등록과, 고른 클러스터의 화면
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useCallback, useState, type ComponentType } from 'react'

import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import useSWR, { useSWRConfig } from 'swr'
import { Alert, Box, Button, Card, CardActionArea, CardContent, Chip, Dialog, DialogActions, DialogContent, FormControlLabel, MenuItem, Switch, Tab, Tabs, TextField, Typography } from '@mui/material'

import AppDialogTitle from '@/components/ui/AppDialogTitle'
import { useRBAC } from '@/contexts/RBACContext'

import { AccessPanel, CostPanel, SettingsPanel } from './AdminPanels'
import { AppsPanel, NamespacesPanel } from './CorePanels'
import { BackupPanel, DeployPanel, MetricsPanel, SecurityPanel } from './InsightPanels'
import BuildProgress, { useBuilds } from './BuildProgress'
import BuildWizard, { AddWorkers } from './BuildWizard'
import AccordionPanel, { AccordionServers } from './AccordionPanel'
import { AppRunCard } from './AppSets'
import CarePanel from './CarePanel'
import Dashboard from './Dashboard'
import FleetApps from './FleetApps'
import ResourcesPanel from './ResourcesPanel'
import { OverviewPanel, PlacementPanel, useToCheck } from './StatusPanels'
import KubectlPanel from './KubectlPanel'
import PolicyPanel from './PolicyPanel'
import RegistryPanel from './RegistryPanel'
import StoragePanel from './StoragePanel'
import TopologyPanel from './TopologyPanel'
import { api, BASE, Dot, Loading, Problem, size, State, useT, type ApiError } from './shared'

export interface Cluster { id: string; name: string; server: string; connectionIds: string[]; podAccess: boolean; readOnly?: boolean; rates?: any; notify?: { mail: boolean; event: boolean }; health: { up: boolean; accordion?: boolean; error?: string; version?: string; nodes?: number; ready?: number; cpu?: number; memory?: number } }
/** canManage: 클러스터 안을 바꿀 수 있음 (조회 전용이면 아님). 설정·단가처럼 MOAVI 안의 것은 canConfigure */
export interface PanelProps { cluster: Cluster; canConfigure: boolean; canManage: boolean; canExec: boolean; reloadClusters: () => void; go: (tab: string, params?: Record<string, string>) => void }

const PANELS: [string, string, string, ComponentType<PanelProps>, boolean?][] = [
  ['overview', '개요', 'Overview', OverviewPanel], ['topology', '구성도', 'Map', TopologyPanel], ['placement', '서버 연결', 'Servers', PlacementPanel], ['apps', '앱 목록', 'App list', AppsPanel], ['resources', '자원', 'Resources', ResourcesPanel],
  ['namespaces', '네임스페이스', 'Namespaces', NamespacesPanel], ['metrics', '성능', 'Metrics', MetricsPanel], ['security', '보안', 'Security', SecurityPanel], ['deploy', '배포', 'Deployments', DeployPanel],
  ['care', '클러스터 관리', 'Cluster care', CarePanel], ['storage', '저장소', 'Storage', StoragePanel], ['policy', '정책', 'Policies', PolicyPanel], ['backup', '백업', 'Backup', BackupPanel], ['registry', '이미지 저장소', 'Registries', RegistryPanel], ['kubectl', 'kubectl', 'kubectl', KubectlPanel], ['cost', '비용', 'Cost', CostPanel], ['access', '개인 접속', 'Personal access', AccessPanel, true], ['settings', '설정', 'Settings', SettingsPanel, true], ['accordion', '아코디언 연동', 'Accordion', AccordionPanel],
]

/** 위 메뉴 → 그 안의 화면 */
const GROUPS: [string, string, string[]][] = [
  ['현황', 'Status', ['overview', 'topology', 'placement', 'metrics', 'accordion']], ['앱', 'Apps', ['apps', 'resources', 'namespaces', 'deploy']], ['운영', 'Operations', ['care', 'storage', 'backup', 'registry', 'cost', 'access', 'kubectl']], ['보안', 'Security', ['security', 'policy']], ['설정', 'Settings', ['settings']],
]

/** 어두운 화면: 바탕 없는 단추의 파란 글씨를 읽을 수 있게 */
const LINKS = { '[data-dark] & .MuiButton-text.MuiButton-colorPrimary, [data-dark] & .MuiButton-outlined.MuiButton-colorPrimary': { color: '#7DB4FF' } }

function Marks({ c }: { c: Cluster }) {
  const t = useT()

  return <>{c.health.accordion && <Chip size='small' color='info' variant='outlined' label={t('아코디언', 'Accordion')} />}{c.readOnly && <Chip size='small' color='warning' variant='outlined' label={t('조회 전용', 'View only')} />}</>
}

function AddDialog({ onClose, onAdded }: { onClose: () => void; onAdded: () => void }) {
  const t = useT()
  const [kubeconfig, setKubeconfig] = useState('')
  const [context, setContext] = useState('')
  const [name, setName] = useState('')
  const [readOnly, setReadOnly] = useState(false)
  const [found, setFound] = useState<any>(null)
  const [error, setError] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  const send = async (check: boolean, ctx = context) => {
    setBusy(true)
    setError(null)
    try {
      const r = await api<any>(BASE, { method: 'POST', body: JSON.stringify({ kubeconfig, context: ctx || undefined, name: check ? undefined : name.trim(), readOnly: check ? undefined : readOnly, check }) })
      if (!check) return onAdded()
      setFound(r)
      if (r.accordion) setReadOnly(true)
      if (r.server && !name) setName(String(ctx || r.current || 'kubernetes').slice(0, 60))
    } catch (e) { setError(e) } finally { setBusy(false) }
  }
  const missing = found?.rights ? [!found.rights.read && t('자원 보기', 'reading'), !found.rights.write && t('배포 변경', 'changing deployments'), !found.rights.nodes && t('노드 관리', 'managing nodes'), !found.rights.exec && t('파드 접속', 'pod access')].filter(Boolean) : []

  return (
    <Dialog open onClose={busy ? undefined : onClose} maxWidth='md' fullWidth>
      <AppDialogTitle onClose={busy ? undefined : onClose} icon={<i className='ri-add-circle-line' />}>{t('쿠버네티스 클러스터 등록', 'Add a Kubernetes cluster')}</AppDialogTitle>
      <DialogContent>
        <Loading on={busy} />
        <Problem error={error} />
        <Typography variant='body2' color='text.secondary' sx={{ mb: 2 }}>{t('kubeconfig 내용을 붙여 넣으세요. 접속 정보는 암호화해 저장하고 다시 보여 주지 않습니다.', 'Paste the kubeconfig. The credentials are stored encrypted and never shown again.')}</Typography>
        <TextField fullWidth multiline minRows={8} maxRows={16} label='kubeconfig' value={kubeconfig} onChange={e => { setKubeconfig(e.target.value); setFound(null); setContext('') }} slotProps={{ htmlInput: { spellCheck: false, autoComplete: 'off', style: { fontFamily: 'monospace', fontSize: 12 } } }} />
        {found?.contexts?.length > 1 && (
          <TextField select fullWidth size='small' sx={{ mt: 4 }} label={t('접속 대상 (context)', 'Context')} value={context} onChange={e => { setContext(e.target.value); void send(true, e.target.value) }}>
            {found.contexts.map((c: any) => <MenuItem key={c.name} value={c.name}>{c.name}</MenuItem>)}
          </TextField>
        )}
        {found?.server && (
          <>
            <Alert severity='success' sx={{ mt: 4 }}>{t(`연결했습니다. ${found.version}, 노드 ${found.nodes}개`, `Connected. ${found.version}, ${found.nodes} node(s)`)} · {found.server}</Alert>
            {missing.length > 0 && <Alert severity='warning' sx={{ mt: 2 }}>{t('이 접속 정보로 할 수 없는 일', 'These credentials do not allow')}: {missing.join(', ')}</Alert>}
            <TextField fullWidth size='small' sx={{ mt: 4 }} label={t('표시할 이름', 'Name')} value={name} onChange={e => setName(e.target.value)} slotProps={{ htmlInput: { maxLength: 60 } }} />
            {found.accordion && <Alert severity='info' sx={{ mt: 4 }}>{t('아코디언(Accordion)이 관리하는 클러스터입니다. 앱과 정책은 아코디언에서 바꾸고, MOAVI 에서는 조회 전용으로 쓰는 것을 권합니다.', 'This cluster is managed by Accordion. Change apps and policies there, and use it view only in MOAVI.')}</Alert>}
            <FormControlLabel sx={{ mt: 2 }} control={<Switch checked={readOnly} onChange={e => setReadOnly(e.target.checked)} />} label={t('조회 전용 (MOAVI 에서 클러스터를 바꾸지 않음)', 'View only (MOAVI does not change the cluster)')} />
          </>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>{t('취소', 'Cancel')}</Button>
        {found?.server ? <Button variant='contained' disabled={busy || !name.trim()} onClick={() => send(false)}>{t('등록', 'Add')}</Button>
          : <Button variant='contained' disabled={busy || !kubeconfig.trim() || (found?.contexts && !context)} onClick={() => send(true)}>{t('연결 확인', 'Check connection')}</Button>}
      </DialogActions>
    </Dialog>
  )
}

export default function MoaviKube() {
  const t = useT()
  const router = useRouter()
  const pathname = usePathname()
  const q = useSearchParams()
  const { hasPermission } = useRBAC()
  const [adding, setAdding] = useState(false)
  const [building, setBuilding] = useState<false | 'own' | 'accordion'>(false)
  const [growing, setGrowing] = useState(false)
  const [screen, setScreen] = useState('dashboard')
  const { data, error, isLoading, mutate } = useSWR<Cluster[], ApiError>(BASE, (url: string) => api<Cluster[]>(url), { refreshInterval: 60_000 })
  const canManage = hasPermission('k8s.manage')
  const canBuild = canManage && hasPermission('vm.create')
  const builds = useBuilds(!!data)
  const reloadBuilds = () => void builds.mutate()
  const { mutate: mutateAny } = useSWRConfig()
  const reloadClusters = useCallback(() => void mutate(), [mutate])
  /** 노드를 더한 뒤: 열어 둔 화면도 바로 새로 읽음 */
  const reloadAll = useCallback(() => void mutateAny(k => typeof k === 'string' && k.startsWith(BASE)), [mutateAny])
  const cluster = data?.find(c => c.id === q.get('cluster'))
  const build = builds.data?.find(b => b.clusterId && b.clusterId === cluster?.id)
  // 노드 관리는 MOAVI 가 만든 클러스터에만, 아코디언 연동은 아코디언이 있는 클러스터에만
  const panels = PANELS.filter(p => (!p[4] || canManage) && (p[0] !== 'care' || (!!build && canManage)) && (p[0] !== 'accordion' || cluster?.health.accordion))
  const tab = panels.find(p => p[0] === q.get('tab')) ?? panels[0]
  const groups = GROUPS.flatMap(([ko, en, ids]) => { const own = panels.filter(p => ids.includes(p[0])); return own.length ? [{ ko, en, own }] : [] })
  const group = groups.find(g => g.own.includes(tab))!
  const toCheck = useToCheck(cluster, tab[0] === 'overview' || tab[0] === 'placement')
  const go = (id: string | null, next = 'overview', params: Record<string, string> = {}) => router.push(id ? `${pathname}?${new URLSearchParams({ cluster: id, tab: next, ...params })}` : pathname)

  if (!cluster) {
    return (
      <Box sx={LINKS}>
        <Box sx={{ display: 'flex', mb: 4, alignItems: 'center' }}><Box sx={{ flex: 1 }}>{!!data?.length && <Tabs value={screen} onChange={(_, v) => setScreen(v)}><Tab value='dashboard' label={t('대시보드', 'Dashboard')} /><Tab value='clusters' label={t('클러스터', 'Clusters')} /><Tab value='apps' label={t('앱 현황', 'Apps')} /></Tabs>}</Box>{canManage && <Button variant={canBuild ? 'outlined' : 'contained'} startIcon={<i className='ri-add-line' />} onClick={() => setAdding(true)}>{t('클러스터 등록', 'Add cluster')}</Button>}{canBuild && <Button variant='contained' startIcon={<i className='ri-magic-line' />} onClick={() => setBuilding('own')} sx={{ ml: 3 }}>{t('새로 만들기', 'Create')}</Button>}</Box>
        <BuildProgress builds={builds.data ?? []} canManage={canManage} reload={reloadBuilds} onDone={reloadClusters} />
        <Loading on={isLoading} />
        <Problem error={error} />
        {data?.length === 0 && <Alert severity='info'>{t('등록한 쿠버네티스 클러스터가 없습니다.', 'No Kubernetes cluster has been added.')}</Alert>}
        {!!data?.length && screen === 'dashboard' && <Dashboard canManage={canManage} go={go} />}
        {screen === 'apps' && !!data?.length && <FleetApps canManage={canManage} onOpen={id => go(id, 'deploy')} />}
        {(screen === 'clusters' || data?.length === 0) && <AccordionServers builds={builds.data ?? []} canManage={canManage} onPrepare={canBuild ? () => setBuilding('accordion') : undefined} onAdd={() => setAdding(true)} reload={reloadBuilds} />}
        {screen === 'clusters' && <Box sx={{ display: 'grid', gap: 4, gridTemplateColumns: 'repeat(auto-fill, minmax(290px, 1fr))' }}>
          {data?.map(c => (
            <Card key={c.id} variant='outlined'>
              <CardActionArea onClick={() => go(c.id)}>
                <CardContent>
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 2 }}><Dot level={!c.health.up ? 'bad' : c.health.ready === c.health.nodes ? 'ok' : 'warn'} /><Typography fontWeight={700} noWrap sx={{ flex: 1 }}>{c.name}</Typography><Marks c={c} />{c.health.version && <Chip size='small' label={c.health.version} />}</Box>
                  <Typography variant='caption' color='text.secondary' noWrap component='p'>{c.server}</Typography>
                  <Typography variant='body2' sx={{ mt: 2 }} color={c.health.up ? 'text.primary' : 'error'}>{c.health.up ? t(`노드 ${c.health.ready}/${c.health.nodes} 준비 · CPU ${Math.round(c.health.cpu ?? 0)} · 메모리 ${size(c.health.memory ?? 0)}`, `Nodes ${c.health.ready}/${c.health.nodes} ready · CPU ${Math.round(c.health.cpu ?? 0)} · Memory ${size(c.health.memory ?? 0)}`) : t('연결할 수 없음', 'Not reachable')}</Typography>
                </CardContent>
              </CardActionArea>
            </Card>
          ))}
        </Box>}
        {building && <BuildWizard forAccordion={building === 'accordion'} onClose={() => setBuilding(false)} onStarted={() => { setBuilding(false); reloadBuilds() }} />}
        {adding && <AddDialog onClose={() => setAdding(false)} onAdded={() => { setAdding(false); void mutate() }} />}
      </Box>
    )
  }
  const Panel = tab[3]

  return (
    <Box sx={LINKS}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 3, flexWrap: 'wrap' }}>
        <Button size='small' startIcon={<i className='ri-arrow-left-line' />} onClick={() => go(null)}>{t('모든 클러스터', 'All clusters')}</Button>
        <TextField select size='small' value={cluster.id} onChange={e => go(e.target.value, tab[0])} sx={{ minWidth: 200 }} slotProps={{ htmlInput: { 'aria-label': t('클러스터', 'Cluster') } }}>{data!.map(c => <MenuItem key={c.id} value={c.id}>{c.name}</MenuItem>)}</TextField>
        <State level={cluster.health.up ? 'ok' : 'bad'}>{cluster.health.up ? cluster.health.version : t('연결할 수 없음', 'Not reachable')}</State>
        <Marks c={cluster} />
        {!!toCheck && <Chip size='small' color='warning' label={t(`확인할 것 ${toCheck}개`, `${toCheck} to check`)} />}
        {build?.status === 'done' && canBuild && !cluster.readOnly && <Button size='small' sx={{ ml: 'auto' }} startIcon={<i className='ri-add-line' />} onClick={() => setGrowing(true)}>{t('작업 노드 더하기', 'Add workers')}</Button>}
      </Box>
      {build && <Box sx={{ mt: build.status === 'done' ? 0 : 4 }}><BuildProgress builds={[build]} canManage={canManage} reload={reloadBuilds} onDone={reloadAll} /></Box>}
      <Box sx={{ mt: 4, '&:empty': { display: 'none' } }}><AppRunCard key={cluster.id} id={cluster.id} canManage={canManage && !cluster.readOnly} onChanged={reloadAll} /></Box>
      {growing && build && <AddWorkers build={build} onClose={() => setGrowing(false)} onStarted={() => { setGrowing(false); reloadBuilds() }} />}
      <Tabs textColor='inherit' value={group.ko} onChange={(_, v) => go(cluster.id, groups.find(g => g.ko === v)!.own[0][0])} variant='scrollable' scrollButtons='auto' sx={{ mt: 3, borderBottom: 1, borderColor: 'divider' }}>
        {groups.map(g => <Tab key={g.ko} value={g.ko} label={t(g.ko, g.en)} />)}
      </Tabs>
      {group.own.length > 1 && (
        <Tabs value={tab[0]} onChange={(_, v) => go(cluster.id, v)} variant='scrollable' scrollButtons='auto' aria-label={t(group.ko, group.en)} slotProps={{ indicator: { sx: { display: 'none' } } }} sx={{ mt: 3, minHeight: 40, borderBottom: 0, '& .MuiTab-root, & .MuiTab-root:hover': { minHeight: 40, px: 4, py: 2, borderRadius: 1, borderBottom: 0, '&.Mui-selected': { bgcolor: 'primary.mainOpacity', color: 'text.primary' } } }}>
          {group.own.map(p => <Tab key={p[0]} value={p[0]} label={t(p[1], p[2])} />)}
        </Tabs>
      )}
      <Box sx={{ mt: 4 }}>
        <Panel key={cluster.id} cluster={cluster} canConfigure={canManage} canManage={canManage && !cluster.readOnly} canExec={hasPermission('k8s.exec')} reloadClusters={() => void mutate()} go={(next, params) => go(cluster.id, next, params)} />
      </Box>
    </Box>
  )
}
