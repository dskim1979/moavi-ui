'use client'

// MOAVI Site Recovery 대시보드 카드 — 원 제품 대시보드 본문(KPI 카드 7개·원형 차트·브라우저에 모은 대역폭·영어 활동 기록)을 대신함
//  MoaviSrProtection  보호 상태: RPO 준수 링 + 작업 상태 막대 + VM 보호 범위 막대
//  MoaviSrBandwidth   복제 대역폭: 서버의 동기화 기록(작업별 /replication/jobs/{id}/throughput?window=)으로 과거까지 — 24시간·7일·30일
//  MoaviSrActivity    최근 활동: 엔진 기록을 화면 언어 문장으로 (srDashboard.srActivityText)
//  MoaviSrFailedJobs  실패한 작업 (오류가 있을 때만): 오류·재시도 예정·지금 동기화
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/enterprise/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useEffect, useId, useMemo, useState, type ReactNode } from 'react'

import { useLocale, useTranslations } from 'next-intl'
import useSWR from 'swr'

import { Box, Button, ToggleButton, ToggleButtonGroup, Typography, alpha, useTheme } from '@mui/material'
import { AreaChart, Area, CartesianGrid, Tooltip as RTooltip, XAxis, YAxis } from 'recharts'

import ChartContainer from '@/components/ChartContainer'
import type { JobStatusSummary, ReplicationActivity, ReplicationHealthKPIs, ReplicationJob } from '@/lib/orchestrator/site-recovery.types'

import { cardStyle, controlHeight, headingStyle, useDashboardClock, useDashboardStyle } from './DashboardParts'
import { MOAVI_BLUE } from './MoaviEnterpriseModule'
import { BW_WINDOWS, srActivityText, srAgo, srBucketThroughput, srRate, type BwSample, type BwWindow } from './srDashboard'

const GREEN = '#1D9E75'
const AMBER = '#EF9F27'
const RED = '#E24B4A'
const GRAY = '#888780'
const SERIES = [MOAVI_BLUE, GREEN, AMBER, '#7F77DD', '#D85A30', '#378ADD']

const TEXT = {
  ko: {
    protection: '보호 상태', rpo: 'RPO 준수', rpoHint: 'RPO 목표를 지킨 작업 비율', jobs: '작업 상태', noJobs: '복제 작업이 없습니다',
    coverage: 'VM 보호 범위', protectedVms: '보호', unprotectedVms: '미보호',
    bandwidth: '복제 대역폭', windows: { '24h': '24시간', '7d': '7일', '30d': '30일' } as Record<BwWindow, string>,
    peak: '최고', avg: '평균', syncs: (n: number) => `동기화 ${n}회`, noBw: '선택한 기간에 데이터를 보낸 동기화가 없습니다', bwError: '복제 대역폭 기록을 불러오지 못했습니다. 잠시 후 다시 확인하세요.', partial: (n: number) => `작업 ${n}개의 기록을 불러오지 못했습니다. 조회된 기록만 표시합니다.`, bwLoading: '기록을 불러오는 중…', other: '기타',
    activity: '최근 활동', events: (n: number) => `${n}건`, noActivity: '최근 활동이 없습니다',
    failed: '실패한 작업',
  },
  en: {
    protection: 'Protection', rpo: 'RPO compliance', rpoHint: 'Share of jobs meeting their RPO target', jobs: 'Job status', noJobs: 'No replication job',
    coverage: 'VM coverage', protectedVms: 'Protected', unprotectedVms: 'Unprotected',
    bandwidth: 'Replication bandwidth', windows: { '24h': '24 h', '7d': '7 days', '30d': '30 days' } as Record<BwWindow, string>,
    peak: 'Peak', avg: 'Average', syncs: (n: number) => `${n} sync${n === 1 ? '' : 's'}`, noBw: 'No sync sent data in this period', bwError: 'Could not load bandwidth history. Check again later.', partial: (n: number) => `Missing history for ${n} job(s). Showing available records only.`, bwLoading: 'Loading history…', other: 'Other',
    activity: 'Recent activity', events: (n: number) => `${n} event${n === 1 ? '' : 's'}`, noActivity: 'No recent activity',
    failed: 'Failed jobs',
  },
}
type Text = typeof TEXT.ko

