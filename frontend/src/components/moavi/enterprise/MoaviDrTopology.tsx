'use client'

// MOAVI 재해 복구 토폴로지 — Site Recovery 대시보드 맨 위 (원 제품의 ReplicationFlow 자리)
//  원본 사이트(왼쪽) → 연결선(복제 상태·마지막 동기화·RPO 목표·전송 속도) → DR 사이트(오른쪽)
//  복제 작업을 '원본 → 대상' 쌍으로 묶음: 1쌍이면 큰 그림, 2쌍 이상이면 쌍별 줄(5개씩), 작업 없이 사이트만 있으면 사이트 카드
//  사이트 이름·역할·상태와 숫자는 모두 복제 상태(health.sites)·작업(jobs)에서 옴
//  아래 수치 띠(kpis): 보호 VM · RPO 준수 · 평균 RPO · 24시간 복제량 · 동시 실행 · 복제 오류 — 원 제품의 KPI 카드 7개 자리
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/enterprise/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useEffect, useMemo, useState, type ReactNode } from 'react'

import { useLocale } from 'next-intl'

import { Box, IconButton, Typography, alpha, useTheme } from '@mui/material'

import EngineGlyph from '@/components/automation/site-recovery/EngineGlyph'
import type { ReplicationHealthKPIs, ReplicationJob, SiteInfo, StorageEngine } from '@/lib/orchestrator/site-recovery.types'

import { srAgo, srBytes, srDuration } from './srDashboard'

import { MOAVI_BLUE } from './MoaviEnterpriseModule'

// ── 순수 판단 (테스트 대상) ─────────────────────────────────────────────

export type LinkState = 'syncing' | 'ok' | 'degraded' | 'error' | 'down' | 'paused'

export interface DrPair {
  source: string
  target: string
  jobs: ReplicationJob[]
}

/** 작업을 원본 → 대상 쌍으로 묶음. 작업이 없으면 주 사이트 → DR 사이트 한 쌍(있을 때) */
export function buildPairs(jobs: ReplicationJob[] | undefined, sites: SiteInfo[] | undefined): DrPair[] {
  const map = new Map<string, DrPair>()
  for (const job of jobs || []) {
    if (!job.source_cluster || !job.target_cluster) continue
    const key = `${job.source_cluster}::${job.target_cluster}`
    if (!map.has(key)) map.set(key, { source: job.source_cluster, target: job.target_cluster, jobs: [] })
    map.get(key)!.jobs.push(job)
  }
  if (map.size) return Array.from(map.values())
  const primary = (sites || []).find(site => site.role === 'primary')
  const dr = (sites || []).find(site => site.role === 'dr')
  return primary && dr ? [{ source: primary.cluster_id, target: dr.cluster_id, jobs: [] }] : []
}

/** 연결선 상태 — 끊김 > 오류 > 일시 중지(전부) > 복제 중 > 불안정 > 정상 */
export function linkState(jobs: ReplicationJob[], connectivity: string | undefined, sites: Array<SiteInfo | undefined> = []): LinkState {
  if (connectivity === 'disconnected' || sites.some(site => site?.status === 'offline')) return 'down'
  if (jobs.some(job => job.status === 'error')) return 'error'
  if (jobs.length > 0 && jobs.every(job => job.status === 'paused')) return 'paused'
  if (jobs.some(job => job.status === 'syncing')) return 'syncing'
  if (connectivity === 'degraded' || jobs.some(job => job.status === 'partial') || sites.some(site => site?.status === 'degraded')) return 'degraded'
  return 'ok'
}

/** 가장 최근 동기화 시각(ms) */
export function latestSyncMs(jobs: ReplicationJob[]): number | null {
  let latest: number | null = null
  for (const job of jobs) {
    if (!job.last_sync) continue
    const ts = new Date(job.last_sync).getTime()
    if (Number.isFinite(ts) && (latest === null || ts > latest)) latest = ts
  }
  return latest
}

