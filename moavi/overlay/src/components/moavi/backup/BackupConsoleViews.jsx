'use client'

// MOAVI 백업 콘솔의 목록 보기: 작업 목록 · 실행 기록(최근 24시간·실행 중·전체 이력) · 실행 상세 · 보호된 VM · 데이터스토어
//  동작은 MoaviBackupConsole.jsx 의 상단 동작 모음에서, 여기는 표시와 선택만
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/backup/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useEffect, useMemo, useState } from 'react'

import { useLocale } from 'next-intl'
import {
  Alert, Box, Button, Chip, InputAdornment, LinearProgress, MenuItem, Select, Table, TableBody, TableCell, TableContainer, TableHead, TablePagination,
  TableRow, TextField, Tooltip, Typography,
} from '@mui/material'

import { RunTaskDetail } from '@/app/(dashboard)/operations/backups/BackupJobRunsDrawer'
import { formatDurationSec } from '@/lib/backups/runDisplay'
import { formatDateTime } from '@/lib/i18n/date'
import { storeEfficiency, vmLatestBackup } from '@/lib/moavi/backupConsole'
import { formatBytes } from '@/utils/format'

import { dedupLabel, useBackupText } from './text'

const STATUS_COLOR = { ok: 'success', warning: 'warning', failed: 'error', running: 'info' }
const ROW_SX = { cursor: 'pointer' }
const CELL_NOWRAP = { whiteSpace: 'nowrap' }

export function useDateFormat() {
  const locale = useLocale()

  return epoch => (epoch ? formatDateTime(epoch * 1000, locale, { dateStyle: 'short', timeStyle: 'short' }) : '—')
}

export function StatusChip({ status, reason }) {
  const tx = useBackupText()

  if (!status) return <Typography variant='body2' sx={{ color: 'text.secondary' }}>{tx('st_none')}</Typography>
  const chip = <Chip size='small' color={STATUS_COLOR[status]} variant={status === 'ok' ? 'outlined' : 'filled'} label={tx(`st_${status}`)} />

  return reason ? <Tooltip title={reason}><span>{chip}</span></Tooltip> : chip
}

function FilterBar({ search, onSearch, children }) {
  const tx = useBackupText()

  return (
    <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', alignItems: 'center', mb: 1 }}>
      <TextField
        size='small'
        placeholder={tx('search')}
        value={search}
        onChange={e => onSearch(e.target.value)}
        slotProps={{ input: { startAdornment: <InputAdornment position='start'><i className='ri-search-line' /></InputAdornment> } }}
        sx={{ width: 220 }}
      />
      {children}
    </Box>
  )
}

const SMALL_SELECT_SX = { minWidth: 140, '& .MuiInputBase-input.MuiSelect-select': { minHeight: '1.4375em', lineHeight: '1.4375em' } }

/* ---------------- 작업 목록 ---------------- */