const useText = () => TEXT[useLocale() === 'en' ? 'en' : 'ko']

function Card({ icon, iconColor, title, right, children, sx }: { icon: string; iconColor?: string; title: ReactNode; right?: ReactNode; children: ReactNode; sx?: any }) {
  const style = useDashboardStyle()
  return (
    <Box sx={{ ...style, ...cardStyle, overflowWrap: 'anywhere', ...sx }}>
      <Box sx={{ ...headingStyle, minHeight: 48 }}>
        <i className={icon} style={{ color: iconColor }} aria-hidden />
        <span>{title}</span>
        <Box sx={{ ml: 'auto', display: 'flex', alignItems: 'center', gap: 1 }}>{right}</Box>
      </Box>
      {children}
    </Box>
  )
}

function StackBar({ parts }: { parts: Array<{ key: string; count: number; color: string }> }) {
  const total = parts.reduce((s, p) => s + p.count, 0)
  return (
    <Box sx={{ display: 'flex', height: 7, borderRadius: '5px', overflow: 'hidden', bgcolor: 'action.hover' }}>
      {total > 0 && parts.filter(p => p.count > 0).map(p => <Box key={p.key} sx={{ width: `${(p.count / total) * 100}%`, bgcolor: p.color }} />)}
    </Box>
  )
}

function Legend({ items }: { items: Array<{ key: string; label: string; count: number; color: string }> }) {
  return (
    <Box sx={{ display: 'flex', flexWrap: 'wrap', columnGap: '8px', rowGap: '2px' }}>
      {items.map(i => (
        <Box key={i.key} sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
          {items.length > 1 && i.key !== 'p' && i.key !== 'u' && <Box sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: i.color }} />}
          <Typography variant='caption' sx={{ fontSize: 13, color: 'var(--dash-sub)' }}>{i.label}: <strong>{i.count}</strong></Typography>
        </Box>
      ))}
    </Box>
  )
}