/** RPO 목표 중 가장 엄격한 값(초) — 일정 방식 작업(0)은 빼고, 없으면 null */
export function strictestRpo(jobs: ReplicationJob[]): number | null {
  const targets = jobs.map(job => job.rpo_target).filter(v => typeof v === 'number' && v > 0)
  return targets.length ? Math.min(...targets) : null
}

/** 복제 중인 작업 수와 평균 진행률 (진행률을 모르면 null) */
export function syncingProgress(jobs: ReplicationJob[]): { n: number; pct: number | null } {
  const s = jobs.filter(job => job.status === 'syncing')
  const known = s.map(job => job.progress_percent).filter((p): p is number => typeof p === 'number' && Number.isFinite(p))
  return { n: s.length, pct: known.length ? Math.round(known.reduce((a, b) => a + b, 0) / known.length) : null }
}

export function syncingBps(jobs: ReplicationJob[]): number {
  return jobs.filter(job => job.status === 'syncing').reduce((sum, job) => sum + (job.throughput_bps || 0), 0)
}

export function enginesOf(jobs: ReplicationJob[]): StorageEngine[] {
  return Array.from(new Set(jobs.length ? jobs.map(job => job.storage_engine || 'rbd') : ['rbd' as StorageEngine]))
}

// ── 표시 ─────────────────────────────────────────────────────────────

const TEXT = {
  ko: {
    title: '재해 복구 토폴로지',
    primary: '주 사이트', dr: 'DR 사이트', source: '원본', target: '대상',
    nodes: '노드', vms: 'VM',
    status: { online: '운영 중', degraded: '일부 장애', offline: '오프라인', unknown: '확인 불가' },
    vmsN: (n: number) => `${n}대`,
    link: { syncing: '복제 중', ok: '동기화됨', degraded: '연결 불안정', error: '복제 오류', down: '연결 끊김', paused: '일시 중지' },
    conn: { connected: '사이트 간 연결 정상', degraded: '사이트 간 연결 불안정', disconnected: '사이트 간 연결 끊김' } as Record<string, string>,
    lastSync: (ago: string) => `마지막 동기화 ${ago}`,
    neverSynced: '아직 동기화 전',
    rpo: (d: string) => `RPO 목표 ${d}`,
    jobs: (n: number) => `작업 ${n}개`,
    errors: (n: number) => `오류 ${n}`,
    latency: (ms: string) => `지연 ${ms}ms`,
    pairs: (n: number) => `복제 경로 ${n}개`,
    prev: '이전', next: '다음',
    k: {
      vms: '보호 VM', rpo: 'RPO 준수', avgRpo: '평균 RPO', bytes: '24시간 복제량', running: '동시 실행', errors: '복제 오류',
      unprot: (n: number) => (n ? `미보호 ${n}대` : '미보호 없음'), rpoHint: '목표를 지킨 작업 비율', target: (d: string) => `목표 ${d}`,
      last: (a: string) => `마지막 ${a}`, busy: '실행 중', idle: '대기 중', day: '최근 24시간',
    },
    ago: { now: '방금', s: (n: number) => `${n}초 전`, m: (n: number) => `${n}분 전`, h: (n: number) => `${n}시간 전`, d: (n: number) => `${n}일 전` },
    dur: { s: (n: number) => `${n}초`, m: (n: number) => `${n}분`, h: (n: number) => `${n}시간`, d: (n: number) => `${n}일` },
  },
  en: {
    title: 'Disaster recovery topology',
    primary: 'Primary site', dr: 'DR site', source: 'Source', target: 'Target',
    nodes: 'nodes', vms: 'VMs',
    status: { online: 'Online', degraded: 'Degraded', offline: 'Offline', unknown: 'Unknown' },
    vmsN: (n: number) => `${n} VM${n === 1 ? '' : 's'}`,
    link: { syncing: 'Replicating', ok: 'In sync', degraded: 'Degraded link', error: 'Replication error', down: 'Link down', paused: 'Paused' },
    conn: { connected: 'Sites connected', degraded: 'Site link degraded', disconnected: 'Sites disconnected' } as Record<string, string>,
    lastSync: (ago: string) => `Last sync ${ago}`,
    neverSynced: 'Not synced yet',
    rpo: (d: string) => `RPO target ${d}`,
    jobs: (n: number) => `${n} ${n === 1 ? 'job' : 'jobs'}`,
    errors: (n: number) => `${n} ${n === 1 ? 'error' : 'errors'}`,
    latency: (ms: string) => `${ms} ms latency`,
    pairs: (n: number) => `${n} replication paths`,
    prev: 'Previous', next: 'Next',
    k: {
      vms: 'Protected VMs', rpo: 'RPO compliance', avgRpo: 'Average RPO', bytes: 'Replicated 24 h', running: 'Running', errors: 'Errors',
      unprot: (n: number) => (n ? `${n} unprotected` : 'none unprotected'), rpoHint: 'jobs meeting target', target: (d: string) => `target ${d}`,
      last: (a: string) => `last ${a}`, busy: 'in progress', idle: 'idle', day: 'last 24 h',
    },
    ago: { now: 'just now', s: (n: number) => `${n}s ago`, m: (n: number) => `${n}m ago`, h: (n: number) => `${n}h ago`, d: (n: number) => `${n}d ago` },
    dur: { s: (n: number) => `${n}s`, m: (n: number) => `${n}m`, h: (n: number) => `${n}h`, d: (n: number) => `${n}d` },
  },
}

