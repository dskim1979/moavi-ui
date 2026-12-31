'use client'

import { useEffect, useMemo, useState } from 'react'

import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useLocale, useTranslations } from 'next-intl'

import {
  Alert,
  Box,
  Button,
  Chip,
  Tooltip,
  Typography
} from '@mui/material'
import { Choice, Header, Highlights, Overview, Panel, Summary, clockOptions, reveal } from '@/components/moavi/operations/Overview'
import EventTrend from '@/components/moavi/operations/EventTrend'
import OperationsGrid from '@/components/moavi/operations/OperationsGrid'

import { usePageTitle } from '@/contexts/PageTitleContext'
import { useLicense } from '@/contexts/LicenseContext'
import { useSWRFetch } from '@/hooks/useSWRFetch'
import { useRefreshInterval } from '@/hooks/useRefreshInterval'

import TaskDetailDialog from '@/components/TaskDetailDialog'
import TaskArchive from '@/components/events/TaskArchive'
import { CardsSkeleton } from '@/components/skeletons'

/* --------------------------------
   Helpers
-------------------------------- */

function timeAgo(date, t) {
  const now = new Date()
  const past = new Date(date)
  const diff = Math.floor((now - past) / 1000)

  if (diff < 60) return t('eventsPage.aFewSecondsAgo')
  if (diff < 3600) return t('eventsPage.minutesAgo', { count: Math.floor(diff / 60) })
  if (diff < 86400) return t('eventsPage.hoursAgo', { count: Math.floor(diff / 3600) })

return t('eventsPage.daysAgo', { count: Math.floor(diff / 86400) })
}

function formatTaskType(type, t) {
  // PVE task types are open-ended (pve-ha-lrm, vzdump, qmstart, vncproxy, …)
  // — we only translate the common ones in messages.events.taskTypes; for
  // anything else we fall back to the raw type string. next-intl throws
  // MISSING_MESSAGE on unknown keys, so we probe with t.has() first instead
  // of using defaultValue (which next-intl doesn't honour).
  const key = `events.taskTypes.${type}`
  if (typeof t.has === 'function' && !t.has(key)) return type
  try {
    return t(key)
  } catch {
    return type
  }
}

/* --------------------------------
   Components
-------------------------------- */

function LevelChip({ level, t }) {
  const config = {
    error: { label: t('eventsPage.levelError'), color: 'error' },
    warning: { label: t('eventsPage.levelWarning'), color: 'warning' },
    info: { label: t('eventsPage.levelInfo'), color: 'info' }
  }

  const cfg = config[level] || config.info


return <Chip size='small' label={cfg.label} color={cfg.color} variant="outlined" />
}

function StatusChip({ status, t }) {
  if (!status) return '—'

  if (status === 'running') {
    return <Chip size='small' label={t('eventsPage.statusRunning')} color='primary' variant='outlined' />
  }

  if (status === 'OK') {
    return <Chip size='small' label={t('eventsPage.statusOk')} color='success' variant='outlined' />
  }

  if (status.includes('WARNINGS')) {
    return <Chip size='small' label={t('eventsPage.statusWarnings')} color='warning' variant='outlined' />
  }


return <Chip size='small' label={t('eventsPage.statusFailed')} color='error' variant='outlined' />
}

function CategoryChip({ category, t }) {
  const config = {
    task: { label: t('eventsPage.categoryTask'), icon: 'ri-play-circle-line', color: 'primary' },
    log: { label: t('eventsPage.categoryLog'), icon: 'ri-file-text-line', color: 'default' }
  }

  const cfg = config[category] || config.log


return (
    <Chip
      size='small'
      label={cfg.label}
      color={cfg.color}
      variant='outlined'
      icon={<i className={cfg.icon} style={{ fontSize: 14 }} />}
    />
  )
}

/* --------------------------------
   Page
-------------------------------- */

