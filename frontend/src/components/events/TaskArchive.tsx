'use client'

import { useEffect, useMemo, useState } from 'react'

import Box from '@mui/material/Box'
import Card from '@mui/material/Card'
import CardContent from '@mui/material/CardContent'
import Checkbox from '@mui/material/Checkbox'
import CircularProgress from '@mui/material/CircularProgress'
import InputAdornment from '@mui/material/InputAdornment'
import LinearProgress from '@mui/material/LinearProgress'
import { Button, Dialog, DialogTitle, DialogContent, DialogActions, FormControlLabel } from '@mui/material'
import MenuItem from '@mui/material/MenuItem'
import Skeleton from '@mui/material/Skeleton'
import Stack from '@mui/material/Stack'
import TablePagination from '@mui/material/TablePagination'
import TextField from '@mui/material/TextField'
import Tooltip from '@mui/material/Tooltip'
import Typography from '@mui/material/Typography'
import { alpha, useTheme } from '@mui/material/styles'
import { useLocale, useTranslations } from 'next-intl'

import EmptyState from '@/components/EmptyState'
import TaskDetailDialog from '@/components/TaskDetailDialog'
import TaskHistoryRetention from '@/components/events/TaskHistoryRetention'
import { clockOptions } from '@/components/moavi/operations/Overview'
import { GuestGlyph, NodeGlyph } from '@/components/ui/glyphs'
import { useSWRFetch } from '@/hooks/useSWRFetch'
import { formatDate, formatTime } from '@/lib/i18n/date'
import {
  ARCHIVE_DEFAULT_PAGE_SIZE,
  ARCHIVE_NODE_LIMIT,
  ARCHIVE_PAGE_SIZES,
  TASK_FAMILIES,
  type ArchiveStatus,
  type ArchiveSummary,
  type ArchiveTask,
  type TaskFamily
} from '@/lib/tasks/archive'

type Period = '1h' | '24h' | '7d' | '30d' | 'custom'

const PERIOD_SECONDS: Record<Exclude<Period, 'custom'>, number> = { '1h': 3600, '24h': 86400, '7d': 7 * 86400, '30d': 30 * 86400 }

const FAMILY_ICONS: Record<TaskFamily, string> = {
  power: 'ri-shut-down-line',
  migration: 'ri-arrow-left-right-line',
  ha: 'ri-shield-check-line',
  backup: 'ri-archive-line',
  snapshot: 'ri-camera-line',
  other: 'ri-settings-3-line'
}

const FAMILY_LABEL_KEYS: Record<TaskFamily, string> = {
  power: 'familyPower',
  migration: 'familyMigration',
  ha: 'familyHa',
  backup: 'familyBackup',
  snapshot: 'familySnapshot',
  other: 'familyOther'
}

const ALL = 'all'

// One grid for every row: time, task, target, node, cluster, user, duration,
// status. The text columns share the width in proportion, so the row spans the
// whole card on a wide screen instead of leaving a gap before the duration.
const ROW_COLUMNS = '64px minmax(140px, 1.3fr) minmax(150px, 1.6fr) minmax(90px, 1fr) minmax(90px, 1fr) minmax(110px, 1.3fr) 72px 24px 18px'

// Same height for selects and text fields on one line.
const SMALL_SELECT_SX = { '& .MuiInputBase-input.MuiSelect-select': { minHeight: '1.4375em', lineHeight: '1.4375em' } }

interface ArchiveResponse {
  data: ArchiveTask[]
  meta: {
    total: number
    page: number
    pageSize: number
    truncated: boolean
    /** ProxCenter's own copy of the tasks was read too. */
    history?: boolean
    summary: ArchiveSummary
    unavailable: { connectionName: string; node: string }[]
    connections: { id: string; name: string }[]
    nodes: { connectionId: string; node: string; status: string }[]
  }
}

