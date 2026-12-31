'use client'

// MOAVI 대시보드 '네트워크 보안' 위젯 (시안: codex-drafts/net-widget, 2026-12-31 승인)
//  머리: 이름 · 현황 보기 → 방화벽 켜짐/들어오기 막음 · sFlow 수신 n/전체 · 연결 고르기
//  이상 탐지(최근 1시간): 건수 · 위험/주의 → 최근 이상 경로 3개(출발 → 목적지 · 종류 · 근거 · 마지막 경보)
//  숫자 4칸: 막힌 통신(보류 관찰 누적) · 설정 불일치 · VM 방화벽 켜짐 · 적용 대기 → (높을 때) 상위 막힌 경로 3개
//  숫자는 네트워크 보안 > 현황과 같은 계산(netBoard · useDriftCount · usePolicyCoverage · usePendingChanges · useAnomalies)
//  누르면 네트워크 보안의 해당 화면으로. 마이크로세그멘테이션(Enterprise) 전용, 이상 탐지는 sFlow 모니터링 기능이 있을 때
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/dashboard/widgets/ 로 복사합니다. 수정은 moavi/overlay 에서.

import React, { useEffect, useMemo, useRef, useState } from 'react'

import { useLocale, useTimeZone } from 'next-intl'
import Link from 'next/link'
import useSWR from 'swr'
import { Box, ButtonBase, CircularProgress, MenuItem, Select, Typography, useTheme } from '@mui/material'

import { Features, useLicense } from '@/contexts/LicenseContext'
import { usePVEConnections } from '@/hooks/useConnections'
import { getClusterOptions } from '@/lib/api/firewall'
import { useMicrosegPolicy } from '@/lib/microseg/useMicroseg'
import { useMicrosegSuggestions } from '@/lib/microseg/useMicrosegLists'
import type { MicrosegPolicy } from '@/lib/microseg/types'
import type { TelemetryHealth } from '@/lib/sflow/telemetryState'
import { policyScope, shownFlows } from '@/app/(dashboard)/automation/network/components/dashboardAggregate'
import { POSTURE_SUGGESTIONS_LIMIT } from '@/app/(dashboard)/automation/network/components/dashboardPosture'
import { usePolicyCoverage } from '@/app/(dashboard)/automation/network/components/usePolicyReads'
import { usePendingChanges } from '@/app/(dashboard)/automation/network/components/microseg/usePendingChanges'
import { pickConnection, readStoredConnection } from '@/app/(dashboard)/automation/network/networkLink'
import { netBoard } from '@/components/moavi/enterprise/network/netBoard'
import { topBlockedPairs } from '@/components/moavi/enterprise/network/netWatch'
import { useDriftCount } from '@/components/moavi/enterprise/network/MoaviDriftNotice'
import { FLOW_WINDOW } from '@/components/moavi/enterprise/network/overview/FlowSearch'
import { reception } from '@/components/moavi/enterprise/network/overview/model'
import { useAnomalies } from '@/components/moavi/enterprise/network/traffic/MoaviAnomalyTab'
import type { Anomaly } from '@/components/moavi/enterprise/network/traffic/anomalyModel'

import { widgetColors } from './themeColors'

