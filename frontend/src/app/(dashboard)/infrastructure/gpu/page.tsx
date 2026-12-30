'use client'

import { useEffect, useMemo, useState } from 'react'

import { useSearchParams } from 'next/navigation'

import { useTranslations } from 'next-intl'
import { Alert, Box, Button, CircularProgress, Select, MenuItem } from '@mui/material'

import { PageBar, Panel, stack } from '@/components/moavi/glance/Glance'
import { scopeReport } from '@/lib/gpu/fleet'
import EnterpriseGuard from '@/components/guards/EnterpriseGuard'
import { MoaviGpuHostButton } from '@/components/moavi/MoaviGpuHost' // MOAVI
import { useGpuReport } from '@/components/gpu/useGpuReport'
import { Features } from '@/contexts/LicenseContext'
import { usePageTitle } from '@/contexts/PageTitleContext'
import { useRBAC } from '@/contexts/RBACContext'
import { useTenant } from '@/contexts/TenantContext'
import type { GpuReportDevice } from '@/lib/gpu/report'

import { AttachDialog, GpuActionsContext, MoveDialog, ReleaseDialog, type MoveVm, type ReleaseTarget } from './components/GpuActionDialogs'
import GpuMetricsSettingsDialog from './components/GpuMetricsSettingsDialog'
import OverviewTab from './components/OverviewTab'
import ProfilesTab, { ProfilesToggle } from './components/ProfilesTab'
import VgpuTab, { VgpuAttachButton, vgpuCards } from './components/VgpuTab'
import WorkloadsTab, { WorkloadFilters } from './components/WorkloadsTab'
import { NO_FILTER, type GpuFilterState } from './components/GpuFilters'

/**
 * GPU page (#672), Enterprise, for the provider and the MSP tenants running
 * their own clusters. A vDC tenant has no GPU page: the menu hides it, the
 * routes answer 404, and this page says so to one who types its address.
 */
export default function GpuPage() {
  const t = useTranslations('gpu.page')
  const { currentTenant, loading } = useTenant()
  const isVdcTenant = !!currentTenant && currentTenant.id !== 'default' && currentTenant.operatingModel !== 'msp'
  if (loading) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', py: 6 }}>
        <CircularProgress size={28} />
      </Box>
    )
  }
  if (isVdcTenant) return <Alert severity='info' data-testid='gpu-vdc-unavailable'>{t('vdcUnavailable')}</Alert>
  return <GpuPageContent />
}