/** `datetime-local` value of an epoch, in the browser's time zone. */
function toLocalInput(sec: number): string {
  const d = new Date(sec * 1000)
  const pad = (n: number) => String(n).padStart(2, '0')

  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function fromLocalInput(value: string): number | null {
  const ms = new Date(value).getTime()

  return Number.isFinite(ms) ? Math.floor(ms / 1000) : null
}

function useDebounced<T>(value: T, ms: number): T {
  const [debounced, setDebounced] = useState(value)

  useEffect(() => {
    const id = setTimeout(() => setDebounced(value), ms)

    return () => clearTimeout(id)
  }, [value, ms])

  return debounced
}

function dayKey(iso: string): string {
  const d = new Date(iso)

  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`
}

/**
 * The task archive of the Events page (#1225): the history each Proxmox node
 * keeps, not only the latest entries of the cluster feed, filtered by period,
 * task type, status, node and guest.
 */
export default function TaskArchive({ refreshedAt }: Readonly<{ refreshedAt: number }>) {
  const t = useTranslations()
  const locale = useLocale()
  const theme = useTheme()
  const dark = theme.palette.mode === 'dark'
  const dotBorder = theme.palette.background.paper

  const [period, setPeriod] = useState<Period>('24h')
  const [anchor, setAnchor] = useState(() => Math.floor(Date.now() / 1000))
  const [customFrom, setCustomFrom] = useState(() => toLocalInput(Math.floor(Date.now() / 1000) - 86400))
  const [customTo, setCustomTo] = useState(() => toLocalInput(Math.floor(Date.now() / 1000)))
  const [familyOpen, setFamilyOpen] = useState(false)
  const [families, setFamilies] = useState<TaskFamily[]>([...TASK_FAMILIES])
  const [status, setStatus] = useState<ArchiveStatus>('all')
  const [connectionId, setConnectionId] = useState(ALL)
  const [node, setNode] = useState(ALL)
  const [vmid, setVmid] = useState('')
  const [search, setSearch] = useState('')
  const [pageState, setPageState] = useState({ key: '', page: 0 })
  const [seenRefresh, setSeenRefresh] = useState(refreshedAt)
  const [pageSize, setPageSize] = useState<number>(ARCHIVE_DEFAULT_PAGE_SIZE)
  const [selected, setSelected] = useState<(ArchiveTask & { typeLabel: string }) | null>(null)

  const debouncedVmid = useDebounced(vmid.trim(), 400)
  const debouncedSearch = useDebounced(search.trim(), 400)

  // Refresh re-anchors a sliding period on "now" (state adjusted while rendering).
  if (refreshedAt !== seenRefresh) {
    setSeenRefresh(refreshedAt)
    setAnchor(Math.floor(refreshedAt / 1000))
  }

  // Any filter change goes back to the first page: the page is only kept for
  // the filters it was chosen under.
  const filtersKey = JSON.stringify([period, anchor, customFrom, customTo, families, status, connectionId, node, debouncedVmid, debouncedSearch, pageSize])
  const page = pageState.key === filtersKey ? pageState.page : 0
  const setPage = (next: number) => setPageState({ key: filtersKey, page: next })

  const range = useMemo(() => {
    if (period !== 'custom') return { since: anchor - PERIOD_SECONDS[period], until: anchor }

    return { since: fromLocalInput(customFrom), until: fromLocalInput(customTo) }
  }, [period, anchor, customFrom, customTo])

  const rangeValid = range.since !== null && range.until !== null && range.since < range.until

  const url = useMemo(() => {
    if (!rangeValid || families.length === 0) return null
    const params = new URLSearchParams({
      since: String(range.since),
      until: String(range.until),
      families: families.join(','),
      status,
      page: String(page),
      pageSize: String(pageSize)
    })

    if (connectionId !== ALL) params.set('connectionId', connectionId)
    if (node !== ALL) params.set('node', node)
    if (debouncedVmid) params.set('vmid', debouncedVmid)
    if (debouncedSearch) params.set('q', debouncedSearch)

    return `/api/v1/events/archive?${params}`
  }, [rangeValid, range, families, status, page, pageSize, connectionId, node, debouncedVmid, debouncedSearch])

  const { data, error, isLoading, isValidating, mutate } = useSWRFetch<ArchiveResponse>(url, { keepPreviousData: true, revalidateOnFocus: false })

  useEffect(() => {
    // A sliding period refetches through its new anchor; a custom range keeps its key.
    if (refreshedAt > 0 && period === 'custom') void mutate()
  }, [refreshedAt, period, mutate])

  const rows = useMemo(() => (url ? data?.data ?? [] : []), [url, data])
  const meta = url ? data?.meta : undefined
  const summary = meta?.summary
  const connections = meta?.connections ?? []
  const nodeOptions = useMemo(() => {
    const all = meta?.nodes ?? []
    const scoped = connectionId === ALL ? all : all.filter(n => n.connectionId === connectionId)

    return [...new Set(scoped.map(n => n.node))]
  }, [meta, connectionId])

  const days = useMemo(() => {
    const groups: { key: string; date: Date; entries: ArchiveTask[] }[] = []

    for (const row of rows) {
      const key = dayKey(row.ts)
      const last = groups.at(-1)

      if (last?.key === key) last.entries.push(row)
      else groups.push({ key, date: new Date(row.ts), entries: [row] })
    }

    return groups
  }, [rows])

  const typeLabel = (type: string) => {
    const key = `events.taskTypes.${type}`

    return t.has(key) ? t(key) : type
  }

  const allFamilies = families.length === TASK_FAMILIES.length

  // The closed selector: "All", one type with its icon, or the icons of the
  // picked types with their count.
  const renderFamilies = () => {
    if (allFamilies) return t('eventsPage.archive.familyAll')
    if (families.length === 0) return t('eventsPage.archive.familyNone')

    return (
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, minWidth: 0 }}>
        {families.slice(0, 2).map(f => (
          <i key={f} className={FAMILY_ICONS[f]} style={{ fontSize: 15, opacity: 0.75, flexShrink: 0 }} />
        ))}
        <Box component='span' sx={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {families.length === 1
            ? t(`eventsPage.archive.${FAMILY_LABEL_KEYS[families[0]]}`)
            : t('eventsPage.archive.familiesCount', { count: families.length })}
        </Box>
      </Box>
    )
  }

  const statusGlyph = (row: ArchiveTask) => {
    if (row.statusClass === 'running') {
      return (
        <Tooltip title={t('eventsPage.statusRunning')} arrow>
          <Box component='span' role='img' aria-label={t('eventsPage.statusRunning')} sx={{ display: 'inline-flex', width: 24, justifyContent: 'center' }}>
            <CircularProgress size={16} color='info' />
          </Box>
        </Tooltip>
      )
    }

    const glyph = {
      ok: { icon: 'ri-checkbox-circle-fill', color: theme.palette.success.main, label: t('eventsPage.statusOk') },
      warning: { icon: 'ri-error-warning-fill', color: theme.palette.warning.main, label: row.status },
      error: { icon: 'ri-close-circle-fill', color: theme.palette.error.main, label: row.status }
    }[row.statusClass]

    return (
      <Tooltip title={glyph.label} arrow>
        <Box component='span' role='img' aria-label={glyph.label} sx={{ display: 'inline-flex', width: 24, justifyContent: 'center' }}>
          <i className={glyph.icon} style={{ fontSize: 20, color: glyph.color }} />
        </Box>
      </Tooltip>
    )
  }

  const rowTint = (row: ArchiveTask) => {
    if (row.statusClass === 'error') return theme.palette.error.main
    if (row.statusClass === 'warning') return theme.palette.warning.main
    if (row.statusClass === 'running') return theme.palette.info.main

    return null
  }

  const targetCell = (row: ArchiveTask) => {
    if (row.vmid) {
      return (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, minWidth: 0 }}>
          <GuestGlyph type={row.guestType ?? undefined} status={row.guestStatus ?? undefined} dotBorder={dotBorder} />
          <Typography sx={{ fontWeight: 600, fontSize: '0.875rem', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {row.guestName || `VM ${row.vmid}`}
          </Typography>
          <Typography variant='caption' sx={{ color: 'text.secondary', flexShrink: 0 }}>
            ({row.vmid})
          </Typography>
        </Box>
      )
    }

    return (
      <Typography variant='body2' sx={{ color: 'text.secondary', overflow: 'hidden', textOverflow: 'ellipsis' }}>
        {row.entity || t('eventsPage.archive.nodeLevel')}
      </Typography>
    )
  }

  const unavailable = meta?.unavailable ?? []

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
      <Stack direction='row' spacing={2} sx={{ alignItems: 'center', flexWrap: 'wrap', px: 2, pt: 1.5 }}>
        {summary ? <>
          <strong>{t('eventsPage.archive.total')} {summary.total}</strong>
          <span style={{color: 'var(--green)'}}>{t('eventsPage.archive.statusOk')} {summary.ok}</span>
          <span style={{color: 'var(--red)'}}>{t('eventsPage.archive.statusError')} {summary.error}</span>
          <span style={{color: 'var(--amber)'}}>{t('eventsPage.archive.statusWarning')} {summary.warning}</span>
          <span style={{color: 'var(--blue)'}}>{t('eventsPage.statusRunning')} {summary.running}</span>
        </> : <span>{t('opsOverview.missing')}</span>}
        <TaskHistoryRetention />
      </Stack>

      <Card variant='outlined' sx={{ border: 0, boxShadow: 'none', minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden', position: 'relative' }}>
        {isValidating && data && <LinearProgress sx={{ position: 'absolute', top: 0, left: 0, right: 0, height: 2 }} />}
        <CardContent sx={{ flexShrink: 0, pb: 1 }}>
          <Box sx={{
            display: 'flex', flexWrap: 'wrap', gap: 1, alignItems: 'center',
            '& > .MuiTextField-root': { flex: '1 1 115px', minWidth: 0 },
            '& .MuiInputBase-root': { height: 36, fontSize: 13 },
            '& > .MuiTextField-root:has(input[type=datetime-local])': { order: 2, flexBasis: '45%', mt: 1 }
          }}>
            <TextField
              select
              size='small'
              label={t('eventsPage.archive.period')}
              value={period}
              onChange={e => {
                setPeriod(e.target.value as Period)
                setAnchor(Math.floor(Date.now() / 1000))
              }}
              sx={{ minWidth: 170, ...SMALL_SELECT_SX }}
            >
              <MenuItem value='1h'>{t('eventsPage.archive.periodHour')}</MenuItem>
              <MenuItem value='24h'>{t('eventsPage.archive.periodDay')}</MenuItem>
              <MenuItem value='7d'>{t('eventsPage.archive.periodWeek')}</MenuItem>
              <MenuItem value='30d'>{t('eventsPage.archive.periodMonth')}</MenuItem>
              <MenuItem value='custom'>{t('eventsPage.archive.periodCustom')}</MenuItem>
            </TextField>

            {period === 'custom' && (
              <>
                <TextField
                  size='small'
                  type='datetime-local'
                  label={t('eventsPage.archive.from')}
                  value={customFrom}
                  onChange={e => setCustomFrom(e.target.value)}
                  error={!rangeValid}
                  slotProps={{ inputLabel: { shrink: true } }}
                />
                <TextField
                  size='small'
                  type='datetime-local'
                  label={t('eventsPage.archive.to')}
                  value={customTo}
                  onChange={e => setCustomTo(e.target.value)}
                  error={!rangeValid}
                  slotProps={{ inputLabel: { shrink: true } }}
                />
              </>
            )}

            {connections.length > 1 && (
              <TextField
                select
                size='small'
                label={t('eventsPage.archive.cluster')}
                value={connectionId}
                onChange={e => {
                  setConnectionId(e.target.value)
                  setNode(ALL)
                }}
                sx={{ minWidth: 170, ...SMALL_SELECT_SX }}
              >
                <MenuItem value={ALL}>{t('eventsPage.allConnections')}</MenuItem>
                {connections.map(c => (
                  <MenuItem key={c.id} value={c.id}>
                    {c.name}
                  </MenuItem>
                ))}
              </TextField>
            )}

            <TextField
              select
              size='small'
              label={t('eventsPage.archive.node')}
              value={node}
              onChange={e => setNode(e.target.value)}
              sx={{ minWidth: 150, ...SMALL_SELECT_SX }}
            >
              <MenuItem value={ALL}>{t('eventsPage.archive.allNodes')}</MenuItem>
              {node !== ALL && !nodeOptions.includes(node) && <MenuItem value={node}>{node}</MenuItem>}
              {nodeOptions.map(n => (
                <MenuItem key={n} value={n}>
                  {n}
                </MenuItem>
              ))}
            </TextField>

            <TextField
              select
              size='small'
              label={t('eventsPage.archive.status')}
              value={status}
              onChange={e => setStatus(e.target.value as ArchiveStatus)}
              sx={{ minWidth: 150, ...SMALL_SELECT_SX }}
            >
              <MenuItem value='all'>{t('eventsPage.archive.statusAll')}</MenuItem>
              <MenuItem value='ok'>{t('eventsPage.archive.statusOk')}</MenuItem>
              <MenuItem value='warning'>{t('eventsPage.archive.statusWarning')}</MenuItem>
              <MenuItem value='error'>{t('eventsPage.archive.statusError')}</MenuItem>
              <MenuItem value='running'>{t('eventsPage.statusRunning')}</MenuItem>
            </TextField>

            <Button variant='outlined' size='small' aria-haspopup='dialog' aria-label={t('eventsPage.archive.families')}
              sx={{ height: 36, maxWidth: 210, gap: 1 }} onClick={() => setFamilyOpen(true)}>
              {t('eventsPage.archive.families')} · {renderFamilies()}
            </Button>
            <Dialog open={familyOpen} onClose={() => setFamilyOpen(false)} fullWidth maxWidth='xs'>
              <DialogTitle>{t('eventsPage.archive.families')}</DialogTitle>
              <DialogContent sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr' }}>
                <FormControlLabel label={t('eventsPage.archive.familyAll')} sx={{ gridColumn: '1 / -1' }}
                  control={<Checkbox checked={allFamilies} indeterminate={!allFamilies && families.length > 0}
                    onChange={() => setFamilies(allFamilies ? [] : [...TASK_FAMILIES])} />} />
                {TASK_FAMILIES.map(family => (
                  <FormControlLabel key={family} label={t('eventsPage.archive.' + FAMILY_LABEL_KEYS[family])}
                    control={<Checkbox checked={families.includes(family)} onChange={(_, checked) =>
                      setFamilies(TASK_FAMILIES.filter(f => f === family ? checked : families.includes(f)))} />} />
                ))}
              </DialogContent>
              <DialogActions><Button variant='contained' onClick={() => setFamilyOpen(false)}>{t('common.close')}</Button></DialogActions>
            </Dialog>

            <TextField
              size='small'
              label={t('eventsPage.archive.vmid')}
              value={vmid}
              onChange={e => setVmid(e.target.value.replace(/\D/g, ''))}
              sx={{ width: 110 }}
              slotProps={{ htmlInput: { inputMode: 'numeric' } }}
            />

            <TextField
              size='small'
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder={t('eventsPage.archive.search')}
              sx={{ minWidth: 220, flex: 1 }}
              slotProps={{
                htmlInput: { 'aria-label': t('eventsPage.archive.search') },
                input: {
                  startAdornment: (
                    <InputAdornment position='start'>
                      <i className='ri-search-line' style={{ fontSize: 18, opacity: 0.6 }} />
                    </InputAdornment>
                  )
                }
              }}
            />

          </Box>

          {!rangeValid && <Typography color='error' variant='body2'>{t('opsOverview.invalidRange')}</Typography>}
          {(unavailable.length > 0 || meta?.truncated) && (
            <Stack spacing={0.5} sx={{ mt: 1 }}>
              {unavailable.length > 0 && (
                <Typography variant='caption' sx={{ display: 'flex', alignItems: 'center', gap: 0.5, color: 'warning.main' }}>
                  <i className='ri-error-warning-line' style={{ fontSize: 14 }} />
                  {t(meta?.history ? 'eventsPage.archive.unavailableHistory' : 'eventsPage.archive.unavailable', {
                    nodes: unavailable.map(u => (u.node ? `${u.node} (${u.connectionName})` : u.connectionName)).join(', ')
                  })}
                </Typography>
              )}
              {meta?.truncated && (
                <Typography variant='caption' sx={{ display: 'flex', alignItems: 'center', gap: 0.5, color: 'warning.main' }}>
                  <i className='ri-error-warning-line' style={{ fontSize: 14 }} />
                  {t('eventsPage.archive.truncated', { limit: ARCHIVE_NODE_LIMIT })}
                </Typography>
              )}
            </Stack>
          )}
        </CardContent>

        <Box>
          <Box sx={{ px: 2, pb: 1 }}>
            {error && (
              <Typography variant='body2' color='error' sx={{ py: 2 }}>
                {t('common.error')}: {error.message}
              </Typography>
            )}
            {!error && isLoading && !data && (
              <Stack spacing={1}>
                {[1, 2, 3, 4, 5].map(i => (
                  <Skeleton key={i} height={40} />
                ))}
              </Stack>
            )}
            {!error && !isLoading && rows.length === 0 && (
              <EmptyState icon='ri-history-line' title={t('eventsPage.archive.noMatch')} description={t('eventsPage.archive.noMatchDesc')} size='medium' />
            )}
            {!error && rows.length > 0 && (
              <Stack spacing={2}>
                {days.map(day => (
                  <Box key={day.key}>
                    <Typography
                      variant='caption'
                      sx={{ display: 'block', mb: 1, fontWeight: 600, letterSpacing: 0.4, textTransform: 'uppercase', color: 'var(--mui-palette-text-secondary)' }}
                    >
                      {formatDate(day.date, locale, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
                    </Typography>
                    <Stack spacing={0.75}>
                      {day.entries.map(row => {
                        const tint = rowTint(row)
                        const label = typeLabel(row.type)

                        return (
                          <Box
                            key={row.id}
                            role='button'
                            tabIndex={0}
                            onClick={() => setSelected({ ...row, typeLabel: label })}
                            onKeyDown={e => {
                              if (e.key === 'Enter') setSelected({ ...row, typeLabel: label })
                            }}
                            sx={{
                              display: 'grid',
                              gridTemplateColumns: { xs: 'repeat(2, minmax(0, 1fr))', lg: ROW_COLUMNS },
                              columnGap: 2,
                              alignItems: 'center',
                              py: 0.75,
                              px: 2,
                              borderRadius: 1,
                              border: '1px solid',
                              borderColor: tint ? alpha(tint, 0.4) : 'divider',
                              bgcolor: tint ? alpha(tint, 0.03) : 'transparent',
                              whiteSpace: 'nowrap',
                              cursor: 'pointer',
                              '&:hover': { bgcolor: 'action.hover' }
                            }}
                          >
                            <Typography variant='body2' sx={{ fontWeight: 600 }}>
                              {formatTime(new Date(row.ts), locale, { ...clockOptions(locale), hour: '2-digit', minute: '2-digit' })}
                            </Typography>

                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, minWidth: 0 }}>
                              <i className={FAMILY_ICONS[row.family]} style={{ fontSize: 16, opacity: 0.7, flexShrink: 0 }} />
                              <Typography variant='body2' sx={{ fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                {label}
                              </Typography>
                            </Box>

                            {targetCell(row)}

                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, minWidth: 0 }}>
                              <NodeGlyph status={row.nodeStatus ?? undefined} dark={dark} dotBorder={dotBorder} />
                              <Typography sx={{ fontSize: '0.8125rem', fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                {row.node}
                              </Typography>
                              {row.fromHistory && (
                                <Tooltip title={t('eventsPage.archive.fromHistory')} arrow>
                                  <Box component='span' role='img' aria-label={t('eventsPage.archive.fromHistory')} sx={{ display: 'inline-flex', flexShrink: 0 }}>
                                    <i className='ri-database-2-line' style={{ fontSize: 14, opacity: 0.6 }} />
                                  </Box>
                                </Tooltip>
                              )}
                            </Box>

                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, minWidth: 0 }}>
                              <i className='ri-server-line' style={{ fontSize: '0.9286rem', opacity: 0.6, flexShrink: 0 }} />
                              <Typography variant='caption' sx={{ color: 'text.secondary', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                {row.connectionName}
                              </Typography>
                            </Box>

                            <Typography variant='body2' sx={{ color: 'text.secondary', overflow: 'hidden', textOverflow: 'ellipsis', minWidth: 0 }}>
                              {row.initiatedBy?.email ? `${row.initiatedBy.email} (${row.user})` : row.user}
                            </Typography>

                            <Typography variant='body2' sx={{ textAlign: 'right', color: 'text.secondary' }}>
                              {row.duration}
                            </Typography>

                            {statusGlyph(row)}
                            <i className='ri-arrow-right-s-line' />
                          </Box>
                        )
                      })}
                    </Stack>
                  </Box>
                ))}
              </Stack>
            )}
          </Box>
        </Box>

        {(meta?.total ?? 0) > ARCHIVE_PAGE_SIZES[0] && (
          <TablePagination
            component='div'
            count={meta?.total ?? 0}
            page={meta?.page ?? page}
            onPageChange={(_, p) => setPage(p)}
            rowsPerPage={pageSize}
            onRowsPerPageChange={e => setPageSize(Number.parseInt(e.target.value, 10))}
            rowsPerPageOptions={[...ARCHIVE_PAGE_SIZES]}
            labelRowsPerPage={t('common.rowsPerPage')}
            labelDisplayedRows={({ from, to, count }) => t('eventsPage.archive.displayedRows', { from, to, count })}
            sx={{ flexShrink: 0, borderTop: '1px solid', borderColor: 'divider' }}
          />
        )}
      </Card>

      <TaskDetailDialog open={selected !== null} task={selected} onClose={() => setSelected(null)} />
    </Box>
  )
}