type Text = typeof TEXT.ko

const LINK_COLOR: Record<LinkState, string> = {
  syncing: MOAVI_BLUE,
  ok: '#1D9E75',
  degraded: '#EF9F27',
  error: '#E24B4A',
  down: '#E24B4A',
  paused: '#888780',
}

const SITE_STATUS_COLOR: Record<string, string> = { online: '#1D9E75', degraded: '#EF9F27', offline: '#E24B4A', unknown: '#888780' }
const DR_TEAL = '#1D9E75'
const PAGE = 5

function ago(ms: number, L: Text): string {
  const s = Math.max(0, Math.round((Date.now() - ms) / 1000))
  if (s < 10) return L.ago.now
  if (s < 60) return L.ago.s(s)
  if (s < 3600) return L.ago.m(Math.round(s / 60))
  if (s < 86400) return L.ago.h(Math.round(s / 3600))
  return L.ago.d(Math.round(s / 86400))
}

function duration(sec: number, L: Text): string {
  if (sec < 60) return L.dur.s(Math.round(sec))
  if (sec < 3600) return L.dur.m(Math.round(sec / 60))
  if (sec < 86400) return L.dur.h(Math.round(sec / 3600))
  return L.dur.d(Math.round(sec / 86400))
}

function rate(bps: number): string {
  const units = ['B/s', 'KB/s', 'MB/s', 'GB/s']
  let v = bps
  let i = 0
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++ }
  return `${v >= 10 || i === 0 ? Math.round(v) : v.toFixed(1)} ${units[i]}`
}

function zfsTargets(jobs: ReplicationJob[]): string {
  return Array.from(new Set(jobs.filter(job => job.storage_engine === 'zfs').map(job => [job.target_pool, job.target_node].filter(Boolean).join(' · ')))).join(', ')
}

