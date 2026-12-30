'use client'

import { useContext, useMemo, useState, type ReactNode } from 'react'
import { useNow, useTranslations } from 'next-intl'
import { Alert, Box, Button, ButtonBase, IconButton, MenuItem, Select, ToggleButton, ToggleButtonGroup } from '@mui/material'
import type { MicrosegSnapshot, MicrosegSuggestion } from '@/lib/microseg/types'
import type { MicrosegSubTabProps } from '@/app/(dashboard)/automation/network/components/microseg/microsegTabTypes'
import type { ZoneEdits } from '@/app/(dashboard)/automation/network/components/microseg/useZoneEdits'
import type { PolicyGuest } from '@/app/(dashboard)/automation/network/components/microseg/zoneModel'
import type { FlowFilters, SeenPeriod } from '@/app/(dashboard)/automation/network/components/microseg/zoneGraph'
import type { SankeyVolume } from '@/app/(dashboard)/automation/network/components/microseg/sankeyModel'
import { usePolicyCoverage } from '@/app/(dashboard)/automation/network/components/usePolicyReads'
import SeenPeriodPicker from '@/app/(dashboard)/automation/network/components/microseg/SeenPeriodPicker'
import ZoneSankey from '@/app/(dashboard)/automation/network/components/microseg/ZoneSankey'
import { buildMatrix } from '@/app/(dashboard)/automation/network/components/microseg/matrixModel'
import { guestId } from '@/app/(dashboard)/automation/network/components/microseg/zoneModel'
import { AdminContext, STATS, VMS, ZONES_TAB } from './NetworkShell'
import { netCard, netHead, netRow, netBorder, NetDialog } from './NetPanels'
import { maximum, policyMaps, reach, type Origin } from './blastPolicy'
import { flowService } from './netBlast'
import PolicyDiagram, { diagramLinks, levelColor, verdictColors, type Link } from './PolicyDiagram'
import DecisionList from './DecisionList'
import InitialSetup from './InitialSetup'
import ReachPanel from './ReachPanel'

type Props = MicrosegSubTabProps & {
  guests: PolicyGuest[]
  snapshot?: MicrosegSnapshot
  known: boolean
  edits: ZoneEdits
  limit: number
  readIds: string[]
  seen: MicrosegSuggestion[]
  reload: () => Promise<unknown>
  loading: boolean
  failed: boolean
  period: SeenPeriod
  setPeriod: (v: SeenPeriod) => void
  filters: FlowFilters
  setFilters: (v: FlowFilters) => void
  volume: SankeyVolume | null
  monitor: () => void
  targetPicker: ReactNode
  target: Origin | null
  selectTarget: (o: Origin | null) => void
  detail: ReactNode
}