/** 보호 상태 — RPO 준수 링 + 작업 상태 + VM 보호 범위 */
export function MoaviSrProtection({ kpis, summary }: { kpis: ReplicationHealthKPIs; summary: JobStatusSummary }) {
  const t = useTranslations()
  const L = useText()
  const pct = Math.max(0, Math.min(100, Math.round(kpis.rpo_compliance || 0)))
  const healthy = useTheme().palette.mode === 'dark' ? GREEN : '#3576D4'
  const ringColor = pct >= 90 ? healthy : pct >= 70 ? AMBER : RED
  const C = 2 * Math.PI * 34
  const states = [
    { key: 'synced', count: summary.synced || 0, color: healthy, label: t('siteRecovery.status.synced') },
    { key: 'syncing', count: summary.syncing || 0, color: MOAVI_BLUE, label: t('siteRecovery.status.syncing') },
    { key: 'pending', count: summary.pending || 0, color: AMBER, label: t('siteRecovery.status.pending') },
    { key: 'error', count: summary.error || 0, color: RED, label: t('siteRecovery.status.error') },
    { key: 'paused', count: summary.paused || 0, color: GRAY, label: t('siteRecovery.status.paused') },
    { key: 'no_match', count: summary.no_match || 0, color: '#BA7517', label: t('siteRecovery.status.noMatch') },
    { key: 'partial', count: summary.partial || 0, color: '#FAC775', label: t('siteRecovery.status.partial') },
  ]
  const shown = states.filter(s => s.count > 0)
  const vms = [
    { key: 'p', count: kpis.protected_vms || 0, color: MOAVI_BLUE, label: L.protectedVms },
    { key: 'u', count: kpis.unprotected_vms || 0, color: RED, label: L.unprotectedVms },
  ]
  return (
    <Card icon='ri-shield-check-line' title={L.protection}>
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1.25fr 1.45fr' },
        minHeight: 88, alignItems: 'center', gap: 'clamp(12px, 1.6vw, 26px)', p: '10px 20px' }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <Box component='svg' viewBox='3 3 78 78' sx={{ width: 64, height: 64, flexShrink: 0 }} role='img' aria-label={L.rpo + ' ' + pct + '%'}>
            <circle cx='42' cy='42' r='34' fill='none' stroke='currentColor' strokeOpacity='0.1' strokeWidth='8' />
            <circle cx='42' cy='42' r='34' fill='none' stroke={ringColor} strokeWidth='8' strokeLinecap='round'
              strokeDasharray={(pct / 100) * C + ' ' + C} transform='rotate(-90 42 42)' />
            <text x='42' y='48' textAnchor='middle' fontSize='19' fontWeight='700' fill='currentColor'>{pct}%</text>
          </Box>
          <b title={L.rpoHint}>{L.rpo}</b>
        </Box>
        {[{ title: L.jobs, items: shown }, { title: L.coverage, items: vms }].map(({ title, items }) => (
          <Box key={title}>
            <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '4px', mb: '8px', flexWrap: 'wrap' }}>
              <b>{title}</b><Legend items={items} />
            </Box>
            {items.length ? <StackBar parts={items} /> : <Typography sx={{ fontSize: 13, color: 'var(--dash-sub)' }}>{L.noJobs}</Typography>}
          </Box>
        ))}
      </Box>
    </Card>
  )
}

/** Proxmox 사이트 복구 작업의 대역폭 기록 주소 (엔진) */
const SR_THROUGHPUT = (id: string, win: string) => `/api/v1/orchestrator/replication/jobs/${encodeURIComponent(id)}/throughput?window=${win}`

/** 복제 대역폭 — 서버의 동기화 기록으로 과거까지
 *  throughputUrl: 작업 하나의 기록 주소 — 기본은 Proxmox 사이트 복구, VMware → Proxmox DR 은 /api/v1/moavi/replicas/{id}/throughput (같은 모양) */