export function JobsTable({ jobs, loading, selectedKey, onSelect }) {
  const tx = useBackupText()
  const fmt = useDateFormat()
  const [search, setSearch] = useState('')
  const [type, setType] = useState('all')
  const types = useMemo(() => Array.from(new Set(jobs.map(j => j.type))), [jobs])
  const rows = useMemo(() => {
    const q = search.trim().toLowerCase()

    return jobs.filter(j => (type === 'all' || j.type === type)
      && (!q || `${j.name} ${j.id} ${j.target} ${j.connName}`.toLowerCase().includes(q)))
  }, [jobs, search, type])

  return (
    <Box>
      <FilterBar search={search} onSearch={setSearch}>
        <Select size='small' value={type} onChange={e => setType(e.target.value)} sx={SMALL_SELECT_SX}>
          <MenuItem value='all'>{tx('allTypes')}</MenuItem>
          {types.map(v => <MenuItem key={v} value={v}>{tx(`type_${v}`)}</MenuItem>)}
        </Select>
      </FilterBar>
      <TableContainer sx={{ border: 1, borderColor: 'divider', borderRadius: 1, maxHeight: 360 }}>
        <Box sx={{ height: 3 }}>{loading && <LinearProgress />}</Box>
        <Table size='small' stickyHeader aria-label={tx('navJobs')} sx={{ minWidth: 760 }}>
          <TableHead>
            <TableRow>
              <TableCell>{tx('colName')}</TableCell>
              <TableCell>{tx('colType')}</TableCell>
              <TableCell>{tx('colState')}</TableCell>
              <TableCell>{tx('colLast')}</TableCell>
              <TableCell>{tx('colLastAt')}</TableCell>
              <TableCell>{tx('colNext')}</TableCell>
              <TableCell>{tx('colTarget')}</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {rows.map(j => {
              let state = j.enabled ? tx('idle') : tx('off')

              if (j.running) state = tx('st_running')

              return (
                <TableRow key={j.key} hover selected={j.key === selectedKey} onClick={() => onSelect(j.key)} sx={ROW_SX}>
                  <TableCell sx={{ maxWidth: 280 }}>
                    <Typography variant='body2' noWrap sx={{ fontWeight: 600 }}>{j.name}</Typography>
                    <Typography variant='caption' noWrap sx={{ display: 'block', color: 'text.secondary' }}>{j.connName}</Typography>
                  </TableCell>
                  <TableCell sx={CELL_NOWRAP}>{tx(`type_${j.type}`)}</TableCell>
                  <TableCell sx={{ ...CELL_NOWRAP, color: j.enabled ? undefined : 'text.secondary' }}>{state}</TableCell>
                  <TableCell><StatusChip status={j.lastStatus ?? (j.running ? 'running' : null)} reason={j.lastReason} /></TableCell>
                  <TableCell sx={CELL_NOWRAP}>{fmt(j.lastAt)}</TableCell>
                  <TableCell sx={CELL_NOWRAP}>{j.enabled ? fmt(j.nextRun) : '—'}</TableCell>
                  <TableCell sx={CELL_NOWRAP}>{j.target || '—'}</TableCell>
                </TableRow>
              )
            })}
            {!loading && rows.length === 0 && (
              <TableRow><TableCell colSpan={7} sx={{ textAlign: 'center', py: 4, color: 'text.secondary' }}>{tx('noJobs')}</TableCell></TableRow>
            )}
          </TableBody>
        </Table>
      </TableContainer>
    </Box>
  )
}

/* ---------------- 실행 기록 ---------------- */

const PAGE_SIZES = [25, 50, 100]