const span = { '1h': 3600000, '24h': 86400000, '7d': 604800000, all: Infinity }
export default function AdminOverview(props: Props) {
  const {
    policy,
    edits,
    guests,
    known,
    snapshot,
    readIds,
    period,
    setPeriod,
    seen,
    filters,
    setFilters,
    goToSubTab,
    onOpenPlan,
    loading,
    failed,
    target,
    selectTarget,
  } = props
  const t = useTranslations('networkAdmin')
  const n = useTranslations('networkLayout')
  const admin = useContext(AdminContext)!
  const now = useNow({ updateInterval: 60000 }).getTime()
  const coverage = usePolicyCoverage(readIds)
  const counts = readIds.map((id) => coverage.byCluster[id])
  const covered =
    counts.length &&
    counts.every(
      (row) => row && !row.computing && !row.partial && !row.sampled && Number.isFinite(row.enabled) && Number.isFinite(row.total)
    ) &&
    !Object.keys(coverage.errors).length
      ? counts.reduce((sum, c) => sum + c!.enabled, 0) + ' / ' + counts.reduce((sum, c) => sum + c!.total, 0)
      : '—'
  const [setup, setSetup] = useState(() => !policy.zones.length && !policy.flows.length)
  const [view, setView] = useState(props.targetVm ? 'vm' : 'zone')
  const [origin, setOrigin] = useState<Origin | null>(null)
  const [withDraft, setWithDraft] = useState(false)
  const [paused, setPaused] = useState(false)
  const [zoom, setZoom] = useState(1)
  const [item, setItem] = useState('')
  const [edge, setEdge] = useState<Link | null>(null)
  const [empty, setEmpty] = useState(false)
  const [filterOpen, setFilterOpen] = useState(false)
  const [full, setFull] = useState(false)
  const pending = !!policy.pending_changes
  const maps = useMemo(() => policyMaps(policy, guests, snapshot), [policy, guests, snapshot])
  const widest = useMemo(() => maximum(maps.current), [maps.current])
  const draft = !!origin && pending && withDraft
  const map = draft ? maps.draft : maps.current
  const before = useMemo(() => (origin ? reach(maps.current, origin) : null), [maps.current, origin])
  const after = useMemo(() => (origin ? reach(maps.draft, origin) : null), [maps.draft, origin])
  const result = draft ? after : before
  const start = origin ? { ...origin, zone: result?.start.id ?? origin.zone } : target
  const rows = useMemo(() => seen.filter((s) => period === 'all' || Date.parse(s.last_seen) >= now - span[period]), [now, period, seen])
  const visible = useMemo(() => rows.filter((s) => (s.kind === 'blocked' ? filters.blocked : filters.unprotected)), [rows, filters])
  const links = useMemo(
    () =>
      !map || (origin && !result) ? [] : diagramLinks(map, visible, result).filter((l) => origin || filters.allowed || l.kind !== 'allow'),
    [map, visible, result, filters, origin]
  )
  const matrix = useMemo(
    () =>
      map && view === 'volume'
        ? buildMatrix({ zones: maps.current?.zones ?? map.zones, flows: maps.current?.flows ?? [], suggestions: rows })
        : null,
    [map, maps.current, view, rows]
  )
  const blocked = rows.filter((s) => s.kind === 'blocked').reduce((sum, s) => sum + s.hits, 0)
  const close = () => {
    setOrigin(null)
    setItem('')
    selectTarget(null)
  }
  const select = (o: Origin) => {
    if (origin) {
      if (o.zone) setOrigin(o)
      return
    }
    setItem('')
    if (!o.zone && !o.vm) admin.navigate(ZONES_TAB)
    else selectTarget(o)
  }
  const begin = (o?: Origin | null) => {
    const from = o?.zone ? o : { zone: widest?.start.id ?? maps.draft.zones[0]?.id }
    if (!from.zone) return
    setWithDraft(!reach(maps.current, from) && pending)
    setOrigin(from)
    setItem('')
  }
  const choose = (id: string) => {
    close()
    setItem(id)
  }
  const decisions = { ...props, rows, selected: item, choose, seenCount: seen.length }
  if (setup) return <InitialSetup map={maps.draft} edits={edits} decisions={decisions} finish={() => setSetup(false)} />
  const menu = (label: string, icon: string, value: ReactNode, onClick: () => void, title?: string) => (
    <ButtonBase
      title={title}
      onClick={onClick}
      sx={{
        ...netRow,
        px: 2,
        minHeight: 50,
        justifyContent: 'space-between',
        fontSize: 13,
        fontWeight: 600,
        '&:hover': { bgcolor: 'action.hover' },
      }}
    >
      <Box sx={netRow}>
        <Box component='i' className={'ri-' + icon + '-line'} sx={{ fontSize: 18, color: 'primary.main' }} />
        {label}
      </Box>
      <Box sx={netRow}>
        <Box component='strong' sx={{ fontSize: 15 }}>
          {value}
        </Box>{' '}
        ›
      </Box>
    </ButtonBase>
  )
  const groupSx = {
    bgcolor: 'action.hover',
    borderRadius: '8px',
    p: '3px',
    '& .MuiToggleButton-root': {
      border: 0,
      py: 0.6,
      px: 1.5,
      minWidth: 53,
      gap: 1,
      fontSize: 13,
      fontWeight: 650,
      borderRadius: '6px !important',
      textTransform: 'none',
    },
    '& .Mui-selected': { bgcolor: 'background.paper !important', color: 'primary.main !important', boxShadow: 1 },
  }
  const control = (label: string, icon: string, onClick: () => void) => (
    <IconButton size='small' aria-label={label} title={label} onClick={onClick}>
      <i className={'ri-' + icon + '-line'} />
    </IconButton>
  )
  const selectedVm = guests.find((g) => guestId(g) === start?.vm)
  const currentMap = map ?? maps.draft
  const label = (id: string) => (id === 'range' ? t('rangeNode') : (currentMap.zones.find((z) => z.id === id)?.name ?? t('unassigned')))
  const plan = () => (pending ? admin.request('plan') : setEmpty(true))
  return (
    <Box sx={{ minWidth: 0 }}>
      <Box
        sx={{
          ...netCard,
          display: 'grid',
          gridTemplateColumns: { xs: 'repeat(2,minmax(0,1fr))', md: 'repeat(4,minmax(0,1fr))' },
          mb: '12px',
          '& button+button': { borderLeft: netBorder },
        }}
      >
        {menu(t('protected'), 'shield-check', covered, () => admin.navigate(VMS))}
        {menu(
          n('blocked'),
          'shield-cross',
          loading || failed ? '—' : blocked.toLocaleString(),
          () => goToSubTab('observation'),
          t('scope')
        )}
        {menu(
          t('internal'),
          'radar',
          widest ? t('maximum', { count: widest.reachedZones }) : '—',
          () => (widest ? begin({ zone: widest.start.id }) : admin.navigate(ZONES_TAB)),
          t('basis')
        )}
        {menu(t('pending'), 'inbox', edits.pendingChanges.count ?? '—', plan)}
      </Box>
      <Box
        sx={{
          display: 'grid',
          gap: '14px',
          gridTemplateColumns: { xs: 'minmax(0,1fr)', lg: 'minmax(0,2fr) minmax(330px,1fr)' },
          ...(full ? { position: 'fixed', inset: 0, zIndex: 1201, p: 1.75, bgcolor: 'background.default', overflowY: 'auto' } : {}),
          '& > section': {
            ...netCard,
            display: 'flex',
            flexDirection: 'column',
            height: { xs: 'auto', lg: full ? 'calc(100dvh - 30px)' : 'max(620px, calc(100dvh - 252px))' },
            overflow: 'hidden',
          },
          '& > section:first-of-type': { minHeight: 560 },
          '& > section:last-of-type': { maxHeight: { xs: '85vh', lg: 'none' } },
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') setFull(false)
        }}
      >
        <Box component='section'>
          <Box sx={{ ...netHead, borderBottom: 0, fontSize: 16, px: 2 }}>
            <Box component='i' className='ri-node-tree' color='primary.main' />
            {n('map')}
            <Box sx={{ fontSize: 12, fontWeight: 500, color: 'text.secondary' }}>
              {origin ? t('basis') : n('zones') + ' ' + (map?.zones.length ?? '—') + ' · ' + t('linkCount', { count: links.length })}
            </Box>
            <Button
              sx={{ ml: 'auto' }}
              size='small'
              variant={origin ? 'contained' : 'outlined'}
              color='error'
              aria-pressed={!!origin}
              disabled={!maps.draft.zones.length && !widest}
              onClick={() => (origin ? close() : begin(target))}
              startIcon={<i className='ri-radar-line' />}
            >
              {t('blast')}
            </Button>
            <ToggleButtonGroup
              size='small'
              exclusive
              value={view}
              sx={groupSx}
              onChange={(_, v) => {
                if (v) setView(v)
              }}
            >
              <ToggleButton value='zone'>
                <i className='ri-layout-grid-line' />
                {n('zones')}
              </ToggleButton>
              <ToggleButton value='vm'>
                <i className='ri-computer-line' />
                VM
              </ToggleButton>
              <ToggleButton value='volume'>
                <i className='ri-node-tree' />
                {t('ribbons')}
              </ToggleButton>
            </ToggleButtonGroup>
          </Box>
          <Box sx={{ ...netRow, px: 2, pb: 1.25, borderBottom: netBorder, fontSize: 12 }}>
            {origin ? (
              <>
                {t('start')}
                <Select
                  size='small'
                  inputProps={{ 'aria-label': t('start') }}
                  sx={{ fontSize: 13, maxWidth: 205 }}
                  value={result?.start.id ?? ''}
                  renderValue={(id) => selectedVm?.name || label(id)}
                  onChange={(e) => setOrigin({ zone: e.target.value })}
                >
                  {currentMap.zones.map((z) => (
                    <MenuItem key={z.id} value={z.id}>
                      {z.name}
                    </MenuItem>
                  ))}
                </Select>
                <ToggleButtonGroup
                  sx={{ ...groupSx, ml: 'auto' }}
                  size='small'
                  exclusive
                  value={draft ? 'draft' : 'current'}
                  onChange={(_, v) => {
                    if (v) setWithDraft(v === 'draft')
                  }}
                >
                  <ToggleButton value='current'>{t('current')}</ToggleButton>
                  <ToggleButton value='draft' disabled={!pending}>
                    {t('after')} {pending && edits.pendingChanges.count}
                  </ToggleButton>
                </ToggleButtonGroup>
              </>
            ) : (
              <>
                {(['allowed', 'blocked', 'unprotected'] as const).map((k, i) => {
                  const kind = (['allow', 'blocked', 'would'] as const)[i]
                  return (
                    <ButtonBase
                      key={k}
                      aria-pressed={filters[k]}
                      sx={{
                        gap: 0.75,
                        fontWeight: 650,
                        opacity: filters[k] ? 1 : 0.55,
                        textDecoration: filters[k] ? 'none' : 'line-through',
                      }}
                      onClick={() => setFilters({ ...filters, [k]: !filters[k] })}
                    >
                      <svg width='24' height='14' aria-hidden='true'>
                        <path d='M0 7H18' stroke={verdictColors[kind]} strokeWidth='3' strokeDasharray={i === 2 ? '4 3' : undefined} />
                        {i === 1 ? (
                          <>
                            <circle cx='18' cy='7' r='6' fill={verdictColors[kind]} />
                            <path d='M15 4L21 10M15 10L21 4' stroke='white' strokeWidth='2' />
                          </>
                        ) : (
                          <path d='M15 2L24 7L15 12Z' fill={verdictColors[kind]} />
                        )}
                      </svg>
                      {t(kind)}
                    </ButtonBase>
                  )
                })}
                <Box sx={{ ml: 'auto' }}>
                  <SeenPeriodPicker period={period} onPeriod={setPeriod} />
                </Box>
                {control(n('filters'), 'filter-3', () => setFilterOpen(!filterOpen))}
              </>
            )}
            {control(t(paused ? 'resume' : 'pause'), paused ? 'play' : 'pause', () => setPaused(!paused))}
          </Box>
          {filterOpen && !origin && <Box sx={{ p: 1 }}>{props.targetPicker}</Box>}
          {!map ? (
            <Alert severity='warning'>{n('unavailable')}</Alert>
          ) : origin && !result ? (
            <Alert severity='info'>{t('noStart')}</Alert>
          ) : matrix ? (
            <Box sx={{ flex: 1, minHeight: 350, height: { xs: 370, lg: 'auto' }, overflow: 'auto' }}>
              <ZoneSankey
                model={matrix}
                filters={origin ? { allowed: true, blocked: true, unprotected: true } : filters}
                selectedCell={null}
                selectedZone={start?.zone ? 'zone:' + start.zone : null}
                names={{ end: (e) => e.zone?.name ?? t(e.kind === 'outside' ? 'rangeNode' : 'unassigned') }}
                onSelectZone={(zone) => select({ zone })}
                volume={admin.flowsLicensed ? props.volume : null}
                paths={result}
                onSelectCell={(id) => {
                  const cell = matrix.cells.get(id)
                  if (cell)
                    setEdge({
                      from: cell.source.replace(/^zone:/, ''),
                      to: cell.target === 'outside' ? 'range' : cell.target.replace(/^zone:/, ''),
                      kind: 'allow',
                      rules: cell.flows,
                      seen: cell.observed,
                      hits: 0,
                      label: '',
                    })
                }}
              />
            </Box>
          ) : (
            <PolicyDiagram
              map={map}
              links={links}
              blast={result}
              vm={view === 'vm'}
              paused={paused}
              zoom={zoom}
              known={known}
              selected={start}
              select={select}
              open={setEdge}
            />
          )}
          <Box sx={{ ...netRow, borderTop: netBorder, minHeight: 46, px: 1.75, py: 0.5, fontSize: 12, mt: 'auto' }}>
            {origin ? (
              ['start', 'direct', 'level', 'later', 'unreachable'].map((key, i) => (
                <span key={key}>
                  <span style={{ color: levelColor(i === 4 ? -1 : i) }}>● </span>
                  {key === 'level' ? t('level', { count: 2 }) : t(key)}
                </span>
              ))
            ) : (
              <>
                <Button size='small' onClick={() => admin.navigate(STATS)}>
                  {n('stats')}
                </Button>
                <Button size='small' onClick={props.monitor}>
                  {t('monitor')}
                </Button>
                {view !== 'volume' && (
                  <span title={t('scope')}>
                    {t('hits')}{' '}
                    {['1–9', '10–99', '100–999', '1,000+'].map((v, i) => (
                      <span key={i}>
                        {' '}
                        <span style={{ display: 'inline-block', width: 16, verticalAlign: 'middle', borderTop: 2 + i + 'px solid' }} /> {v}
                      </span>
                    ))}
                  </span>
                )}
              </>
            )}
            <Box sx={{ ...netRow, ml: 'auto' }}>
              {view !== 'volume' && (
                <>
                  {control('−', 'zoom-out', () => setZoom(Math.max(0.85, zoom - 0.15)))}
                  <ButtonBase onClick={() => setZoom(1)}>{Math.round(zoom * 100)}%</ButtonBase>
                  {control('+', 'zoom-in', () => setZoom(Math.min(2, zoom + 0.15)))}
                </>
              )}
              {control(n('expand'), full ? 'fullscreen-exit' : 'fullscreen', () => setFull(!full))}
            </Box>
          </Box>
        </Box>
        <Box component='section'>
          {origin ? (
            <ReachPanel
              map={currentMap}
              result={result}
              pending={pending}
              removed={edits.pendingChanges.diff?.removedFlows ?? []}
              before={before}
              after={after}
              draft={draft}
              known={known}
              links={links}
              close={close}
              plan={onOpenPlan}
              open={setEdge}
              cut={async (f) => {
                await edits.deleteFlow(f)
                setWithDraft(true)
              }}
            />
          ) : props.detail ? (
            <Box sx={{ overflowY: 'auto', minHeight: 0 }}>
              {target?.zone && (
                <Button color='error' sx={{ m: 1 }} onClick={() => begin(target)}>
                  {t('whatIf')}
                </Button>
              )}
              {props.detail}
            </Box>
          ) : (
            <DecisionList {...decisions} />
          )}
        </Box>
      </Box>
      <NetDialog open={empty} close={() => setEmpty(false)} title={t('pending')}>
        {t('emptyDraft')} <Button onClick={() => goToSubTab('history')}>{n('history')}</Button>
      </NetDialog>
      {edge && (
        <NetDialog open close={() => setEdge(null)} title={label(edge.from) + ' → ' + label(edge.to)}>
          {edge.rules.map((f) => (
            <Box key={f.id} sx={{ ...netCard, p: 1.5, mb: 1 }}>
              {t('allow')} · {f.src_cidr || label(f.src_zone_id)} → {f.dst_cidr || label(f.dst_zone_id)} · {flowService(f)} {f.comment}
            </Box>
          ))}
          {edge.seen.map((s) => (
            <Button
              key={s.id}
              onClick={() => {
                choose(s.id)
                setEdge(null)
              }}
            >
              {t(s.kind === 'blocked' ? 'blocked' : 'would')} · {flowService(s)} ×{s.hits}
            </Button>
          ))}
          <Button onClick={() => goToSubTab('policy')}>{t('rules')} ›</Button>
        </NetDialog>
      )}
    </Box>
  )
}
