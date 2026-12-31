'use client'

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useLocale, useTimeZone, useTranslations } from 'next-intl'
import { Alert, Box, Button, Skeleton, Snackbar, useTheme } from '@mui/material'
import useSWR from 'swr'
import { useRBAC } from '@/contexts/RBACContext'
import type { MicrosegPolicy } from '@/lib/microseg/types'
import type { FirewallCoverage } from '@/hooks/useZeroTrust'
import type { TelemetryHealth } from '@/lib/sflow/telemetryState'
import { useMicrosegSuggestions } from '@/lib/microseg/useMicrosegLists'
import { POSTURE_SUGGESTIONS_LIMIT } from '@/app/(dashboard)/automation/network/components/dashboardPosture'
import { FLOW_WINDOW } from './FlowSearch'
import { useMicrosegPolicy } from '@/lib/microseg/useMicroseg'
import { useGroupGuests } from '@/app/(dashboard)/automation/network/components/microseg/useGroupGuests'
import { mergeClusterEvents, policyScope, shownFlows } from '@/app/(dashboard)/automation/network/components/dashboardAggregate'
import { EVENTS_PAGE, EVENTS_PAGES } from '@/app/(dashboard)/automation/network/components/postureTimeline'
import { usePolicyCoverage, usePolicyEvents } from '@/app/(dashboard)/automation/network/components/usePolicyReads'
import { useZoneEdits } from '@/app/(dashboard)/automation/network/components/microseg/useZoneEdits'
import { useNow } from '@/app/(dashboard)/automation/network/components/microseg/useNow'
import { useStoredChoice } from '@/app/(dashboard)/automation/network/components/microseg/useStoredChoice'
import { useTrackedRuns } from '@/app/(dashboard)/automation/network/components/microseg/runsInProgress'
import { MicrosegAccessProvider, useMicrosegAccess } from '@/app/(dashboard)/automation/network/components/microseg/microsegAccess'
import RunStrip from '@/app/(dashboard)/automation/network/components/microseg/RunStrip'
import type { PolicyGuest } from '@/app/(dashboard)/automation/network/components/microseg/zoneModel'
import { AutoAssignDialog } from '../rules/MoaviAutoAssign'
import { AnomalyCriteriaDialog } from '../traffic/AnomalyInsights'
import { useAnomalies, useAnomalySettings } from '../traffic/MoaviAnomalyTab'
import type { Anomaly } from '../traffic/anomalyModel'
import { AnomalyAckDialog, ackRowsOf } from '../traffic/AnomalyAck'
import { adviceOf } from '../traffic/anomalyAdvice'
import { useDriftCount } from '../MoaviDriftNotice'
import MoaviNetBoard, { type NetBoardProps } from '../MoaviNetBoard'
import { netBoard } from '../netBoard'
import { serverClock, eventStamp } from '../networkDisplay'
import { Icon, Arrow, Switch, Cap, type SymbolName } from './Elements'
import Maps, { briefBytes } from './Maps'
import {
  inventory,
  paths,
  progress,
  reception,
  recentEvents,
  reachFrom,
  views,
  unassigned,
  other,
  service,
  type View,
  type Guest,
  type Route,
} from './model'
import RuleDialog from './RuleDialog'
import { blankRule, fromRow, pathRule, type Rule } from './rule'
import ResponseDialog, { type Action, type Response } from './ResponseDialog'
import { overviewStyles } from './styles'

export type OverviewControls = {
  header: HTMLElement | null
  records?: boolean
  initialView?: View
  action?: 'guide'
  collection?: () => void
  targetVm?: number
  odd: boolean
  firewall: boolean
  open: (target: 'preflight' | 'plan' | 'zone' | 'vm' | 'drifts' | 'zones' | 'firewall') => void
}
type Props = {
  controls: OverviewControls
  board: NetBoardProps
  policy: MicrosegPolicy
  reload: () => Promise<unknown>
  connections: { id: string; name: string }[]
  shown: string[]
  guests: PolicyGuest[]
  known: boolean
  coverage: Record<string, FirewallCoverage | undefined>
}
const health = async (url: string): Promise<TelemetryHealth> => {
  const res = await fetch(url)
  if (!res.ok) throw Error(String(res.status))
  const data = await res.json()
  if (!Array.isArray(data?.agents)) throw Error('sFlow')
  return data
}
type Detail = { zone: string } | { guest: Guest } | { edge: Route }
const kinds = ['exfil', 'spike', 'scan', 'risky', 'drop', 'new'] as const

/** 연결 전환 중에도 이전 정책의 수치나 쓰기 단추를 노출하지 않는다. */
export function OverviewLoading({ controls, failed, retry }: { controls: OverviewControls; failed: boolean; retry: () => void }) {
  const t = useTranslations('networkOne')
  const read = useTranslations('networkRead')
  const common = useTranslations('common')
  return (
    <>
      {controls.header &&
        createPortal(
          <Button disabled startIcon={<Icon name='plus' />}>
            {t('create')}
          </Button>,
          controls.header,
        )}
      {failed ? (
        <Alert severity='warning' action={<Button onClick={retry}>{common('retry')}</Button>}>
          {read('policy')}
        </Alert>
      ) : (
        <Box aria-busy sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: 'repeat(2,1fr)', md: 'repeat(6,1fr)' } }}>
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} variant='rounded' height={112} />
          ))}
          <Skeleton variant='rounded' height={480} sx={{ gridColumn: '1 / -1' }} />
        </Box>
      )}
    </>
  )
}

/** 객체·설정에서도 현황과 같은 수집 설정과 탐지 정책을 연다. */
export function MonitoringShortcuts({ collection }: { collection?: () => void }) {
  const t = useTranslations('networkOne')
  const [opened, setOpened] = useState(false)
  return (
    <>
      {collection && (
        <Button size='small' onClick={collection}>
          {t('action1')}
        </Button>
      )}
      <Button size='small' onClick={() => setOpened(true)}>
        {t('criteria')}
      </Button>
      {opened && <DetectionSettings onClose={() => setOpened(false)} />}
    </>
  )
}