const TEXT = {
  ko: {
    title: '네트워크 보안', open: '현황 보기', fwOn: '방화벽 켜짐', fwOff: '방화벽 꺼짐', inDrop: '들어오기 막음', inAllow: '들어오기 허용',
    sflow: (n: number, t: number) => `sFlow 수신 ${n}/${t}`, sflowNone: 'sFlow 수집 없음',
    anomaly: '이상 탐지', hour: '최근 1시간', unit: '건', danger: '위험', warn: '주의', info: '정보', detail: '상세 보기',
    clean: '최근 1시간 동안 찾은 이상이 없습니다', noSample: '수신한 통신 표본이 없어 판정하지 못했습니다', notLicensed: 'sFlow 모니터링 기능이 없어 이상 탐지를 쓸 수 없습니다',
    readFail: '읽지 못했습니다', retry: '다시 시도',
    cols: ['최근 이상 경로', '종류', '탐지 근거', '마지막 경보'],
    kinds: { exfil: '유출 의심', scan: '스캔 의심', risky: '주의 포트', new: '새 연결', spike: '급증', drop: '급감' } as Record<string, string>,
    more: (n: number) => `외 ${n}개`,
    notAlerted: '경보 안 함',
    blocked: '막힌 통신', cumulative: '보류 관찰 누적', hits: '회', drift: '설정 불일치', vms: 'VM 방화벽 켜짐', pending: '적용 대기', none: '없음',
    top: '상위 막힌 경로', all: '전체 보기', noBlocked: '막힌 통신이 없습니다', noZones: '영역을 아직 만들지 않았습니다', setZones: '영역 설정',
    noConn: 'Proxmox 연결이 없습니다',
  },
  en: {
    title: 'Network security', open: 'Overview', fwOn: 'Firewall on', fwOff: 'Firewall off', inDrop: 'inbound blocked', inAllow: 'inbound allowed',
    sflow: (n: number, t: number) => `sFlow ${n}/${t}`, sflowNone: 'No sFlow collection',
    anomaly: 'Anomalies', hour: 'last hour', unit: '', danger: 'Danger', warn: 'Warning', info: 'Info', detail: 'Details',
    clean: 'No anomalies in the last hour', noSample: 'No traffic samples received, nothing to judge', notLicensed: 'Anomaly detection needs the sFlow monitoring feature',
    readFail: 'Could not read', retry: 'Retry',
    cols: ['Recent anomalous paths', 'Kind', 'Evidence', 'Last alert'],
    kinds: { exfil: 'Possible exfiltration', scan: 'Possible scan', risky: 'Risky port', new: 'New links', spike: 'Spike', drop: 'Drop' } as Record<string, string>,
    more: (n: number) => `+${n} more`,
    notAlerted: 'not alerted',
    blocked: 'Blocked', cumulative: 'pending observations', hits: '', drift: 'Drifts', vms: 'VM firewall on', pending: 'Pending changes', none: 'None',
    top: 'Top blocked paths', all: 'All', noBlocked: 'Nothing blocked', noZones: 'No zones yet', setZones: 'Set up zones',
    noConn: 'No Proxmox connection',
  },
}
type Text = (typeof TEXT)['ko']

const RED = '#DC2626', ORANGE = '#D97706', GREEN = '#16A34A'
const LEVEL = { danger: 0, warn: 1, info: 2 } as const

function size(b: number) {
  const u = ['B', 'KiB', 'MiB', 'GiB', 'TiB']
  let v = Math.max(0, b), i = 0
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i++ }
  return `${v >= 10 || i === 0 ? Math.round(v) : v.toFixed(1)} ${u[i]}`
}

/** 배수 — 100 배 아래는 소수 한 자리 (12.6배) */
const ratioText = (r: number) => (r >= 100 ? String(Math.round(r)) : String(Math.round(r * 10) / 10))

/** 탐지 근거 한 줄 — 현황 카드와 같은 값 */
export function evidenceOf(a: Anomaly, ko: boolean): string {
  switch (a.kind) {
    case 'spike': { const r = a.ratio === Infinity ? null : ratioText(a.ratio ?? 0); return ko ? `평소의 ${r ?? '여러'}배` : `${r ?? 'many'}× usual` }
    case 'drop': return ko ? '평소보다 크게 줄어듦' : 'dropped sharply'
    case 'scan': return ko ? `대상 ${a.count ?? 0}곳` : `${a.count ?? 0} targets`
    case 'exfil': return ko ? `바깥으로 ${size(a.bytes ?? 0)}` : `${size(a.bytes ?? 0)} out`
    case 'risky': return ko ? `바깥 ${a.count ?? 0}곳 → ${a.service ?? ''}` : `${a.count ?? 0} outside → ${a.service ?? ''}`
    default: return `${a.service ?? ''}`.trim()
  }
}

const health = async (url: string): Promise<TelemetryHealth> => {
  const r = await fetch(url)
  if (!r.ok) throw Error(String(r.status))
  const d = await r.json()
  if (!Array.isArray(d?.agents)) throw Error('sFlow')
  return d
}

