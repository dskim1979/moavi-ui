'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { Alert, LinearProgress, Box, Button, MenuItem, Select, Chip, IconButton, Tooltip, Typography } from '@mui/material'
import type { GridColDef } from '@mui/x-data-grid'
import TemplateGrid from './TemplateGrid'

import { Panel } from '@/components/moavi/glance/Glance'
import { useToast } from '@/contexts/ToastContext'
import DeleteConfirmDialog from '@/app/(dashboard)/operations/availability/components/DeleteConfirmDialog'
import { errorMessage, fetchJsonResult } from '@/lib/api/fetchJsonSafe'
import EmptyState from '@/components/EmptyState'
import DeploymentDetailDialog from './DeploymentDetailDialog'
import { moaviGridText } from '@/lib/moavi/gridLocale' // MOAVI: 따로 넘긴 표 문구가 한국어 설정을 덮지 않게

export interface Deployment {
  id: string
  blueprintId: string | null
  blueprintName: string | null
  connectionId: string
  node: string
  vmid: number
  vmName: string | null
  imageSlug: string | null
  status: string
  currentStep: string | null
  error: string | null
  taskUpid: string | null
  config: string | null
  startedAt: string | null
  completedAt: string | null
  createdAt: string
}

const STATUS_COLORS: Record<string, 'success' | 'error' | 'warning' | 'info' | 'default'> = {
  completed: 'success',
  failed: 'error',
  pending: 'default',
  downloading: 'info',
  creating: 'info',
  configuring: 'info',
  starting: 'warning',
}

// The list route returns the newest deployments first and at most this many.
export const DEPLOYMENTS_LIST_LIMIT = 500

export const deploymentGroup = (status:string) =>
  ['pending','downloading','creating','configuring','starting'].includes(status) ? 'active' : status

interface DeploymentsTabProps {
  measurement?:{id:string;progress:number}
  revision?:number
  onRows?:(rows:Deployment[])=>void
  status?:string
  onStatus?:(status:string)=>void
  onResume?:(id:string)=>void
  onRetry?: (deployment: Deployment) => void
}