// 움직이는 연결선 — 굵은 바탕 선 위로 점선이 원본 → 대상으로 흐름 (복제 탭 작업 창에서도 씀)
export function FlowLine({ state, height = 34, compact = false }: { state: LinkState; height?: number; compact?: boolean }) {
  const color = LINK_COLOR[state]
  const moving = state === 'syncing' || state === 'ok' || state === 'degraded'
  const speed = state === 'syncing' ? '0.9s' : '2.6s'
  const mid = height / 2
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', width: '100%', minWidth: 0 }}>
      <Box
        component='svg'
        aria-hidden='true'
        sx={{
          flex: 1, minWidth: 0, height, display: 'block', overflow: 'visible',
          '@keyframes moaviFlow': { to: { strokeDashoffset: -28 } },
          '& .moavi-flow': { animation: moving ? `moaviFlow ${speed} linear infinite` : 'none' },
          '@media (prefers-reduced-motion: reduce)': { '& .moavi-flow': { animation: 'none' } },
        }}
      >
        <line x1='4' y1={mid} x2='100%' y2={mid} stroke={alpha(color, 0.18)} strokeWidth={compact ? 6 : 9} strokeLinecap='round' />
        <line
          className='moavi-flow'
          x1='4' y1={mid} x2='100%' y2={mid}
          stroke={color} strokeWidth={compact ? 2 : 2.5} strokeLinecap='round'
          strokeDasharray={state === 'down' ? '3 6' : '7 7'}
          opacity={state === 'down' ? 0.7 : 1}
        />
        <circle cx='4' cy={mid} r={compact ? 3 : 4} fill={color} />
      </Box>
      <Box component='i' aria-hidden='true' className={state === 'down' ? 'ri-link-unlink' : 'ri-arrow-right-s-fill'} sx={{ color, fontSize: compact ? 18 : 24, ml: '-4px', flexShrink: 0, lineHeight: 1 }} />
    </Box>
  )
}

/** MOAVI: 다른 하이퍼바이저 보호(사이트 복구)는 사이트에 플랫폼을 붙임 — VMware·XCP-ng 에서 Proxmox 로 넘어가는 것이 한눈에 보이게 로고로 */
export type SitePlatform = 'vmware' | 'xcpng' | 'proxmox'
const PLATFORM: Record<SitePlatform, { title: string; logo: (dark: boolean) => string }> = {
  vmware: { title: 'VMware vSphere', logo: () => '/images/esxi-logo.svg' },
  xcpng: { title: 'Citrix XenServer', logo: () => '/images/xcpng-logo.svg' },
  proxmox: { title: 'Proxmox VE', logo: dark => (dark ? '/images/proxmox-logo-dark.svg' : '/images/proxmox-logo.svg') },
}

