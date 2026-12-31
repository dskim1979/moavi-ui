'use client'

import { useRecoveryList } from './RecoveryList'
import { NetPanel, netRow, useNetText } from '@/components/moavi/enterprise/network/NetPanels'
import { MT } from '@/components/moavi/MT' // MOAVI: 영어로 박힌 문구의 한국어 표시
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useLocale, useTranslations } from 'next-intl'

import {
  Alert, Box, Button, Card, CardContent, Checkbox, Chip, Dialog, DialogActions, DialogContent, DialogTitle,
  FormControlLabel, IconButton, Menu, MenuItem,
  LinearProgress, Stack, TablePagination, ToggleButton, ToggleButtonGroup, Tooltip, Typography,
  alpha, useTheme
} from '@mui/material'

import { AreaChart, Area, CartesianGrid, XAxis, YAxis, Tooltip as RTooltip } from 'recharts'
import ChartContainer from '@/components/ChartContainer'

import SnapshotsTab from './SnapshotsTab'
import EngineGlyph from './EngineGlyph'
import { srActivityText, srAgo, srIn, srDuration } from '@/components/moavi/enterprise/srDashboard'
import { FlowLine, type LinkState } from '@/components/moavi/enterprise/MoaviDrTopology'
import AppDialogTitle from '@/components/ui/AppDialogTitle'
import EmptyState from '@/components/EmptyState'

import type { ReplicationJob, ReplicationJobStatus, ReplicationJobLog, StorageEngine } from '@/lib/orchestrator/site-recovery.types'
import { scheduleToLabel } from './schedule/scheduleToLabel'
import { copyToClipboard } from '@/lib/clipboard'

// ── Helpers ────────────────────────────────────────────────────────────

function formatBytes(bytes: number | undefined | null): string {
  if (!bytes || bytes <= 0) return '—'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  const i = Math.floor(Math.log(bytes) / Math.log(1024))

  return `${(bytes / Math.pow(1024, i)).toFixed(1)} ${units[i]}`
}

function computeRpoActual(lastSync: string | null | undefined): number | null {
  if (!lastSync) return null
  const diff = Math.floor((Date.now() - new Date(lastSync).getTime()) / 1000)
  return Number.isFinite(diff) ? Math.max(0, diff) : null
}

// Per-VM replication state as a glyph, shown at the end of the row. Must stay
// in step with the siteRecovery.status catalogue that names it in the tooltip.
function vmStatusIcon(status: string): string {
  switch (status) {
    case 'synced': return 'ri-checkbox-circle-line'
    case 'syncing': return 'ri-refresh-line'
    case 'error':
    case 'reseed_required':
    case 'source_missing': return 'ri-error-warning-line'
    case 'skipped': return 'ri-pause-circle-line'
    case 'suspended': return 'ri-pause-circle-line'
    default: return 'ri-time-line'
  }
}

function jobLabel(job: ReplicationJob, vmNameMap: Record<number, string> | undefined, count: string, fallback: string): string {
  const tags = job.tags || []
  const ids = job.vm_ids || []

  // Tag-based jobs: show tags + VM count
  if (tags.length > 0) {
    const tagStr = tags.map(t => `#${t}`).join(', ')
    return tagStr + ' (' + count + ')'
  }

  if (ids.length === 0) return fallback

  const labels = ids.map(id => {
    const name = vmNameMap?.[id] || (job.vm_names || [])[ids.indexOf(id)]
    return name ? `${id} - ${name}` : `VM ${id}`
  })

  if (labels.length <= 3) return labels.join(', ')
  return count + ' (' + labels.slice(0, 2).join(', ') + '…)'
}

// ── Sub-components ─────────────────────────────────────────────────────

const StatusChip = ({ status, t }: { status: ReplicationJobStatus; t: any }) => {
  const config: Record<ReplicationJobStatus, { label: string; color: 'success' | 'primary' | 'error' | 'default' | 'warning'; icon?: string }> = {
    synced: { label: t('siteRecovery.status.synced'), color: 'success' },
    syncing: { label: t('siteRecovery.status.syncing'), color: 'primary' },
    error: { label: t('siteRecovery.status.error'), color: 'error' },
    paused: { label: t('siteRecovery.status.paused'), color: 'default' },
    pending: { label: t('siteRecovery.status.pending'), color: 'warning' },
    failed_over: { label: t('siteRecovery.jobs.failedOver'), color: 'warning', icon: 'ri-shield-star-line' },
    no_match: { label: t('siteRecovery.status.noMatch'), color: 'warning', icon: 'ri-price-tag-3-line' },
    partial: { label: t('siteRecovery.status.partial'), color: 'warning', icon: 'ri-error-warning-line' }
  }

  const c = config[status] || config.paused

  return (
    <Chip
      size='small'
      label={c.label}
      color={c.color}
      variant={status === 'paused' ? 'outlined' : 'filled'}
      icon={c.icon ? <i className={c.icon} /> : undefined}
    />
  )
}

// MOAVI: 작업 창 수치 띠 한 칸
const JobFact = ({ label, value, color, title }: { label: string; value: ReactNode; color?: string; title?: string }) => (
  <Box sx={{ minWidth: 0 }} title={title}>
    <Typography variant='caption' sx={{ color: 'text.secondary', display: 'block' }}>{label}</Typography>
    <Typography sx={{ fontSize: '1rem', fontWeight: 700, lineHeight: 1.3, color: color || 'text.primary', overflowWrap: 'anywhere', whiteSpace: 'normal' }}>{value}</Typography>
  </Box>
)

// MOAVI: 작업 기록 한 줄의 아이콘·색 (엔진 문장은 화면 언어로 — srActivityText)
const LOG_STYLE: Record<string, { icon: string; color: string }> = {
  ok: { icon: 'ri-checkbox-circle-line', color: '#1D9E75' },
  disk: { icon: 'ri-hard-drive-3-line', color: '#1668E3' },
  warn: { icon: 'ri-error-warning-line', color: '#EF9F27' },
  fail: { icon: 'ri-close-circle-line', color: '#E24B4A' },
  info: { icon: 'ri-information-line', color: '#888780' },
}

type ThroughputPoint = { ts: number; bps: number }

