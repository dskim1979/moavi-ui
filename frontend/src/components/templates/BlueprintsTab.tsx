'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import {
  Box, Alert,
  Button,
  Chip,
  IconButton,
  Tooltip,
  Typography,
} from '@mui/material'
import type { GridColDef } from '@mui/x-data-grid'
import TemplateGrid from './TemplateGrid'

import { useToast } from '@/contexts/ToastContext'
import { useRBAC } from '@/contexts/RBACContext'
import EmptyState from '@/components/EmptyState'
import CreateBlueprintDialog from './CreateBlueprintDialog'
import DeleteConfirmDialog from '@/app/(dashboard)/operations/availability/components/DeleteConfirmDialog'
import { visibilityBadge } from './CatalogVisibilityField'
import { useTenant } from '@/contexts/TenantContext'
import { moaviGridText } from '@/lib/moavi/gridLocale' // MOAVI: 따로 넘긴 표 문구가 한국어 설정을 덮지 않게

interface Blueprint {
  id: string
  name: string
  description: string | null
  imageSlug: string
  hardware: string
  cloudInit: string | null
  tags: string | null
  isPublic: boolean
  isShared?: boolean
  /** False on a provider blueprint a tenant only sees through sharing or a grant (#903). */
  ownedByCaller?: boolean
  grants?: { tenantIds: string[]; vdcIds: string[] }
  createdBy: string | null
  createdAt: string
  updatedAt: string
}

interface BlueprintsTabProps {
  revision?:number
  onCount?:(count:number)=>void
  createRequest?:number
  onDeploy?: (blueprint: Blueprint) => void
}