/** 적용 대기 — 정책을 읽은 뒤에만 (현황과 같은 계산) */
function PendingCount({ conn, policy, onCount }: { conn: string; policy: MicrosegPolicy; onCount: (n: number | null) => void }) {
  const { count } = usePendingChanges(conn, policy)
  useEffect(() => { onCount(count) }, [count, onCount])
  return null
}

function MoaviNetSecurityWidget({ config, onUpdateSettings }: { config?: { settings?: { connectionId?: string } }; onUpdateSettings?: (s: Record<string, unknown>) => void }) {
  const ko = !String(useLocale()).startsWith('en')
  const L = TEXT[ko ? 'ko' : 'en']
  const { hasFeature, loading: licenseLoading } = useLicense()
  const licensed = hasFeature(Features.MICROSEGMENTATION)
  const sflow = hasFeature(Features.SFLOW_MONITORING)
  const conns = usePVEConnections()
  const connections: { id: string; name: string }[] = useMemo(() => ((conns.data as any)?.data ?? []).map((c: any) => ({ id: c.id, name: c.name })), [conns.data])
  const [stored, setStored] = useState<string | null>(null)
  useEffect(() => { setStored(readStoredConnection()) }, [])
  const conn = pickConnection(connections, [config?.settings?.connectionId, stored])

  const box = (children: React.ReactNode, center = false) => (
    <Box sx={{ height: '100%', p: 1.5, display: 'flex', flexDirection: 'column', overflow: 'hidden', ...(center && { alignItems: 'center', justifyContent: 'center' }) }}>{children}</Box>
  )
  if (!licenseLoading && !licensed) {
    return box(<>
      <i className='ri-vip-crown-fill' style={{ fontSize: '2.2857rem', color: 'var(--mui-palette-warning-main)', marginBottom: 8 }} />
      <Typography variant='caption' sx={{ color: 'text.secondary' }}>Enterprise · {L.title}</Typography>
    </>, true)
  }
  if (licenseLoading || conns.isLoading) return box(<CircularProgress size={24} sx={{ color: 'text.secondary' }} />, true)
  if (!conn) return box(<Typography variant='caption' sx={{ color: 'text.secondary' }}>{L.noConn}</Typography>, true)
  return (
    <Body key={conn} conn={conn} connections={connections} sflow={sflow} L={L} ko={ko}
      onPick={id => onUpdateSettings?.({ connectionId: id })} />
  )
}