function GpuPageContent() {
  const t = useTranslations('gpu.page')
  const tg = useTranslations('gpu')
  const tr = useTranslations('gpuGlance')
  const searchParams = useSearchParams()
  const { setPageInfo } = usePageTitle()
  const { report, loading, error, refresh } = useGpuReport()

  useEffect(() => {
    setPageInfo(t('title'), t('subtitle'), 'ri-cpu-line')

    return () => setPageInfo('', '', '')
  }, [setPageInfo, t])

  // The load settings are provider-wide, like the routes behind them.
  const { hasPermission } = useRBAC()
  const { currentTenant } = useTenant()
  const canConfigure = currentTenant?.id === 'default' && hasPermission('admin.settings')
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [settingsVersion, setSettingsVersion] = useState(0)
  // Attach and release act on Proxmox through mappings, provider tenant only (api/v1/gpu/actions).
  const canAct = currentTenant?.id === 'default' && hasPermission('vm.config.hardware')
  const [attachDevice, setAttachDevice] = useState<GpuReportDevice | null>(null)
  const [releaseTarget, setReleaseTarget] = useState<ReleaseTarget | null>(null)
  // Moving is a migration: vm.migrate, which a vDC tenant never holds (migrate route).
  const canMove = currentTenant?.id === 'default' && hasPermission('vm.migrate')
  const [moveVm, setMoveVm] = useState<MoveVm | null>(null)
  // The Workloads filters sit in the page bar, next to Refresh.
  const [workloadFilter, setWorkloadFilter] = useState<GpuFilterState>(NO_FILTER)
  // The Profiles tab shows the compute profiles (Q, C); this switch adds the B and A ones.
  const [allProfiles, setAllProfiles] = useState(false)
  const actions = useMemo(
    () => ({ canAct, canMove, refresh, attach: setAttachDevice, release: setReleaseTarget, move: setMoveVm }),
    [canAct, canMove, refresh],
  )

  const [connId, setConnId] = useState('')
  const [node, setNode] = useState('')
  const scope = useMemo(() => ({connId, node}), [connId, node])
  const scoped = useMemo(() => report && scopeReport(report, scope), [report, scope])
  const physical = report?.devices.filter(d => d.kind === 'gpu') ?? []
  const clusters = new Map(physical.map(d => [d.connId,d.connectionName]))
  const nodes = [...new Set(physical.filter(d=>!connId||d.connId===connId).map(d=>d.node))].sort()
  const cards = scoped ? vgpuCards(scoped) : []
  const requested = searchParams.get('tab')
  const [vgpu, setVgpu] = useState(requested==='vgpu')
  const [profiles, setProfiles] = useState(requested==='profiles')
  useEffect(() => {
    if (requested === 'vgpu') setVgpu(true)
    if (requested === 'profiles') setProfiles(true)
  }, [requested])
  const reload = () => { refresh(); setSettingsVersion(v=>v+1) }

  return (
    <EnterpriseGuard requiredFeature={Features.GPU_MANAGEMENT} featureName={t('title')}>
      <GpuActionsContext.Provider value={actions}>
      <Box id='overview' sx={{...stack, px: 1.5 /* MOAVI: 좌우 여백 */}} data-testid='gpu-page'>
        <PageBar title='GPU' at={report ? new Date(report.generatedAt) : null} busy={loading} refresh={reload}>
          <Select size='small' sx={{ maxWidth: 185 }} displayEmpty value={connId} inputProps={{'aria-label':t('filterCluster')}}
            onChange={e=>{setConnId(e.target.value);setNode('')}}>
            <MenuItem value=''>{t('allClusters')}</MenuItem>
            {[...clusters].map(([id,name])=><MenuItem key={id} value={id}>{name}</MenuItem>)}
          </Select>
          <Select size='small' sx={{ maxWidth: 165 }} displayEmpty value={node} inputProps={{'aria-label':tg('colNode')}} onChange={e=>setNode(e.target.value)}>
            <MenuItem value=''>{t('allNodes')}</MenuItem>
            {nodes.map(n=><MenuItem key={n} value={n}>{n}</MenuItem>)}
          </Select>
          {canConfigure && (
            <Button size='small' variant='outlined' onClick={() => setSettingsOpen(true)} startIcon={<i className='ri-settings-3-line' />} sx={{ flexShrink: 0 }}>{t('settings')}{/* MOAVI: 글자 버튼 */}</Button>
          )}
          {currentTenant?.id === 'default' && <MoaviGpuHostButton />}
          {canAct && <VgpuAttachButton cards={cards} onPick={setAttachDevice} />}
        </PageBar>
        {error && <Alert severity='error'>{tg('loadError')}: {error}</Alert>}
        {scoped ? (
          <OverviewTab key={settingsVersion} report={scoped} scope={scope} onConfigure={canConfigure ? () => setSettingsOpen(true) : undefined}
            target={requested && ['overview','vgpu','profiles','workloads'].includes(requested) ? requested : null}
            review={search=>setWorkloadFilter({...NO_FILTER,search,status:'stopped'})}
            search={workloadFilter.search} onSearch={search=>setWorkloadFilter(prev=>({...prev,search}))}>
            {/* MOAVI: 필터는 탭 아래 줄 대신 워크로드 제목에 배치 */}
            <WorkloadsTab report={scoped} filter={workloadFilter}
              controls={<WorkloadFilters report={scoped} value={workloadFilter} onChange={setWorkloadFilter} hideCluster />} />
            {!!cards.length && <>
              <Panel id='vgpu' title={tr('vgpu')} icon='ri-share-line' count={scoped.allocations.filter(a=>a.kind==='gpu' && a.mdev).length}
                hint={tr('shared',{count:cards.length})} open={vgpu} toggle={()=>setVgpu(v=>!v)}>
                <Box sx={{p:3}}><VgpuTab report={scoped} /></Box>
              </Panel>
              <Panel id='profiles' title={tr('profiles')} icon='ri-stack-line' open={profiles} toggle={()=>setProfiles(v=>!v)}
                actions={profiles && <ProfilesToggle value={allProfiles} onChange={setAllProfiles} />}>
                <Box sx={{p:3}}><ProfilesTab report={scoped} showAll={allProfiles} /></Box>
              </Panel>
            </>}
          </OverviewTab>
        ) : !error && <Box sx={{ display: 'flex', justifyContent: 'center', py: 6 }}><CircularProgress size={28} /></Box>}
      </Box>
      {canAct && <AttachDialog device={attachDevice} onClose={() => setAttachDevice(null)} onDone={refresh} />}
      {canAct && <ReleaseDialog target={releaseTarget} onClose={() => setReleaseTarget(null)} onDone={refresh} />}
      {canMove && <MoveDialog vm={moveVm} report={report} onClose={() => setMoveVm(null)} onDone={refresh} />}
      </GpuActionsContext.Provider>
      {canConfigure && (
        <GpuMetricsSettingsDialog open={settingsOpen} onClose={() => setSettingsOpen(false)} onSaved={() => setSettingsVersion(v => v + 1)} />
      )}
    </EnterpriseGuard>
  )
}