export function MoaviSrBandwidth({ onDailyCount, jobs, connections, throughputUrl = SR_THROUGHPUT }: { onDailyCount?: (n: number | null | undefined) => void; jobs: ReplicationJob[]; connections?: { id: string; name: string }[]; throughputUrl?: (id: string, win: string) => string }) {
  const L = useText()
  const en = useLocale() === 'en'
  const theme = useTheme()
  const [win, setWin] = useState<BwWindow>('24h')
  const nameOf = useMemo(() => new Map((connections || []).map(c => [c.id, c.name])), [connections])
  const ids = (jobs || []).map(j => j.id).sort()
  const { data, isLoading } = useSWR(ids.length ? ['moavi-sr-bw', throughputUrl('', win), ids.join(',')] : null, async () => {
    const out: Record<string, BwSample[]> = {}
    let missing = 0
    await Promise.all((jobs || []).map(async j => {
      const res = await fetch(throughputUrl(j.id, win), { cache: 'no-store' }).catch(() => null)
      const list = res && res.ok ? await res.json().catch(() => null) : null
      if (!Array.isArray(list)) { missing++; return }
      const pair = `${nameOf.get(j.source_cluster) || '—'} → ${nameOf.get(j.target_cluster) || '—'}`
      out[pair] = [...(out[pair] || []), ...list]
    }))
    return { series: out, missing }
  }, { refreshInterval: 60_000 })

  const chart = useMemo(() => {
    const series = data?.series || {}
    // 경로가 많으면 최고 속도 순 5개 + 기타
    const peakOf = (k: string) => Math.max(0, ...(series[k] || []).map(s => Number(s.bytes_per_sec) || 0))
    const keys = Object.keys(series).sort((a, b) => peakOf(b) - peakOf(a))
    const merged: Record<string, BwSample[]> = {}
    keys.forEach((k, i) => { const key = i < 5 ? k : L.other; merged[key] = [...(merged[key] || []), ...series[k]] })
    return srBucketThroughput(merged, win)
  }, [data, win, L.other])

  const fill = useId().replace(/:/g, '')
  useEffect(() => {
    if (win === '24h') onDailyCount?.(data?.missing ? null : data ? chart.count : isLoading ? undefined : 0)
  }, [win, data, isLoading, chart.count, onDailyCount])

  const clock = useDashboardClock()
  const start = chart.rows[0]?.t
  const end = chart.rows[chart.rows.length - 1]?.t
  const dates = new Date(start).toDateString() !== new Date(end).toDateString()
  const tick = (ms: number) => win === '24h' ? clock(ms, dates && (ms === start || ms === end))
    : new Date(ms).toLocaleDateString(en ? 'en-US' : 'ko-KR', { month: 'numeric', day: 'numeric' })
  // 처음과 끝은 실제 버킷 시각을 사용한다. 폭이 좁으면 중간 눈금만 생략한다.
  const steps = win === '24h' ? 8 : win === '7d' ? 7 : 6
  const ticks = Array.from({ length: steps + 1 }, (_, i) => start + (end - start) * i / steps)
  const axis = { fontSize: 13, fill: 'var(--dash-sub)' }
  const right = (
    <>
      <ToggleButtonGroup size='small' exclusive value={win} onChange={(_, v) => v && setWin(v)} sx={{ '& .MuiToggleButton-root': { height: controlHeight, px: '10px', fontSize: 13, textTransform: 'none', borderColor: 'var(--dash-control)', color: 'var(--dash-ink)',
        '&.Mui-selected': { bgcolor: 'var(--dash-selected)', color: 'var(--dash-blue)', fontWeight: 700 } } }}>
        {(Object.keys(BW_WINDOWS) as BwWindow[]).map(w => <ToggleButton key={w} value={w}>{L.windows[w]}</ToggleButton>)}
      </ToggleButtonGroup>
    </>
  )
  return (
    <Card icon='ri-pulse-line' title={L.bandwidth} right={right}>
      {chart.count > 0 && (
        <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '14px', minHeight: 48, px: '16px', fontSize: 13, color: 'var(--dash-sub)',
          '& b': { color: 'var(--dash-ink)' }, '& span + span': { pl: '14px', borderLeft: '1px solid var(--dash-line)' } }}>
          <span>{L.peak} <b>{srRate(chart.peak)}</b></span><span>{L.avg} <b>{srRate(chart.avg)}</b></span><span>{L.syncs(chart.count)}</span>
        </Box>
      )}
      {!!data?.missing && chart.count > 0 && <Typography role='status' variant='body2' color='text.secondary'>{L.partial(data.missing)}</Typography>}
      {chart.count === 0 ? (
        <Box sx={{ p: '14px', display: 'flex', alignItems: 'center', justifyContent: 'center', flexDirection: 'column', gap: 0.75, color: 'text.secondary' }}>
          <Typography sx={{ fontSize: 13 }}>{!ids.length ? L.noJobs : isLoading && !data ? L.bwLoading : data?.missing === ids.length ? L.bwError : data?.missing ? L.partial(data.missing) : L.noBw}</Typography>
        </Box>
      ) : (
        <Box sx={{ width: '100%', aspectRatio: '4 / 1', minHeight: 150, maxHeight: 212 }}>
          <ChartContainer>
            <AreaChart accessibilityLayer data={chart.rows} margin={{ top: 18, right: 48, bottom: 10, left: 6 }}>
              <defs>{chart.keys.map((key, i) => (
                <linearGradient key={key} id={fill + '-' + i} x1='0' x2='0' y1='0' y2='1'>
                  <stop offset='0%' stopColor={SERIES[i % SERIES.length]} stopOpacity={theme.palette.mode === 'dark' ? 0.55 : 0.4} />
                  <stop offset='100%' stopColor={SERIES[i % SERIES.length]} stopOpacity={0.03} />
                </linearGradient>
              ))}</defs>
              <CartesianGrid stroke='var(--dash-line)' vertical={false} />
              <XAxis dataKey='t' type='number' domain={['dataMin', 'dataMax']} scale='time' ticks={ticks} height={32} tickMargin={10}
                tickFormatter={tick} tick={axis} interval='preserveStartEnd' minTickGap={12} tickLine={false} axisLine={false} />
              <YAxis tickFormatter={v => srRate(Number(v))} tick={axis} width={92} domain={[0, 'auto']} tickCount={5}
                tickMargin={10} tickLine={false} axisLine={false} />
              <RTooltip labelFormatter={v => new Date(Number(v)).toLocaleString(en ? 'en-US' : 'ko-KR')} formatter={(v: any, name: any) => [srRate(Number(v)), name]}
                contentStyle={{ background: theme.palette.background.paper, border: `1px solid ${theme.palette.divider}`, fontSize: 12 }} />
              {chart.keys.map((k, i) => (
                <Area key={k} type='monotoneX' baseValue={0} dataKey={k} name={k} stroke={SERIES[i % SERIES.length]} fill={'url(#' + fill + '-' + i + ')'} strokeWidth={2} isAnimationActive={false} />
              ))}
            </AreaChart>
          </ChartContainer>
        </Box>
      )}
    </Card>
  )
}