function Body({ conn, connections, sflow, L, ko, onPick }: { conn: string; connections: { id: string; name: string }[]; sflow: boolean; L: Text; ko: boolean; onPick: (id: string) => void }) {
  const theme = useTheme()
  const isDark = theme.palette.mode === 'dark'
  const c = widgetColors(isDark)
  const timeZone = useTimeZone()
  const locale = useLocale()
  const ref = useRef<HTMLDivElement>(null)
  const [dims, setDims] = useState({ w: 800, h: 600 })
  useEffect(() => {
    const el = ref.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(([e]) => setDims({ w: e.contentRect.width, h: e.contentRect.height }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const wide = dims.w >= 620
  // 기본 높이(9줄)에서 상위 막힌 경로까지 보이게
  const tall = dims.h >= 300

  // 누르면 네트워크 보안의 해당 화면 (링크라 새 탭으로도 열 수 있음)
  const href = (q: Record<string, string>) => `/automation/network?${new URLSearchParams({ connection: conn, ...q })}`

  // 정책 · 막힌 통신 (현황과 같은 범위 · 같은 계산)
  const read = useMicrosegPolicy(conn)
  const policy = read.error ? undefined : read.data
  const scope = useMemo(() => policyScope(policy?.clusters, conn, connections), [policy, conn, connections])
  const pending = useMicrosegSuggestions(conn, { status: 'pending', limit: POSTURE_SUGGESTIONS_LIMIT })
  const rows = useMemo(() => shownFlows(pending.data, scope, scope.readIds) ?? [], [pending.data, scope])
  const board = useMemo(() => (policy ? netBoard({ zones: policy.zones, flows: policy.flows, suggestions: rows }) : null), [policy, rows])
  const zoneName = useMemo(() => new Map((policy?.zones ?? []).map(z => [z.id, z.name])), [policy])
  const top = useMemo(() => topBlockedPairs(rows, 3), [rows])
  const coverage = usePolicyCoverage(scope.readIds)
  const fw = scope.readIds.map(id => coverage.byCluster[id]).filter(Boolean)
  const vmOn = fw.length ? { on: fw.reduce((n, x) => n + x!.enabled, 0), total: fw.reduce((n, x) => n + x!.total, 0) } : null
  const drift = useDriftCount(conn, connections)
  const [pendingCount, setPendingCount] = useState<number | null>(null)
  const options = useSWR(['moavi-net-widget-fw', conn], () => getClusterOptions(conn), { refreshInterval: 60000, revalidateOnFocus: false })

  // 이상 탐지 · 수신 상태
  const anomalies = useAnomalies(conn, FLOW_WINDOW, sflow)
  const telemetry = useSWR(sflow ? '/api/v1/orchestrator/sflow?endpoint=health' : null, health, { refreshInterval: 60000, revalidateOnFocus: false })
  const rec = reception(telemetry.data?.agents, conn)
  const issues = useMemo(() => [...(anomalies.data?.anomalies ?? [])].sort((a, b) => LEVEL[a.level] - LEVEL[b.level]), [anomalies.data])
  // 경보 목록을 아직 못 읽었으면 '—', 읽었는데 없으면 '경보 안 함'(알림 기준 아래이거나 정상으로 표시)
  const lastAlert = (a: Anomaly) => !anomalies.alerts ? null : anomalies.alerts.filter(x => x.connectionId === conn && x.anomalyId === a.id).map(x => x.lastSeen).sort().at(-1)
  const clock = (iso?: string | null) => iso === null ? '—' : (iso && Number.isFinite(Date.parse(iso)) ? new Date(iso).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false, timeZone }) : L.notAlerted)
  const anomalyError = anomalies.error || anomalies.settingsError
  const hasSample = !!(anomalies.data?.pairsNow?.length || anomalies.data?.talkersNow?.length || issues.length)
  const danger = issues.filter(a => a.level === 'danger').length, warn = issues.filter(a => a.level === 'warn').length
  const shown = issues.slice(0, 3)

  const muted = c.textMuted
  const line = isDark ? '#2A4064' : '#DFE5EE'
  const chip = (lv: Anomaly['level']) => {
    const col = lv === 'danger' ? RED : lv === 'warn' ? ORANGE : (isDark ? '#93C5FD' : '#1D4ED8')
    return <Box component='span' sx={{ px: 0.75, py: 0.1, borderRadius: 1, fontSize: 12, fontWeight: 700, color: col, border: `1px solid ${col}`, whiteSpace: 'nowrap' }}>{L[lv]}</Box>
  }
  const pathText = (a: Anomaly) => {
    const more = a.kind === 'new' && (a.count ?? 0) > 1 ? ` ${L.more((a.count ?? 0) - 1)}` : ''
    if (a.kind === 'risky') return <>{a.service} <Arrow /> {a.who}{more}</>
    return <>{a.who}{a.target ? <> <Arrow /> {a.target}</> : null}{more}</>
  }
  const anomalyHref = (a: Anomaly) => href(a.vmid ? { vm: String(a.vmid) } : { tab: 'dashboard' })

  const num = (v: React.ReactNode, unit: string, color?: string) => (
    <Typography component='span' sx={{ fontSize: wide ? 26 : 18, fontWeight: 800, lineHeight: 1.1, whiteSpace: 'nowrap', color: color ?? 'text.primary', fontVariantNumeric: 'tabular-nums' }}>
      {v}<Box component='span' sx={{ fontSize: 13, fontWeight: 500, color: muted, ml: 0.25 }}>{v === '—' || v === '…' ? '' : unit}</Box>
    </Typography>
  )
  const cell = (key: string, icon: string, label: string, value: React.ReactNode, to: string) => (
    <ButtonBase key={key} data-testid={`net-widget-${key}`} component={Link} href={to} sx={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', alignItems: wide ? 'flex-start' : 'center', gap: 0.25, px: 1.25, py: 0.75, borderRadius: 1, '&:hover': { bgcolor: 'action.hover' }, '& + &': { borderLeft: `1px solid ${line}` } }}>
      <Typography sx={{ fontSize: 12.5, color: muted, display: 'flex', alignItems: 'center', gap: 0.5, whiteSpace: 'nowrap' }}><i className={icon} style={{ fontSize: 14 }} />{label}</Typography>
      {value}
    </ButtonBase>
  )

  const optionsData = options.data as { enable?: number; policy_in?: string } | undefined
  const zonesEmpty = !!policy && policy.zones.length === 0
  const blockedValue = read.error || pending.error ? '—' : !board ? '…' : board.totals.hits.toLocaleString(locale)

  return (
    <Box ref={ref} data-testid='moavi-net-widget' sx={{ height: '100%', p: 1.5, display: 'flex', flexDirection: 'column', gap: 1, overflow: 'hidden' }}>
      {policy && <PendingCount conn={conn} policy={policy} onCount={setPendingCount} />}
      {/* 머리 */}
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
        <i className='ri-shield-check-line' style={{ fontSize: 18, color: theme.palette.primary.main }} />
        <Typography sx={{ fontWeight: 700, fontSize: 15, flex: 1 }}>{L.title}</Typography>
        <ButtonBase component={Link} href={href({ tab: 'dashboard' })} sx={{ fontSize: 13, fontWeight: 600, color: 'primary.main', gap: 0.5, px: 0.5, borderRadius: 1 }}>{L.open}<i className='ri-arrow-right-up-line' /></ButtonBase>
      </Box>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25, flexWrap: 'wrap', fontSize: 12.5, color: muted }}>
        {optionsData && (
          <Box component='span' sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5 }}>
            <i className={optionsData.enable ? 'ri-checkbox-circle-line' : 'ri-error-warning-line'} style={{ color: optionsData.enable ? GREEN : ORANGE }} />
            <b style={{ color: 'var(--mui-palette-text-primary)' }}>{optionsData.enable ? L.fwOn : L.fwOff}</b>
            {optionsData.enable ? ` · ${optionsData.policy_in === 'DROP' || optionsData.policy_in === 'REJECT' ? L.inDrop : L.inAllow}` : ''}
          </Box>
        )}
        {sflow && (
          <Box component='span' sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5 }}>
            <i className='ri-broadcast-line' style={{ color: rec.complete ? GREEN : rec.total ? ORANGE : muted }} />
            <b style={{ color: 'var(--mui-palette-text-primary)' }}>{telemetry.error ? '—' : rec.total ? L.sflow(rec.n, rec.total) : L.sflowNone}</b>
          </Box>
        )}
        <Box sx={{ flex: 1 }} />
        {connections.length > 1 && (
          <Select size='small' variant='standard' disableUnderline value={conn} onChange={e => onPick(String(e.target.value))}
            inputProps={{ 'aria-label': 'connection' }} sx={{ fontSize: 12.5, fontWeight: 600, '& .MuiSelect-select': { py: 0 } }}>
            {connections.map(x => <MenuItem key={x.id} value={x.id} sx={{ fontSize: 13 }}>{x.name}</MenuItem>)}
          </Select>
        )}
      </Box>

      {/* 이상 탐지 */}
      <ButtonBase data-testid='net-widget-anomaly' component={Link} href={href({ tab: 'dashboard' })} sx={{ display: 'flex', alignItems: 'center', gap: 1.5, px: 1.5, py: 1, border: `1px solid ${issues.length ? (isDark ? '#7F1D1D' : '#FECACA') : line}`, borderRadius: 1.5, justifyContent: 'flex-start', textAlign: 'left' }}>
        <i className='ri-radar-line' style={{ fontSize: 26, color: issues.length ? RED : muted }} />
        <Box>
          <Typography sx={{ fontWeight: 700, fontSize: 14, color: issues.length ? RED : 'text.primary' }}>{L.anomaly}</Typography>
          <Typography sx={{ fontSize: 12, color: muted }}>{L.hour}</Typography>
        </Box>
        <Box sx={{ width: '1px', alignSelf: 'stretch', bgcolor: line }} />
        {!sflow ? <Typography sx={{ fontSize: 13, color: muted }}>{L.notLicensed}</Typography>
          : anomalyError ? <Typography sx={{ fontSize: 13, color: muted }}>{L.readFail}</Typography>
          : num(anomalies.loading ? '…' : hasSample ? issues.length : '—', L.unit, issues.length ? RED : undefined)}
        {danger > 0 && <Box component='span' sx={{ px: 1, py: 0.25, borderRadius: 1, fontSize: 12.5, fontWeight: 700, color: '#fff', bgcolor: RED }}>{L.danger} {danger}</Box>}
        {warn > 0 && <Box component='span' sx={{ px: 1, py: 0.25, borderRadius: 1, fontSize: 12.5, fontWeight: 700, color: ORANGE, border: `1px solid ${ORANGE}` }}>{L.warn} {warn}</Box>}
        <Box sx={{ flex: 1 }} />
        {wide && <Typography sx={{ fontSize: 13, fontWeight: 600, color: issues.length ? RED : 'primary.main' }}>{L.detail}</Typography>}
        <i className='ri-arrow-right-s-line' style={{ color: muted }} />
      </ButtonBase>

      {sflow && !anomalyError && !anomalies.loading && (shown.length ? (
        <Box data-testid='net-widget-paths'>
          {wide && (
            <Box sx={{ display: 'grid', gridTemplateColumns: 'minmax(0,2.6fr) 1fr 1.2fr 110px 16px', gap: 1, px: 0.75, pb: 0.5, borderBottom: `1px solid ${line}`, fontSize: 12, color: muted }}>
              {L.cols.map(x => <span key={x}>{x}</span>)}<span />
            </Box>
          )}
          {shown.map(a => (
            <ButtonBase key={a.id} data-testid={`net-widget-path-${a.id}`} component={Link} href={anomalyHref(a)} title={pathTitle(a)}
              sx={{ width: '100%', display: 'grid', alignItems: 'center', gap: 1, px: 0.75, py: wide ? 0.9 : 0.75, textAlign: 'left', borderBottom: `1px solid ${line}`, '&:hover': { bgcolor: 'action.hover' },
                gridTemplateColumns: wide ? 'minmax(0,2.6fr) 1fr 1.2fr 110px 16px' : 'auto minmax(0,1fr) auto 16px' }}>
              {wide ? (<>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, minWidth: 0 }}>{chip(a.level)}<Typography noWrap sx={{ fontSize: 14, fontWeight: 600 }}>{pathText(a)}</Typography></Box>
                <Typography sx={{ fontSize: 13, fontWeight: 600, color: a.level === 'info' ? 'text.primary' : a.level === 'danger' ? RED : ORANGE }}>{L.kinds[a.kind]}</Typography>
                <Typography noWrap sx={{ fontSize: 13 }}>{evidenceOf(a, ko)}</Typography>
                <Typography sx={{ fontSize: 13, fontVariantNumeric: 'tabular-nums', textAlign: 'right' }}>{clock(lastAlert(a))}</Typography>
              </>) : (<>
                {chip(a.level)}
                <Box sx={{ minWidth: 0 }}>
                  <Typography noWrap sx={{ fontSize: 13.5, fontWeight: 600 }}>{pathText(a)}</Typography>
                  <Typography noWrap sx={{ fontSize: 12.5 }}><Box component='span' sx={{ color: a.level === 'info' ? 'text.primary' : a.level === 'danger' ? RED : ORANGE, fontWeight: 600 }}>{L.kinds[a.kind]}</Box> <Box component='span' sx={{ color: muted }}>{evidenceOf(a, ko)}</Box></Typography>
                </Box>
                <Typography sx={{ fontSize: 12.5, fontVariantNumeric: 'tabular-nums' }}>{clock(lastAlert(a))}</Typography>
              </>)}
              <i className='ri-arrow-right-s-line' style={{ color: muted }} />
            </ButtonBase>
          ))}
        </Box>
      ) : (
        <Typography sx={{ fontSize: 13, color: muted, px: 0.75 }}>{hasSample ? L.clean : L.noSample}</Typography>
      ))}

      {/* 숫자 4칸 */}
      <Box sx={{ display: 'flex', border: `1px solid ${line}`, borderRadius: 1.5, py: 0.25 }}>
        {cell('blocked', 'ri-forbid-line', wide ? `${L.blocked} · ${L.cumulative}` : L.blocked, num(blockedValue, L.hits, board?.totals.hits ? RED : undefined), href({ tab: 'microseg', sub: 'observation' }))}
        {cell('drift', 'ri-git-compare-line', L.drift, num(drift.failed ? '—' : drift.count ? drift.count : drift.known ? L.none : '…', drift.count ? L.unit : '', drift.count ? ORANGE : undefined), href({ tab: 'microseg', sub: 'drifts' }))}
        {cell('vms', 'ri-computer-line', L.vms, vmOn ? num(<>{vmOn.on}<Box component='span' sx={{ fontSize: 14, fontWeight: 500, color: muted }}> / {vmOn.total}</Box></>, '') : num(Object.keys(coverage.errors).length ? '—' : '…', ''), href({ tab: 'firewalling' }))}
        {cell('pending', 'ri-time-line', L.pending, num(read.error ? '—' : pendingCount ?? '…', L.unit), href({ tab: 'microseg', sub: 'policy' }))}
      </Box>

      {/* 상위 막힌 경로 (높을 때) */}
      {tall && (
        <Box data-testid='net-widget-top' sx={{ minHeight: 0 }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 0.5 }}>
            <i className='ri-route-line' style={{ color: theme.palette.primary.main }} />
            <Typography sx={{ fontWeight: 700, fontSize: 14 }}>{L.top}</Typography>
            <Typography sx={{ fontSize: 12, color: muted, flex: 1 }}>{L.cumulative}</Typography>
            <ButtonBase component={Link} href={href({ tab: 'microseg', sub: 'observation' })} sx={{ fontSize: 13, fontWeight: 600, color: 'primary.main', borderRadius: 1, px: 0.5 }}>{L.all} ›</ButtonBase>
          </Box>
          {zonesEmpty ? (
            <ButtonBase component={Link} href={href({ tab: 'microseg', sub: 'policy' })} sx={{ fontSize: 13, color: 'primary.main', px: 0.75 }}>{L.noZones} · {L.setZones} ›</ButtonBase>
          ) : !top.length ? (
            <Typography sx={{ fontSize: 13, color: muted, px: 0.75 }}>{L.noBlocked}</Typography>
          ) : top.map((p, i) => {
            const max = top[0].hits || 1
            return (
              <ButtonBase key={p.ids[0]} component={Link} href={href({ tab: 'microseg', sub: 'observation' })} sx={{ width: '100%', display: 'grid', gridTemplateColumns: wide ? '22px minmax(0,1.3fr) minmax(0,1fr) minmax(0,1.6fr) 80px' : '22px minmax(0,1fr) 70px', alignItems: 'center', gap: 1, py: 0.6, px: 0.75, textAlign: 'left', '&:hover': { bgcolor: 'action.hover' } }}>
                <Box sx={{ fontSize: 12, fontWeight: 700, color: 'primary.main', textAlign: 'center', border: `1px solid ${line}`, borderRadius: 1 }}>{i + 1}</Box>
                <Typography noWrap sx={{ fontSize: 13.5, fontWeight: 600 }}>{(p.srcZone && zoneName.get(p.srcZone)) || p.src} <Arrow /> {(p.dstZone && zoneName.get(p.dstZone)) || p.dst}</Typography>
                {wide && <Typography noWrap sx={{ fontSize: 13, color: muted }}>{p.service}</Typography>}
                {wide && <Box sx={{ height: 6, borderRadius: 3, bgcolor: line, overflow: 'hidden' }}><Box sx={{ width: `${(100 * p.hits) / max}%`, height: '100%', bgcolor: theme.palette.primary.main }} /></Box>}
                <Typography sx={{ fontSize: 13.5, fontWeight: 700, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{p.hits.toLocaleString(locale)}<Box component='span' sx={{ fontWeight: 500, color: muted, fontSize: 12 }}>{L.hits}</Box></Typography>
              </ButtonBase>
            )
          })}
        </Box>
      )}
    </Box>
  )

  function pathTitle(a: Anomaly) {
    return `${L.kinds[a.kind]} · ${a.who}${a.target ? ` → ${a.target}` : ''} · ${evidenceOf(a, ko)}`
  }
}

function Arrow() {
  return <Box component='span' sx={{ color: 'text.secondary', mx: 0.25 }}>→</Box>
}

export default React.memo(MoaviNetSecurityWidget)
