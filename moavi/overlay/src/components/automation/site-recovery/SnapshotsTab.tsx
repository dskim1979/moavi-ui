'use client'

import { srAgo } from '@/components/moavi/enterprise/srDashboard'
import { split } from './RecoveryLayout'
import { NetPanel, NetMetrics, useNetText } from '@/components/moavi/enterprise/network/NetPanels'
import { Fragment, useCallback, useEffect, useMemo, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'

import {
  Alert, Box, Button, Checkbox, Chip, CircularProgress, Dialog,
  DialogActions, DialogContent, DialogTitle, TableSortLabel, IconButton, InputAdornment,
  LinearProgress, MenuItem, Select, Stack, Table, TableBody, TableCell, TableHead, TablePagination, TableRow,
  TextField, Tooltip, Typography, alpha,
} from '@mui/material'

import EngineGlyph from './EngineGlyph'
import { snapshotIdentity, snapshotKey } from '@/lib/orchestrator/snapshotIdentity'
import type { SnapshotIdentity, ReplicationJob } from '@/lib/orchestrator/site-recovery.types'
import EmptyState from '@/components/EmptyState'

// MOAVI: 스냅샷 탭 위 요약 줄 · 고아 정리 안내 글 (화면 언어)
const SNAP_TEXT = {
  ko: {
    total: '미러 스냅샷', orphans: '고아 스냅샷', cow: 'ZFS 사용량', clusters: '클러스터',
    totalHint: '복제가 남긴 기준점', orphansHint: '정리할 수 있음', orphansNone: '정리할 것 없음', cowHint: '스냅샷이 붙잡은 공간', clustersHint: '스냅샷이 있는 곳',
    bannerTitle: (n: number) => `고아 스냅샷 ${n}개가 공간을 차지하고 있습니다`,
    bannerBody: '복제 작업이나 원본 VM 이 사라져 더 이상 쓰이지 않는 스냅샷입니다. 사용 중인 스냅샷은 지울 수 없습니다.',
  },
  en: {
    total: 'Mirror snapshots', orphans: 'Orphaned', cow: 'ZFS used', clusters: 'Clusters',
    totalHint: 'replication base points', orphansHint: 'can be cleaned up', orphansNone: 'nothing to clean', cowHint: 'space held by snapshots', clustersHint: 'with snapshots',
    bannerTitle: (n: number) => `${n} orphaned snapshot${n === 1 ? '' : 's'} still holding space`,
    bannerBody: 'Their replication job or source VM no longer exists. Snapshots in use cannot be deleted.',
  },
}
const SNAP_AMBER = '#EF9F27'

interface MirrorSnapshot extends SnapshotIdentity {
  used_bytes?: number
  // Set on rows that describe a cluster or node the orchestrator could not inventory; such rows carry no snapshot.
  warning?: string
  cluster_id: string
  cluster_name: string
  pool: string
  image: string
  snapshot: string
  provisioned_bytes: number
  created_ts: number
  created_iso: string
  vmid?: number
  job_id?: string
  is_orphan: boolean
  orphan_reason?: string
  side?: 'source' | 'target'
}

interface Connection {
  id: string
  name: string
}

interface Props {
  job?: ReplicationJob
  jobs?: ReplicationJob[]
  connections: Connection[]
  vmNamesByConn?: Record<string, Record<number, string>>
}

function formatBytes(b: number | undefined | null): string {
  if (b === 0) return '0 B'
  if (!b || b < 0) return '—'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  const i = Math.floor(Math.log(b) / Math.log(1024))
  return `${(b / Math.pow(1024, i)).toFixed(1)} ${units[i]}`
}

// 같은 작업·디스크·스냅샷에서 양쪽이 각각 하나일 때만 묶는다.
export function pairSnapshots(rows: MirrorSnapshot[], job: ReplicationJob) {
  const groups = new Map<string, MirrorSnapshot[]>()
  const disks = new Map((job.vm_ids || []).map(id => [job.vmid_prefix ? String(job.vmid_prefix) + id : String(id), id]))
  for (const row of rows) {
    if (row.is_orphan || row.job_id !== job.id) continue
    const image = row.side === 'target'
      ? row.image.replace(/^(vm-|base-)([0-9]+)(-disk-)/, (_, prefix, id, suffix) => prefix + (disks.get(id) ?? id) + suffix)
      : row.image
    const expected = row.side === 'source' ? job.source_cluster : job.target_cluster
    const identity = row.side && expected === row.cluster_id && image && row.snapshot
      ? JSON.stringify([job.id, row.storage_engine || 'rbd', image, row.snapshot])
      : snapshotKey(row)
    const group = groups.get(identity) ?? []
    group.push(row)
    groups.set(identity, group)
  }
  return Array.from(groups.values()).flatMap(group =>
    group.length === 2 && group.some(s => s.side === 'source') && group.some(s => s.side === 'target')
      ? [group] : group.map(row => [row]))
}

export default function SnapshotsTab({ connections, vmNamesByConn, job, jobs }: Props) {
  const en = useLocale() === 'en'
  const w = useTranslations('siteRecovery.workspace')
  const [search, setSearch] = useState(false)
  const formatAge = (ts: number) => ts ? srAgo(ts * 1000, en) : '—'
  const tr = useNetText()
  const [sort, setSort] = useState({ field: '', desc: false })
  const t = useTranslations()
  const ST = SNAP_TEXT[useLocale() === 'en' ? 'en' : 'ko']

  const [snaps, setSnaps] = useState<MirrorSnapshot[] | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<{ failed?: number; total?: number; reason: string } | null>(null)
  const [q, setQ] = useState('')
  const [clusterFilter, setClusterFilter] = useState<string>('all')
  const [statusFilter, setStatusFilter] = useState<'all' | 'orphan' | 'active' | 'source' | 'target'>('all')
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [picked, setDetail] = useState<MirrorSnapshot | null>(null)
  const [detailUsage, setDetailUsage] = useState<{ used_bytes: number; provisioned_bytes: number } | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState<MirrorSnapshot[] | null>(null)
  const [deleting, setDeleting] = useState(false)
  // Per-item progress for the "Delete mirror snapshots" dialog. We delete
  // sequentially (one POST per snapshot) so the user gets a real-time
  // counter instead of a blind spinner — orchestrator-side deletion can
  // take seconds per snapshot when the cluster is busy.
  const [deleteProgress, setDeleteProgress] = useState<{ done: number; total: number; current: string | null }>({
    done: 0, total: 0, current: null,
  })
  const [page, setPage] = useState(0)
  const [rowsPerPage, setRowsPerPage] = useState(25)

  const key = snapshotKey

  const [warnings, setWarnings] = useState<MirrorSnapshot[]>([])
  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await fetch('/api/v1/orchestrator/replication/snapshots', { cache: 'no-store' })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const data = await res.json()
      const rows: MirrorSnapshot[] = Array.isArray(data) ? data : []
      setWarnings(rows.filter(row => row.warning))
      setSnaps(rows.filter(row => !row.warning))
    } catch (e: any) {
      setError({ reason: e?.message || '' })
      setSnaps([])
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { void load() }, [load])

  const scoped = useMemo(() => job ? (snaps || []).filter(s => !s.is_orphan && s.job_id === job.id) : snaps || [], [snaps, job])
  const filtered = useMemo(() => {
    const qq = q.trim().toLowerCase()
    return scoped.filter(s => {
      if (clusterFilter !== 'all' && s.cluster_id !== clusterFilter) return false
      if (statusFilter === 'orphan' && !s.is_orphan) return false
      if (statusFilter === 'active' && s.is_orphan) return false
      if ((statusFilter === 'source' || statusFilter === 'target') && (s.is_orphan || s.side !== statusFilter)) return false
      if (!qq) return true
      const vmName = s.vmid ? vmNamesByConn?.[s.cluster_id]?.[s.vmid] : undefined
      return (
        s.cluster_name?.toLowerCase().includes(qq) ||
        connections.find(c => c.id === s.cluster_id)?.name?.toLowerCase().includes(qq) ||
        s.pool?.toLowerCase().includes(qq) ||
        s.image?.toLowerCase().includes(qq) ||
        s.snapshot?.toLowerCase().includes(qq) ||
        String(s.vmid || '').includes(qq) ||
        (vmName?.toLowerCase().includes(qq) ?? false)
      )
    })
    .sort((a,b) => {
      const field = sort.field as keyof MirrorSnapshot
      if (!field) return 0
      const x = a[field], y = b[field]
      return (sort.desc ? -1 : 1) * (typeof x === 'number' && typeof y === 'number' ? x - y
        : String(x ?? '').localeCompare(String(y ?? ''), undefined, { numeric: true }))
    })
  }, [connections, scoped, q, clusterFilter, statusFilter, vmNamesByConn, sort])

  const points = useMemo(() => {
    if (!job) return filtered.map(s => [s])
    const byRow = new Map<MirrorSnapshot, MirrorSnapshot[]>()
    for (const pair of pairSnapshots(scoped, job)) for (const row of pair) byRow.set(row, pair)
    return Array.from(new Set(filtered.map(s => byRow.get(s) ?? [s])))
  }, [job, scoped, filtered])
  useEffect(() => setPage(0), [q, clusterFilter, statusFilter])
  // Reset page when filters change and current page would be out of range
  useEffect(() => {
    const maxPage = Math.max(0, Math.ceil(points.length / rowsPerPage) - 1)
    if (page > maxPage) setPage(0)
  }, [points.length, rowsPerPage, page])

  const pagePoints = points.slice(page * rowsPerPage, (page + 1) * rowsPerPage)
  const paged = pagePoints.flat()

  const totals = useMemo(() => {
    const list = snaps || []
    return {
      all: list.length,
      orphans: list.filter(s => s.is_orphan).length,
      clusters: new Set(list.map(s => s.cluster_id)).size,
      cow: list.reduce((sum, s) => sum + (s.storage_engine === 'zfs' ? Number(s.used_bytes) || 0 : 0), 0),
      orphanCow: list.reduce((sum, s) => sum + (s.is_orphan && s.storage_engine === 'zfs' ? Number(s.used_bytes) || 0 : 0), 0),
    }
  }, [snaps])

  const toggleSelect = (s: MirrorSnapshot) => {
    const k = key(s)
    setSelected(prev => {
      const next = new Set(prev)
      next.has(k) ? next.delete(k) : next.add(k)
      return next
    })
  }

  // Only orphan snapshots are selectable / deletable
  const selectableFiltered = useMemo(() => filtered.filter(s => s.is_orphan), [filtered])

  const toggleSelectAll = () => {
    if (selected.size === selectableFiltered.length) setSelected(new Set())
    else setSelected(new Set(selectableFiltered.map(key)))
  }

  const openDetail = useCallback((snapshot: MirrorSnapshot) => { setDetail(prev => prev && key(prev) === key(snapshot) ? null : snapshot) }, [])
  const detail = picked && paged.find(row => key(row) === key(picked))

  useEffect(() => {
    if (!detail) return
    const controller = new AbortController()
    setDetailUsage(detail.storage_engine === 'zfs' && detail.used_bytes !== undefined
      ? { used_bytes: detail.used_bytes, provisioned_bytes: detail.provisioned_bytes } : null)
    setDetailLoading(true)
    const identity = snapshotIdentity(detail)
    const params = new URLSearchParams({ cluster: identity.cluster_id, pool: identity.pool, image: identity.image,
      snap: identity.snapshot, storage_engine: identity.storage_engine, node: identity.node })
    fetch(`/api/v1/orchestrator/replication/snapshots/usage?${params}`, { cache: 'no-store', signal: controller.signal })
      .then(async response => {
        if (!response.ok) return
        const data = await response.json()
        if (!controller.signal.aborted) setDetailUsage({
          used_bytes: data.used_bytes ?? detail.used_bytes,
          provisioned_bytes: data.provisioned_bytes,
        })
      })
      .catch(() => { /* Inventory usage remains visible if the node becomes unreachable. */ })
      .finally(() => { if (!controller.signal.aborted) setDetailLoading(false) })
    return () => controller.abort()
  }, [detail])

  const runDelete = useCallback(async (items: MirrorSnapshot[]) => {
    setDeleting(true)
    setDeleteProgress({ done: 0, total: items.length, current: items[0]?.snapshot ?? null })
    const failures: { item: MirrorSnapshot; reason: string }[] = []

    for (let i = 0; i < items.length; i++) {
      const item = items[i]
      setDeleteProgress({ done: i, total: items.length, current: item.snapshot })
      try {
        const res = await fetch('/api/v1/orchestrator/replication/snapshots/delete', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            items: [snapshotIdentity(item)],
          }),
        })
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        const json = await res.json().catch(() => ({}))
        if (Array.isArray(json?.failed) && json.failed.length > 0) {
          failures.push({ item, reason: json.failed[0]?.error || 'failed' })
        }
      } catch (e: any) {
        failures.push({ item, reason: e?.message || 'failed' })
      }
    }

    setDeleteProgress({ done: items.length, total: items.length, current: null })

    setSelected(new Set())
    // Reload first: load() clears the error banner on its way in, so a message
    // set before it never reached the operator.
    await load()
    if (failures.length > 0) {
      // The reason matters: "snapshot has dependent clones" tells the operator a
      // test failover still holds it, a bare list of names does not.
      setError({ failed: failures.length, total: items.length,
        reason: failures.map(f => f.item.snapshot + ' (' + f.reason + ')').join(', ') })
    }
    setDeleting(false)
    setConfirmDelete(null)
    setDeleteProgress({ done: 0, total: 0, current: null })
  }, [load])

  const cephConnections = useMemo(() => connections, [connections])
  const connName = (id: string) => cephConnections.find(c => c.id === id)?.name || w('unknown')

  const selectedList = useMemo(
    () => (snaps || []).filter(s => selected.has(key(s))),
    [snaps, selected, key]
  )
  const orphansInView = useMemo(() => filtered.filter(s => s.is_orphan), [filtered])

  const metric = (filter: typeof statusFilter, label: string, value: number, icon: string, color: string, hint?: string) => ({
    label, value, icon, color, hint, total: totals.all, active: statusFilter === filter && filter !== 'all',
    onClick: () => { setStatusFilter(filter === statusFilter ? 'all' : filter); setPage(0) }
  })
  const heading = (field: keyof MirrorSnapshot, label: string) => (
    <TableCell key={field} sortDirection={sort.field === field ? sort.desc ? 'desc' : 'asc' : false}>
      <TableSortLabel active={sort.field === field} direction={sort.field === field && sort.desc ? 'desc' : 'asc'}
        onClick={() => { setSort({ field, desc: sort.field === field && !sort.desc }); setPage(0) }}>
        {label}
      </TableSortLabel>
    </TableCell>
  )
  const info = detail && (
        <Box sx={{ ...split, mt: 1.5 }}>
          <NetPanel title={detail.snapshot} icon='database-line' action={
            <IconButton size='small' aria-label={t('common.close')} onClick={() => setDetail(null)}><i className='ri-close-line' /></IconButton>
          }>
            <Box sx={{ ...split, p: 2 }}>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                <EngineGlyph engine={detail.storage_engine} />
                <Typography variant='body2'>{t(`siteRecovery.engine.${detail.storage_engine || 'rbd'}`)}</Typography>
                {detail.storage_engine === 'zfs' && <Typography variant='body2'>{t('siteRecovery.snapshots.node')}: {detail.node}</Typography>}
              </Box>
              <Box>
                <Typography variant='caption' color='text.secondary'>{t('siteRecovery.snapshots.cluster')}</Typography>
                <Typography variant='body2' fontWeight={600}>{detail.cluster_name || connName(detail.cluster_id)}</Typography>
              </Box>
              <Box>
                <Typography variant='caption' color='text.secondary'>{t('siteRecovery.snapshots.image')}</Typography>
                <Typography variant='body2' sx={{ fontFamily: 'monospace', fontSize: '0.8rem' }}>{detail.pool}/{detail.image}</Typography>
              </Box>
              {!!detail.vmid && (
                <Box>
                  <Typography variant='caption' color='text.secondary'>{t('siteRecovery.snapshots.vm')}</Typography>
                  <Typography variant='body2'>{detail.vmid}{vmNamesByConn?.[detail.cluster_id]?.[detail.vmid] ? ` · ${vmNamesByConn[detail.cluster_id][detail.vmid]}` : ''}</Typography>
                </Box>
              )}
              <Box>
                <Typography variant='caption' color='text.secondary'>{t('siteRecovery.snapshots.created')}</Typography>
                <Typography variant='body2' sx={{ fontFamily: 'monospace', fontSize: '0.75rem' }}>
                  {detail.created_ts ? `${new Date(detail.created_ts * 1000).toLocaleString()} (${formatAge(detail.created_ts)})` : '—'}
                </Typography>
              </Box>



              <Box>
                <Typography variant='caption' color='text.secondary'>{t('siteRecovery.snapshots.imageSize')}</Typography>
                <Typography variant='body2' fontWeight={600}>{formatBytes(detail.provisioned_bytes)}</Typography>
              </Box>

              <Box>
                <Typography variant='caption' color='text.secondary'>{t('siteRecovery.snapshots.cowUsed')}</Typography>
                {detailLoading ? (
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                    <CircularProgress size={14} />
                    <Typography variant='caption' color='text.secondary'>{t('siteRecovery.snapshots.computing')}</Typography>
                  </Box>
                ) : detailUsage ? (
                  <Typography variant='body2' fontWeight={600} color='primary.main'>{formatBytes(detailUsage.used_bytes)}</Typography>
                ) : (
                  <Typography variant='body2' color='text.secondary'>—</Typography>
                )}
              </Box>
            </Box>
          </NetPanel>
          <NetPanel title={w('deletable')} icon='shield-line' action={!job &&
            <Button size='small' onClick={() => { setPage(0); setStatusFilter('orphan') }}>{w('remaining')}</Button>
          }>
            <Stack spacing={1.5} sx={{ p: 2 }}>
              <Alert severity='warning'>{t('siteRecovery.snapshots.cannotDeleteActive')}</Alert>
              {!job && <b>{w('selected')} · {selectedList.length}</b>}
              <Box>
                <Typography variant='caption' color='text.secondary'>{t('siteRecovery.snapshots.status')}</Typography>
                <Box sx={{ mt: 0.5 }}>
                  {detail.is_orphan ? (
                    <Chip label={t(detail.orphan_reason === 'source_missing' ? 'siteRecovery.snapshots.sourceMissing' : 'siteRecovery.snapshots.orphan')} size='small' sx={{ fontWeight: 600, color: SNAP_AMBER, bgcolor: alpha(SNAP_AMBER, 0.14) }} />
                  ) : (
                    <Chip
                      label={detail.side === 'source' ? t('siteRecovery.snapshots.activeSource') : detail.side === 'target' ? t('siteRecovery.snapshots.activeTarget') : t('siteRecovery.snapshots.active')}
                      size='small' sx={{ fontWeight: 600, color: 'var(--mui-palette-success-main)', bgcolor: alpha('#1D9E75', 0.12) }}
                    />
                  )}
                </Box>
                {detail.job_id && (
                  <Typography variant='caption' sx={{ color: 'text.secondary', display: 'block', mt: 0.5, fontFamily: 'monospace', fontSize: '0.65rem' }}>
                    {w('reference')} · {(job?.id === detail.job_id ? job : jobs?.find(j => j.id === detail.job_id))?.name || w('unknown')}
                  </Typography>
                )}
              </Box>

              {detail.is_orphan && (
                <Box sx={{ pt: 1 }}>
                  <Button
                    fullWidth variant='outlined' color='error'
                    startIcon={<i className='ri-delete-bin-line' />}
                    onClick={() => { setConfirmDelete([detail]); setDetail(null) }}
                  >
                    {t('common.delete')}
                  </Button>
                </Box>
              )}
            </Stack>
          </NetPanel>
        </Box>
      )
  const check = (row: MirrorSnapshot | undefined, label: string) => row
    ? <Button aria-label={label} color='success' size='small' onClick={() => openDetail(row)}>✓</Button> : '—'
  return (
    <Box sx={{ '& .MuiChip-root, & .MuiButton-root, & .MuiOutlinedInput-root': { borderRadius: '3px' } }}>
      {!job && <NetMetrics items={[
        metric('all',tr('전체 복원 지점','Restore points'),totals.all,'time-line','primary.main',ST.clusters + ' ' + totals.clusters),
        metric('active',tr('활성 작업','In use'),totals.all-totals.orphans,'shield-line','success.main',tr('삭제 불가','Protected')),
        metric('source',tr('원본 지점','Source points'),snaps?.filter(r => !r.is_orphan && r.side === 'source').length ?? 0,'server-line','primary.main'),
        metric('target',tr('대상 지점','Target points'),snaps?.filter(r => !r.is_orphan && r.side === 'target').length ?? 0,'database-line','primary.main'),
        metric('orphan',tr('남은 항목','Unreferenced'),totals.orphans,'alert-line','warning.main',totals.orphans ? ST.orphansHint : ST.orphansNone),
        { label: ST.cow, value: snaps?.some(r => r.storage_engine === 'zfs' && r.used_bytes != null) ? formatBytes(totals.cow) : '—', icon: 'pie-chart-line', hint: ST.cowHint }
      ]} />}
      {/* MOAVI: 고아 스냅샷 정리 안내 */}
      {orphansInView.length > 0 && (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap', mb: 2, px: 2, py: 1.4, borderRadius: '3px', border: '1px solid', borderColor: alpha(SNAP_AMBER, 0.45), bgcolor: alpha(SNAP_AMBER, 0.08) }}>
          <Box sx={{ width: 34, height: 34, borderRadius: '50%', display: 'grid', placeItems: 'center', bgcolor: alpha(SNAP_AMBER, 0.18), color: SNAP_AMBER, flexShrink: 0 }}>
            <i className='ri-brush-3-line' style={{ fontSize: 18 }} aria-hidden='true' />
          </Box>
          <Box sx={{ flex: 1, minWidth: 220 }}>
            <Typography sx={{ fontSize: '0.86rem', fontWeight: 600 }}>
              {ST.bannerTitle(orphansInView.length)}{totals.orphanCow > 0 ? ` · ${formatBytes(totals.orphanCow)}` : ''}
            </Typography>
            <Typography sx={{ fontSize: '0.75rem', color: 'text.secondary' }}>{ST.bannerBody}</Typography>
          </Box>
          {selectedList.length === 0 && (
            <Tooltip title={t('siteRecovery.snapshots.cleanupOrphansHint')} arrow>
              <span>
                <Button
                  size='small' variant='contained' color='warning' disableElevation
                  startIcon={<i className='ri-sparkling-line' />}
                  onClick={() => setConfirmDelete(orphansInView)}
                  disabled={deleting}
                  sx={{ textTransform: 'none', fontWeight: 600 }}
                >
                  {t('siteRecovery.snapshots.cleanupOrphans', { count: orphansInView.length })}
                </Button>
              </span>
            </Tooltip>
          )}
        </Box>
      )}

      {/* Filter bar + actions */}
      <NetPanel title={job ? <>{w('points')} <small>{connName(job.source_cluster)} → {connName(job.target_cluster)} · {points.length}</small></> : tr('스냅샷 목록','Snapshots') + ' · ' + filtered.length} icon='time-line'
        sx={{ borderRadius: '10px', '& > div:first-child': { minHeight: 48, fontSize: 16, bgcolor: 'background.paper' } }}
        action={<>
          <IconButton size='small' aria-expanded={search} aria-label={w('points') + ' · ' + w('search')} onClick={() => setSearch(!search)}>
            <i className='ri-search-line' />
          </IconButton>
          {search && <>
            <TextField
              inputProps={{ 'aria-label': t('siteRecovery.snapshots.searchPlaceholder') }}
              value={q}
              onChange={e => setQ(e.target.value)}
              placeholder={t('siteRecovery.snapshots.searchPlaceholder')}
              size='small'
              sx={{ flex: 1, minWidth: 220 }}
              InputProps={{ startAdornment: <InputAdornment position='start'><i className='ri-search-line' style={{ opacity: 0.5 }} /></InputAdornment> }}
            />
            <Select value={clusterFilter} onChange={e => setClusterFilter(e.target.value)} size='small' sx={{ minWidth: 160 }}>
              <MenuItem value='all'>{t('siteRecovery.snapshots.allClusters')}</MenuItem>
              {cephConnections.map(c => (
                <MenuItem key={c.id} value={c.id}>{c.name}</MenuItem>
              ))}
            </Select>
            <Select value={statusFilter} onChange={e => setStatusFilter(e.target.value as any)} size='small' sx={{ minWidth: 140 }}>
              <MenuItem value='all'>{t('siteRecovery.snapshots.allStatuses')}</MenuItem>
              <MenuItem value='active'>{t('siteRecovery.snapshots.activeJobs')}</MenuItem>
              {!job && <MenuItem value='orphan'>{t('siteRecovery.snapshots.orphansOnly')}</MenuItem>}
              <MenuItem value='source'>{tr('원본 지점','Source points')}</MenuItem>
              <MenuItem value='target'>{tr('대상 지점','Target points')}</MenuItem>
            </Select>
            <Button size='small' onClick={() => { setQ(''); setClusterFilter('all'); setStatusFilter('all'); setSort({ field: '', desc: false }); setPage(0) }}>{w('reset')}</Button>
          </>}
            <Button size='small' startIcon={<i className='ri-refresh-line' />} onClick={load} disabled={loading}>
              {t('common.refresh')}
            </Button>
            {selectedList.length > 0 && (
              <Button
                size='small' variant='contained' color='error'
                startIcon={<i className='ri-delete-bin-line' />}
                onClick={() => setConfirmDelete(selectedList)}
                disabled={deleting}
              >
                {t('siteRecovery.snapshots.deleteSelected', { count: selectedList.length })}
              </Button>
            )}
        </>}>
      {error && <Alert severity='error' sx={{ mb: 2 }}>
        {error.failed && error.total ? w('snapshotDelete', { failed: error.failed, total: error.total }) : w('snapshotRead')}
        {error.reason && <details><summary>{w('details')}</summary>{error.reason}</details>}
      </Alert>}
      {warnings.length > 0 && (
        <Alert severity='warning' sx={{ mb: 2 }}>
          {t('siteRecovery.snapshots.partialInventory')}
          {warnings.map(row => (
            <Typography key={`${row.cluster_id}:${row.node || ''}`} variant='caption' component='div'>
              {row.cluster_name || connName(row.cluster_id)}{row.node ? ` · ${row.node}` : ''}: {row.warning}
            </Typography>
          ))}
        </Alert>
      )}

      {loading && !snaps && <LinearProgress sx={{ mb: 2 }} />}

      {/* Snapshots table */}
        {filtered.length === 0 && !loading ? (
          <Box sx={{ p: 3 }}>
            {job ? t('siteRecovery.snapshots.none') : <EmptyState
              icon=''
              title={t('siteRecovery.snapshots.none')}
              description={(snaps || []).length === 0 ? t('siteRecovery.snapshots.noneDesc') : t('siteRecovery.snapshots.noneMatchingDesc')}
              size='medium'
            />}
          </Box>
        ) : job ? (
          <Table size='small' aria-label={w('points')}>
            <TableHead><TableRow>
              {heading('created_ts', t('siteRecovery.snapshots.age'))}
              <TableCell>{w('from')}</TableCell><TableCell>{w('to')}</TableCell>
              {heading('provisioned_bytes', t('siteRecovery.snapshots.imageSize'))}
              {heading('snapshot', t('siteRecovery.snapshots.snapshot'))}
            </TableRow></TableHead>
            <TableBody>{pagePoints.map(pair => {
              const source = pair.find(x => x.side === 'source')
              const target = pair.find(x => x.side === 'target')
              const main = source ?? pair[0]
              const opened = !!detail && pair.includes(detail)
              const toggle = () => opened ? setDetail(null) : openDetail(main)
              return <Fragment key={key(main)}>
                <TableRow hover selected={opened} aria-expanded={opened} tabIndex={0} sx={{ cursor: 'pointer' }}
                  onClick={event => { if (!(event.target as Element).closest('button')) toggle() }}
                  onKeyDown={event => {
                    if (event.target === event.currentTarget && ['Enter', ' '].includes(event.key)) { event.preventDefault(); toggle() }
                  }}>
                  <TableCell>{formatAge(main.created_ts)}</TableCell>
                  <TableCell>{check(source, w('from'))}</TableCell><TableCell>{check(target, w('to'))}</TableCell>
                  <TableCell>{formatBytes(main.provisioned_bytes)}</TableCell>
                  <TableCell><Button onClick={toggle}>{w(opened ? 'close' : 'details')}</Button></TableCell>
                </TableRow>
                {opened && <TableRow><TableCell colSpan={5}>{info}</TableCell></TableRow>}
              </Fragment>
            })}</TableBody>
          </Table>
        ) : (
          <Table size='small'>
            <TableHead>
              <TableRow sx={{ '& .MuiTableCell-head': { bgcolor: 'action.hover', fontSize: '0.72rem', fontWeight: 600, color: 'text.secondary', whiteSpace: 'nowrap' } }}>
                <TableCell padding='checkbox'>
                  <Checkbox
                    size='small'
                    indeterminate={selected.size > 0 && selected.size < selectableFiltered.length}
                    checked={selectableFiltered.length > 0 && selected.size === selectableFiltered.length}
                    onChange={toggleSelectAll}
                    disabled={selectableFiltered.length === 0}
                  />
                </TableCell>
                {heading('cluster_name', t('siteRecovery.snapshots.cluster'))}
                {heading('storage_engine', t('siteRecovery.snapshots.engine'))}
                {heading('node', t('siteRecovery.snapshots.node'))}
                {heading('pool', t('siteRecovery.snapshots.pool'))}
                {heading('image', t('siteRecovery.snapshots.image'))}
                {heading('vmid', t('siteRecovery.snapshots.vm'))}
                {heading('snapshot', t('siteRecovery.snapshots.snapshot'))}
                {heading('created_ts', t('siteRecovery.snapshots.age'))}
                {heading('provisioned_bytes', t('siteRecovery.snapshots.imageSize'))}
                {heading('used_bytes', t('siteRecovery.snapshots.cowUsed'))}
                {heading('is_orphan', t('siteRecovery.snapshots.status'))}
                <TableCell />
              </TableRow>
            </TableHead>
            <TableBody>
              {paged.map(s => {
                const k = key(s)
                const vmName = s.vmid ? vmNamesByConn?.[s.cluster_id]?.[s.vmid] : undefined
                return (
                  <Fragment key={k}>
                  <TableRow aria-expanded={detail === s}
                    tabIndex={0} onClick={e => { if (!(e.target as Element).closest('button,input,.MuiCheckbox-root')) openDetail(s) }}
                    onKeyDown={e => {
                      if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); openDetail(s) }
                    }}
                    hover selected={selected.has(k) || detail === s}
                    sx={{
                      '& .MuiTableCell-root': { whiteSpace: 'normal', overflowWrap: 'anywhere' },
                      ...(s.is_orphan && !selected.has(k) ? { bgcolor: alpha(SNAP_AMBER, 0.05), '& > td:first-of-type': { boxShadow: `inset 3px 0 0 ${SNAP_AMBER}` } } : {}),
                    }}
                  >
                    <TableCell padding='checkbox'>
                      <Tooltip title={!s.is_orphan ? t('siteRecovery.snapshots.cannotDeleteActive') : ''} arrow disableHoverListener={s.is_orphan}>
                        <span>
                          <Checkbox
                            size='small'
                            checked={selected.has(k)}
                            onChange={() => toggleSelect(s)}
                            disabled={!s.is_orphan}
                          />
                        </span>
                      </Tooltip>
                    </TableCell>
                    <TableCell>
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
                        <i className='ri-server-line' style={{ fontSize: 14, opacity: 0.7 }} />
                        <span>{s.cluster_name || connName(s.cluster_id)}</span>
                      </Box>
                    </TableCell>
                    <TableCell><EngineGlyph engine={s.storage_engine} /></TableCell>
                    <TableCell>{s.storage_engine === 'zfs' ? s.node : '—'}</TableCell>
                    <TableCell>{s.pool}</TableCell>
                    <TableCell>{s.image}</TableCell>
                    <TableCell>
                      {s.vmid ? (vmName ? `${s.vmid} · ${vmName}` : s.vmid) : '—'}
                    </TableCell>
                    <TableCell><Button size='small' onClick={() => openDetail(s)}>{w(detail === s ? 'close' : 'details')}</Button></TableCell>
                    <TableCell align='right'>{formatAge(s.created_ts)}</TableCell>
                    <TableCell align='right'>{formatBytes(s.provisioned_bytes)}</TableCell>
                    <TableCell align='right'>{s.storage_engine === 'zfs' ? formatBytes(s.used_bytes) : '—'}</TableCell>
                    <TableCell>
                      {s.is_orphan ? (
                        <Chip
                          icon={<i className='ri-ghost-line' style={{ fontSize: 12, color: 'inherit' }} />}
                          label={t(s.orphan_reason === 'source_missing' ? 'siteRecovery.snapshots.sourceMissing' : 'siteRecovery.snapshots.orphan')}
                          size='small'
                          sx={{ height: 22, fontSize: '0.68rem', fontWeight: 600, color: SNAP_AMBER, bgcolor: alpha(SNAP_AMBER, 0.14), '& .MuiChip-icon': { ml: 0.75, mr: -0.25 } }}
                        />
                      ) : (
                        <Chip
                          label={s.side === 'source' ? t('siteRecovery.snapshots.activeSource') : s.side === 'target' ? t('siteRecovery.snapshots.activeTarget') : t('siteRecovery.snapshots.active')}
                          icon={<i className={s.side === 'target' ? 'ri-download-2-line' : 'ri-upload-2-line'} style={{ fontSize: 12, color: 'inherit' }} />}
                          size='small' sx={{ height: 22, fontSize: '0.68rem', fontWeight: 600, color: 'var(--mui-palette-success-main)', bgcolor: alpha('#1D9E75', 0.12), '& .MuiChip-icon': { ml: 0.75, mr: -0.25 } }}
                        />
                      )}
                    </TableCell>
                    <TableCell align='right'>
                      <Box sx={{ display: 'flex', gap: 0.25, justifyContent: 'flex-end' }}>
                        <Tooltip title={t('siteRecovery.snapshots.viewDetails')} arrow>
                          <IconButton size='small' onClick={() => openDetail(s)} sx={{ p: 0.5 }}>
                            <i className='ri-information-line' style={{ fontSize: 14 }} />
                          </IconButton>
                        </Tooltip>
                        {s.is_orphan && (
                          <Tooltip title={t('common.delete')} arrow>
                            <IconButton size='small' color='error' onClick={() => setConfirmDelete([s])} sx={{ p: 0.5 }}>
                              <i className='ri-delete-bin-line' style={{ fontSize: 14 }} />
                            </IconButton>
                          </Tooltip>
                        )}
                      </Box>
                    </TableCell>
                  </TableRow>
                  {detail === s && <TableRow><TableCell colSpan={13}>{info}</TableCell></TableRow>}
                  </Fragment>
                )
              })}
            </TableBody>
          </Table>
        )}
        {(points.length > rowsPerPage || points.length > 10 && rowsPerPage !== 25) && (
          <TablePagination
            component='div'
            count={points.length}
            page={page}
            onPageChange={(_, p) => setPage(p)}
            rowsPerPage={rowsPerPage}
            onRowsPerPageChange={e => { setRowsPerPage(Number.parseInt(e.target.value, 10)); setPage(0) }}
            rowsPerPageOptions={[10, 25, 50, 100]}
          />
        )}
      </NetPanel>
      {/* Confirm delete dialog */}
      <Dialog open={!!confirmDelete} onClose={() => !deleting && setConfirmDelete(null)} maxWidth='sm' fullWidth>
        <DialogTitle>{t('siteRecovery.snapshots.confirmDeleteTitle')}</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ py: 2 }}>
            <Alert severity='warning' sx={{ py: 1.5 }}>
              {confirmDelete?.length === 1
                ? t('siteRecovery.snapshots.confirmDeleteOneDesc', {
                  name: `${confirmDelete[0].pool}/${confirmDelete[0].image}@${confirmDelete[0].snapshot}`,
                  cluster: confirmDelete[0].cluster_name || confirmDelete[0].cluster_id,
                })
                : t('siteRecovery.snapshots.confirmDeleteDesc', { count: confirmDelete?.length || 0 })}
            </Alert>
            {confirmDelete && confirmDelete.some(s => !s.is_orphan) && (
              <Alert severity='error' sx={{ py: 1.5 }}>
                {t('siteRecovery.snapshots.confirmDeleteActiveWarn')}
              </Alert>
            )}
            {deleting && deleteProgress.total > 0 && (
              <Box>
                <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', mb: 0.5, gap: 2 }}>
                  <Typography variant='caption' color='text.secondary' noWrap sx={{ flex: 1, minWidth: 0 }}>
                    {deleteProgress.current
                      ? t('siteRecovery.snapshots.deletingItem', { name: deleteProgress.current })
                      : t('common.deleting')}
                  </Typography>
                  <Typography variant='caption' color='text.secondary' sx={{ flexShrink: 0, fontVariantNumeric: 'tabular-nums' }}>
                    {deleteProgress.done}/{deleteProgress.total}
                  </Typography>
                </Box>
                <LinearProgress
                  variant='determinate'
                  value={(deleteProgress.done / Math.max(deleteProgress.total, 1)) * 100}
                />
              </Box>
            )}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setConfirmDelete(null)} disabled={deleting}>{t('common.cancel')}</Button>
          <Button
            variant='contained' color='error' onClick={() => confirmDelete && runDelete(confirmDelete)}
            disabled={deleting}
            startIcon={deleting ? <CircularProgress size={14} /> : <i className='ri-delete-bin-line' />}
          >
            {t('common.delete')}
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  )
}