const KIND_STYLE: Record<string, { icon: string; color: string }> = {
  ok: { icon: 'ri-checkbox-circle-line', color: GREEN },
  disk: { icon: 'ri-hard-drive-3-line', color: MOAVI_BLUE },
  warn: { icon: 'ri-error-warning-line', color: AMBER },
  fail: { icon: 'ri-close-circle-line', color: RED },
  info: { icon: 'ri-information-line', color: GRAY },
}

/** 최근 활동 — 화면 언어 문장 */
export function MoaviSrActivity({ activity }: { activity?: ReplicationActivity[] }) {
  const L = useText()
  const en = useLocale() === 'en'
  const list = activity || []
  const w = useTranslations('siteRecovery.workspace')
  const render = (a: ReplicationActivity, i: number) => {
    const { text, kind } = srActivityText(a.message, en)
    const name = text.includes(': ') ? text.split(': ')[0] + ' · ' : ''
    const summary = /disk path|path .*disk|\/dev\/|\.vmdk|\.qcow2/i.test(text) && (kind === 'fail' || a.severity === 'error') ? name + w('diskError')
      : /failed over to|장애 시 Proxmox 에서 켬|failover (?:completed|succeeded)|: failover$/i.test(text)
        ? name + w(a.severity === 'error' ? 'switchFailed' : 'switched') : null
    const k = a.severity === 'error' && kind === 'info' ? 'fail' : kind
    const st = KIND_STYLE[k]
    return (
      <Box key={i} sx={{ display: 'flex', alignItems: 'center', gap: '8px', minHeight: 47, px: '14px', py: '4px', borderTop: i ? 1 : 0, borderColor: 'divider' }}>
        <i className={st.icon} style={{ fontSize: 17, color: st.color, marginTop: 1 }} aria-hidden='true' />
        <Typography sx={{ flex: 1, minWidth: 0, fontSize: 13, color: k === 'fail' ? 'var(--dash-error)' : 'var(--dash-ink)', wordBreak: 'break-word' }} component='div'>
          {summary || text.length > 110 ? <details><summary>{summary ?? text.slice(0, 95) + '…'} · {w('details')}</summary>{text}</details> : text}
        </Typography>
        <Typography sx={{ fontSize: 13, color: 'var(--dash-sub)', flexShrink: 0 }} title={new Date(a.timestamp).toLocaleString(en ? 'en-US' : 'ko-KR')}>{srAgo(a.timestamp, en)}</Typography>
      </Box>
    )
  }
  return (
    <Card icon='ri-history-line' iconColor={GRAY} title={L.activity}
      right={list.length ? <Typography sx={{ fontSize: 13, color: 'var(--dash-sub)' }}>{L.events(list.length)}</Typography> : null}>
      {!list.length ? (
        <Typography sx={{ fontSize: 13, color: 'var(--dash-sub)', py: 2, textAlign: 'center' }}>{L.noActivity}</Typography>
      ) : (
        <Box>
          {list.slice(0, 4).map(render)}
          {list.length > 4 && <details>
            <summary>{w('details')} · {L.events(list.length)}</summary>
            {list.slice(4).map(render)}
          </details>}
        </Box>
      )}
    </Card>
  )
}