function DetectionSettings({ onClose }: { onClose: () => void }) {
  const source = useAnomalySettings()
  const rbac = useRBAC()
  const settings = source.data?.data?.settings
  return (
    <AnomalyCriteriaDialog
      open
      onClose={onClose}
      settings={settings ?? null}
      canEdit={!!settings && !source.error && !rbac?.loading && !!rbac?.hasPermission?.('automation.manage')}
      onSaved={() => void source.mutate()}
    />
  )
}

function HeaderActions({
  heading,
  expanded,
  complete,
  toggleGuide,
  canWrite,
  newRule,
}: {
  heading: string
  expanded: boolean
  complete: boolean
  toggleGuide: () => void
  canWrite: boolean
  newRule: () => void
}) {
  const t = useTranslations('networkOne')
  const theme = useTheme()
  return (
    <div className='moavi-net row' data-theme={theme.palette.mode}>
      <button className='link muted' aria-expanded={expanded} onClick={toggleGuide}>
        <Icon name={complete ? 'checked' : 'list'} className={complete ? 'green' : 'blue'} />
        {heading}
        <Icon name='chev' size={13} />
      </button>
      <button className='btn primary' disabled={!canWrite} onClick={newRule}>
        <Icon name='plus' size={18} />
        {t('create')}
      </button>
    </div>
  )
}

// 규칙 창이 열린 동안에만 현황과 같은 범위의 미리보기 자료를 구독한다.
function TabRule({
  connection,
  policy,
  scope,
  guests,
  licensed,
  canWrite,
  reload,
  close,
  saved,
  firewall,
}: {
  connection: string
  policy: MicrosegPolicy
  scope: ReturnType<typeof policyScope>
  guests: PolicyGuest[]
  licensed: boolean
  canWrite: boolean
  reload: Props['reload']
  close: () => void
  saved: () => void
  firewall: () => void
}) {
  const tracked = useTrackedRuns()
  const edits = useZoneEdits({ connectionId: connection, policy, reloadPolicy: reload, startRun: tracked.startRun })
  const pending = useMicrosegSuggestions(connection, { status: 'pending', limit: POSTURE_SUGGESTIONS_LIMIT })
  const traffic = useAnomalies(connection, FLOW_WINDOW, licensed)
  const coverage = usePolicyCoverage(scope.readIds)
  const hosts = useMemo(() => inventory(policy, guests, coverage.byCluster), [policy, guests, coverage.byCluster])
  const rows = shownFlows(pending.data, scope, scope.readIds) || []
  const graph = paths(
    policy,
    hosts,
    rows,
    connection,
    traffic.currentPairs || [],
    traffic.data?.talkersNow || [],
    traffic.data?.anomalies || [],
  )
  return (
    <RuleDialog
      policy={policy}
      vm={hosts.vm}
      routes={graph.vm}
      initial={blankRule(policy)}
      preview={false}
      edits={edits}
      close={close}
      saved={saved}
      firewall={firewall}
      canWrite={canWrite}
      partial={pending.loading || !!pending.error || rows.length >= POSTURE_SUGGESTIONS_LIMIT}
    />
  )
}

/** 다른 묶음에서도 규칙 창은 지금 탭 위에 연다. */
export function TabActions({
  connection,
  connections,
  licensed,
  firewall,
  onOpen,
}: {
  connection: string
  connections: Props['connections']
  licensed: boolean
  firewall: boolean
  onOpen: (action: 'guide' | 'firewall') => void
}) {
  const t = useTranslations('networkOne')
  const [rule, setRule] = useState(false)
  const [saved, setSaved] = useState(false)
  const now = useNow(30000)
  const read = useMicrosegPolicy(connection || null)
  const policy = read.error ? undefined : read.data
  const scope = useMemo(() => policyScope(policy?.clusters, connection, connections), [policy, connection, connections])
  const access = useMicrosegAccess(connection, policy?.clusters.map((c) => c.connection_id) || [])
  const rbac = useRBAC()
  const group = useGroupGuests(scope.readIds)
  const settings = useAnomalySettings(licensed && !!connection)
  const telemetry = useTelemetry(licensed && !!connection)
  const enabled = !settings.error && kinds.some((k) => settings.data?.data?.settings?.rules?.kinds?.[k])
  const receiving = !telemetry.error && reception(telemetry.data?.agents, connection).complete
  const assigned = useMemo(
    () =>
      policy &&
      (inventory(policy, group.guests, {}).vm.some((g) => g.zone) ||
        policy.pending_members.some((m) => m.zone_id && scope.readIds.includes(m.connection_id || connection))),
    [policy, group.guests, scope, connection],
  )
  const setup = policy && !group.loading ? progress(policy, firewall, !!receiving && enabled, !!assigned, now) : null
  return (
    <>
      <style>{overviewStyles}</style>
      <HeaderActions
        heading={t('progress', { n: setup?.count ?? '—' })}
        complete={setup?.count === 6}
        expanded={false}
        toggleGuide={() => onOpen('guide')}
        canWrite={!!policy && !rbac?.loading && access.canWrite}
        newRule={() => setRule(true)}
      />
      {rule && policy && (
        <MicrosegAccessProvider value={access}>
          <TabRule
            connection={connection}
            policy={policy}
            scope={scope}
            guests={group.guests}
            licensed={licensed}
            canWrite={!rbac.loading && access.canWrite}
            reload={read.reload}
            close={() => setRule(false)}
            saved={() => {
              setRule(false)
              setSaved(true)
            }}
            firewall={() => {
              setRule(false)
              onOpen('firewall')
            }}
          />
        </MicrosegAccessProvider>
      )}
      <Snackbar open={saved} autoHideDuration={4500} message={t('saved')} onClose={() => setSaved(false)} />
    </>
  )
}

function useTelemetry(licensed: boolean) {
  return useSWR(licensed ? '/api/v1/orchestrator/sflow?endpoint=health' : null, health, {
    refreshInterval: 60000,
    revalidateOnFocus: false,
  })
}