export function SessionsTable({ sessions, loading, selectedKey, onSelect, showStatusFilter = false, header = null }) {
  const tx = useBackupText()
  const fmt = useDateFormat()
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('all')
  const [conn, setConn] = useState('all')
  const [page, setPage] = useState(0)
  const [pageSize, setPageSize] = useState(PAGE_SIZES[0])
  const conns = useMemo(() => Array.from(new Map(sessions.map(s => [s.connId, s.connName])).entries()), [sessions])
  const rows = useMemo(() => {
    const q = search.trim().toLowerCase()

    return sessions.filter(s => (status === 'all' || s.status === status)
      && (conn === 'all' || s.connId === conn)
      && (!q || `${s.name} ${s.connName}`.toLowerCase().includes(q)))
  }, [sessions, search, status, conn])

  useEffect(() => setPage(0), [search, status, conn, sessions.length])

  return (
    <Box>
      {header}
      <FilterBar search={search} onSearch={setSearch}>
        {showStatusFilter && (
          <Select size='small' value={status} onChange={e => setStatus(e.target.value)} sx={SMALL_SELECT_SX}>
            <MenuItem value='all'>{tx('allStatus')}</MenuItem>
            {['ok', 'warning', 'failed', 'running'].map(v => <MenuItem key={v} value={v}>{tx(`st_${v}`)}</MenuItem>)}
          </Select>
        )}
        {conns.length > 1 && (
          <Select size='small' value={conn} onChange={e => setConn(e.target.value)} sx={SMALL_SELECT_SX}>
            <MenuItem value='all'>{tx('allClusters')}</MenuItem>
            {conns.map(([id, name]) => <MenuItem key={id} value={id}>{name}</MenuItem>)}
          </Select>
        )}
      </FilterBar>
      <Box sx={{ border: 1, borderColor: 'divider', borderRadius: 1 }}>
        <TableContainer sx={{ maxHeight: 400 }}>
          <Box sx={{ height: 3 }}>{loading && <LinearProgress />}</Box>
          <Table size='small' stickyHeader aria-label={tx('navHistory')} sx={{ minWidth: 760 }}>
            <TableHead>
              <TableRow>
                <TableCell>{tx('colStart')}</TableCell>
                <TableCell>{tx('colName')}</TableCell>
                <TableCell>{tx('colType')}</TableCell>
                <TableCell>{tx('colCluster')}</TableCell>
                <TableCell>{tx('colDuration')}</TableCell>
                <TableCell>{tx('colVms')}</TableCell>
                <TableCell>{tx('colResult')}</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {rows.slice(page * pageSize, (page + 1) * pageSize).map(s => (
                <TableRow key={s.key} hover selected={s.key === selectedKey} onClick={() => onSelect(s.key)} sx={ROW_SX}>
                  <TableCell sx={CELL_NOWRAP}>{fmt(s.start)}</TableCell>
                  <TableCell sx={{ maxWidth: 260 }}><Typography variant='body2' noWrap>{s.name}</Typography></TableCell>
                  <TableCell sx={CELL_NOWRAP}>{s.manual ? tx('manualBackup') : tx(`type_${s.type}`)}</TableCell>
                  <TableCell sx={{ maxWidth: 180 }}><Typography variant='body2' noWrap>{s.connName}</Typography></TableCell>
                  <TableCell sx={CELL_NOWRAP}>{formatDurationSec(s.durationSec)}</TableCell>
                  <TableCell sx={CELL_NOWRAP}>{s.total ? (s.failed ? `${s.total - s.failed}/${s.total}` : s.total) : '—'}</TableCell>
                  <TableCell><StatusChip status={s.status} reason={s.reason} /></TableCell>
                </TableRow>
              ))}
              {!loading && rows.length === 0 && (
                <TableRow><TableCell colSpan={7} sx={{ textAlign: 'center', py: 4, color: 'text.secondary' }}>{tx('noSessions')}</TableCell></TableRow>
              )}
            </TableBody>
          </Table>
        </TableContainer>
        {rows.length > PAGE_SIZES[0] && (
          <TablePagination
            component='div'
            count={rows.length}
            page={page}
            rowsPerPage={pageSize}
            rowsPerPageOptions={PAGE_SIZES}
            onPageChange={(_, p) => setPage(p)}
            onRowsPerPageChange={e => { setPageSize(Number(e.target.value)); setPage(0) }}
          />
        )}
      </Box>
    </Box>
  )
}

/* ---------------- 실행 상세 ---------------- */