export default function BlueprintsTab({ onDeploy, revision, onCount, createRequest }: BlueprintsTabProps) {
  const t = useTranslations()
  const locale = useLocale()
  const [failed,setFailed] = useState(false)
  const { showToast } = useToast()
  const { hasPermission } = useRBAC()
  const { isProvider } = useTenant()
  const canManage = hasPermission('vm.create')
  const [blueprints, setBlueprints] = useState<Blueprint[]>([])
  const [loading, setLoading] = useState(true)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editingBlueprint, setEditingBlueprint] = useState<Blueprint | null>(null)
  // TTA-26-03298 #6: a delete asks first, naming the blueprint
  const [toDelete, setToDelete] = useState<Blueprint | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)

  const fetchBlueprints = useCallback(() => {
    setLoading(true)
    fetch('/api/v1/templates/blueprints')
      .then(r => r.json())
      .then(res => {
        if(!Array.isArray(res.data)) throw new Error()
        setFailed(false)
        setBlueprints(res.data)
        onCount?.(res.data.length)
        setLoading(false)
      })
      .catch(() => {setLoading(false);setFailed(true)})
  }, [onCount])

  useEffect(() => { fetchBlueprints() }, [fetchBlueprints,revision])

  const handleDelete = useCallback((bp: Blueprint) => {
    setDeleteError(null)
    setToDelete(bp)
  }, [])

  const confirmDelete = useCallback(async () => {
    if (!toDelete) return
    setDeleting(true)
    try {
      const res = await fetch(`/api/v1/templates/blueprints/${toDelete.id}`, { method: 'DELETE' })
      if (!res.ok) throw new Error('Delete failed')
      setToDelete(null)
      showToast(t('templates.blueprints.deleted'), 'success')
      fetchBlueprints()
    } catch {
      setDeleteError(t('errors.generic'))
    } finally {
      setDeleting(false)
    }
  }, [toDelete, fetchBlueprints, showToast, t])

  const handleEdit = useCallback((bp: Blueprint) => {
    setEditingBlueprint(bp)
    setDialogOpen(true)
  }, [])

  const handleCreate = useCallback(() => {
    setEditingBlueprint(null)
    setDialogOpen(true)
  }, [])

  useEffect(() => {
    if(createRequest && canManage) handleCreate()
  }, [createRequest, canManage, handleCreate])

  const handleDialogClose = useCallback((saved?: boolean) => {
    setDialogOpen(false)
    setEditingBlueprint(null)
    if (saved) fetchBlueprints()
  }, [fetchBlueprints])

  const columns: GridColDef[] = useMemo(() => [
    {
      field: 'name',
      headerName: t('common.name'),
      flex: 1,
      minWidth: 100,
      renderCell: (p) => (
        <Box sx={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', py: 0.5 }}>
          <Typography variant="body2" sx={{ fontWeight: 500 }}>{p.value}</Typography>
          {p.row.description && (
            <Typography variant="caption" sx={{ color: 'text.secondary' }} noWrap>
              {p.row.description}
            </Typography>
          )}
        </Box>
      ),
    },
    {
      field: 'imageSlug',
      headerName: t('templates.blueprints.image'),
      flex: 1, minWidth: 88,
      renderCell: (p) => (
        <Chip label={p.value} size="small" variant="outlined" sx={{ height: 22, fontSize: '0.7rem' }} />
      ),
    },
    {
      field: 'hardware',
      headerName: t('templates.deploy.hardware.title'),
      flex: 1, minWidth: 88,
      renderCell: (p) => {
        try {
          // The API returns hardware as a parsed object (JSONB); older cached
          // clients may still hold the string shape.
          const hw = typeof p.value === 'string' ? JSON.parse(p.value) : p.value
          if (!hw || typeof hw !== 'object') return null
          return (
            <Typography variant="caption" sx={{ color: 'text.secondary' }}>
              {hw.cores}C / {hw.memory >= 1024 ? `${hw.memory / 1024}GB` : `${hw.memory}MB`} / {hw.diskSize}
            </Typography>
          )
        } catch {
          return null
        }
      },
    },
    {
      field: 'tags',
      headerName: t('common.tags'),
      flex: 1, minWidth: 88,
      renderCell: (p) => {
        if (!p.value) return null
        return (
          <Box sx={{ display: 'flex', gap: 0.5, flexWrap: 'wrap' }}>
            {String(p.value).split(';').filter(Boolean).map(tag => (
              <Chip key={tag} label={tag} size="small" sx={{ height: 18, fontSize: '0.6rem' }} />
            ))}
          </Box>
        )
      },
    },
    {
      // Visibility (#903): who sees the recipe. The provider reads the grant
      // summary, a tenant sees which rows come from the provider.
      field: 'visibility',
      headerName: t('templates.catalog.visibilityLabel'),
      flex: 1, minWidth: 88,
      sortable: false,
      renderCell: (p) => {
        const badge = isProvider
          ? visibilityBadge(t, p.row)
          : (p.row.ownedByCaller === false ? { label: t('templates.catalog.visibilityFromProvider'), color: 'info' as const } : null)
        if (!badge) return null
        return <Chip label={badge.label} color={badge.color} size="small" variant="outlined" sx={{ height: 20, fontSize: '0.65rem' }} />
      },
    },
    {
      field: 'createdAt',
      headerName: t('common.created'),
      flex: 1, minWidth: 88,
      renderCell: (p) => (
        <Typography variant="caption" sx={{ color: 'text.secondary' }}>
          {new Date(p.value).toLocaleDateString(locale)}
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
          {onDeploy && (
          <Tooltip title={t('templates.catalog.deploy')}>
            <IconButton size="small" color="primary" onClick={() => onDeploy(p.row)}>
              <i className="ri-rocket-2-line" style={{ fontSize: 18 }} />
            </IconButton>
          </Tooltip>
          )}
          {canManage && p.row.ownedByCaller !== false && (
            <Tooltip title={t('common.edit')}>
              <IconButton size="small" onClick={() => handleEdit(p.row)}>
                <i className="ri-edit-line" style={{ fontSize: 18 }} />
              </IconButton>
            </Tooltip>
          )}
          {canManage && p.row.ownedByCaller !== false && (
            <Tooltip title={t('common.delete')}>
              <IconButton size="small" color="error" onClick={() => handleDelete(p.row)}>
                <i className="ri-delete-bin-line" style={{ fontSize: 18 }} />
              </IconButton>
            </Tooltip>
          )}
        </Box>
      ),
    },
  ], [t, onDeploy, handleEdit, handleDelete, canManage, isProvider, locale])

  const error = failed && <Alert severity='error' action={<Button onClick={fetchBlueprints}>{t('common.retry')}</Button>}>{t('templateGlance.failedRead')}</Alert>
  if (!loading && blueprints.length === 0) {
    return (
      <Box sx={{ p: 2 }}>
        {error || <EmptyState
          icon="ri-draft-line"
          title={t('templates.blueprints.noBlueprints')}
          description={t('templates.blueprints.noBlueprintsDesc')}
          action={canManage ? { label: t('templates.blueprints.create'), onClick: handleCreate, icon: 'ri-add-line' } : undefined}
          size="medium"
        />}
        <CreateBlueprintDialog
          open={dialogOpen}
          onClose={handleDialogClose}
          blueprint={editingBlueprint}
        />
      </Box>
    )
  }

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, p: 1 }}>
      {error}
      {canManage && createRequest===undefined && (
        <Box sx={{ display: 'flex', justifyContent: 'flex-end' }}>
          <Button
            variant="contained"
            size="small"
            startIcon={<i className="ri-add-line" style={{ fontSize: 16 }} />}
            onClick={handleCreate}
          >
            {t('templates.blueprints.create')}
          </Button>
        </Box>
      )}

      <Box sx={{ flex: 1, minHeight: 0 }}>
        <TemplateGrid autoHeight
          rows={blueprints}
          columns={columns}
          loading={loading}
          density="compact"
          getRowHeight={() => 'auto'}
          pageSizeOptions={[25, 50]}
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
        />
      </Box>

      <CreateBlueprintDialog
        open={dialogOpen}
        onClose={handleDialogClose}
        blueprint={editingBlueprint}
      />
      <DeleteConfirmDialog
        open={toDelete !== null}
        title={t('templates.blueprints.deleteTitle')}
        message={t('templates.blueprints.deleteMessage', { name: toDelete?.name ?? '' })}
        busy={deleting}
        error={deleteError}
        onConfirm={confirmDelete}
        onClose={() => setToDelete(null)}
      />
    </Box>
  )
}