function SiteCard({ site, id, name, side, jobs, L }: {
  site: (SiteInfo & { platform?: SitePlatform }) | undefined
  id: string
  name: string
  side: 'source' | 'target'
  jobs: ReplicationJob[]
  L: Text
}) {
  const role = site?.role ?? (side === 'source' ? 'primary' : 'dr')
  const roleLabel = site ? (role === 'primary' ? L.primary : L.dr) : (side === 'source' ? L.source : L.target)
  const accent = role === 'primary' ? MOAVI_BLUE : DR_TEAL
  const statusKey = site?.status ?? 'unknown'
  const zfs = side === 'target' ? zfsTargets(jobs) : ''
  const theme = useTheme()
  const platform = site?.platform ? PLATFORM[site.platform] : null
  return (
    <Box sx={{ bgcolor: 'background.paper', border: 1, borderColor: 'divider', borderTop: `3px solid ${accent}`, borderRadius: '0 0 10px 10px', px: 1.75, py: 1.5, minWidth: 0 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
        <i className={role === 'primary' ? 'ri-building-2-line' : 'ri-safe-2-line'} style={{ fontSize: 17, color: accent }} aria-hidden='true' />
        <Typography sx={{ fontSize: '0.72rem', fontWeight: 600, color: accent }}>{roleLabel}</Typography>
        <Box sx={{ ml: 'auto', display: 'inline-flex', gap: 0.5 }}>
          {/* 원본 하이퍼바이저에는 저장소 그림 없음 (복제 대상 저장소는 Proxmox 쪽에) */}
          {!(platform && site?.platform !== 'proxmox') && enginesOf(jobs).map(engine => <EngineGlyph key={engine} engine={engine} size={16} />)}
        </Box>
      </Box>
      {platform ? (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25, mt: 0.75, minWidth: 0 }}>
          <Box component='img' src={platform.logo(theme.palette.mode === 'dark')} alt='' sx={{ width: 34, height: 34, flexShrink: 0 }} />
          <Box sx={{ minWidth: 0 }}>
            <Typography sx={{ fontSize: '0.7rem', fontWeight: 700, color: 'text.secondary', lineHeight: 1.2 }} data-testid='dr-site-platform'>{platform.title}</Typography>
            <Typography title={id} sx={{ fontSize: '0.98rem', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{name}</Typography>
          </Box>
        </Box>
      ) : (
        <Typography title={id} sx={{ fontSize: '0.98rem', fontWeight: 600, mt: 0.75, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{name}</Typography>
      )}
      {site && (
        <Typography sx={{ fontSize: '0.75rem', color: 'text.secondary', mt: 0.5 }}>
          {site.node_count} {L.nodes} · {site.vm_count} {L.vms}
        </Typography>
      )}
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, mt: 0.5 }}>
        <Box sx={{ width: 7, height: 7, borderRadius: '50%', bgcolor: SITE_STATUS_COLOR[statusKey] }} />
        <Typography sx={{ fontSize: '0.75rem', fontWeight: 600, color: SITE_STATUS_COLOR[statusKey] }}>{L.status[statusKey as keyof Text['status']]}</Typography>
      </Box>
      {zfs && <Typography noWrap title={zfs} sx={{ fontSize: '0.7rem', color: 'text.secondary', mt: 0.5 }}>{zfs}</Typography>}
    </Box>
  )
}

/** ' · 2대 · 45%' */
const progressText = (p: { n: number; pct: number | null }, L: Text) => `${p.n ? ` · ${L.vmsN(p.n)}` : ''}${p.pct !== null ? ` · ${p.pct}%` : ''}`

function LinkInfo({ pair, state, latencyMs, L }: { pair: DrPair; state: LinkState; latencyMs: number; L: Text }) {
  const color = LINK_COLOR[state]
  const last = latestSyncMs(pair.jobs)
  const rpo = strictestRpo(pair.jobs)
  const bps = syncingBps(pair.jobs)
  const errors = pair.jobs.filter(job => job.status === 'error').length
  const facts = [
    pair.jobs.length ? L.jobs(pair.jobs.length) : null,
    state === 'syncing' && bps > 0 ? rate(bps) : null,
    errors ? L.errors(errors) : null,
    latencyMs > 0 ? L.latency(latencyMs.toFixed(1)) : null,
  ].filter(Boolean)
  return (
    <Box sx={{ textAlign: 'center', minWidth: 0 }}>
      <Box component='span' sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75, fontSize: '0.75rem', fontWeight: 600, color, border: '1px solid', borderColor: alpha(color, 0.45), bgcolor: alpha(color, 0.08), px: 1.25, py: 0.4, borderRadius: 5, maxWidth: '100%' }}>
        {state === 'syncing' && (
          <Box component='i' className='ri-loader-4-line' aria-hidden='true' sx={{ '@keyframes moaviSpin': { to: { transform: 'rotate(360deg)' } }, animation: 'moaviSpin 1.4s linear infinite', '@media (prefers-reduced-motion: reduce)': { animation: 'none' } }} />
        )}
        <Box component='span' sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {L.link[state]}{state === 'syncing' ? progressText(syncingProgress(pair.jobs), L) : ''}{last !== null ? ` · ${L.lastSync(ago(last, L))}` : pair.jobs.length ? ` · ${L.neverSynced}` : ''}
        </Box>
      </Box>
      <FlowLine state={state} />
      <Typography sx={{ fontSize: '0.72rem', color: 'text.secondary', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
        {[rpo !== null ? L.rpo(duration(rpo, L)) : null, ...facts].filter(Boolean).join(' · ') || ' '}
      </Typography>
    </Box>
  )
}

function PairRow({ pair, sitesMap, nameOf, connectivity, L }: {
  pair: DrPair
  sitesMap: Map<string, SiteInfo>
  nameOf: (id: string) => string
  connectivity: string
  L: Text
}) {
  const src = sitesMap.get(pair.source)
  const tgt = sitesMap.get(pair.target)
  const state = linkState(pair.jobs, connectivity, [src, tgt])
  const color = LINK_COLOR[state]
  const last = latestSyncMs(pair.jobs)
  const bps = syncingBps(pair.jobs)
  const zfs = zfsTargets(pair.jobs)
  const end = (id: string, site: SiteInfo | undefined, accent: string, detail = '') => (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, minWidth: 0 }}>
      <Box sx={{ width: 3, height: 22, borderRadius: 2, bgcolor: accent, flexShrink: 0 }} />
      <Box sx={{ position: 'relative', display: 'inline-flex', gap: 0.25, flexShrink: 0 }}>
        {enginesOf(pair.jobs).map(engine => <EngineGlyph key={engine} engine={engine} size={16} />)}
        <Box sx={{ position: 'absolute', bottom: -2, right: -3, width: 7, height: 7, borderRadius: '50%', bgcolor: SITE_STATUS_COLOR[site?.status ?? 'unknown'], border: '1.5px solid', borderColor: 'background.paper' }} />
      </Box>
      <Typography title={detail ? `${id} · ${detail}` : id} sx={{ fontSize: '0.84rem', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
        {nameOf(id)}
        {detail && <Box component='span' sx={{ fontWeight: 400, color: 'text.secondary', ml: 0.75, fontSize: '0.75rem' }}>{detail}</Box>}
      </Typography>
    </Box>
  )
  return (
    <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0,1fr) 56px minmax(0,1fr)', sm: 'minmax(0,1fr) 90px minmax(0,1fr) auto' }, alignItems: 'center', gap: 1.25, px: 1.5, py: 1.1, '&:hover': { bgcolor: 'action.hover' } }}>
      {end(pair.source, src, (src?.role ?? 'primary') === 'primary' ? MOAVI_BLUE : DR_TEAL)}
      <FlowLine state={state} height={22} compact />
      {end(pair.target, tgt, (tgt?.role ?? 'dr') === 'primary' ? MOAVI_BLUE : DR_TEAL, zfs)}
      <Box sx={{ display: { xs: 'none', sm: 'flex' }, alignItems: 'center', gap: 1, justifyContent: 'flex-end' }}>
        <Typography sx={{ fontSize: '0.72rem', fontWeight: 600, color }}>{L.link[state]}{state === 'syncing' ? progressText(syncingProgress(pair.jobs), L) : ''}</Typography>
        <Typography sx={{ fontSize: '0.72rem', color: 'text.secondary', whiteSpace: 'nowrap' }}>
          {[L.jobs(pair.jobs.length), state === 'syncing' && bps > 0 ? rate(bps) : null, last !== null ? ago(last, L) : null].filter(Boolean).join(' · ')}
        </Typography>
      </Box>
    </Box>
  )
}

export interface MoaviDrTopologyProps {
  sites: SiteInfo[]
  connectivity: string
  latencyMs: number
  jobs?: ReplicationJob[]
  connections?: { id: string; name: string }[]
  kpis?: ReplicationHealthKPIs
}

/** 토폴로지 아래 수치 띠 */
function KpiStrip({ kpis, jobs, L, en }: { kpis: ReplicationHealthKPIs; jobs: ReplicationJob[]; L: Text; en: boolean }) {
  const rpo = Math.round(kpis.rpo_compliance || 0)
  const target = strictestRpo(jobs)
  const cell = (label: string, value: ReactNode, sub: string, color?: string) => (
    <Box sx={{ minWidth: 0 }}>
      <Typography sx={{ overflowWrap: 'anywhere', fontSize: '0.72rem', color: 'text.secondary' }}>{label}</Typography>
      <Typography sx={{ overflowWrap: 'anywhere', fontSize: '1.3rem', fontWeight: 700, lineHeight: 1.2, color: color || 'text.primary', fontVariantNumeric: 'tabular-nums' }}>{value}</Typography>
      <Typography sx={{ overflowWrap: 'anywhere', fontSize: '0.7rem', color: 'text.secondary' }}>{sub}</Typography>
    </Box>
  )
  const muted = (n: ReactNode) => <Box component='span' sx={{ fontSize: '0.85rem', fontWeight: 500, color: 'text.disabled' }}>{n}</Box>
  return (
    <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: 'repeat(auto-fit, minmax(min(112px, 100%), 1fr))', mt: 2, pt: 1.75, borderTop: 1, borderColor: 'divider' }}>
      {cell(L.k.vms, <>{kpis.protected_vms}{muted(` / ${kpis.protected_vms + kpis.unprotected_vms}`)}</>, L.k.unprot(kpis.unprotected_vms), undefined)}
      {cell(L.k.rpo, `${rpo}%`, L.k.rpoHint, rpo >= 90 ? '#0F6E56' : rpo >= 70 ? '#854F0B' : '#A32D2D')}
      {cell(L.k.avgRpo, kpis.avg_rpo_seconds > 0 ? duration(kpis.avg_rpo_seconds, L) : '—', target !== null ? L.k.target(srDuration(target, en)) : '\u00a0')}
      {cell(L.k.bytes, kpis.replicated_bytes > 0 ? srBytes(kpis.replicated_bytes) : '—', kpis.last_sync ? L.k.last(srAgo(kpis.last_sync, en)) : '\u00a0')}
      {cell(L.k.running, <>{kpis.concurrent_jobs}{muted(` / ${kpis.max_concurrent_jobs || '—'}`)}</>, kpis.concurrent_jobs > 0 ? L.k.busy : L.k.idle)}
      {cell(L.k.errors, kpis.error_count, L.k.day, kpis.error_count > 0 ? '#A32D2D' : undefined)}
    </Box>
  )
}