export default function Overview(p: Props) {
  const { controls, policy, board } = p
  const { open } = controls
  const conn = board.connectionId
  const licensed = !!board.onOpenAnomaly
  const t = useTranslations('networkOne'),
    b = useTranslations('networkBoard'),
    v = useTranslations('networkView'),
    d = useTranslations('networkDrift'),
    read = useTranslations('networkRead')
  const theme = useTheme(),
    locale = useLocale(),
    timeZone = useTimeZone()
  const clock = useMemo(() => serverClock(timeZone), [timeZone])
  const now = useNow(30000)
  const stamp = (iso: string) => eventStamp(iso, clock, clock(now).date)
  const access = useMicrosegAccess(
    conn,
    policy.clusters.map((c) => c.connection_id),
  )
  const rbac = useRBAC()
  const canWrite = access.canWrite && !rbac?.loading && !board.policyError && !!board.canWrite
  const canEdit = rbac?.hasPermission?.('automation.manage') ?? false
  const tracked = useTrackedRuns()
  const edits = useZoneEdits({ connectionId: conn, policy, reloadPolicy: p.reload, startRun: tracked.startRun })
  const anomalies = useAnomalies(conn, FLOW_WINDOW, licensed)
  const telemetry = useTelemetry(licensed)
  const agents = telemetry.error ? [] : telemetry.data?.agents.filter((a) => a.connection_id === conn) || []
  const { n, total, complete: receiving } = reception(agents, conn)
  const collection = n && !receiving ? t('partialAgents', { n, total }) : ''
  const last = agents
    .map((a) => a.last_seen)
    .filter((s) => Number.isFinite(Date.parse(s)))
    .sort((a, b) => Date.parse(b) - Date.parse(a))[0]
  const kindsOn = anomalies.settings && !anomalies.settingsError ? kinds.filter((k) => anomalies.rules.kinds[k]).length : null
  const alerts =
    anomalies.alerts?.filter((a) => a.connectionId === conn).sort((a, b) => Date.parse(b.lastSeen) - Date.parse(a.lastSeen)) || []
  const error = !licensed ? b('unavailable') : anomalies.error || anomalies.ackError || anomalies.settingsError ? read('traffic') : ''
  const data = error ? null : anomalies.data
  const issues = data?.anomalies || []
  const anomalyNames = new Map((data?.talkersWeek ?? []).map((x) => [x.vmid, x.vm_name || `VM ${x.vmid}`] as const))
  const hasData = !!(data?.pairsNow?.length || data?.talkersNow?.length || issues.length)
  const rings = usePolicyEvents(controls.records ? p.shown : [])
  const failed = Object.keys(rings.errors).length > 0
  const records = useMemo(
    () =>
      recentEvents(
        mergeClusterEvents(
          p.shown.map((cluster) => ({ cluster, events: rings.errors[cluster] ? [] : rings.byCluster[cluster] })),
          true,
        ) || [],
        policy.zones,
        conn,
        now,
      ),
    [rings, p.shown, policy.zones, conn, now],
  )
  const partial =
    failed ||
    rings.loading ||
    p.shown.some((id) => {
      const list = rings.byCluster[id]
      return list?.length >= EVENTS_PAGE * EVENTS_PAGES && Date.parse(list.at(-1).ts) >= now - 3600000
    })
  const drift = useDriftCount(conn, p.connections)
  const hosts = useMemo(() => inventory(policy, p.guests, p.coverage), [policy, p.guests, p.coverage])
  const { vm } = hosts
  const pendingRows = useMemo(
    () => (board.observationsError ? [] : board.suggestions.filter((s) => s.status === 'pending')),
    [board.suggestions, board.observationsError],
  )
  const graph = useMemo(
    () =>
      paths(
        policy,
        hosts,
        pendingRows,
        conn,
        anomalies.currentPairs || data?.pairsNow || [],
        data?.talkersNow || [],
        data?.anomalies || [],
      ),
    [policy, hosts, pendingRows, conn, data, anomalies.currentPairs],
  )
  const summary = useMemo(
    () => netBoard({ zones: policy.zones, flows: policy.flows, suggestions: pendingRows }),
    [policy, pendingRows],
  )
  const setup = progress(
    policy,
    controls.firewall,
    receiving && !!kindsOn,
    vm.some((g) => g.zone) || policy.pending_members.some((m) => m.zone_id && p.shown.includes(m.connection_id || conn)),
    now,
  )
  const [hidden, setHidden] = useStoredChoice('moavi.network.guide.' + conn, ['no', 'yes'] as const, 'no')
  const [guide, setGuide] = useState<boolean>(
    controls.action === 'guide' ? true : controls.initialView || controls.targetVm ? false : undefined,
  )
  const empty = !policy.zones.length,
    expanded = guide ?? (empty && hidden !== 'yes')
  const [savedView, storeView] = useStoredChoice('moavi.network.view', views, 'zone')
  const [prefer, setPrefer] = useState(controls.initialView)
  const [focusVM, setFocusVM] = useState(controls.targetVm)
  const [selected, setSelected] = useState<string>()
  // MOAVI: 이상 카드를 누르면 요약을 펼침 · 정상으로 표시 확인 창
  const [opened, setOpened] = useState<string>()
  const [asking, setAsking] = useState<Anomaly | null>(null)
  const [focused, setFocused] = useState(!controls.targetVm)
  const [detail, setDetail] = useState<Detail>()
  const [spread, setSpread] = useState(false),
    [actual, setActual] = useState(false)
  const [criteria, setCriteria] = useState(false),
    [auto, setAuto] = useState(false)
  const [rule, setRule] = useState<{ value: Rule; preview: boolean }>()
  const [response, setResponse] = useState<Response>()
  const [notice, setNotice] = useState('')
  const hero = useRef<HTMLDivElement>(null)
  const active = issues.find((a) => a.id === selected) || issues[0]
  const picked = active?.vmid ? graph.byVM.get(active.vmid) : undefined
  const reach = spread && picked && active?.id === selected ? reachFrom(policy, hosts, graph.samples, picked) : undefined
  const choice = prefer || savedView
  const view = reach || (!licensed && choice !== 'zone') ? 'zone' : choice
  const show = (value: View) => {
    setPrefer(undefined)
    storeView(value)
    setSpread(false)
    setDetail(undefined)
  }
  const choose = (a: Anomaly, spread = false) => {
    setSelected(a.id)
    setFocused(true)
    setSpread(spread)
    setActual(false)
    setFocusVM(undefined)
    setDetail(undefined)
    setGuide(false)
  }
  const reset = () => {
    setDetail(undefined)
    setSpread(false)
    setFocused(false)
    setFocusVM(undefined)
  }
  const close = (
    <button
      className='iconbtn'
      aria-label={t('back')}
      onClick={() => {
        setDetail(undefined)
        setSpread(false)
      }}
    >
      <Icon name='close' />
    </button>
  )
  const saved = () => {
    setResponse(undefined)
    setRule(undefined)
    setNotice(t('saved'))
  }
  const plan = () => {
    setResponse(undefined)
    setNotice('')
    open('plan')
  }
  const policyPage = () => {
    setResponse(undefined)
    board.onOpenPolicy()
  }
  const firewall = () => {
    setRule(undefined)
    setResponse(undefined)
    open('firewall')
  }
  const newRule = (src?: string) => setRule({ value: blankRule(policy, src), preview: false })
  const later = () => {
    setHidden('yes')
    setGuide(false)
  }
  const toggleGuide = () => {
    if (expanded) later()
    else {
      setHidden('no')
      setGuide(true)
    }
  }
  const setupActions = [
    () => open('preflight'),
    licensed ? controls.collection : undefined,
    empty ? policyPage : () => setAuto(true),
    () => (setup.watching ? board.onOpenObservation() : policyPage()),
    () => board.onOpenObservation({}),
    plan,
  ]
  const observe =
    setup.hours % 24
      ? t('hours', { n: setup.elapsed, total: setup.hours })
      : t('days', { n: Math.floor(setup.elapsed / 24), total: setup.hours / 24 })
  const step = setup.next
  const heading = t('progress', { n: setup.count })
  const zones = policy.zones
  const title = (id: string) =>
    id === other ? t('rest') : zones.find((z) => z.id === id)?.name || (id === unassigned ? t('unassigned') : t('outside'))
  const activeVM = focusVM ? graph.byVM.get(focusVM) : undefined
  const announce = () => {
    setDetail(undefined)
    setSpread(false)
    hero.current?.querySelector<HTMLElement>('.net-side')?.focus()
  }
  useLayoutEffect(() => {
    const node = hero.current
    if (!node) return
    const size = () => {
      const y = node.getBoundingClientRect().top + window.scrollY
      node.style.setProperty('--available', Math.floor(window.innerHeight - y - 16) + 'px')
    }
    size()
    // 본문이 차례로 도착하거나 글꼴이 바뀐 뒤에도 화면 상단에서 실제로 차지한 공간을 반영한다.
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(size) : null
    if (node.parentElement) observer?.observe(node.parentElement)
    const shell = node.closest('[data-testid="net-board"]')?.parentElement
    if (shell) observer?.observe(shell)
    if (node.parentElement) for (const row of Array.from(node.parentElement.children)) if (row !== node) observer?.observe(row)
    if (controls.header) observer?.observe(controls.header)
    window.addEventListener('resize', size)
    return () => {
      observer?.disconnect()
      window.removeEventListener('resize', size)
    }
  }, [expanded, drift.count, drift.failed, setup.count, hidden, controls.header, focusVM])
  useEffect(() => {
    if (controls.initialView) storeView(controls.initialView)
  }, [controls.initialView, storeView])
  const header = (
    <HeaderActions
      heading={heading}
      expanded={expanded}
      toggleGuide={toggleGuide}
      canWrite={canWrite}
      newRule={() => newRule()}
      complete={setup.count === 6}
    />
  )
  const bar = (a: number, total: number, watching = 0) => (
    <span className='meter'>
      <i style={{ width: (total ? (100 * a) / total : 0) + '%' }} />
      {watching > 0 && <i style={{ width: (100 * watching) / total + '%', background: 'var(--warn)' }} />}
    </span>
  )
  const stat = (
    key: string,
    icon: SymbolName,
    color: string,
    label: string,
    value: ReactNode,
    unit: string,
    sub: ReactNode,
    dest: string,
    click: () => void,
  ) => (
    <button className='stat' data-testid={'board-sum-' + key} onClick={click} title={dest}>
      <span className='row'>
        <span className={'symbol ' + color}>
          <Icon name={icon} size={17} />
        </span>
        {label}
        {key === 'blocked' && !!board.observationLimit && !board.observationsError && !board.policyError && !board.loading && (
          <span className='tag orange' title={t('observationScope', { n: board.observationLimit })}>
            {t('atLimit')}
          </span>
        )}
        <span className='grow' />
        <Icon name='chev' size={14} />
      </span>
      <strong className={['red', 'orange'].includes(color) ? color : ''}>
        {value}
        <span className='unit'>{value === '—' || value === '…' ? '' : unit}</span>
      </strong>
      <small>{sub}</small>
      <span className='dest'>
        {dest} <Arrow />
      </span>
    </button>
  )
  const pending = edits.pendingChanges
  const incomplete = p.shown.some(
    (id) =>
      !p.coverage[id] || p.coverage[id].unknown > 0 || p.coverage[id].partial || p.coverage[id].sampled || p.coverage[id].computing,
  )
  const disabled = p.shown.reduce(
    (n, id) => n + (p.coverage[id]?.disabled ?? p.coverage[id]?.guests?.filter((g) => g.enabled === false).length ?? 0),
    0,
  )
  const waiting = board.policyError ? '—' : '…'
  const sums = (
    <div className='summary' data-testid='board-summary'>
      {stat(
        'blocked',
        'ban',
        summary.totals.hits ? 'red' : 'green',
        b('sumBlocked') + ' · ' + t('cumulative'),
        board.observationsError || board.policyError ? '—' : board.loading ? '…' : summary.totals.hits.toLocaleString(locale),
        b('unitHits'),
        board.policyError
          ? read('policy')
          : board.observationsError
            ? read('observations')
            : board.loading
              ? '…'
              : b('sumBlockedSub', { k: summary.totals.kinds }),
        v('decide'),
        () => board.onOpenObservation({}),
      )}
      {stat(
        'pending',
        'pending',
        'blue',
        b('pending'),
        pending.count ?? waiting,
        b('unitCount'),
        pending.pending ? t('review') : b('noChanges'),
        t('review'),
        plan,
      )}
      {stat(
        'zones',
        'grid',
        'purple',
        b('sumZones'),
        summary.ingress.enforce,
        b('sumZonesOf', { n: zones.length }),
        empty ? (
          b('noZones')
        ) : (
          <>
            {bar(summary.ingress.enforce, zones.length, setup.watching)}
            {t('watching', { n: setup.watching })}
          </>
        ),
        b('tabStatus'),
        () => open('zones'),
      )}
      {stat(
        'vms',
        'vm',
        'blue',
        b('sumVms'),
        board.coverageError ? '—' : (board.coverage?.enabled ?? waiting),
        board.coverage ? b('sumVmsOf', { n: board.coverage.total }) : '',
        board.coverageError ? (
          read('coverage')
        ) : board.coverage ? (
          <>
            {bar(board.coverage.enabled, board.coverage.total)}
            <b className='orange inline'>
              <Icon name='alert' size={14} />
              {t('fwOff', { n: disabled })}
              {incomplete ? ' + ?' : ''}
            </b>
          </>
        ) : (
          waiting
        ),
        t('firewall'),
        board.onOpenGuests,
      )}
      {stat(
        'anomaly',
        'radar',
        issues.length ? 'red' : 'green',
        b('anomaly'),
        error ? '—' : anomalies.loading ? '…' : hasData ? issues.length : '—',
        b('unitCases'),
        error ||
          (issues.length
            ? kinds
                .filter((k) => issues.some((a) => a.kind === k))
                .slice(0, 3)
                .map((k) => b(k) + ' ' + issues.filter((a) => a.kind === k).length)
                .join(' · ')
            : hasData
              ? t('hour')
              : t('noSamples')),
        t('detect'),
        announce,
      )}
      {stat(
        'drift',
        'list',
        drift.count || drift.failed ? 'orange' : 'green',
        v('drifts'),
        drift.failed ? t('checkFailed') : drift.count || (drift.known ? t('none') : '—'),
        !drift.failed && drift.count ? b('unitCases') : '',
        drift.failed ? d('driftUnavailable') : drift.count ? t('reviewFw') : drift.known ? d('driftCount', { count: 0 }) : '—',
        v('drifts'),
        () => open('drifts'),
      )}
    </div>
  )
  const guideCard = (
    <section className='card'>
      <Cap icon='list' title={t('setup')} extra={<span className='tag blue'>{heading}</span>}>
        <button className='link' onClick={later}>
          {t('later')}
          <Icon name='close' />
        </button>
      </Cap>
      <div className='setupsteps'>
        {setup.done.map((done, i) => (
          <div className={'stage ' + (done ? 'done' : step === i ? 'now' : '')} key={i}>
            <div className='number'>{done ? <Icon name='check' /> : i + 1}</div>
            <div className='grow'>
              <div className='row'>
                <h3>{t('step' + i)}</h3>
                {done ? (
                  <span className='tag green'>{t('done')}</span>
                ) : i === 1 && collection ? (
                  <span className='tag orange'>{collection}</span>
                ) : step === i ? (
                  <span className='tag blue'>{i === 3 && setup.watching ? observe : t('now')}</span>
                ) : null}
              </div>
              <p>{t('desc' + i)}</p>
            </div>
            {i === 1 && licensed && (
              <button className='link' onClick={() => setCriteria(true)}>
                {t('criteria')}
              </button>
            )}
            {setupActions[i] && (
              <button className={'btn ' + (!done && step === i ? 'primary' : '')} onClick={setupActions[i]}>
                {t(i === 2 && empty ? 'createZone' : 'action' + i)}
                <Icon name='chev' size={13} />
              </button>
            )}
          </div>
        ))}
      </div>
      <div className='legend'>
        <Icon name='info' />
        {t('resume')}
      </div>
    </section>
  )
  function describe(a: Anomaly) {
    const ratio = Number.isFinite(a.ratio) ? t('ratio', { n: +a.ratio.toFixed(1) }) : ''
    return [
      a.isNew ? b('new') : '',
      a.service,
      a.bytes != null ? briefBytes(a.bytes) : '',
      ratio,
      a.count
        ? read(a.kind === 'new' ? 'pairs' : a.kind === 'risky' ? 'sources' : a.count === a.targets ? 'targets' : 'ports', {
            count: a.count,
          })
        : '',
    ]
      .filter(Boolean)
      .join(' · ')
  }
  // MOAVI: 이상 카드 요약 — 어느 통신 · 판단 이유 · 정상으로 표시 (화면 공통 단추 모양을 그대로 씀)
  const summaryOf = (a: Anomaly) => {
    const ko = locale !== 'en'
    const rows = data ? ackRowsOf(a, data.pairsNow, anomalyNames) : []
    const shown = rows.slice(0, 4)
    return (
      <div className='summary' data-testid={'anomaly-summary-' + a.id}>
        <h4>{ko ? '어느 통신' : 'Which traffic'}</h4>
        {a.pairKeys.length === 0 ? (
          <p>{ko ? `${a.who} 의 전체 트래픽 양 (VM 단위)` : `Total traffic of ${a.who} (per VM)`}</p>
        ) : shown.length === 0 ? (
          <p className='muted'>{ko ? '지금 표본에 이 통신이 없습니다' : 'Not in the current sample'}</p>
        ) : (
          shown.map((r) => (
            <div key={r.key} className='flow'>
              <span>
                {r.from} <Arrow /> {r.to} <span className='muted'>· {r.service}</span>
              </span>
              <b>{briefBytes(r.bytes)}</b>
            </div>
          ))
        )}
        {rows.length > shown.length && <p className='muted'>{ko ? `그 외 ${rows.length - shown.length}개` : `${rows.length - shown.length} more`}</p>}
        <h4>{ko ? '판단 이유' : 'Why'}</h4>
        <ul>
          {adviceOf(a, ko).reasons.map((x, i) => (
            <li key={i}>{x}</li>
          ))}
        </ul>
        {canWrite && (
          <button className='btn ack' onClick={() => setAsking(a)}>
            <Icon name='checked' size={15} />
            {ko ? '정상으로 표시' : 'Mark as normal'}
          </button>
        )}
      </div>
    )
  }
  const responseBar = () => {
    if (!picked || !active || !canWrite) return null
    const route = graph.samples.find((r) => r.alerts.includes(active.id) && r.from.key === picked.key)
    const actions: Action[] = []
    if ((active.kind === 'exfil' || active.kind === 'risky') && active.pairKeys.length) actions.push('blockIP')
    if (route && active.kind === 'spike') actions.push('cut')
    actions.push('isolate')
    if (route && !actions.includes('cut') && active.kind !== 'risky') actions.push('cut')
    if (picked.zone) actions.push('blockZone')
    return (
      <div className='responses'>
        <div className='between'>
          <b>
            {t('target')} · {picked.name}
          </b>
          <small className='muted inline'>
            <Icon name='lock' size={13} />
            {t('confirmation')}
          </small>
        </div>
        <div className='row'>
          {actions.map((action, i) => (
            <button
              key={action}
              className={'btn ' + (!i ? 'urgent' : '')}
              onClick={() => setResponse({ action, guest: picked, issue: active, route })}
            >
              {t(action)}
            </button>
          ))}
        </div>
      </div>
    )
  }
  const detailPanel = () => {
    if (!detail) return null
    if ('zone' in detail) {
      const id = detail.zone,
        z = zones.find((x) => x.id === id)
      const list = vm.filter((g) => (g.zone || unassigned) === id)
      const links = graph.zones.filter((r) => r.from.zone === id || r.to.zone === id)
      return (
        <>
          <Cap icon='layers' title={title(id) + ' · ' + t('detail')}>
            {close}
          </Cap>
          <div className='sidebody'>
            <b className='orange'>
              {z ? b(z.state === 'disabled' ? 'off' : z.state) : ''} ·{' '}
              {p.known ? t('fwOff', { n: list.filter((g) => g.firewall === false).length }) : '—'}
              {list.some((g) => g.firewall == null) ? ' + ?' : ''}
            </b>
            <h3>{t('zoneDetails', { n: links.length })}</h3>
            <div>
              {links.map((r, i) => (
                <button className='between listline' style={{ width: '100%' }} key={i} onClick={() => setDetail({ edge: r })}>
                  <span>
                    {title(r.from.zone)} <Arrow /> {title(r.to.zone)}
                  </span>
                  <span>{service(r)}</span>
                  <span className='tag'>{t(r.status)}</span>
                </button>
              ))}
            </div>
            <h3>{t('vms', { n: list.length })}</h3>
            <div className='nodelist zoneVM'>
              {list.map((g) => (
                <span key={g.key}>
                  <button onClick={() => setDetail({ guest: g })}>{g.name}</button>
                  <b className={g.firewall === false ? 'orange' : 'muted'}>{g.firewall === false ? v('fwOff') : g.ips?.[0] || '—'}</b>
                </span>
              ))}
            </div>
            {z && canWrite && (
              <button className='btn blue' onClick={() => newRule(z.id)}>
                <Icon name='plus' />
                {t('create')}
              </button>
            )}
          </div>
        </>
      )
    }
    if ('guest' in detail) {
      const g = detail.guest
      return (
        <>
          <Cap title={g.name + ' · ' + g.vmid} icon='vm'>
            {close}
          </Cap>
          <div className='sidebody'>
            <b>
              {title(g.zone)} · {g.node} · {g.firewall == null ? '—' : v(g.firewall ? 'fwOn' : 'fwOff')}
            </b>
            <span>{g.ips?.join(', ')}</span>
            {graph.vm
              .filter((r) => r.from.key === g.key || r.to.key === g.key)
              .map((r, i) => (
                <button className='listline' key={i} onClick={() => setDetail({ edge: r })}>
                  {r.from.name}
                  <Arrow />
                  {r.to.name} · {service(r)}
                </button>
              ))}
            <button className='btn' onClick={() => open('zone')}>
              {t('expand')}
            </button>
          </div>
        </>
      )
    }
    const r = detail.edge
    const caption = (e: Route['from']) => (e.key === e.zone ? title(e.zone) : e.name)
    return (
      <>
        <Cap title={t('detail')} icon='flow'>
          {close}
        </Cap>
        <div className='sidebody'>
          <h2>
            {caption(r.from)}
            <Arrow />
            {caption(r.to)}
          </h2>
          <b>
            {r.proto && service(r)} · {t(r.status)}
          </b>
          {r.bytes != null && <p>sFlow · {briefBytes(r.bytes)}</p>}
          {r.hits != null && (
            <p>
              {t('pendingHits')} · {r.hits.toLocaleString(locale)}
              {b('unitHits')}
            </p>
          )}
          {canWrite && r.proto && r.from.zone !== other && (
            <button className='btn primary' onClick={() => setRule({ value: pathRule(r), preview: true })}>
              {t('create')}
            </button>
          )}
        </div>
      </>
    )
  }
  const side = () => {
    if (detail) return detailPanel()
    if (reach)
      return (
        <>
          <Cap icon='route' title={t('spread')} extra={<span className='tag red'>{b(active.kind)}</span>}>
            {close}
          </Cap>
          <div className='sidebody reachBody'>
            <div className='between'>
              <b>{picked.name}</b>
              <Switch
                small
                label={t('spread')}
                value={actual ? 'actual' : 'compare'}
                onChange={(key) => setActual(key === 'actual')}
                items={[
                  ['compare', t('compare')],
                  ['actual', t('onlyActual')],
                ]}
              />
            </div>
            <div className='stats2'>
              <div>
                <small>{t('possible')}</small>
                <strong>{reach.blast && p.known ? t('vms', { n: reach.blast.reachedVms }) : '—'}</strong>
              </div>
              <div>
                <small>{t('actual')}</small>
                <strong>
                  {t('vms', { n: reach.vms })} <small>{reach.ips.length ? ' + IP ' + reach.ips.length : ''}</small>
                </strong>
              </div>
            </div>
            {!actual &&
              [1, 2, 3].map((n) => (
                <div className='level' key={n}>
                  <b>{t('stage' + n)}</b>
                  <span>
                    {reach.blast?.steps
                      .filter((s) => Math.min(3, s.level) === n)
                      .map((s) => s.zone.name)
                      .join(' · ') || '—'}
                  </span>
                </div>
              ))}
            <div className='listline'>
              <b>{t('actual')}</b> · {[...new Set(reach.direct.map((r) => r.to.name))].join(' · ') || '—'}
            </div>
            <div className='note'>{t('scope')}</div>
          </div>
          {responseBar()}
        </>
      )
    const status = telemetry.error || !telemetry.data ? '—' : collection || (receiving ? t('receiving') : t('noSamples'))
    return (
      <>
        <Cap
          icon='radar'
          red
          title={t('detect')}
          extra={
            <>
              <span className={'tag ' + (issues.length ? 'red' : 'green')}>
                {error || anomalies.loading || !hasData ? '—' : issues.length + b('unitCases')}
              </span>
              {last && (
                <span className='caption clip'>
                  {t('last')} {stamp(last)}
                </span>
              )}
            </>
          }
        >
          {licensed && (
            <button className='btn sm' onClick={() => setCriteria(true)}>
              <Icon name='tune' size={15} />
              {t('criteria')}
            </button>
          )}
        </Cap>
        <div className='inner'>
          <div className='clock between'>
            <b className='inline'>
              {t('detect')}
              <Arrow />
              {t('spread')}
              <Arrow />
              {t('deny')}
            </b>
            <span>
              {t('hour')} · {timeZone}
            </span>
          </div>
          {error || anomalies.loading ? (
            <div className='empty' role='status'>
              {error || b('anomalyLoading')}
            </div>
          ) : !issues.length ? (
            <>
              <div className='empty collector'>
                <span className={'halo ' + (hasData ? '' : 'idle')}>
                  <Icon name={hasData ? 'checked' : 'radar'} size={32} />
                </span>
                <strong className={hasData ? 'green' : ''}>{t(hasData ? 'clean' : 'noSamples')}</strong>
                <p>{hasData ? b('anomalyNone') : read('empty')}</p>
                {setupActions[1] && (
                  <button className='btn blue' onClick={setupActions[1]}>
                    <Icon name='gear' />
                    {t('action1')}
                  </button>
                )}
              </div>
              <div className='health'>
                <div className='between'>
                  <b>sFlow · {status}</b>
                  <span>{last ? stamp(last) : telemetry.error || !telemetry.data ? '—' : t('never')}</span>
                </div>
                <div className='between'>
                  <b>{t('kinds')}</b>
                  <b>
                    {kindsOn ?? '—'} / {kinds.length}
                  </b>
                </div>
                <div className='between'>
                  <b>{t('history')}</b>
                  <b>{anomalies.settings ? alerts.length : '—'}</b>
                </div>
                {alerts.slice(0, 2).map((a, i) => (
                  <small key={i}>
                    {stamp(a.lastSeen)} · {t(a.status === 'acked' ? 'acknowledged' : a.status === 'resolved' ? 'resolved' : 'active')}
                  </small>
                ))}
              </div>
            </>
          ) : (
            <div className='events'>
              {issues.map((a) => {
                const tone = a.level === 'danger' ? 'red' : a.level === 'warn' ? 'orange' : 'blue'
                const row = graph.samples.find((r) => r.alerts.includes(a.id))
                const time = alerts.find((e) => e.anomalyId === a.id)?.lastSeen
                const target = a.kind === 'risky' ? row?.from.name : a.target || row?.to.name
                return (
                  <div key={a.id} className={'event ' + (a === active ? 'current' : '') + (opened === a.id ? ' open' : '')}>
                    <div className='between'>
                      <div className='inline'>
                        <span className={'tag ' + tone}>
                          <Icon name={a.kind === 'scan' ? 'scan' : a.kind === 'exfil' ? 'out' : 'pulse'} size={14} />
                          {b(a.kind)}
                        </span>
                        <b className={tone}>{t(a.level)}</b>
                      </div>
                      {time && (
                        <time>
                          {t('lastAlert')} {stamp(time)}
                        </time>
                      )}
                    </div>
                    <button className='item' data-testid={'finding-' + a.id} onClick={() => { choose(a); setOpened(o => (o === a.id ? undefined : a.id)) }} aria-pressed={a === active} aria-expanded={opened === a.id}>
                      <span className='clip'>
                        {a.kind === 'risky' ? target : a.who}{' '}
                        {target && (
                          <>
                            <Arrow /> {a.kind === 'risky' ? a.who : target}
                          </>
                        )}
                      </span>
                      <Icon name='chev' />
                    </button>
                    <div className='reason clip' title={describe(a)}>
                      {describe(a)}
                    </div>
                    {opened === a.id && summaryOf(a)}
                    <div className='between'>
                      {a.vmid && graph.byVM.has(a.vmid) && (
                        <button className='link' onClick={() => choose(a, true)}>
                          <Icon name='route' />
                          {t('howFar')}
                          <Arrow />
                        </button>
                      )}
                      <button className='link end' onClick={() => board.onOpenAnomaly({ id: a.id, vmid: a.vmid })}>
                        {t('detail')}
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
        {responseBar()}
        <AnomalyAckDialog
          anomaly={asking}
          title={asking ? b(asking.kind) : ''}
          text={asking ? describe(asking) : ''}
          rows={asking && data ? ackRowsOf(asking, data.pairsNow, anomalyNames) : []}
          connectionId={conn || ''}
          onClose={() => setAsking(null)}
          onDone={async () => { await anomalies.reloadAcks(); setOpened(undefined) }}
        />
      </>
    )
  }
  const top = (
    <div className='moavi-net' data-theme={theme.palette.mode}>
      {controls.header ? createPortal(header, controls.header) : header}
      {sums}
      {focusVM && (
        <div className='net-setupRow card'>
          <Icon name='vm' />
          <button className='link' onClick={() => (activeVM ? setDetail({ guest: activeVM }) : open('zone'))}>
            {activeVM?.name} · VM {focusVM}
          </button>
          <button className='link end' onClick={() => open('zone')}>
            {t('expand')}
          </button>
          <button className='iconbtn' aria-label={t('allPaths')} onClick={reset}>
            <Icon name='close' />
          </button>
        </div>
      )}
      {!!drift.count && (
        <div role='status' className='notice between' data-testid='drift-notice'>
          <span className='inline'>
            <Icon name='alert' />
            <b>{d('driftCount', { count: drift.count })}</b>
            {d('driftReason')}
            {drift.failed && d('driftPartial')}
          </span>
          <button onClick={() => open('drifts')}>
            {d('driftReview')}
            <Icon name='chev' />
          </button>
        </div>
      )}
      {!expanded && !empty && setup.count < 6 && hidden !== 'yes' && (
        <div className='net-setupRow card'>
          <b className='inline'>
            <Icon name='list' />
            {t('setup')}
          </b>
          {heading}
          {collection && <b className='orange'>{collection}</b>}
          <b className='blue'>{step === 3 && setup.watching ? observe : t('step' + step)}</b>
          <div className='track'>
            <i style={{ width: Math.min(100, 100 * (step === 3 ? setup.elapsed / setup.hours : setup.count / 6)) + '%' }} />
          </div>
          {collection && step !== 1 && setupActions[1] && (
            <button className='link' onClick={setupActions[1]}>
              {t('action1')}
            </button>
          )}
          {setupActions[step] && (
            <button className='btn sm end' onClick={setupActions[step]}>
              {t('action' + step)}
            </button>
          )}
          <button className='link' onClick={toggleGuide}>
            {t('unfold')}
            <Icon name='chev' />
          </button>
        </div>
      )}
      <div className='split net-primary' ref={hero}>
        {expanded ? (
          guideCard
        ) : empty && view === 'zone' && !reach ? (
          <section className='card'>
            <Cap icon='flow' title={t('flow')}>
              <button className='btn' onClick={() => open('zone')}>
                {t('expand')}
              </button>
            </Cap>
            <div className='empty'>
              {b('noZones')}
              <button className='btn primary' onClick={toggleGuide}>
                {t('setup')}
              </button>
              {licensed && (
                <button className='btn' onClick={() => show('vm')}>
                  {t('vmMap')}
                </button>
              )}
            </div>
          </section>
        ) : (
          <Maps
            view={view}
            change={show}
            graph={graph}
            observationsError={board.observationsError}
            observationLimit={board.observationLimit}
            trafficLimits={anomalies.trafficLimits}
            detectionError={!!error || anomalies.loading}
            trafficFailed={!!anomalies.pairsError}
            trafficLoading={anomalies.pairsLoading}
            connections={p.connections}
            selectedIssue={focused && selected ? active : undefined}
            licensed={licensed}
            known={p.known}
            zones={zones}
            vm={vm}
            connection={conn}
            issueVMs={issues.map((a) => a.vmid)}
            selected={focused ? active?.id : undefined}
            focusVM={focusVM}
            reach={reach}
            actual={actual}
            anomalyOnly={controls.odd}
            clear={reset}
            expand={() => open(view === 'vm' ? 'vm' : 'zone')}
            onZone={(zone) => setDetail({ zone })}
            onGuest={(guest) => setDetail({ guest })}
            onEdge={(edge) => setDetail({ edge })}
          />
        )}
        <section className='card net-side' tabIndex={-1}>
          {side()}
        </section>
      </div>
    </div>
  )
  function allow(ids: string[], live: boolean) {
    const row = (live ? records : pendingRows).find((r) => ids.includes(r.id))
    if (row) setRule({ value: fromRow(row, vm, live), preview: true })
  }
  const endpointName = (ip: string, conn: string) => graph.byIP.get(conn + '|' + ip)?.name
  return (
    <MicrosegAccessProvider value={access}>
      <style>{overviewStyles}</style>
      <RunStrip
        connectionId={conn}
        runs={tracked.runs}
        onRemove={tracked.removeRun}
        onFinished={(id) => {
          tracked.endRun(id)
          void p.reload()
        }}
      />
      <MoaviNetBoard
        {...board}
        pendingChanges={pending.count}
        canWrite={canWrite}
        records={controls.records}
        hero={controls.records ? undefined : top}
        endpointName={endpointName}
        recent={controls.records ? records : undefined}
        partial={partial}
        recentError={failed}
        recentLoading={rings.loading}
        onRule={allow}
      />
      {criteria && (
        <AnomalyCriteriaDialog
          open
          onClose={() => setCriteria(false)}
          settings={anomalies.settings}
          canEdit={canEdit && !!anomalies.settings && !anomalies.settingsError && !rbac?.loading}
          onSaved={() => void anomalies.reloadSettings()}
        />
      )}
      {auto && (
        <AutoAssignDialog
          connectionId={conn}
          zones={zones}
          canWrite={access.canWriteOn(conn)}
          onSaved={() => void p.reload()}
          onClose={() => setAuto(false)}
        />
      )}
      {rule && (
        <RuleDialog
          policy={policy}
          vm={vm}
          initial={rule.value}
          preview={rule.preview}
          edits={edits}
          routes={graph.vm}
          close={() => setRule(undefined)}
          saved={saved}
          firewall={firewall}
          canWrite={canWrite}
          partial={!!board.observationsError || !!board.observationLimit}
        />
      )}
      {response && (
        <ResponseDialog
          response={response}
          current={issues.find((a) => a.id === response.issue.id)}
          policy={policy}
          samples={graph.samples}
          vm={vm}
          canWrite={canWrite}
          edits={edits}
          reload={p.reload}
          connection={conn}
          close={() => setResponse(undefined)}
          saved={saved}
          policyPage={policyPage}
          firewall={firewall}
          plan={plan}
          success={() => {
            setResponse(undefined)
            setNotice(t('added'))
          }}
        />
      )}
      <Snackbar
        open={!!notice}
        anchorOrigin={{ vertical: 'top', horizontal: 'center' }}
        autoHideDuration={5500}
        message={notice}
        onClose={() => setNotice('')}
        action={
          notice === t('saved') ? (
            <button style={{ color: 'inherit', background: 'none', border: 0, cursor: 'pointer' }} onClick={plan}>
              {t('review')}
            </button>
          ) : null
        }
      />
    </MicrosegAccessProvider>
  )
}