export default function EventsPage() {
  const t = useTranslations()
  const locale = useLocale()
  const [hours, setHours] = useState(6)
  const [slot, setSlot] = useState(null)
  const [running, setRunning] = useState(false)
  const [now, setNow] = useState(Date.now)
  const tr = useTranslations('opsOverview')
  const { isEnterprise } = useLicense()

  const { setPageInfo } = usePageTitle()

  // Recent = the cluster feed (latest tasks and logs, polled); Archive = the
  // task history every node keeps (#1225). Kept in the URL so it can be linked.
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const view = searchParams.get('view') === 'archive' ? 'archive' : 'recent'
  const [archiveRefreshedAt, setArchiveRefreshedAt] = useState(0)

  const setView = next => {
    if (!next || next === view) return
    const params = new URLSearchParams(searchParams.toString())

    if (next === 'archive') params.set('view', 'archive')
    else params.delete('view')
    const qs = params.toString()

    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false })
  }

  // SWR data fetching with configurable polling
  const eventsRefreshInterval = useRefreshInterval(30000)
  const { data: eventsResponse, error, isLoading, isValidating, mutate } = useSWRFetch('/api/v1/events?limit=500', {
    refreshInterval: eventsRefreshInterval,
    onSuccess: (json) => {
      // Envoyer les événements à l'orchestrator pour analyse (alertes sur événements)
      // Seulement en mode Enterprise
      const eventsData = Array.isArray(json?.data) ? json.data : []
      if (isEnterprise && eventsData.length > 0) {
        fetch('/api/v1/orchestrator/alerts/events', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(eventsData)
        }).catch(err => {
          // Silencieux si l'orchestrator n'est pas disponible
          console.debug('Event processing skipped:', err.message)
        })
      }
    }
  })

  const events = useMemo(() => {
    return Array.isArray(eventsResponse?.data) ? eventsResponse.data : []
  }, [eventsResponse])
  useEffect(() => {
    if (view === 'archive' && !isLoading) reveal('task-archive')
  }, [view, isLoading])
  useEffect(() => {
    if (!isValidating && !error && !slot) setNow(Date.now())
  }, [isValidating, error, slot])

  useEffect(() => {
    setPageInfo(t('events.title'), t('events.title'), 'ri-calendar-event-line')

return () => setPageInfo('', '', '')
  }, [setPageInfo, t])

  // Filtres
  const [q, setQ] = useState('')
  const [levelFilter, setLevelFilter] = useState('all')
  const [categoryFilter, setCategoryFilter] = useState('all')
  const [connectionFilter, setConnectionFilter] = useState('all')

  // Task detail dialog
  const [selectedTask, setSelectedTask] = useState(null)
  const [dialogOpen, setDialogOpen] = useState(false)

  // Liste des connexions uniques
  const connections = useMemo(() => {
    const names = new Set(events.map(e => e.connectionName).filter(Boolean))


return ['all', ...Array.from(names)]
  }, [events])

  // Filtrage
  const base = useMemo(() => {
    const qq = q.trim().toLowerCase()


return events.filter(e => {
      const matchQ =
        !qq ||
        e.message?.toLowerCase().includes(qq) ||
        e.node?.toLowerCase().includes(qq) ||
        e.entity?.toLowerCase().includes(qq) ||
        e.user?.toLowerCase().includes(qq) ||
        e.initiatedBy?.email?.toLowerCase().includes(qq) ||
        e.typeLabel?.toLowerCase().includes(qq)

      const matchLevel = running ? e.status === 'running' : levelFilter === 'all' || e.level === levelFilter
      const matchCategory = categoryFilter === 'all' || e.category === categoryFilter
      const matchConnection = connectionFilter === 'all' || e.connectionName === connectionFilter


return matchQ && matchLevel && matchCategory && matchConnection
    })
  }, [events, q, levelFilter, categoryFilter, connectionFilter, running])

  const filtered = slot ? base.filter(e => Date.parse(e.ts) >= slot.from && Date.parse(e.ts) < slot.to) : base

  // Shared by the row, detail button and review shortcuts.
  const openTask = (params) => {
    const event = params.row


    // Only open dialog for tasks (not logs)
    if (event.category === 'task') {
      setSelectedTask(event)
      setDialogOpen(true)
    }
  }

  // Close dialog
  const handleCloseDialog = () => {
    setDialogOpen(false)

    // Keep selectedTask for animation, clear after dialog closes
    setTimeout(() => setSelectedTask(null), 300)
  }

  // Colonnes
  const columns = useMemo(
    () => [
      {
        field: 'ts',
        headerName: tr('shortTime'),
        flex: 0.88, minWidth: 73,
        renderCell: params => (
          <Tooltip title={new Date(params.row.ts).toLocaleString(locale, clockOptions(locale))}>
            <Typography variant='body2' sx={{ fontSize: 13 }}>
              {timeAgo(params.row.ts, t)}
            </Typography>
          </Tooltip>
        )
      },
      {
        field: 'level',
        headerName: tr('levelLabel'),
        flex: 0.74, minWidth: 61,
        renderCell: params => <LevelChip level={params.row.level} t={t} />
      },
      {
        field: 'category',
        headerName: t('eventsPage.columnType'),
        flex: 0.78, minWidth: 65,
        renderCell: params => <CategoryChip category={params.row.category} t={t} />
      },
      {
        field: 'typeLabel',
        headerName: t('eventsPage.columnAction'),
        flex: 1.02, minWidth: 85,
        renderCell: params => (
          <Typography variant='body2' sx={{ fontWeight: 500 }}>
            {formatTaskType(params.row.type, t) || params.row.typeLabel || params.row.type}
          </Typography>
        )
      },
      {
        field: 'entity',
        headerName: t('eventsPage.columnEntity'),
        flex: 1.15, minWidth: 95,
        renderCell: params => (
          <Typography variant='body2' sx={{ color: 'text.secondary' }}>
            {params.row.entity || '—'}
          </Typography>
        )
      },
      {
        field: 'node',
        headerName: t('eventsPage.columnNode'),
        flex: 1.0, minWidth: 83,
        renderCell: params => (
          <Box sx={{ minWidth: 0 }}>
              <Typography variant='body2'>{params.row.node || '—'}</Typography>
              <Typography variant='caption' display='block' title={params.row.connectionName}>{params.row.connectionName}</Typography>
            </Box>
        )
      },
      {
        field: 'status',
        headerName: t('eventsPage.columnStatus'),
        flex: 0.9, minWidth: 75,
        renderCell: params => <StatusChip status={params.row.status} t={t} />
      },
      {
        field: 'duration',
        headerName: t('eventsPage.columnDuration'),
        flex: 0.88, minWidth: 73,
        renderCell: params =>
          params.row.duration ? (
            <Typography variant='body2' sx={{ color: 'text.secondary' }}>
              {params.row.duration}
            </Typography>
          ) : '—'
      },
      {
        field: 'user',
        headerName: t('eventsPage.columnUser'),
        flex: 1.32, minWidth: 110,
        renderCell: params =>
          params.row.initiatedBy?.email ? (
            // ProxCenter operator first, the technical PVE identity that
            // actually ran the task kept visible underneath (roadmap#41).
            <Box sx={{ minWidth: 0, lineHeight: 1.2 }}>
              <Typography variant='body2' noWrap sx={{ display: 'block' }}>
                {params.row.initiatedBy.email}
              </Typography>
              <Typography variant='caption' noWrap sx={{ display: 'block', color: 'text.secondary' }}>
                {params.row.user || '—'}
              </Typography>
            </Box>
          ) : (
            <Typography variant='body2' sx={{ color: 'text.secondary' }}>
              {params.row.user || '—'}
            </Typography>
          )
      },
      {
        field: 'message',
        headerName: t('eventsPage.columnMessage'),
        flex: 1,
        minWidth: 145,
        renderCell: params => (
          <Tooltip title={params.row.message}>
            <Typography
              variant='body2'
              sx={{
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap'
              }}
            >
              {params.row.message}
            </Typography>
          </Tooltip>
        )
      }
    ],
    [t, locale, tr]
  )

  const levels = { all: tr('levels'), error: t('eventsPage.levelError'), warning: t('eventsPage.levelWarning'), info: t('eventsPage.levelInfo') }
  const categories = { all: t('eventsPage.allTypes'), task: t('eventsPage.tasks'), log: t('eventsPage.logs') }
  const chooseLevel = value => {
    setRunning(value === 'running')
    setLevelFilter(value === 'running' ? 'all' : value)
  }
  const show = value => {
    chooseLevel(value)
    reveal('recent-events')
  }
  const total = filtered.length
  const tasks = filtered.filter(row => row.category === 'task').length
  const distribution = ['error', 'warning', 'info'].map((key, i) => {
    const value = filtered.filter(row => row.level === key).length
    const percentage = total ? (value / total).toLocaleString(locale, { style: 'percent', maximumFractionDigits: 1 }) + ' · ' : ''

    return {
      label: levels[key], value, tone: ['red', 'amber', 'teal'][i],
      icon: ['ri-error-warning-line', 'ri-alert-line', 'ri-information-line'][i],
      hint: percentage + tr('only', { level: levels[key] }), active: levelFilter === key, onClick: () => show(key)
    }
  })
  const items = [
    { label: tr('recent'), value: total, icon: 'ri-pulse-line', tone: 'blue', hint: tr('mix', { tasks, logs: total - tasks }), onClick: () => show('all') },
    { label: t('eventsPage.statusRunning'), value: filtered.filter(row => row.status === 'running').length, icon: 'ri-loader-4-line', tone: 'blue', hint: tr('progress'), active: running, onClick: () => show('running') },
    ...distribution
  ]
  const actions = [
    filtered.find(row => row.level === 'error'), filtered.find(row => row.level === 'warning'),
    filtered.find(row => row.status === 'running')
  ].filter((row, i, all) => row && all.indexOf(row) === i).map(row => ({
    // MOAVI: VM 작업이면 번호(200) 대신 이름(b-prd-web01)
    title: row.category === 'task' ? [row.entityName || row.entity, formatTaskType(row.type, t) || row.typeLabel, row.status === 'running' ? t('eventsPage.statusRunning') : levels[row.level]].filter(Boolean).join(' · ') : row.message,
    detail: [row.connectionName, row.node, row.category === 'task' && row.message].filter(Boolean).join(' · '),
    tone: row.level === 'error' ? 'red' : row.level === 'warning' ? 'amber' : 'blue',
    icon: row.status === 'running' ? 'ri-swap-line' : 'ri-error-warning-line',
    label: row.category === 'task' ? (row.status === 'running' ? tr('progress') : t('tasks.viewLog')) : tr('only', { level: levels[row.level] }),
    onClick: () => row.category === 'task' ? openTask({ row }) : show(row.level)
  }))
  const ready = Array.isArray(eventsResponse?.data) && !error
  const archive = view === 'archive'
  const openArchive = () => archive ? reveal('task-archive') : setView('archive')

  return (
    <Overview>
      <Header title={t('events.title')} interval={eventsRefreshInterval} refresh={() => mutate()} busy={isValidating}
        danger badge={ready && distribution[0].value > 0 && tr('errors', { count: distribution[0].value })}>
        <Button variant='contained' startIcon={<i className='ri-history-line' />} onClick={openArchive}>{tr('archive')}</Button>
      </Header>
      {isLoading && !eventsResponse ? <CardsSkeleton count={3} /> : !ready ?
        <Alert severity='error' action={<Button onClick={() => mutate()}>{t('common.retry')}</Button>}>{error?.message || tr('missing')}</Alert> :
        <>
          <Summary items={items} segments={distribution} />
          <Highlights actions={actions}>
            <EventTrend rows={base} hours={hours} now={now} setHours={setHours} slot={slot} setSlot={setSlot} />
          </Highlights>
          <Panel id='recent-events' title={tr('recent')} icon='ri-calendar-event-line' count={total} extra={<>
            {slot && <Chip size='small' label={[slot.from,slot.to].map(ms => new Date(ms).toLocaleTimeString(locale, { ...clockOptions(locale), hour: '2-digit', minute: '2-digit' })).join(' – ')} onDelete={() => setSlot(null)} />}
            <small>{tr('eventHint')}</small>
          </>}>
            <OperationsGrid rows={filtered} columns={columns} openRow={openTask} isDetail={row => row.category === 'task'}
              sizes={[25, 50, 100]} search={{ value: q, set: setQ, label: tr('eventSearch') }}
              filtersKey={JSON.stringify([q, levelFilter, running, categoryFilter, connectionFilter, slot])}
              groupOptions={{ level: tr('level'), connectionName: tr('connection'), node: tr('node'), category: tr('type') }}
              groupLabel={(row, key) => key === 'level' ? levels[row.level] : key === 'category' ? categories[row.category] : row[key]}
              reset={() => { setQ(''); chooseLevel('all'); setCategoryFilter('all'); setConnectionFilter('all'); setSlot(null) }}
              rowClass={({ row }) => {
                const failed = row.status && row.status !== 'running' && row.status !== 'OK' && !row.status.includes('WARNINGS')
                const tone = failed ? 'error' : row.status?.includes('WARNINGS') ? 'warning' : row.level
                return 'row-' + tone + (row.category === 'task' ? '' : ' row-log')
              }}>
              <Choice label={t('eventsPage.columnLevel')} value={running ? 'running' : levelFilter} set={chooseLevel} options={{ ...levels, running: t('eventsPage.statusRunning') }} />
              <Choice label={t('eventsPage.columnType')} value={categoryFilter} set={setCategoryFilter} options={categories} />
              <Choice label={t('eventsPage.allConnections')} value={connectionFilter} set={setConnectionFilter}
                options={Object.fromEntries(connections.map(c => [c, c === 'all' ? t('eventsPage.allConnections') : c]))} />
            </OperationsGrid>
          </Panel>
        </>
      }
      <Panel id='task-archive' title={tr('archive')} icon='ri-history-line' extra={<>
        {archive && <button type='button' onClick={() => setArchiveRefreshedAt(Date.now())}><i className='ri-refresh-line'/> {t('common.refresh')}</button>}
        <button type='button' aria-expanded={archive} onClick={() => setView(archive ? 'recent' : 'archive')}>
          {t(archive ? 'changes.collapse' : 'changes.expand')} <i className={archive ? 'ri-arrow-up-s-line' : 'ri-arrow-down-s-line'}/>
        </button>
      </>}>
        {archive && <TaskArchive refreshedAt={archiveRefreshedAt} />}
      </Panel>

      {/* Task Detail Dialog */}
      <TaskDetailDialog
        open={dialogOpen}
        task={selectedTask}
        onClose={handleCloseDialog}
      />
    </Overview>
  )
}