export default function DeploymentsTab({ measurement, onRetry, revision, onRows, status, onStatus, onResume }: DeploymentsTabProps) {
  const t = useTranslations()
  const locale=useLocale()
  const tr=useTranslations('templateGlance')
  const [filter,setFilter]=useState('all')
  const [oldest,setOldest]=useState(false)
  const activeFilter=status??filter
  const { showToast } = useToast()
  const [deployments, setDeployments] = useState<Deployment[]>([])
  const [loading, setLoading] = useState(true)
  // A failed load is not an empty history: the last list stays, with the reason.
  const [loadError, setLoadError] = useState<string | null>(null)
  const [detailDeployment, setDetailDeployment] = useState<Deployment | null>(null)
  const [detailOpen, setDetailOpen] = useState(false)
  // TTA-26-03298 #6: a delete asks first, naming the VM, and says the VM stays
  const [toDelete, setToDelete] = useState<Deployment | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)

  const fetchDeployments = useCallback(() => {
    fetchJsonResult<Deployment[]>(`/api/v1/templates/deployments?limit=${DEPLOYMENTS_LIST_LIMIT}`)
      .then(result => {
        if (result.ok) {
          setDeployments(result.data || [])
          onRows?.(result.data || [])
          setLoadError(null)
        } else {
          setLoadError(result.error || null)
        }
      })
      .catch((e: unknown) => setLoadError(errorMessage(e)))
      .finally(() => setLoading(false))
  }, [onRows])

  useEffect(() => { fetchDeployments() }, [fetchDeployments,revision])

  // Auto-refresh if there are active deployments
  useEffect(() => {
    const hasActive = deployments.some(d =>
      !['completed', 'failed'].includes(d.status)
    )
    if (!hasActive) return

    const interval = setInterval(fetchDeployments, 5000)
    return () => clearInterval(interval)
  }, [deployments, fetchDeployments])

  const handleDelete = useCallback((deployment: Deployment) => {
    setDeleteError(null)
    setToDelete(deployment)
  }, [])

  const confirmDelete = useCallback(async () => {
    if (!toDelete) return
    setDeleting(true)
    try {
      const res = await fetch(`/api/v1/templates/deployments/${toDelete.id}`, { method: 'DELETE' })
      if (!res.ok) throw new Error()
      setToDelete(null)
      showToast(t('templates.deployments.deleted'), 'success')
      fetchDeployments()
    } catch {
      setDeleteError(t('errors.generic'))
    } finally {
      setDeleting(false)
    }
  }, [toDelete, fetchDeployments, showToast, t])

  const handleViewDetail = useCallback((deployment: Deployment) => {
    setDetailDeployment(deployment)
    setDetailOpen(true)
  }, [])

  const handleCloseDetail = useCallback(() => {
    setDetailOpen(false)
    setDetailDeployment(null)
  }, [])

  const columns: GridColDef[] = useMemo(() => [
    {
      field: 'vmName',
      headerName: t('templates.deployments.vm'),
      flex: 1,
      minWidth:100,
      renderCell: (p) => (
        <Box sx={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', py: 0.5 }}>
          <Typography component="button" onClick={()=>handleViewDetail(p.row)} variant="body2" sx={{border:0,p:0,cursor:'pointer',textAlign:'start',background:'none',color:'primary.main',fontWeight:600}}>
            {p.value || `VM ${p.row.vmid}`}
          </Typography>
          <Typography variant="caption" sx={{ color: 'text.secondary' }}>
            VMID: {p.row.vmid}
          </Typography>
        </Box>
      ),
    },
    {
      field: 'imageSlug',
      headerName: t('templates.deployments.image'),
      flex: 1, minWidth: 88,
      renderCell: (p) =>
        p.value ? (
          <Chip label={p.value} size="small" variant="outlined" sx={{ height: 22, fontSize: '0.7rem' }} />
        ) : (
          <Typography variant="caption" sx={{ color: 'text.secondary' }}>—</Typography>
        ),
    },
    {
      field: 'node',
      headerName: t('templates.deploy.target.node'),
      flex: 1, minWidth: 88,
    },
    {
      field: 'status',
      headerName: t('common.status'),
      flex: 1, minWidth: 88,
      renderCell: (p) => (
        <Chip
          label={t(`templates.deployments.status.${p.value}` as any) || p.value}
          size="small"
          color={STATUS_COLORS[p.value] || 'default'}
          sx={{ height: 22, fontSize: '0.65rem' }}
        />
      ),
    },
    {
      field: 'error',
      headerName: tr('result'),
      flex: 1,
      minWidth:100,
      renderCell: (p) =>
        p.value ? (
          <Typography variant="caption" color="error" sx={{ whiteSpace: 'normal', lineHeight: 1.3 }}>
            {p.value}
          </Typography>
        ) : measurement && measurement.id===p.row.id && deploymentGroup(p.row.status)==='active' ? (
          <Box sx={{display:'flex',gap:1,alignItems:'center',width:'100%'}}>
            <LinearProgress sx={{flex:1,borderRadius:2,height:7}} variant='determinate' value={measurement.progress} />
            {measurement.progress}%
          </Box>
        ) : <Typography variant='caption'>{t('templates.deployments.status.' + p.row.status)}</Typography>,
    },
    {
      field: 'startedAt',
      headerName: t('templates.deployments.started'),
      flex: 1, minWidth: 88,
      renderCell: (p) => (
        <Typography variant="caption" sx={{ color: 'text.secondary' }}>
          {p.value ? new Date(p.value).toLocaleString(locale,{dateStyle:'short',timeStyle:'short',...(locale==='ko'&&{hourCycle:'h23'})}) : '—'}
        </Typography>
      ),
    },
    {
      field: 'actions',
      headerName: t('common.actions'),
      width: 158,
      sortable: false,
      renderCell: (p) => (
        <Box sx={{ display: 'flex', gap: 0.5 }}>
          <Tooltip title={t('templates.deployments.viewDetails' as any)}>
            <IconButton size="small" onClick={() => handleViewDetail(p.row)}>
              <i className="ri-eye-line" style={{ fontSize: 18 }} />
            </IconButton>
          </Tooltip>
          {deploymentGroup(p.row.status)==='active' && onResume && (
            <Button size='small' variant='outlined' onClick={()=>onResume(p.row.id)}>{tr('resume')}</Button>
          )}
          {p.row.status === 'failed' && onRetry && (
            <Tooltip title={t('templates.deployments.retry')}>
              <Button size='small' variant='outlined' onClick={()=>onRetry(p.row)}>{tr('retry')}</Button>
            </Tooltip>
          )}
          {['failed', 'completed'].includes(p.row.status) && (
            <Tooltip title={t('common.delete')}>
              <IconButton size="small" color="error" onClick={() => handleDelete(p.row)}>
                <i className="ri-delete-bin-line" style={{ fontSize: 18 }} />
              </IconButton>
            </Tooltip>
          )}
        </Box>
      ),
    },
  ], [t, tr, locale, measurement?.id, measurement?.progress, onResume, onRetry, handleDelete, handleViewDetail])

  const loadErrorBanner = loadError && (
    <Alert severity="error" sx={{ mb: 2 }} action={
      <IconButton size="small" aria-label={t('common.retry')} onClick={fetchDeployments}><i className="ri-refresh-line" /></IconButton>
    }>
      {t('templates.deployments.loadFailed', { error: loadError })}
    </Alert>
  )

  const rows = useMemo(()=>{
    const list=activeFilter==='all'?deployments:deployments.filter(d=>deploymentGroup(d.status)===activeFilter)
    return oldest ? [...list].reverse() : list
  },[activeFilter,deployments,oldest])

  return (
    <Panel id='deployments' title={tr('history')} count={rows.length} icon='ri-history-line' actions={<>
      <Select size='small' value={oldest?'oldest':'latest'} inputProps={{'aria-label':tr('sort')}} onChange={e=>setOldest(e.target.value==='oldest')}>
        {['latest','oldest'].map(v=><MenuItem key={v} value={v}>{tr(v)}</MenuItem>)}
      </Select>
      <Select size='small' value={activeFilter} inputProps={{'aria-label':tr('states')}} onChange={e=>(onStatus??setFilter)(e.target.value)}>
        <MenuItem value='all'>{tr('states')}</MenuItem>
        {['active','completed','failed'].map(v=><MenuItem key={v} value={v}>{tr(v)}</MenuItem>)}
      </Select>
      <IconButton aria-label={t('moaviGlance.refresh')} size='small' onClick={fetchDeployments}><i className='ri-refresh-line'/></IconButton>
    </>}>
      {loadErrorBanner}
      {deployments.length >= DEPLOYMENTS_LIST_LIMIT && (
        <Alert severity="info" sx={{ mb: 2 }}>
          {t('templates.deployments.latestOnly', { count: DEPLOYMENTS_LIST_LIMIT })}
        </Alert>
      )}
      {!loading && !deployments.length ? (!loadError &&
        <EmptyState icon="ri-rocket-2-line" title={t('templates.deployments.noDeployments')}
          description={t('templates.deployments.noDeploymentsDesc')} size="medium" />
      ) : <TemplateGrid autoHeight
        key={activeFilter+String(oldest)}
        rows={rows}
        columns={columns}
        loading={loading}
        density="compact"
        getRowHeight={() => 'auto'}
        pageSizeOptions={[25, 50, 100]}
        initialState={{ pagination: { paginationModel: { pageSize: 25 } } }}
        disableRowSelectionOnClick
        disableColumnMenu
        sx={{
          border: 'none',
          '& .MuiDataGrid-cell .MuiTypography-root':{whiteSpace:'normal',overflowWrap:'anywhere'},
          '& .MuiChip-root':{maxWidth:'100%'},
          '& .MuiDataGrid-row':{minHeight:'50px !important'},
          '& .MuiDataGrid-cell': { display: 'flex', alignItems: 'center', py: 0.5 },
          '& .MuiDataGrid-columnHeaders': {
            borderBottom: '1px solid',
            borderColor: 'divider',
            bgcolor: 'action.hover',
          },
          '& .MuiDataGrid-footerContainer': {
            borderTop: '1px solid',
            borderColor: 'divider',
          },
        }}
        localeText={moaviGridText({ noRowsLabel: t('common.noData') })}
      />}

      <DeploymentDetailDialog
        open={detailOpen}
        deployment={detailDeployment}
        onClose={handleCloseDetail}
      />
      <DeleteConfirmDialog
        open={toDelete !== null}
        title={t('templates.deployments.deleteTitle')}
        message={t('templates.deployments.deleteMessage', { name: toDelete ? (toDelete.vmName || `VM ${toDelete.vmid}`) : '' })}
        busy={deleting}
        error={deleteError}
        onConfirm={confirmDelete}
        onClose={() => setToDelete(null)}
      />
    </Panel>
  )
}