function PbsTaskLog({ session }) {
  const tx = useBackupText()
  const [lines, setLines] = useState(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let cancelled = false

    setLines(null)
    setFailed(false)
    fetch(`/api/v1/pbs/${encodeURIComponent(session.connId)}/tasks/${encodeURIComponent(session.upid)}/log`, { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then(j => { if (!cancelled) setLines(j?.data?.log || []) })
      .catch(() => { if (!cancelled) setFailed(true) })

    return () => { cancelled = true }
  }, [session.connId, session.upid])

  if (failed) return <Alert severity='warning'>{tx('logLoadError')}</Alert>
  if (!lines) return <LinearProgress />
  if (lines.length === 0) return <Alert severity='info'>{tx('noLog')}</Alert>

  return (
    <Box component='pre' sx={{ m: 0, p: 1.5, maxHeight: 260, overflow: 'auto', fontSize: 12, fontFamily: 'monospace', bgcolor: 'action.hover', borderRadius: 1, whiteSpace: 'pre-wrap' }}>
      {lines.map(l => l?.t ?? '').join('\n')}
    </Box>
  )
}

function PveRunBody({ session, days }) {
  const tx = useBackupText()
  const fmt = useDateFormat()
  const tasks = session.run?.tasks || []
  const [upid, setUpid] = useState(null)
  const firstWithLog = tasks.find(t => !t.logUnavailable)?.upid ?? null
  const chosen = tasks.find(t => t.upid === (upid ?? firstWithLog))

  useEffect(() => setUpid(null), [session.key])

  return (
    <Box>
      <TableContainer sx={{ maxHeight: 180, border: 1, borderColor: 'divider', borderRadius: 1, mb: 1.5 }}>
        <Table size='small' stickyHeader>
          <TableHead>
            <TableRow>
              <TableCell>{tx('colNode')}</TableCell>
              <TableCell>{tx('colStart')}</TableCell>
              <TableCell>{tx('colEnd')}</TableCell>
              <TableCell>{tx('colVms')}</TableCell>
              <TableCell>{tx('colResult')}</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {tasks.map(task => {
              let status = 'failed'

              if (task.status === 'OK') status = 'ok'
              else if (task.status === 'running') status = 'running'
              else if (/^WARN/i.test(task.status || '')) status = 'warning'

              return (
                <TableRow key={task.upid} hover selected={task.upid === chosen?.upid} onClick={() => setUpid(task.upid)} sx={ROW_SX}>
                  <TableCell>{task.node}</TableCell>
                  <TableCell sx={CELL_NOWRAP}>{fmt(task.start)}</TableCell>
                  <TableCell sx={CELL_NOWRAP}>{fmt(task.end)}</TableCell>
                  <TableCell>{task.vmids?.length ?? '—'}</TableCell>
                  <TableCell><StatusChip status={status} reason={status === 'ok' ? '' : task.status} /></TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </TableContainer>
      {chosen
        ? <RunTaskDetail key={chosen.upid} connectionId={session.connId} task={chosen} days={days} />
        : <Typography variant='body2' sx={{ color: 'text.secondary' }}>{tx('noLog')}</Typography>}
    </Box>
  )
}

/** 선택한 실행 하나의 요약과 VM별 결과. runs 가 있으면 다른 실행으로 바꿔 볼 수 있음 */
export function RunDetailPanel({ session, runs = [], onPickRun, days = 30, emptyText }) {
  const tx = useBackupText()
  const fmt = useDateFormat()

  return (
    <Box sx={{ border: 1, borderColor: 'divider', borderRadius: 1, p: 1.5 }} aria-label={tx('detailTitle')}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap', mb: session ? 1 : 0 }}>
        <Typography variant='subtitle2'>{session ? session.name : tx('detailTitle')}</Typography>
        {session && <StatusChip status={session.status} reason={session.reason} />}
        {session && <Typography variant='body2' sx={{ color: 'text.secondary' }}>{fmt(session.start)} · {tx('colDuration')} {formatDurationSec(session.durationSec)}</Typography>}
        {session?.total ? (
          <Typography variant='body2' sx={{ color: 'text.secondary' }}>
            {tx('colVms')} {session.total}{tx('vmUnit')} · {tx('st_failed')} {session.failed ?? 0}
          </Typography>
        ) : null}
        <Box sx={{ flex: 1 }} />
        {runs.length > 1 && (
          <Select size='small' value={session?.key ?? ''} onChange={e => onPickRun?.(e.target.value)} sx={{ minWidth: 240, ...SMALL_SELECT_SX }} aria-label={tx('recentRuns')}>
            {runs.slice(0, 30).map(r => <MenuItem key={r.key} value={r.key}>{fmt(r.start)} · {tx(`st_${r.status}`)}</MenuItem>)}
          </Select>
        )}
      </Box>
      {!session && <Typography variant='body2' sx={{ color: 'text.secondary', mt: 0.5 }}>{emptyText || tx('detailHint')}</Typography>}
      {session?.source === 'pve' && <PveRunBody session={session} days={days} />}
      {session?.source === 'pbs' && <PbsTaskLog session={session} />}
    </Box>
  )
}

/* ---------------- 보호된 VM ---------------- */

export function ProtectedTable({ rows, loading, jobs, overview = [], pve = {}, latest }) {
  const tx = useBackupText()
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(0)
  const [pageSize, setPageSize] = useState(PAGE_SIZES[0])
  const jobByKey = useMemo(() => new Map(jobs.map(j => [j.key, j])), [jobs])
  const pveStorages = useMemo(() => Object.fromEntries(Object.entries(pve || {}).map(([id, v]) => [id, v.storages || []])), [pve])
  const shown = useMemo(() => {
    const q = search.trim().toLowerCase()

    return rows.filter(r => !q || `${r.vmid} ${r.name} ${r.connName || ''} ${r.node}`.toLowerCase().includes(q))
  }, [rows, search])

  useEffect(() => setPage(0), [search])

  return (
    <Box>
      <Alert severity='info' variant='outlined' sx={{ mb: 1 }}>{tx('protectedHint')}</Alert>
      <Typography variant='caption' component='p' sx={{ color: 'text.secondary', mb: 1 }}>{tx('protectedSizeHint')}</Typography>
      <FilterBar search={search} onSearch={setSearch} />
      <Box sx={{ border: 1, borderColor: 'divider', borderRadius: 1 }}>
        <TableContainer sx={{ maxHeight: 560 }}>
          <Box sx={{ height: 3 }}>{loading && <LinearProgress />}</Box>
          <Table size='small' stickyHeader aria-label={tx('navProtected')} sx={{ minWidth: 920 }}>
            <TableHead>
              <TableRow>
                <TableCell>{tx('colVm')}</TableCell>
                <TableCell>{tx('colCluster')}</TableCell>
                <TableCell>{tx('colNode')}</TableCell>
                <TableCell>{tx('colJobs')}</TableCell>
                <TableCell>{tx('colLast')}</TableCell>
                <TableCell>{tx('colBackupSize')}</TableCell>
                <TableCell>{tx('colDedup')}</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {shown.slice(page * pageSize, (page + 1) * pageSize).map(r => {
                const backup = latest ? vmLatestBackup(r, jobByKey, pveStorages, overview, latest) : null
                const covering = r.jobIds.map(id => jobByKey.get(`pve:${r.connId}:${id}`)).filter(Boolean)
                const worst = covering.find(j => j.lastStatus === 'failed') || covering.find(j => j.lastStatus === 'warning') || covering[0]

                return (
                  <TableRow key={`${r.connId}:${r.vmid}`} hover>
                    <TableCell><Typography variant='body2' noWrap sx={{ maxWidth: 260 }}>{r.vmid} · {r.name}</Typography></TableCell>
                    <TableCell><Typography variant='body2' noWrap sx={{ maxWidth: 200 }}>{r.connName || r.connId}</Typography></TableCell>
                    <TableCell sx={CELL_NOWRAP}>{r.node}</TableCell>
                    <TableCell><Typography variant='body2' noWrap sx={{ maxWidth: 260 }}>{covering.map(j => j.name).join(', ') || '—'}</Typography></TableCell>
                    <TableCell><StatusChip status={worst?.lastStatus ?? null} reason={worst?.lastReason} /></TableCell>
                    <TableCell sx={CELL_NOWRAP}>{backup ? formatBytes(backup.size) : '—'}</TableCell>
                    <TableCell sx={CELL_NOWRAP} title={tx('dsDedupHint')}>{dedupLabel(backup?.efficiency, tx)}</TableCell>
                  </TableRow>
                )
              })}
              {!loading && shown.length === 0 && (
                <TableRow><TableCell colSpan={7} sx={{ textAlign: 'center', py: 4, color: 'text.secondary' }}>{tx('noProtected')}</TableCell></TableRow>
              )}
            </TableBody>
          </Table>
        </TableContainer>
        {shown.length > PAGE_SIZES[0] && (
          <TablePagination
            component='div'
            count={shown.length}
            page={page}
            rowsPerPage={pageSize}
            rowsPerPageOptions={PAGE_SIZES}
            onPageChange={(_, p) => setPage(p)}
            onRowsPerPageChange={e => { setPageSize(Number(e.target.value)); setPage(0) }}
          />
        )}
      </Box>
    </Box>
  )
}

/* ---------------- 데이터스토어 ---------------- */

export function DatastoresTable({ datastores = [], onRunGc, onEditGc, onEdit, busy }) {
  const tx = useBackupText()
  const fmt = useDateFormat()

  return (
    <TableContainer sx={{ border: 1, borderColor: 'divider', borderRadius: 1 }}>
      <Table size='small' aria-label={tx('dsTitle')} sx={{ minWidth: 960 }}>
        <TableHead>
          <TableRow>
            <TableCell>{tx('dsName')}</TableCell>
            <TableCell>{tx('dsTotal')}</TableCell>
            <TableCell>{tx('dsUsed')}</TableCell>
            <TableCell>{tx('dsFree')}</TableCell>
            <TableCell sx={{ width: 200 }}>{tx('dsUsage')}</TableCell>
            <TableCell>{tx('dsDedup')}</TableCell>
            <TableCell>{tx('dsGroups')}</TableCell>
            <TableCell>{tx('dsGc')}</TableCell>
            {(onRunGc || onEditGc || onEdit) && <TableCell align='right'>{tx('dsActions')}</TableCell>}
          </TableRow>
        </TableHead>
        <TableBody>
          {datastores.map(ds => {
            const pct = ds.usagePercent || 0
            const efficiency = storeEfficiency(ds.gcStatus)
            let color = 'primary'

            if (pct > 90) color = 'error'
            else if (pct > 75) color = 'warning'

            return (
              <TableRow key={ds.name} hover>
                <TableCell>
                  <Typography variant='body2' sx={{ fontWeight: 600 }}>{ds.name}</Typography>
                  {ds.comment && <Typography variant='caption' sx={{ color: 'text.secondary' }}>{ds.comment}</Typography>}
                </TableCell>
                <TableCell sx={CELL_NOWRAP}>{formatBytes(ds.total || 0)}</TableCell>
                <TableCell sx={CELL_NOWRAP}>{formatBytes(ds.used || 0)}</TableCell>
                <TableCell sx={CELL_NOWRAP}>{formatBytes(ds.available || 0)}</TableCell>
                <TableCell>
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                    <LinearProgress variant='determinate' value={Math.min(pct, 100)} color={color} sx={{ flex: 1, height: 6, borderRadius: 1 }} />
                    <Typography variant='caption'>{pct}%</Typography>
                  </Box>
                </TableCell>
                <TableCell sx={CELL_NOWRAP} title={efficiency ? tx('dsDedupHint') : tx('dsDedupNone')}>
                  <Typography variant='body2' sx={{ fontWeight: efficiency ? 600 : 400 }}>{dedupLabel(efficiency, tx)}</Typography>
                  {efficiency && <Typography variant='caption' sx={{ color: 'text.secondary' }}>{tx('dsDedupNote', { original: formatBytes(efficiency.original), disk: formatBytes(efficiency.disk) })}</Typography>}
                </TableCell>
                <TableCell sx={CELL_NOWRAP}>VM {ds.vmCount ?? 0} · CT {ds.ctCount ?? 0}</TableCell>
                <TableCell sx={CELL_NOWRAP}>{fmt(ds.gcStatus?.['last-run-endtime'] ?? null)}</TableCell>
                {(onRunGc || onEditGc || onEdit) && (
                  <TableCell align='right' sx={CELL_NOWRAP}>
                    {onRunGc && <Button size='small' startIcon={<i className='ri-play-line' />} disabled={busy} onClick={() => onRunGc(ds.name)}>{tx('dsRunGc')}</Button>}
                    {onEditGc && <Button size='small' startIcon={<i className='ri-calendar-schedule-line' />} disabled={busy} onClick={() => onEditGc(ds.name)}>{tx('dsGcSchedule')}</Button>}
                    {onEdit && <Button size='small' startIcon={<i className='ri-edit-line' />} disabled={busy} onClick={() => onEdit(ds)}>{tx('dsEdit')}</Button>}
                  </TableCell>
                )}
              </TableRow>
            )
          })}
          {datastores.length === 0 && (
            <TableRow><TableCell colSpan={9} sx={{ textAlign: 'center', py: 3, color: 'text.secondary' }}>{tx('noDatastore')}</TableCell></TableRow>
          )}
        </TableBody>
      </Table>
    </TableContainer>
  )
}