/** 수치 띠만 (사이트 복구 구성도 MoaviDrMap 아래에 붙임) */
export function MoaviDrKpiStrip({ kpis, jobs }: { kpis: ReplicationHealthKPIs; jobs?: ReplicationJob[] }) {
  const en = useLocale() === 'en'
  return <KpiStrip kpis={kpis} jobs={jobs || []} L={TEXT[en ? 'en' : 'ko']} en={en} />
}

export default function MoaviDrTopology({ sites, connectivity, latencyMs, jobs, connections, kpis }: MoaviDrTopologyProps) {
  const en = useLocale() === 'en'
  const L = TEXT[en ? 'en' : 'ko']
  const theme = useTheme()
  const [page, setPage] = useState(0)
  // '마지막 동기화 N분 전'이 멈춰 보이지 않게 30초마다 다시 그림
  const [, setTick] = useState(0)
  useEffect(() => {
    const timer = setInterval(() => setTick(n => n + 1), 30_000)
    return () => clearInterval(timer)
  }, [])

  const pairs = useMemo(() => buildPairs(jobs, sites), [jobs, sites])
  const sitesMap = useMemo(() => new Map((sites || []).map(site => [site.cluster_id, site])), [sites])
  const connName = useMemo(() => new Map((connections || []).map(c => [c.id, c.name])), [connections])
  const nameOf = (id: string) => sitesMap.get(id)?.name || connName.get(id) || id

  if (!sites || sites.length === 0) return null

  const connColor = connectivity === 'connected' ? '#1D9E75' : connectivity === 'degraded' ? '#EF9F27' : '#E24B4A'
  const header = (
    <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1, mb: 1.5 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
        <i className='ri-git-merge-line' style={{ fontSize: 16, color: MOAVI_BLUE }} aria-hidden='true' />
        <Typography sx={{ fontSize: '0.88rem', fontWeight: 600 }}>{pairs.length >= 2 ? L.pairs(pairs.length) : L.title}</Typography>
      </Box>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
        <Box sx={{ width: 7, height: 7, borderRadius: '50%', bgcolor: connColor }} />
        <Typography sx={{ fontSize: '0.75rem', color: 'text.secondary' }}>
          {L.conn[connectivity] ?? connectivity}{latencyMs > 0 ? ` · ${latencyMs.toFixed(1)}ms` : ''}
        </Typography>
      </Box>
    </Box>
  )

  const frame = (body: ReactNode) => (
    <Box sx={{ border: 1, borderColor: 'divider', borderRadius: 3, p: { xs: 1.75, sm: 2.25 }, bgcolor: theme.palette.mode === 'dark' ? alpha(MOAVI_BLUE, 0.05) : alpha(MOAVI_BLUE, 0.025) }}>
      {header}
      {body}
      {kpis && <KpiStrip kpis={kpis} jobs={jobs || []} L={L} en={en} />}
    </Box>
  )

  // 쌍이 없음: 사이트만 카드로
  if (pairs.length === 0) {
    return frame(
      <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: { xs: '1fr', sm: 'repeat(auto-fill, minmax(220px, 1fr))' } }}>
        {sites.map(site => (
          <SiteCard key={site.cluster_id} site={site} id={site.cluster_id} name={nameOf(site.cluster_id)} side={site.role === 'dr' ? 'target' : 'source'} jobs={[]} L={L} />
        ))}
      </Box>,
    )
  }

  // 2쌍 이상: 쌍별 줄
  if (pairs.length >= 2) {
    const pages = Math.ceil(pairs.length / PAGE)
    const current = Math.min(page, pages - 1)
    return frame(
      <>
        <Box sx={{ border: 1, borderColor: 'divider', borderRadius: 2, bgcolor: 'background.paper', '& > * + *': { borderTop: 1, borderColor: 'divider' } }}>
          {pairs.slice(current * PAGE, current * PAGE + PAGE).map(pair => (
            <PairRow key={`${pair.source}::${pair.target}`} pair={pair} sitesMap={sitesMap} nameOf={nameOf} connectivity={connectivity} L={L} />
          ))}
        </Box>
        {pages > 1 && (
          <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 0.5, mt: 1 }}>
            <Typography sx={{ fontSize: '0.75rem', color: 'text.secondary', mr: 0.5 }}>{current + 1} / {pages}</Typography>
            <IconButton size='small' aria-label={L.prev} disabled={current === 0} onClick={() => setPage(current - 1)}><i className='ri-arrow-left-s-line' /></IconButton>
            <IconButton size='small' aria-label={L.next} disabled={current >= pages - 1} onClick={() => setPage(current + 1)}><i className='ri-arrow-right-s-line' /></IconButton>
          </Box>
        )}
      </>,
    )
  }

  // 1쌍: 큰 그림
  const pair = pairs[0]
  const src = sitesMap.get(pair.source)
  const tgt = sitesMap.get(pair.target)
  const state = linkState(pair.jobs, connectivity, [src, tgt])
  return frame(
    <Box sx={{ display: 'grid', alignItems: 'center', gap: { xs: 1.25, sm: 2 }, maxWidth: 980, mx: 'auto', gridTemplateColumns: { xs: '1fr', sm: 'minmax(170px, 240px) minmax(0, 1fr) minmax(170px, 240px)' } }}>
      <SiteCard site={src} id={pair.source} name={nameOf(pair.source)} side='source' jobs={pair.jobs} L={L} />
      <LinkInfo pair={pair} state={state} latencyMs={latencyMs} L={L} />
      <SiteCard site={tgt} id={pair.target} name={nameOf(pair.target)} side='target' jobs={pair.jobs} L={L} />
    </Box>,
  )
}