/** 실패한 작업 (오류가 있을 때만) */
export function MoaviSrFailedJobs({ jobs, vmNamesByConn, onSyncJob }: {
  jobs: ReplicationJob[]
  vmNamesByConn?: Record<string, Record<number, string>>
  onSyncJob?: (id: string) => void
}) {
  const t = useTranslations()
  const L: Text = useText()
  const failed = (jobs || []).filter(j => j.status === 'error').slice(0, 5)
  if (!failed.length) return null
  return (
    <Card icon='ri-error-warning-line' iconColor={RED} title={L.failed} sx={{ gridColumn: "1 / -1", borderColor: alpha(RED, 0.5), bgcolor: alpha(RED, 0.03) }}
      right={<Box component='span' sx={{ fontSize: '0.72rem', fontWeight: 700, color: '#fff', bgcolor: RED, px: 0.9, borderRadius: 5 }}>{failed.length}</Box>}>
      {failed.map((j, i) => {
        const label = j.name || (j.tags?.length ? j.tags.map(tag => `#${tag}`).join(', ') : (j.vm_ids || []).slice(0, 2).map(id => vmNamesByConn?.[j.source_cluster]?.[id] || `VM ${id}`).join(', '))
        // eslint-disable-next-line react-hooks/purity
        const retryMin = j.next_retry_at && (j.retry_count || 0) < 3 ? Math.max(0, Math.round((new Date(j.next_retry_at).getTime() - Date.now()) / 60_000)) : null
        return (
          <Box key={j.id} sx={{ display: 'flex', alignItems: 'center', gap: 1.5, py: 1, px: '14px', borderTop: i ? 1 : 0, borderColor: 'divider' }}>
            <Box sx={{ width: 3, alignSelf: 'stretch', bgcolor: RED, borderRadius: 2 }} />
            <Box sx={{ flex: 1, minWidth: 0 }}>
              <Typography sx={{ fontSize: '0.85rem', fontWeight: 600 }}>{label}</Typography>
              {j.error_message && <Box sx={{ fontSize: 13, color: 'error.main', overflowWrap: 'anywhere' }}>
                {j.error_message.length > 110
                  ? <details><summary>{t('siteRecovery.workspace.details')}</summary>{j.error_message}</details>
                  : j.error_message}
              </Box>}
              {retryMin !== null && <Typography sx={{ fontSize: '0.7rem', color: 'text.secondary' }}>{t('siteRecovery.dashboard.retryIn', { in: retryMin })}</Typography>}
            </Box>
            {onSyncJob && (
              <Button size='small' variant='outlined' color='warning' onClick={() => onSyncJob(j.id)} startIcon={<i className='ri-refresh-line' style={{ fontSize: 14 }} />}>
                {t('siteRecovery.protection.syncNow')}
              </Button>
            )}
          </Box>
        )
      })}
    </Card>
  )
}