const BandwidthSparkline = ({ data, size = 'small' }: { data: ThroughputPoint[]; size?: 'small' | 'large' }) => {
  const theme = useTheme()
  const color = theme.palette.primary.main
  const isLarge = size === 'large'
  const gradientId = `bwGrad-${size}-${data[0]?.ts || 0}`
  // Shallow copy — recharts may mutate the array internally (React 19 freezes props)
  const chartData = data.slice()

  return (
    <Box sx={{ width: isLarge ? '100%' : 80, height: isLarge ? 120 : 24, flexShrink: 0, minWidth: 0, minHeight: 0 }}>
      <ChartContainer>
        <AreaChart data={chartData} margin={isLarge ? { top: 4, right: 4, left: 4, bottom: 4 } : { top: 2, right: 2, left: 2, bottom: 2 }}>
          <defs>
            <linearGradient id={gradientId} x1='0' y1='0' x2='0' y2='1'>
              <stop offset='0%' stopColor={color} stopOpacity={theme.palette.mode === 'dark' ? 0.52 : 0.36} />
              <stop offset='100%' stopColor={color} stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <YAxis hide domain={['dataMin', 'dataMax']} />
          {isLarge && (
            <RTooltip
              content={({ active, payload }) => {
                if (!active || !payload?.[0]) return null
                const p = payload[0].payload as ThroughputPoint

                return (
                  <Box sx={{ bgcolor: 'background.paper', border: 1, borderColor: 'divider', borderRadius: '3px', px: 1.5, py: 0.75, boxShadow: 2 }}>
                    <Typography variant='caption' sx={{ fontFamily: '"JetBrains Mono", monospace', fontWeight: 600 }}>
                      {formatBytes(p.bps)}/s
                    </Typography>
                    <Typography variant='caption' sx={{ display: 'block', color: 'text.secondary', fontSize: '0.6rem' }}>
                      {new Date(p.ts).toLocaleTimeString()}
                    </Typography>
                  </Box>
                )
              }}
              cursor={{ stroke: color, strokeWidth: 1, strokeDasharray: '3 3' }}
            />
          )}
          <Area
            type='monotone'
            dataKey='bps'
            stroke={color}
            strokeWidth={isLarge ? 1.5 : 1}
            fill={`url(#${gradientId})`}
            dot={false}
            isAnimationActive={false}
          />
        </AreaChart>
      </ChartContainer>
    </Box>
  )
}

// jobsByEngine splits the jobs of one cluster pair by storage engine, Ceph first,
// so mixed pairs get one section per engine; a single-engine pair stays flat.
export function jobsByEngine(jobs: ReplicationJob[]): Array<[StorageEngine, ReplicationJob[]]> {
  const engines: StorageEngine[] = ['rbd', 'zfs']
  return engines
    .map(engine => [engine, jobs.filter(j => (j.storage_engine || 'rbd') === engine)] as [StorageEngine, ReplicationJob[]])
    .filter(([, list]) => list.length > 0)
}

// ── Main Component ─────────────────────────────────────────────────────

interface Connection {
  id: string
  name: string
}

interface ProtectionTabProps {
  jobs: ReplicationJob[]
  loading: boolean
  logs: ReplicationJobLog[]
  logsLoading: boolean
  connections: Connection[]
  vmNamesByConn?: Record<string, Record<number, string>>
  onSyncJob: (id: string) => void
  onPauseJob: (id: string) => void
  onResumeJob: (id: string) => void
  onDeleteJob: (id: string, purgeSnapshots: boolean) => void
  onEditJob: (id: string) => void
  selectedJobId: string | null
  onSelectJob: (id: string | null) => void
}

export default function ProtectionTab({
  jobs, loading, logs, logsLoading, connections, vmNamesByConn,
  onSyncJob, onPauseJob, onResumeJob, onDeleteJob, onEditJob,
  selectedJobId, onSelectJob
}: ProtectionTabProps) {
  const t = useTranslations()
  const en = useLocale() === 'en'
  const [more, setMore] = useState<HTMLElement | null>(null)
  const formatDuration = (seconds?: number | null) => seconds == null || !Number.isFinite(seconds) ? '—' : srDuration(seconds, en)
  // The bandwidth history takes the theme colour, like the job cards' sparklines.
  const palette = useTheme().palette
  const chartColor = palette.primary.main
  const tr = useNetText()
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [copied, setCopied] = useState(false)
  const [confirmDeleteJob, setConfirmDeleteJob] = useState<ReplicationJob | null>(null)
  // MOAVI: 작업을 지울 때 그 작업의 복원 지점(원본·대상 스냅샷)도 함께 지움 — 기본 켜짐, 끄면 예전처럼 남김
  const [purgeSnapshots, setPurgeSnapshots] = useState(true)
  useEffect(() => { if (confirmDeleteJob) setPurgeSnapshots(true) }, [confirmDeleteJob])
  type VMStatusRow = {
    job_id: string
    vmid: number
    vm_name?: string
    // suspended: a test failover is running on this guest's replica, so the job
    // skips it and keeps replicating its siblings.
    status: 'pending' | 'syncing' | 'synced' | 'error' | 'suspended' | 'skipped' | 'reseed_required' | 'source_missing'
    last_sync?: string | null
    last_error?: string
    bytes_sent: number
    duration_ms: number
    updated_at: string
    // The guest's bandwidth over the last day, for the row sparkline.
    throughput_history?: { timestamp: string; bytes_per_sec: number }[]
  }
  const [vmStatuses, setVmStatuses] = useState<VMStatusRow[] | null>(null)
  const [reseedGuest, setReseedGuest] = useState<{ jobId: string; vmid: number; name: string } | null>(null)
  const [reseedBusy, setReseedBusy] = useState(false)
  const [reseedError, setReseedError] = useState('')
  const [reseedQueued, setReseedQueued] = useState(false)
  // Guests whose re-seed the orchestrator accepted but has not started yet:
  // the 15 s poll still reports them reseed_required, and the button must not
  // offer the destructive wipe a second time meanwhile.
  const [reseedQueuedVmids, setReseedQueuedVmids] = useState<Set<number>>(new Set())

  const confirmReseed = async () => {
    if (!reseedGuest || reseedBusy) return
    setReseedBusy(true)
    setReseedError('')
    try {
      const response = await fetch(`/api/v1/orchestrator/replication/jobs/${encodeURIComponent(reseedGuest.jobId)}/vms/${reseedGuest.vmid}/reseed`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ confirm: true }),
      })
      // An accepted 202 may carry no body, and a proxy error page is not JSON:
      // neither must read as "the re-seed failed" and invite a retry.
      const data = await response.json().catch(() => null)
      if (!response.ok) throw new Error(data?.error || t('siteRecovery.protection.reseedFailed'))
      setVmStatuses(rows => rows?.map(row => row.vmid === reseedGuest.vmid ? { ...row, status: 'pending', last_error: '' } : row) ?? null)
      setReseedQueuedVmids(prev => new Set(prev).add(reseedGuest.vmid))
      setReseedGuest(null)
      setReseedQueued(true)
    } catch (error) {
      setReseedError(error instanceof Error ? error.message : t('siteRecovery.protection.reseedFailed'))
    } finally {
      setReseedBusy(false)
    }
  }
  // 화면 높이로 쪽 크기만 정한다. 행이 여러 줄이면 문서가 함께 늘어난다.
  const VM_MIN_ROWS = 5
  const VM_PAGINATION_HEIGHT = 40
  const [vmPage, setVmPage] = useState(0)
  const [vmListHeight, setVmListHeight] = useState(0)
  const [vmRowHeight, setVmRowHeight] = useState(34)
  const vmListObserver = useRef<ResizeObserver | null>(null)
  const vmListRef = useCallback((el: HTMLDivElement | null) => {
    vmListObserver.current?.disconnect()
    vmListObserver.current = null
    if (!el || typeof ResizeObserver === 'undefined') return
    vmListObserver.current = new ResizeObserver(([entry]) => setVmListHeight(Math.min(520, entry.contentRect.height)))
    vmListObserver.current.observe(document.documentElement)
  }, [])
  const vmRowRef = useCallback((el: HTMLDivElement | null) => {
    if (el?.offsetHeight) setVmRowHeight(el.offsetHeight)
  }, [])
  const vmTotal = vmStatuses?.length ?? 0
  // The list box carries a 1px border top and bottom.
  const vmRowsFitting = (height: number) => Math.max(VM_MIN_ROWS, Math.floor((height - 2) / vmRowHeight))
  const vmRowsPerPage = vmTotal > vmRowsFitting(vmListHeight) ? vmRowsFitting(vmListHeight - VM_PAGINATION_HEIGHT) : vmRowsFitting(vmListHeight)
  // A taller dialog holds more rows a page, which can leave the current page past the end.
  const vmPageShown = Math.min(vmPage, Math.max(0, Math.ceil(vmTotal / vmRowsPerPage) - 1))
  const [vmStatusesLoading, setVmStatusesLoading] = useState(false)

  // Historical throughput from the server
  type ThroughputSample = { timestamp: string; bytes_per_sec: number }
  const [thSamples, setThSamples] = useState<ThroughputSample[] | null>(null)
  const [thLoading, setThLoading] = useState(false)
  const [thWindow, setThWindow] = useState<'1h' | '6h' | '24h' | '7d'>('24h')

  // Throughput history — persisted in localStorage, 24h rolling window
  const STORAGE_KEY = 'sr-throughput-history'
  const MAX_AGE_MS = 24 * 60 * 60 * 1000 // 24h

  const throughputHistoryRef = useRef<Map<string, ThroughputPoint[]>>(null as any)
  const [, forceUpdate] = useState(0)

  // Hydrate from localStorage once on mount
  if (throughputHistoryRef.current === null) {
    try {
      const raw = localStorage.getItem(STORAGE_KEY)
      if (raw) {
        const parsed: Record<string, ThroughputPoint[]> = JSON.parse(raw)
        const now = Date.now()
        const map = new Map<string, ThroughputPoint[]>()

        for (const [id, pts] of Object.entries(parsed)) {
          const fresh = pts.filter(p => now - p.ts < MAX_AGE_MS)
          if (fresh.length > 0) map.set(id, fresh)
        }

        throughputHistoryRef.current = map
      } else {
        throughputHistoryRef.current = new Map()
      }
    } catch {
      throughputHistoryRef.current = new Map()
    }
  }

  useEffect(() => {
    const map = throughputHistoryRef.current
    const now = Date.now()

    for (const job of jobs || []) {
      if (job.status === 'syncing' && job.throughput_bps > 0) {
        if (!map.has(job.id)) map.set(job.id, [])
        const arr = map.get(job.id)!
        const last = arr[arr.length - 1]

        // Only push if enough time has passed (>2s) to avoid duplicates
        if (!last || now - last.ts > 2000) {
          arr.push({ ts: now, bps: job.throughput_bps })

          // Trim entries older than 24h
          while (arr.length > 0 && now - arr[0].ts > MAX_AGE_MS) arr.shift()
        }
      }
      // Don't delete history when sync stops — keep it for the graph
    }

    // Persist to localStorage
    try {
      const obj: Record<string, ThroughputPoint[]> = {}
      for (const [id, pts] of map) obj[id] = pts
      localStorage.setItem(STORAGE_KEY, JSON.stringify(obj))
    } catch { /* storage full — non-critical */ }

    forceUpdate(n => n + 1)
  }, [jobs])

  const connMap = useMemo(() => {
    const m: Record<string, string> = {}
    for (const c of connections || []) m[c.id] = c.name
    return m
  }, [connections])

  // Connection ids a job names but the fleet no longer has (ui#1394): read
  // "Deleted connection" rather than a raw id nobody can place.
  const deletedConnIds = useMemo(() => {
    const ids = new Set<string>()
    for (const j of jobs || []) {
      if (j.missing_connections?.includes('source')) ids.add(j.source_cluster)
      if (j.missing_connections?.includes('target')) ids.add(j.target_cluster)
    }
    return ids
  }, [jobs])

  const connName = (id: string) => connMap[id] || (deletedConnIds.has(id) ? t('siteRecovery.orphan.connectionName') : t('siteRecovery.workspace.unknown'))

  const selected = useMemo(() => (jobs || []).find(j => j.id === selectedJobId), [jobs, selectedJobId])
  const selectedOrphan = !!selected?.missing_connections?.length

  const openJob = (id: string) => {
    onSelectJob(id)
    if (id === selectedJobId && drawerOpen) return
    setVmStatuses(null)
    setThSamples(null)
    setDrawerOpen(true)
    setVmPage(0)
    setReseedQueued(false)
    setReseedQueuedVmids(new Set())
  }

  // Fetch per-VM status when the drawer opens on a job that protects anything.
  // A single-guest job gets the table too: its own last run, volume and duration
  // live there and nowhere else.
  useEffect(() => {
    if (!drawerOpen || !selectedJobId) {
      setVmStatuses(null)
      return
    }
    const job = (jobs || []).find(j => j.id === selectedJobId)
    if (!job || (job.vm_ids || []).length === 0) {
      setVmStatuses(null)
      return
    }
    let cancelled = false
    setVmStatusesLoading(true)
    fetch(`/api/v1/orchestrator/replication/jobs/${selectedJobId}/vms`, { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : []))
      .then(data => {
        if (cancelled) return
        const rows: VMStatusRow[] = Array.isArray(data) ? data : []
        setVmStatuses(rows)
        // The orchestrator confirms a queued re-seed by moving the row off
        // reseed_required; until then the button stays locked.
        setReseedQueuedVmids(prev => {
          const next = new Set([...prev].filter(vmid => rows.some(row => row.vmid === vmid && row.status === 'reseed_required')))
          return next.size === prev.size ? prev : next
        })
      })
      .catch(() => { if (!cancelled) setVmStatuses([]) })
      .finally(() => { if (!cancelled) setVmStatusesLoading(false) })
    return () => { cancelled = true }
  }, [drawerOpen, selectedJobId, jobs])

  // Fetch throughput history when drawer opens or window changes
  useEffect(() => {
    if (!drawerOpen || !selectedJobId) {
      setThSamples(null)
      return
    }
    let cancelled = false
    setThLoading(true)
    fetch(`/api/v1/orchestrator/replication/jobs/${selectedJobId}/throughput?window=${thWindow}`, { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : []))
      .then(data => { if (!cancelled) setThSamples(Array.isArray(data) ? data : []) })
      .catch(() => { if (!cancelled) setThSamples([]) })
      .finally(() => { if (!cancelled) setThLoading(false) })
    return () => { cancelled = true }
  }, [drawerOpen, selectedJobId, thWindow])

  const closeDrawer = () => {
    setDrawerOpen(false)
    setMore(null)
    onSelectJob(null)
  }

  const copyLogs = useCallback(async () => {
    if (!logs || logs.length === 0) return
    const text = logs.map(l => `[${new Date(l.created_at).toLocaleTimeString()}] [${l.level}] ${l.message}`).join('\n')
    const ok = await copyToClipboard(text)
    if (ok) {
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    }
  }, [logs])

  const planningLabel = (j: typeof jobs[0]) => {
    if (j.schedule_spec) {
      return scheduleToLabel(j.schedule_spec, j.timezone || '', t)
    }
    return `${t('siteRecovery.rpoTargetLabel')}: ${formatDuration(j.rpo_target)}`
  }


  const groups = [
    ['synced',t('siteRecovery.status.synced'),'check-line','success.main'],
    ['syncing',t('siteRecovery.status.syncing'),'refresh-line','primary.main'],
    ['partial',t('siteRecovery.status.partial'),'alert-line','warning.main'],
    ['error',t('siteRecovery.status.error'),'error-warning-line','error.main'],
    ['paused',t('siteRecovery.status.paused'),'pause-line','info.main'],
    ['pending',t('siteRecovery.status.pending')], ['no_match',t('siteRecovery.status.noMatch')], ['failed_over',t('siteRecovery.jobs.failedOver')]
  ]
  const fallbackName = (j: ReplicationJob) => jobLabel(j, vmNamesByConn?.[j.source_cluster],
    t('siteRecovery.workspace.jobVmCount', { n: j.vm_ids?.length ?? 0 }), t('siteRecovery.workspace.jobFallback'))
  const nameOf = (j: ReplicationJob) => j.name || fallbackName(j)
  const route = (j: ReplicationJob) => `${connName(j.source_cluster)} → ${connName(j.target_cluster)}`
  const rows = jobsByEngine(jobs || []).flatMap(([,group]) => group)
  const list = useRecoveryList(rows, {
    title: tr('작업 목록','Replication jobs'), icon: 'refresh-line', id: j => j.id,
    onClose: closeDrawer, onSelect: j => openJob(j.id), selected: drawerOpen ? selectedJobId : null,
    filters: groups.map(([key,label]) => [key,label,j => j.status === key]),
    search: j => [nameOf(j),route(j),fallbackName(j),j.target_node,...(j.vm_names || []),
      ...(j.vm_ids || []).flatMap(id => [id,vmNamesByConn?.[j.source_cluster]?.[id]])].join(' '),
    metrics: [
      { label: tr('복제 작업','Jobs'), value: rows.length, filter: '', icon: 'shield-line', hint: 'VM ' + rows.reduce((n,j) => n+(j.vm_ids?.length || 0),0) },
      ...groups.slice(0,5).map(([key,label,icon,color]) => {
        const matching = rows.filter(j => j.status === key)
        return { filter: key, label, icon, color, total: rows.length, value: matching.length,
          hint: key === 'syncing' ? formatBytes(matching.reduce((sum,j) => sum+(j.throughput_bps || 0),0)) + '/s'
            : key === 'paused' ? tr('일치 VM 없음 ','No matches ') + rows.filter(j => j.status === 'no_match').length
            : key === 'partial' ? tr('VM별 결과 확인','Review VM results') : rows.length ? Math.round(matching.length*100/rows.length)+'%' : '—' }
      })
    ],
    columns: [
      { label: tr('작업 이름','Job name'), value: nameOf, view: j => <Box sx={netRow}><EngineGlyph engine={j.storage_engine} /><b>{nameOf(j)}</b></Box> },
      { label: 'VM', value: j => j.vm_ids?.length ?? 0 },
      { label: tr('원본 → 대상','Source → target'), value: route },
      { label: tr('상태','Status'), value: j => j.status, view: job => {
        const isOrphan = !!job.missing_connections?.length
        const progress = job.progress_percent || 0
        const throughputHistory = throughputHistoryRef.current.get(job.id)
        return <>
        <Box sx={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: 0.5, flexShrink: 0 }}>
          <StatusChip status={job.status} t={t} />
          {!isOrphan && job.status === 'error' && job.next_retry_at && (job.retry_count || 0) < 3 && (
            <Tooltip title={t('siteRecovery.protection.retryTooltip', { count: job.retry_count, max: 3, at: new Date(job.next_retry_at).toLocaleString() })} arrow>
              <Chip
                size='small'
                icon={<i className='ri-refresh-line' style={{ fontSize: 12 }} />}
                label={t('siteRecovery.protection.retryBadge', { count: job.retry_count, max: 3, in: formatDuration(Math.max(0, Math.round((new Date(job.next_retry_at).getTime() - Date.now()) / 1000))) })}
                variant='outlined'
                sx={{ height: 18, fontSize: '0.6rem', borderColor: 'warning.main', color: 'warning.main' }}
              />
            </Tooltip>
          )}
        </Box>
        {job.status === 'syncing' && (
        <Box sx={{ mt: 1 }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            <Typography variant='caption' sx={{ color: 'primary.main', fontWeight: 700 }}>
              {progress > 0 ? `${Math.round(progress)}%` : '…'}
              {job.throughput_bps > 0 && <span style={{ fontWeight: 500, marginLeft: 6 }}>{formatBytes(job.throughput_bps)}/s</span>}
            </Typography>
            <Box sx={{ ml: 'auto' }}>
              {throughputHistory && throughputHistory.length >= 2 && <BandwidthSparkline data={throughputHistory} size='small' />}
            </Box>
          </Box>
          <LinearProgress variant='determinate' value={progress} sx={{ height: 5, borderRadius: '3px', mt: 0.5 }} />
        </Box>
        )}</>
      }},
      { label: t('siteRecovery.workspace.cycle'), value: j => j.rpo_target, view: j => j.schedule_spec ? planningLabel(j) : formatDuration(j.rpo_target) },
      { label: tr('실제','Actual RPO'), value: j => computeRpoActual(j.last_sync) ?? -1, view: j => {
        const actual = computeRpoActual(j.last_sync)
        const ratio = actual != null && j.rpo_target > 0 ? actual / j.rpo_target : null
        return <Box sx={{ color: ratio == null ? 'text.secondary' : ratio > 1 ? 'error.main' : 'success.main', fontWeight: 700 }}>
          {formatDuration(actual)}
        </Box>
      }},
      { label: tr('최근 동기화','Last sync'), value: j => j.last_sync || '', view: j => j.last_sync ? <span title={new Date(j.last_sync).toLocaleString()}>{srAgo(j.last_sync,en)}</span> : '—' },
      { label: tr('다음 동기화','Next sync'), value: j => j.next_sync || '', view: j => j.next_sync && !['paused','syncing','no_match'].includes(j.status) ? <span title={new Date(j.next_sync).toLocaleString()}>{srIn(j.next_sync,en)}</span> : '—' },
      { label: tr('동작','Actions'), view: job => {
        const isOrphan = !!job.missing_connections?.length
        const isFailedOver = job.status === 'failed_over'
        const onDelete = () => setConfirmDeleteJob(job)
        const onEdit = () => onEditJob(job.id)
        return <Box sx={netRow}>
          <Button size='small' onClick={() => list.toggle(job)}>{t(drawerOpen && job.id === selectedJobId ? 'siteRecovery.workspace.close' : 'siteRecovery.workspace.details')}</Button>
          {!(drawerOpen && selectedJobId === job.id) && <>
        {isOrphan ? (
          <Tooltip title={t('common.delete')} arrow>
            <IconButton size='small' aria-label={t('common.delete')} onClick={e => { e.stopPropagation(); onDelete() }}
              sx={{ p: 0.5, color: 'text.secondary', '&:hover': { color: 'error.main' } }}>
              <i className='ri-delete-bin-line' style={{ fontSize: 16 }} />
            </IconButton>
          </Tooltip>
        ) : (
          <Tooltip title={isFailedOver ? t('siteRecovery.jobs.failedOverTooltip') : t('common.edit')} arrow>
            <span>
              <IconButton size='small' disabled={isFailedOver} aria-label={t('common.edit')} onClick={e => { e.stopPropagation(); onEdit() }}
                sx={{ p: 0.5, color: 'text.secondary', '&:hover': { color: 'primary.main' } }}>
                <i className='ri-edit-line' style={{ fontSize: 16 }} />
              </IconButton>
            </span>
          </Tooltip>
        )}
          </>}
          {!isOrphan && ['error','partial'].includes(job.status) && <Button size='small' onClick={() => onSyncJob(job.id)}>{tr('재시도','Retry')}</Button>}
          {!isOrphan && job.status === 'paused' && !drawerOpen && <Button size='small' onClick={() => onResumeJob(job.id)}>{t('siteRecovery.protection.resume')}</Button>}
        </Box>
      }}
    ]
  })
  const activeId = list.active?.id
  useEffect(() => {
    if (drawerOpen && selectedJobId && activeId !== selectedJobId) {
      setDrawerOpen(false)
      onSelectJob(null)
    }
  }, [drawerOpen, activeId, selectedJobId, onSelectJob])
  if (loading) {
    return (
      <Stack spacing={2}>
        {[1, 2, 3, 4].map(i => (
          <Card key={i} variant='outlined' sx={{ borderRadius: '3px', height: 120 }}>
            <CardContent><LinearProgress /></CardContent>
          </Card>
        ))}
      </Stack>
    )
  }

  return (
    <Box>
      {list.summary}
      {!rows.length ? (
        <EmptyState
          icon=''
          title={(jobs || []).length === 0 ? t('siteRecovery.protection.noJobs') : t('siteRecovery.protection.noJobFound')}
          description={(jobs || []).length === 0 ? t('siteRecovery.protection.noJobsDesc') : t('siteRecovery.protection.noJobFoundDesc')}
          size='large'
        />
      ) : list.withDetail(drawerOpen && selected && selected.id === activeId && (
        <Box component='section' aria-label={tr('작업 상세','Job details')} sx={{ mt: 1.5 }}>
            <AppDialogTitle
              icon={<EngineGlyph engine={selected.storage_engine} size={24} />}
              onClose={closeDrawer}
            >
              <Box component='span' sx={{ display: 'inline-flex', alignItems: 'baseline', gap: 0.75, minWidth: 0, maxWidth: '100%' }}>
                <Box component='span' sx={{ minWidth: 0, overflowWrap: 'anywhere', whiteSpace: 'normal' }}>
                  {nameOf(selected)}
                </Box>
                {/* The engine reads off the existing siteRecovery.engine catalogue,
                    the same wording the create dialog uses, rather than a second
                    hard-coded spelling of "Ceph RBD". */}
                <Box component='span' sx={{ flexShrink: 0, color: 'text.secondary', fontWeight: 400 }}>
                  - {t(`siteRecovery.engine.${selected.storage_engine || 'rbd'}`)} {t('siteRecovery.tabs.replication')}
                </Box>
              </Box>
            </AppDialogTitle>
            <Box sx={{ px: 2.5, pb: 2.5, pt: 0.5, display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>

              {/* MOAVI: 작업 버튼 — 자주 쓰는 동작은 글자가 보이는 버튼 (막히는 규칙은 원래대로). 상태는 오른쪽 끝.
                  A disabled button fires no events, hence the span under its Tooltip. */}
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 2, flexWrap: 'wrap' }}>
                {/* A job whose connection was deleted can only be deleted (ui#1394) */}
                {!selectedOrphan && <>
                {selected.status !== 'failed_over' && <Tooltip title='' arrow>
                  <span>
                    <Button variant='contained' size='small' startIcon={<i className='ri-refresh-line' />} onClick={() => onSyncJob(selected.id)} disabled={(selected.status as string) === 'failed_over'}>
                      {t('siteRecovery.protection.syncNow')}
                    </Button>
                  </span>
                </Tooltip>}
                {selected.status === 'failed_over' ? (
                  <Tooltip title={t('siteRecovery.jobs.failedOverTooltip')} arrow>
                    <span>
                      <Button variant='outlined' size='small' startIcon={<i className='ri-play-circle-line' />} disabled>{t('siteRecovery.protection.resume')}</Button>
                    </span>
                  </Tooltip>
                ) : selected.status === 'paused' ? (
                  <Button variant='outlined' size='small' startIcon={<i className='ri-play-circle-line' />} onClick={() => onResumeJob(selected.id)}>{t('siteRecovery.protection.resume')}</Button>
                ) : (
                  <Button variant='outlined' size='small' startIcon={<i className='ri-pause-line' />} onClick={() => onPauseJob(selected.id)}>{t('siteRecovery.protection.pause')}</Button>
                )}
                <Tooltip title={selected.status === 'failed_over' ? t('siteRecovery.jobs.failedOverTooltip') : t('common.edit')} arrow>
                  <span>
                    <IconButton size='small' aria-label={t('common.edit')} onClick={() => onEditJob(selected.id)} disabled={selected.status === 'failed_over'}>
                      <i className='ri-edit-line' />
                    </IconButton>
                  </span>
                </Tooltip>
                </>}
                <Button variant='outlined' size='small' aria-haspopup='menu' aria-expanded={!!more}
                  onClick={e => setMore(e.currentTarget)} startIcon={<i className='ri-more-line' />}>
                  {t('siteRecovery.workspace.other')}
                </Button>
                <Menu anchorEl={more} open={!!more} onClose={() => setMore(null)}>
                  <MenuItem sx={{ color: 'error.main' }} onClick={() => { setMore(null); setConfirmDeleteJob(selected) }}>{t('common.delete')}</MenuItem>
                </Menu>
                <Box sx={{ ml: 'auto' }}>
                  <StatusChip status={selected.status} t={t} />
                </Box>
              </Box>

              {selectedOrphan ? (
                <Alert severity='error' sx={{ mb: 2 }} icon={<i className='ri-link-unlink' />}>{t('siteRecovery.orphan.jobHint')}</Alert>
              ) : (selected.status === 'error' || selected.status === 'partial') && selected.error_message && (
                <Alert severity={selected.status === 'partial' ? 'warning' : 'error'} sx={{ mb: 2 }} icon={<i className='ri-error-warning-line' />}>{selected.error_message}</Alert>
              )}

              {/* MOAVI: 원본 → 대상 미니 토폴로지 — 대시보드와 같은 연결선(동기화 중이면 흐름, 오류·일시 중지는 멈춤) */}
              {(() => {
                const st: LinkState = selected.status === 'syncing' ? 'syncing'
                  : selected.status === 'error' ? 'error'
                  : selected.status === 'paused' || selected.status === 'failed_over' ? 'paused'
                  : selected.status === 'partial' || selected.status === 'no_match' ? 'degraded' : 'ok'
                const caption = selected.status === 'syncing'
                  ? `${Math.round(selected.progress_percent || 0)}%${selected.throughput_bps > 0 ? ` · ${formatBytes(selected.throughput_bps)}/s` : ''}`
                  : selected.last_sync ? `${t('siteRecovery.protection.lastSync')} ${srAgo(selected.last_sync, en)}` : '—'
                const end = (label: string, name: ReactNode, accent: string) => (
                  <Box sx={{ border: 1, borderColor: 'divider', borderTop: `3px solid ${accent}`, borderRadius: '3px', px: 1.25, py: 1, minWidth: 0, bgcolor: 'background.paper' }}>
                    <Typography variant='caption' sx={{ color: accent, fontWeight: 600, display: 'block' }}>{label}</Typography>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, minWidth: 0 }}>
                      <EngineGlyph engine={selected.storage_engine} />
                      <Typography variant='body2' sx={{ fontWeight: 600, minWidth: 0, overflowWrap: 'anywhere', whiteSpace: 'normal' }}>{name}</Typography>
                    </Box>
                  </Box>
                )
                return (
                  <Box sx={{ display: 'grid', alignItems: 'center', gap: { xs: 1, sm: 2 }, mb: 2, p: 1.5, borderRadius: '3px', border: 1, borderColor: 'divider', bgcolor: alpha('#1668E3', 0.03),
                    gridTemplateColumns: { xs: '1fr', sm: 'minmax(0, max-content) minmax(80px, 1fr) minmax(0, max-content)' } }}>
                    {end(t('siteRecovery.protection.source'), connName(selected.source_cluster), '#1668E3')}
                    <Box data-testid='sr-job-flow' data-state={st} sx={{ textAlign: 'center', minWidth: 0 }}>
                      <Typography variant='caption' sx={{ color: 'text.secondary', fontWeight: 600 }}>{caption}</Typography>
                      <FlowLine state={st} height={24} compact />
                    </Box>
                    {end(t('siteRecovery.protection.target'), <>{connName(selected.target_cluster)} / {selected.target_pool}{selected.storage_engine === 'zfs' && ` · ${selected.target_node || ''}`}</>, '#1D9E75')}
                  </Box>
                )
              })()}

              <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: 'minmax(0,1fr)' }}>
                <NetPanel title={t('siteRecovery.protection.perVmTitle')} icon='computer-line'>
                <Box sx={{ minWidth: 0, display: 'flex', flexDirection: 'column', p: 1 }}>
                {/* MOAVI: 수치 띠 — 일정·RPO 목표·실제 RPO(목표 대비 색)·처리량·마지막/다음 동기화(상대 시각, 마우스를 올리면 정확한 시각) */}
                {(() => {
                  const actual = computeRpoActual(selected.last_sync)
                  const ratio = actual != null && selected.rpo_target > 0 ? actual / selected.rpo_target : null
                  return (
                    <Box sx={{ display: 'grid', gap: 1.5, py: 1.25, borderTop: 1, borderBottom: 1, borderColor: 'divider', gridTemplateColumns: { xs: 'repeat(2, minmax(0, 1fr))', sm: 'repeat(3, minmax(0, 1fr))' } }}>
                      <JobFact label={t('siteRecovery.protection.schedule')} value={planningLabel(selected)} title={planningLabel(selected)} />
                      <JobFact label={t('siteRecovery.protection.rpoTarget')} value={formatDuration(selected.rpo_target)} />
                      <JobFact label={t('siteRecovery.protection.rpoActual')} value={formatDuration(actual)}
                        color={ratio == null ? undefined : ratio <= 1 ? 'success.main' : 'error.main'} />
                      <JobFact label={t('siteRecovery.protection.throughput')} value={selected.throughput_bps > 0 ? `${formatBytes(selected.throughput_bps)}/s` : '—'} />
                      <JobFact label={t('siteRecovery.protection.lastSync')} value={selected.last_sync ? srAgo(selected.last_sync, en) : '—'}
                        title={selected.last_sync ? new Date(selected.last_sync).toLocaleString() : undefined} />
                      <JobFact label={t('siteRecovery.protection.nextSync')} value={selected.next_sync && selected.status !== 'paused' ? srIn(selected.next_sync, en) : '—'}
                        title={selected.next_sync && selected.status !== 'paused' ? new Date(selected.next_sync).toLocaleString() : undefined} />
                    </Box>
                  )
                })()}

                {/* Per-VM breakdown, single-guest jobs included */}
                {(selected.vm_ids || []).length > 0 && (
                  <>
                    {reseedQueued && <Alert severity='success' sx={{ mb: 1 }}>{t('siteRecovery.protection.reseedQueued')}</Alert>}
                    {vmStatusesLoading && !vmStatuses && <LinearProgress sx={{ mb: 1 }} />}
                    {vmStatuses && vmStatuses.length === 0 ? (
                      <Typography variant='caption' sx={{ color: 'text.disabled', fontStyle: 'italic' }}>
                        {t('siteRecovery.protection.perVmEmpty')}
                      </Typography>
                    ) : vmStatuses && (
                      <Box ref={vmListRef} data-testid='per-vm-list'>
                      <Box sx={{ display: 'flex', flexDirection: 'column' }}>
                      <Box sx={{ border: 1, borderColor: 'divider', borderRadius: '3px' }}>
                        {vmStatuses.slice(vmPageShown * vmRowsPerPage, vmPageShown * vmRowsPerPage + vmRowsPerPage).map((row, index) => {
                          // A suspended guest is not failing, but it is not
                          // being protected right now either, so it reads as a
                          // warning rather than a neutral state.
                          const color = row.status === 'synced' ? 'success' : row.status === 'syncing' ? 'primary' : row.status === 'error' ? 'error' : ['suspended', 'skipped', 'reseed_required', 'source_missing'].includes(row.status) ? 'warning' : 'default'
                          const history = (row.throughput_history ?? []).map(p => ({ ts: new Date(p.timestamp).getTime(), bps: p.bytes_per_sec }))
                          // A warning state keeps its reason on the row, next to
                          // the action it explains. An error's reason lives in the
                          // red status icon's tooltip instead: a truncated red
                          // sentence in the middle of the row said nothing more.
                          const inlineReason = ['skipped', 'reseed_required', 'source_missing'].includes(row.status) && !!row.last_error
                          // The last run's figures would mislead next to a failure.
                          const showFigures = !inlineReason && !(row.status === 'error' && row.last_error)
                          const statusTooltip = row.last_error ? `${t(`siteRecovery.status.${row.status}`)}: ${row.last_error}` : t(`siteRecovery.status.${row.status}`)
                          return (
                            /* One line per guest, built like every other list row
                               in the app: type glyph carrying a state dot, then
                               the identity, then the run figures pushed right.
                               The tooltip names the state, which the dot alone
                               cannot, and carries the error when there is one so
                               nothing is lost by folding the row up. */
                            <Box key={row.vmid} ref={index === 0 ? vmRowRef : undefined} sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1, px: 1.25, py: 0.75, borderBottom: 1, borderColor: 'divider', '&:last-child': { borderBottom: 0 } }}>
                              <Tooltip title={statusTooltip} arrow>
                                <Box
                                  component='span'
                                  role='img'
                                  aria-label={t(`siteRecovery.status.${row.status}`)}
                                  sx={{ position: 'relative', display: 'inline-flex', flexShrink: 0, lineHeight: 0, fontSize: '1.05rem', color: 'text.secondary' }}
                                >
                                  <i className='ri-computer-line' />
                                  <Box
                                    component='span'
                                    sx={{
                                      position: 'absolute', bottom: -1, right: -2, width: 7, height: 7, borderRadius: '50%',
                                      border: '1.5px solid', borderColor: 'background.paper',
                                      bgcolor: color === 'default' ? 'text.disabled' : `${color}.main`,
                                      ...(row.status === 'syncing' ? {
                                        animation: 'srVmPulse 1.4s ease-in-out infinite',
                                        '@keyframes srVmPulse': { '0%, 100%': { opacity: 1 }, '50%': { opacity: 0.35 } },
                                        '@media (prefers-reduced-motion: reduce)': { animation: 'none' }
                                      } : {})
                                    }}
                                  />
                                </Box>
                              </Tooltip>
                              <Typography variant='body2' sx={{ fontWeight: 600, flexShrink: 0 }}>
                                {row.vm_name ? `${row.vmid} · ${row.vm_name}` : `VM ${row.vmid}`}
                              </Typography>
                              <Typography
                                variant='caption'
                                sx={{ flex: 1, px: 1, textAlign: 'center', color: inlineReason ? 'warning.main' : 'text.secondary', minWidth: 0, overflowWrap: 'anywhere', whiteSpace: 'normal' }}
                              >
                                {inlineReason && row.last_error}
                                {showFigures && (
                                  <>
                                    {row.last_sync ? new Date(row.last_sync).toLocaleString() : '—'}
                                    {row.bytes_sent > 0 && ` · ${formatBytes(row.bytes_sent)}`}
                                  </>
                                )}
                              </Typography>
                              {/* Fixed widths keep the sparkline and duration
                                  columns aligned from one row to the next, and
                                  the sparkline's height is reserved on every row
                                  so all rows share the height the list pages by. */}
                              <Box sx={{ width: 80, height: 24, flexShrink: 0, display: 'inline-flex' }}>
                                {history.length >= 2 && (
                                  <Tooltip title={t('siteRecovery.protection.vmBandwidth', { peak: formatBytes(Math.max(...history.map(p => p.bps))) })} arrow>
                                    <Box component='span' data-testid={`vm-sparkline-${row.vmid}`} sx={{ display: 'inline-flex' }}>
                                      <BandwidthSparkline data={history} size='small' />
                                    </Box>
                                  </Tooltip>
                                )}
                              </Box>
                              <Box sx={{ width: 56, flexShrink: 0, display: 'inline-flex', justifyContent: 'flex-end' }}>
                                {row.duration_ms > 0 && (
                                  <Tooltip title={t('siteRecovery.protection.vmSyncDuration')} arrow>
                                    <Box component='span' sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5, color: 'text.secondary' }}>
                                      <i className='ri-timer-line' style={{ fontSize: 14 }} />
                                      <Typography variant='caption'>{formatDuration(Math.round(row.duration_ms / 1000))}</Typography>
                                    </Box>
                                  </Tooltip>
                                )}
                              </Box>
                              {row.status === 'reseed_required' && (
                                <Button size='small' color='warning' disabled={selected.status === 'syncing' || selected.status === 'failed_over' || reseedQueuedVmids.has(row.vmid)} onClick={() => {
                                  setReseedError('')
                                  setReseedGuest({ jobId: selected.id, vmid: row.vmid, name: row.vm_name ? `${row.vmid} · ${row.vm_name}` : `VM ${row.vmid}` })
                                }} sx={{ flexShrink: 0 }}>
                                  {t('siteRecovery.protection.reseed')}
                                </Button>
                              )}
                              <Tooltip title={statusTooltip} arrow>
                                <Box
                                  component='span'
                                  aria-hidden
                                  data-testid={`vm-status-icon-${row.vmid}`}
                                  sx={{
                                    flexShrink: 0, lineHeight: 0, fontSize: '1.05rem',
                                    color: color === 'default' ? 'text.disabled' : `${color}.main`,
                                    ...(row.status === 'syncing' ? {
                                      animation: 'srVmSpin 1.5s linear infinite',
                                      '@keyframes srVmSpin': { '0%': { transform: 'rotate(0deg)' }, '100%': { transform: 'rotate(360deg)' } },
                                      '@media (prefers-reduced-motion: reduce)': { animation: 'none' }
                                    } : {})
                                  }}
                                >
                                  <i className={vmStatusIcon(row.status)} />
                                </Box>
                              </Tooltip>
                            </Box>
                          )
                        })}
                      </Box>
                    {vmStatuses.length > vmRowsPerPage && (
                      <TablePagination
                        component='div'
                        count={vmStatuses.length}
                        page={vmPageShown}
                        rowsPerPage={vmRowsPerPage}
                        rowsPerPageOptions={[vmRowsPerPage]}
                        onPageChange={(_, value) => setVmPage(value)}
                        sx={{ mt: 'auto', '& .MuiTablePagination-toolbar': { minHeight: 40, pl: 1 } }}
                      />
                    )}
                      </Box>
                      </Box>
                    )}
                  </>
                )}

                </Box>
                </NetPanel>
                {!selectedOrphan && <SnapshotsTab key={selected.id} job={selected} connections={connections} vmNamesByConn={vmNamesByConn} />}
                <Box component='details' sx={{ bgcolor: 'background.paper', border: 1, borderColor: 'divider', borderRadius: '10px' }}>
                <summary>{t('siteRecovery.workspace.details')} · {t('siteRecovery.workspace.logs')}</summary>
                <NetPanel title={t('siteRecovery.protection.recentLogs')} icon='file-list-line' action={
              logs && logs.length > 0 && (
                <Tooltip title={copied ? (en ? 'Copied' : '복사했습니다') : (en ? 'Copy logs' : '기록 복사 (원문)')} arrow>
                  <IconButton size='small' onClick={copyLogs} sx={{ p: 0.5 }}>
                    <i className={copied ? 'ri-check-line' : 'ri-file-copy-line'} style={{ fontSize: 14 }} />
                  </IconButton>
                </Tooltip>
               )
                }>
            {logs && logs.length > 0 ? (
              <Box sx={{ overflowWrap: 'anywhere', border: 1, borderColor: 'divider', borderRadius: '3px', px: 1.25, py: 0.5 }}>
                {/* MOAVI: 엔진 기록을 화면 언어 문장으로 (복사는 원문) */}
                {logs.slice(0, 50).map((log, i) => {
                  const { text, kind } = srActivityText(log.message, en)
                  const k = log.level === 'error' ? 'fail' : log.level === 'warning' && kind === 'info' ? 'warn' : kind
                  const st = LOG_STYLE[k]
                  return (
                    <Box key={i} sx={{ display: 'flex', alignItems: 'flex-start', gap: 1, py: 0.6, borderTop: i ? 1 : 0, borderColor: 'divider' }}>
                      <i className={st.icon} style={{ fontSize: 15, color: st.color, marginTop: 1 }} aria-hidden='true' />
                      <Typography variant='caption' sx={{ flex: 1, minWidth: 0, fontSize: '0.75rem', color: k === 'fail' ? 'error.main' : 'text.primary', wordBreak: 'break-word' }}>{text}</Typography>
                      <Typography variant='caption' sx={{ color: 'text.secondary', flexShrink: 0 }} title={new Date(log.created_at).toLocaleString()}>
                        {new Date(log.created_at).toLocaleTimeString(en ? 'en-US' : 'ko-KR', { hour: '2-digit', minute: '2-digit' })}
                      </Typography>
                    </Box>
                  )
                })}
              </Box>
            ) : (
              <Typography variant='caption' sx={{ color: 'text.disabled', fontStyle: 'italic' }}>
                <MT>No logs available</MT>
              </Typography>
            )}
                </NetPanel>
                <NetPanel title={t('siteRecovery.protection.bandwidthHistory')} icon='pulse-line' action={
                  <ToggleButtonGroup size='small' exclusive value={thWindow} onChange={(_, v) => v && setThWindow(v)}
                    sx={{ '& .MuiToggleButton-root': { py: 0.1, px: 1, fontSize: '0.7rem', textTransform: 'none' } }}>
                    {(['1h', '6h', '24h', '7d'] as const).map(w => (
                      <ToggleButton key={w} value={w}>{en ? w : ({ '1h': '1시간', '6h': '6시간', '24h': '24시간', '7d': '7일' } as const)[w]}</ToggleButton>
                    ))}
                  </ToggleButtonGroup>
                }>
                <Box sx={{ p: 1 }}>
                {thLoading && !thSamples ? (
                  <LinearProgress sx={{ mb: 1 }} />
                ) : (thSamples && thSamples.length >= 2) ? (
                  <Box sx={{ width: '100%', height: 170 }}>
                    <ChartContainer>
                      <AreaChart accessibilityLayer data={thSamples.map(s => ({ ts: new Date(s.timestamp).getTime(), bps: s.bytes_per_sec }))} margin={{ top: 16, right: 38, left: 6, bottom: 10 }}>
                        <defs>
                          <linearGradient id='thGrad' x1='0' y1='0' x2='0' y2='1'>
                            <stop offset='0%' stopColor={chartColor} stopOpacity={palette.mode === 'dark' ? 0.52 : 0.36} />
                            <stop offset='100%' stopColor={chartColor} stopOpacity={0.02} />
                          </linearGradient>
                        </defs>
                        {/* MOAVI: 시간·속도 축 */}
                        <CartesianGrid strokeDasharray='3 3' vertical={false} stroke='rgba(128,128,128,0.2)' />
                        <XAxis dataKey='ts' type='number' scale='time' domain={['dataMin', 'dataMax']} minTickGap={36} tick={{ fontSize: 13 }}
                          tickFormatter={v => new Date(Number(v)).toLocaleString(en ? 'en-US' : 'ko-KR', thWindow === '7d' ? { month: 'numeric', day: 'numeric' } : { hour: '2-digit', minute: '2-digit', hour12: false })} />
                        <YAxis domain={[0, 'dataMax']} width={84} tick={{ fontSize: 13 }} tickFormatter={v => `${formatBytes(Number(v))}/s`} />
                        <RTooltip
                          wrapperStyle={{ backgroundColor: 'transparent' }}
                          content={({ active, payload }) => {
                            if (!active || !payload?.[0]) return null
                            const p = payload[0].payload as { ts: number; bps: number }
                            return (
                              <Box sx={{ bgcolor: 'background.paper', border: 1, borderColor: 'divider', borderRadius: '3px', px: 1.25, py: 0.75, boxShadow: 2 }}>
                                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, mb: 0.25 }}>
                                  <i className='ri-speed-line' style={{ fontSize: 14, opacity: 0.7 }} />
                                  <Typography variant='caption' sx={{ fontWeight: 700, fontSize: '0.7rem' }}>
                                    {t('siteRecovery.protection.throughput')}
                                  </Typography>
                                </Box>
                                <Typography variant='caption' sx={{ fontFamily: '"JetBrains Mono", monospace', fontWeight: 600, display: 'block' }}>
                                  {formatBytes(p.bps)}/s
                                </Typography>
                                <Typography variant='caption' sx={{ color: 'text.secondary', display: 'block', fontSize: '0.6rem' }}>
                                  {new Date(p.ts).toLocaleString()}
                                </Typography>
                              </Box>
                            )
                          }}
                        />
                        <Area
                          type='monotone'
                          dataKey='bps'
                          stroke={chartColor}
                          strokeWidth={2}
                          fill='url(#thGrad)'
                          dot={false}
                          isAnimationActive={false}
                        />
                      </AreaChart>
                    </ChartContainer>
                  </Box>
                ) : (
                  <Typography variant='caption' sx={{ color: 'text.disabled', fontStyle: 'italic' }}>
                    {t('siteRecovery.protection.bandwidthHistoryEmpty')}
                  </Typography>
                )}
                </Box>
                </NetPanel>
                </Box>
              </Box>
            </Box>
        </Box>
      ))}

      <Dialog open={!!reseedGuest} onClose={() => { if (!reseedBusy) setReseedGuest(null) }} maxWidth='sm' fullWidth>
        <DialogTitle>{t('siteRecovery.protection.reseedTitle', { guest: reseedGuest?.name || '' })}</DialogTitle>
        <DialogContent>
          <Alert severity='warning'>{t('siteRecovery.protection.reseedWarning')}</Alert>
          {reseedError && <Alert severity='error' sx={{ mt: 2 }}>{reseedError}</Alert>}
        </DialogContent>
        <DialogActions>
          <Button disabled={reseedBusy} onClick={() => setReseedGuest(null)}>{t('common.cancel')}</Button>
          <Button variant='contained' color='warning' disabled={reseedBusy} onClick={confirmReseed}>{t('siteRecovery.protection.reseed')}</Button>
        </DialogActions>
      </Dialog>

      {/* Delete confirmation */}
      <Dialog open={!!confirmDeleteJob} onClose={() => setConfirmDeleteJob(null)} maxWidth='sm' fullWidth>
        <DialogTitle>{t('siteRecovery.protection.deleteConfirmTitle')}</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ py: 2 }}>
            {confirmDeleteJob && (
              <Typography data-testid='replication-delete-target'>
                {t('siteRecovery.protection.deleteConfirmTarget', { name: nameOf(confirmDeleteJob) })}
              </Typography>
            )}
            <Alert severity='warning' sx={{ py: 1.5 }}>
              {t('siteRecovery.protection.deleteConfirmDesc')}
            </Alert>
            <FormControlLabel
              control={<Checkbox checked={purgeSnapshots} onChange={e => setPurgeSnapshots(e.target.checked)} data-testid='replication-delete-purge' />}
              label={
                <Box>
                  <Typography variant='body2' sx={{ fontWeight: 600 }}>{t('siteRecovery.protection.deletePurgeLabel')}</Typography>
                  <Typography variant='caption' color='text.secondary'>
                    {purgeSnapshots ? t('siteRecovery.protection.deletePurgeHint') : t('siteRecovery.protection.deleteOrphansNote')}
                  </Typography>
                </Box>
              }
              sx={{ alignItems: 'flex-start', mx: 0, '& .MuiCheckbox-root': { pt: 0.25 } }}
            />
          </Stack>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setConfirmDeleteJob(null)}>{t('common.cancel')}</Button>
          <Button
            variant='contained' color='error'
            startIcon={<i className='ri-delete-bin-line' />}
            onClick={() => {
              if (confirmDeleteJob) {
                onDeleteJob(confirmDeleteJob.id, purgeSnapshots)
                setConfirmDeleteJob(null)
                closeDrawer()
              }
            }}
          >
            {t('common.delete')}
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  )
}
