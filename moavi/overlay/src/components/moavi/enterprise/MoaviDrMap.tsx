'use client'

// MOAVI 사이트 복구 구성도 — 사이트 복구 두 탭(VMware·XCP-ng → Proxmox, Proxmox ↔ Proxmox) 맨 위
//  두 사이트를 나란히 두고 보호 그룹(작업)이 어디서 돌고 어디로 복제되는지 그림. 보기 두 가지를 사용자가 고름 (브라우저에 기억)
//   구성도: 사이트 판(복제 엔진 · 보호 그룹 · 기반) + 저장소 판(원본 디스크 · 받은 복제본) + 그 사이 복제 선과 설정 동기화
//   랙: 작업 하나가 랙 한 칸, 점 하나가 VM, 반대편 점선 칸이 복제본, 맨 아래 칸이 저장소. 복제 선은 한 회선으로 모여 건너감
//  보호 그룹에 마우스를 올리면 그 안의 VM (상태 · 크기 · 마지막 복제)
//  그림에 쓰는 값은 모두 호출하는 쪽이 넘긴 모델(DrMapModel)에서 옴 — 이 파일은 데이터를 가져오지 않음
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/enterprise/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useEffect, useMemo, useState, type ReactElement, type ReactNode } from 'react'

import { useLocale } from 'next-intl'

import { Box, ButtonBase, Tooltip, Typography, alpha, useTheme } from '@mui/material'

import EngineGlyph from '@/components/automation/site-recovery/EngineGlyph'

// ── 모델 ─────────────────────────────────────────────────────────────

/** ok 정상 · sync 복사 중 · warn 늦음 · bad 오류 · idle 멈춤/대기 */
export type MapState = 'ok' | 'sync' | 'warn' | 'bad' | 'idle'
export type MapSide = 'a' | 'b'

export interface MapVm {
  id: string
  name: string
  state: MapState
  bytes?: number | null
  lastSyncAt?: string | null
}

export interface MapGroup {
  id: string
  name: string
  /** 이 그룹이 운영 중인 사이트 — 반대편이 복구 사이트 */
  home: MapSide
  vms: MapVm[]
  lastSyncAt: string | null
  /** 상태를 따로 주지 않으면 VM 중 가장 나쁜 상태 */
  state?: MapState
  onOpen?: () => void
}

export interface MapSite {
  /** 연결 이름 */
  name: string
  /** 연결 설정의 위치 (예: 서울) — 있으면 큰 제목 */
  location?: string | null
  /** VMware vSphere · Proxmox VE · XCP-ng */
  product: string
  /** 주소나 클러스터 이름 */
  host?: string | null
  /** 복제 엔진 줄의 오른쪽 글 (예: CBT 읽기 · VDDK) */
  engine: string
  /** 사이트 판 맨 아래 줄 (예: ESXi 3대 · VMFS 데이터스토어) */
  facts: string[]
}

export interface MapStore {
  name: string
  /** 저장소 엔진 (zfs · rbd · lvmthin …) — 있으면 엔진 그림 */
  engine?: string | null
  /** 사용률 % — 모르면 비움 */
  usedPct?: number | null
}

export interface DrMapModel {
  a: MapSite
  b: MapSite
  groups: MapGroup[]
  storesA: MapStore[]
  storesB: MapStore[]
  /** 사이트 → 저장소 연결 (예: NFC / HTTPS, 로컬 저장소) */
  linkA: string
  linkB: string
  /** 복제 방식 칸 (예: CBT 변경분 · 4시간마다) */
  method: string[]
  /** MOAVI 가 잰 응답 시간 · 최근 전송 속도 (바이트/초) — 모르면 비움 */
  latencyMs?: number | null
  bps?: number | null
}

export type DrMapView = 'topology' | 'rack'

// ── 순수 판단 (테스트 대상) ─────────────────────────────────────────────

const RANK: Record<MapState, number> = { bad: 0, warn: 1, sync: 2, idle: 3, ok: 4 }

/** 가장 나쁜 상태 */
export function worst(states: MapState[]): MapState {
  return states.reduce<MapState>((w, s) => (RANK[s] < RANK[w] ? s : w), 'ok')
}

export function groupState(g: MapGroup): MapState {
  return g.state ?? worst(g.vms.map(v => v.state))
}

/** 급한 순 (오류 → 늦음 → 복사 중 → 멈춤 → 정상), 같으면 이름 순 */
export function byUrgency(groups: MapGroup[]): MapGroup[] {
  return [...groups].sort((x, y) => RANK[groupState(x)] - RANK[groupState(y)] || x.name.localeCompare(y.name))
}

/** 화면 위 한 줄: VM 상태별 개수 */
export function countVms(groups: MapGroup[]): Record<MapState, number> {
  const c: Record<MapState, number> = { ok: 0, sync: 0, warn: 0, bad: 0, idle: 0 }
  for (const g of groups) for (const v of g.vms) c[v.state]++
  return c
}

/** 한 사이트 판에 보일 그룹: 운영 중 lim 개 + 대기 lim 개, 넘치는 것은 개수만 */
export function sideLists(groups: MapGroup[], side: MapSide, lim: number) {
  const sorted = byUrgency(groups)
  const mine = sorted.filter(g => g.home === side)
  const other = sorted.filter(g => g.home !== side)
  const hidden = [...mine.slice(lim), ...other.slice(lim)]
  return { mine: mine.slice(0, lim), other: other.slice(0, lim), hidden: hidden.length, hiddenAllOk: hidden.every(g => groupState(g) === 'ok') }
}

const VIEW_KEY = 'moavi.drMap.view'

function readView(): DrMapView {
  try { return window.localStorage.getItem(VIEW_KEY) === 'rack' ? 'rack' : 'topology' } catch { return 'topology' }
}

// ── 글 ───────────────────────────────────────────────────────────────

const TEXT = {
  ko: {
    allOk: '모두 보호됨', bad: (n: number) => `오류 ${n}대`, warn: (n: number) => `늦음 ${n}대`,
    vms: (n: number) => `VM ${n}대`, lastSync: (a: string) => `마지막 복제 ${a}`,
    viewTopo: '구성도', viewRack: '랙', viewLabel: '보기',
    siteA: '사이트 A', siteB: '사이트 B', engine: 'MOAVI 복제 엔진',
    running: '운영 중', standby: '대기', replicas: (n: number) => `복제본 ${n}대`, failoverHere: '장애 전환 때 여기서 켜짐',
    receiving: '받는 중', more: (n: number, ok: boolean) => `${n}개 더 · ${ok ? '정상' : '확인 필요'}`,
    sync: '설정 동기화', syncWhat: '보호 그룹 · 네트워크 매핑 · IP 규칙',
    srcDisks: '원본 디스크', received: '받은 복제본 · 복구 지점', none: '없음', others: (n: number) => `외 ${n}개`,
    used: (p: number) => `사용 ${p}%`, method: '복제 방식', okN: (n: number) => `정상 ${n}개`,
    latency: (ms: number) => `응답 ${ms} ms`, standbyRack: '대기',
    state: { ok: '정상', sync: '복사 중', warn: '늦음', bad: '오류', idle: '멈춤' } as Record<MapState, string>,
    ago: { now: '방금', m: (n: number) => `${n}분 전`, h: (n: number) => `${n}시간 전`, d: (n: number) => `${n}일 전` },
    never: '아직 없음', andMore: (n: number) => `외 ${n}대`,
    roleSrc: '운영 사이트 · 원본', roleDr: '재해 복구 사이트 · DR', roleBoth: '운영 · DR 사이트',
    kindSrcHv: '원본 하이퍼바이저', kindSrc: '원본 클러스터', kindDr: '복구 클러스터', apart: '떨어진 사이트', storage: '저장소',
  },
  en: {
    allOk: 'All protected', bad: (n: number) => `${n} failing`, warn: (n: number) => `${n} late`,
    vms: (n: number) => `${n} VM${n === 1 ? '' : 's'}`, lastSync: (a: string) => `last sync ${a}`,
    viewTopo: 'Topology', viewRack: 'Rack', viewLabel: 'View',
    siteA: 'Site A', siteB: 'Site B', engine: 'MOAVI replication engine',
    running: 'Running', standby: 'Standby', replicas: (n: number) => `${n} replica${n === 1 ? '' : 's'}`, failoverHere: 'Starts here on failover',
    receiving: 'receiving', more: (n: number, ok: boolean) => `${n} more · ${ok ? 'healthy' : 'need a look'}`,
    sync: 'Config sync', syncWhat: 'Protection groups · network map · IP rules',
    srcDisks: 'Source disks', received: 'Received replicas · recovery points', none: 'None', others: (n: number) => `+${n} more`,
    used: (p: number) => `${p}% used`, method: 'Replication', okN: (n: number) => `${n} healthy`,
    latency: (ms: number) => `${ms} ms response`, standbyRack: 'standby',
    state: { ok: 'Healthy', sync: 'Copying', warn: 'Late', bad: 'Failing', idle: 'Paused' } as Record<MapState, string>,
    ago: { now: 'just now', m: (n: number) => `${n}m ago`, h: (n: number) => `${n}h ago`, d: (n: number) => `${n}d ago` },
    never: 'not yet', andMore: (n: number) => `+${n} more`,
    roleSrc: 'Production site · source', roleDr: 'Disaster recovery site · DR', roleBoth: 'Production · DR site',
    kindSrcHv: 'source hypervisor', kindSrc: 'source cluster', kindDr: 'recovery cluster', apart: 'separate sites', storage: 'storage',
  },
}
type Text = typeof TEXT.ko

function agoText(iso: string | null | undefined, L: Text): string {
  if (!iso) return L.never
  const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000)
  if (!Number.isFinite(s)) return L.never
  if (s < 60) return L.ago.now
  if (s < 3600) return L.ago.m(Math.round(s / 60))
  if (s < 86400) return L.ago.h(Math.round(s / 3600))
  return L.ago.d(Math.round(s / 86400))
}

function gb(bytes: number | null | undefined): string {
  if (!bytes) return ''
  const g = bytes / 1073741824
  return g >= 1024 ? `${(g / 1024).toFixed(1)} TB` : `${g >= 10 ? Math.round(g) : g.toFixed(1)} GB`
}

function rate(bps: number): string {
  const units = ['B/s', 'KB/s', 'MB/s', 'GB/s']
  let v = bps
  let i = 0
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++ }
  return `${v >= 10 || i === 0 ? Math.round(v) : v.toFixed(1)} ${units[i]}`
}

// ── 색 (테마) ─────────────────────────────────────────────────────────

function usePalette() {
  const theme = useTheme()
  const dark = theme.palette.mode === 'dark'
  const p = theme.palette
  return {
    dark,
    state: { ok: p.success.main, sync: p.primary.main, warn: p.warning.main, bad: p.error.main, idle: p.text.disabled } as Record<MapState, string>,
    site: p.primary.main,
    /** 재해 복구 사이트 — 운영(파랑)과 구분되는 주황 */
    dr: '#F08A24',
    store: p.info.main,
    paper: p.background.paper,
    line: alpha(p.text.primary, dark ? 0.22 : 0.16),
    text: p.text.primary,
    sub: p.text.secondary,
    muted: alpha(p.text.primary, dark ? 0.24 : 0.28),
  }
}
type Pal = ReturnType<typeof usePalette>

// ── VM 목록 (마우스를 올리면) ─────────────────────────────────────────

function GroupTip({ g, L, pal }: { g: MapGroup; L: Text; pal: Pal }) {
  const st = groupState(g)
  const MAX = 12
  return (
    <Box sx={{ minWidth: 230, maxWidth: 320 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 0.5 }}>
        <Box sx={{ width: 8, height: 8, borderRadius: 0.5, bgcolor: pal.state[st] }} />
        <Typography sx={{ fontWeight: 600, fontSize: '13.5px' }}>{g.name}</Typography>
        <Typography sx={{ ml: 'auto', fontSize: '12px', opacity: 0.75 }}>{L.vms(g.vms.length)} · {L.state[st]}</Typography>
      </Box>
      {g.vms.slice(0, MAX).map(v => (
        <Box key={v.id} sx={{ display: 'grid', gridTemplateColumns: '10px minmax(0,1fr) auto auto', gap: 1, alignItems: 'center', py: 0.3, borderTop: '1px solid', borderColor: alpha('#fff', 0.08), fontSize: '12.5px' }}>
          <Box sx={{ width: 8, height: 8, borderRadius: 0.5, bgcolor: pal.state[v.state] }} />
          <Box component='span' sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{v.name}</Box>
          <Box component='span' sx={{ opacity: 0.7, fontVariantNumeric: 'tabular-nums' }}>{gb(v.bytes)}</Box>
          <Box component='span' sx={{ fontVariantNumeric: 'tabular-nums', color: v.state === 'ok' || v.state === 'idle' ? 'inherit' : pal.state[v.state], opacity: v.state === 'ok' ? 0.75 : 1 }}>
            {v.state === 'sync' ? L.state.sync : agoText(v.lastSyncAt, L)}
          </Box>
        </Box>
      ))}
      {g.vms.length > MAX && <Typography sx={{ fontSize: '12px', opacity: 0.7, pt: 0.3 }}>{L.andMore(g.vms.length - MAX)}</Typography>}
    </Box>
  )
}

function Tip({ g, L, pal, children }: { g: MapGroup; L: Text; pal: Pal; children: ReactElement }) {
  return (
    <Tooltip followCursor placement='bottom-start' enterDelay={120} title={<GroupTip g={g} L={L} pal={pal} />}
      slotProps={{ tooltip: { sx: { bgcolor: pal.dark ? '#0E1E42' : '#1b2436', border: `1px solid ${alpha(pal.site, 0.5)}`, boxShadow: 6, p: 1.25, maxWidth: 340 } } }}>
      {children}
    </Tooltip>
  )
}

// ── 공통 조각 ─────────────────────────────────────────────────────────

function siteTitle(s: MapSite) {
  return s.location?.trim() || s.name
}

/** 두 사이트가 떨어져 있다는 표시 // 가 들어간 가로선 */
function LinkLine({ color, dir, dashed, moving }: { color: string; dir: 'right' | 'left' | 'both'; dashed?: boolean; moving?: boolean }) {
  const right = dir === 'right' || dir === 'both'
  const left = dir === 'left' || dir === 'both'
  return (
    <Box component='svg' viewBox='0 0 200 12' preserveAspectRatio='none' aria-hidden='true'
      sx={{ display: 'block', width: '100%', height: 12, '@keyframes moaviMapFlow': { to: { strokeDashoffset: -14 } }, '& .mv': { animation: moving ? 'moaviMapFlow 0.9s linear infinite' : 'none' }, '@media (prefers-reduced-motion: reduce)': { '& .mv': { animation: 'none' } } }}>
      <line className='mv' x1={left ? 10 : 0} y1='6' x2='88' y2='6' stroke={color} strokeWidth='1.5' vectorEffect='non-scaling-stroke' strokeDasharray={dashed || moving ? '4 3' : undefined} />
      <line className='mv' x1='112' y1='6' x2={right ? 190 : 200} y2='6' stroke={color} strokeWidth='1.5' vectorEffect='non-scaling-stroke' strokeDasharray={dashed || moving ? '4 3' : undefined} />
      <path d='M92 11 l5 -10 M100 11 l5 -10' stroke={color} strokeOpacity='0.7' strokeWidth='1.2' vectorEffect='non-scaling-stroke' />
      {right && <path d='M190 2 L200 6 L190 10z' fill={color} />}
      {left && <path d='M10 2 L0 6 L10 10z' fill={color} />}
    </Box>
  )
}

// ── 구성도 보기 ───────────────────────────────────────────────────────

function GroupCard({ g, mine, many, L, pal }: { g: MapGroup; mine: boolean; many: boolean; L: Text; pal: Pal }) {
  const st = groupState(g)
  const late = st === 'bad' || st === 'warn'
  const card = mine ? (
    <Box data-testid={`drmap-group-${g.id}`} onClick={g.onOpen} sx={{ display: 'flex', flexDirection: 'column', gap: 0.75, p: 1.4, borderRadius: 1.5, border: '1px solid', borderColor: alpha(pal.text, 0.24), bgcolor: alpha(pal.site, pal.dark ? 0.1 : 0.05), cursor: g.onOpen ? 'pointer' : 'default', minWidth: 0 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, minWidth: 0 }}>
        <Box sx={{ width: 8, height: 8, borderRadius: 0.5, bgcolor: pal.state[st], flexShrink: 0 }} />
        <Typography noWrap sx={{ fontWeight: 600, fontSize: '13.5px', minWidth: 0 }}>{g.name}</Typography>
        <Box component='span' sx={{ ml: 'auto', flexShrink: 0, fontSize: '11px', px: 0.75, borderRadius: 0.75, border: '1px solid', borderColor: alpha(pal.site, 0.5), bgcolor: alpha(pal.site, 0.22), color: pal.dark ? '#cfe0ff' : pal.site }}>{L.running}</Box>
      </Box>
      {many ? (
        <>
          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: '2px' }}>
            {g.vms.slice(0, 60).map(v => <Box key={v.id} sx={{ width: 7, height: 7, borderRadius: '1.5px', bgcolor: pal.state[v.state] }} />)}
          </Box>
          <Typography sx={{ fontSize: '12px', color: 'text.secondary' }}>
            {L.vms(g.vms.length)}{st !== 'ok' && <Box component='b' sx={{ color: pal.state[st], fontWeight: 600 }}>{` · ${L.state[st]} ${g.vms.filter(v => v.state === st).length}`}</Box>}
          </Typography>
        </>
      ) : (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
          {g.vms.slice(0, 6).map(v => (
            <Typography key={v.id} noWrap sx={{ fontSize: '12.5px', display: 'flex', alignItems: 'center', gap: 0.75 }}>
              <Box component='span' sx={{ width: 5, height: 5, borderRadius: '1px', bgcolor: v.state === 'ok' ? 'text.secondary' : pal.state[v.state], flexShrink: 0 }} />{v.name}
            </Typography>
          ))}
          {g.vms.length > 6 && <Typography sx={{ fontSize: '12px', color: 'text.secondary' }}>{L.andMore(g.vms.length - 6)}</Typography>}
        </Box>
      )}
    </Box>
  ) : (
    <Box data-testid={`drmap-standby-${g.id}`} onClick={g.onOpen} sx={{ display: 'flex', flexDirection: 'column', gap: 0.5, p: 1.4, borderRadius: 1.5, border: '1px dashed', borderColor: alpha(pal.text, 0.3), cursor: g.onOpen ? 'pointer' : 'default', minWidth: 0 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
        <Typography noWrap sx={{ fontSize: '13.5px', color: 'text.secondary', minWidth: 0 }}>{g.name}</Typography>
        <Box component='span' sx={{ ml: 'auto', flexShrink: 0, fontSize: '11px', px: 0.75, borderRadius: 0.75, border: '1px solid', borderColor: pal.line, color: 'text.secondary' }}>{L.standby}</Box>
      </Box>
      <Typography sx={{ fontSize: '12px', color: 'text.secondary' }}>
        {L.replicas(g.vms.length)} · <Box component='span' sx={{ color: late ? pal.state[st] : 'inherit', fontWeight: late ? 600 : 400 }}>{st === 'sync' ? L.receiving : agoText(g.lastSyncAt, L)}</Box>
      </Typography>
      <Typography sx={{ fontSize: '12px', color: 'text.secondary' }}>{L.failoverHere}</Typography>
    </Box>
  )
  return <Tip g={g} L={L} pal={pal}>{card}</Tip>
}

/** 사이트 역할 — A 는 운영(원본), B 는 재해 복구(DR). 양쪽에 운영 그룹이 있으면 겸용 */
function roleOf(side: MapSide, groups: MapGroup[]): 'src' | 'dr' | 'both' {
  const home = groups.some(g => g.home === side)
  const away = groups.some(g => g.home !== side)
  return home && away ? 'both' : side === 'a' ? (away && !home ? 'dr' : 'src') : (home && !away ? 'src' : 'dr')
}

function ServerPanel({ s, side, role, groups, many, L, pal, zc }: { s: MapSite; side: MapSide; role: 'src' | 'dr' | 'both'; groups: MapGroup[]; many: boolean; L: Text; pal: Pal; zc: string }) {
  const lists = sideLists(groups, side, many ? 6 : 9)
  const hv = !/proxmox/i.test(s.product)
  const kind = role === 'dr' ? L.kindDr : hv ? L.kindSrcHv : L.kindSrc
  return (
    <Box sx={{ border: '1px solid', borderColor: alpha(zc, pal.dark ? 0.75 : 0.55), borderRadius: 2.5, bgcolor: pal.dark ? '#12264f' : alpha(zc, 0.03), display: 'flex', flexDirection: 'column', overflow: 'hidden', minWidth: 0 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, px: 1.75, py: 1.1, bgcolor: alpha(zc, pal.dark ? 0.18 : 0.07), borderBottom: '1px solid', borderColor: alpha(zc, pal.dark ? 0.5 : 0.4), minWidth: 0 }}>
        <Box component='i' className='ri-server-line' sx={{ color: zc, fontSize: 16 }} aria-hidden='true' />
        <Typography noWrap sx={{ fontWeight: 700, fontSize: '14.5px', minWidth: 0 }}>{s.product}</Typography>
        <Box component='span' sx={{ flexShrink: 0, fontSize: '11px', px: 0.9, py: '1px', borderRadius: 0.75, border: '1px solid', borderColor: alpha(zc, 0.6), color: 'text.primary' }}>{kind}</Box>
        <Typography noWrap sx={{ ml: 'auto', fontSize: '12px', color: 'text.secondary', fontVariantNumeric: 'tabular-nums', flexShrink: 0 }}>{s.host || (s.location?.trim() ? s.name : '')}</Typography>
      </Box>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mx: 1.75, mt: 1.5, px: 1.25, py: 0.75, border: '1px solid', borderColor: pal.line, borderRadius: 1.5 }}>
        <Box component='i' className='ri-settings-5-line' sx={{ fontSize: 14, color: 'text.secondary' }} aria-hidden='true' />
        <Typography sx={{ fontSize: '13px' }}>{L.engine}</Typography>
        <Typography noWrap sx={{ ml: 'auto', fontSize: '12.5px', color: 'text.secondary' }}>{s.engine}</Typography>
      </Box>
      <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(190px, 1fr))', gap: 1.25, p: 1.75, flex: 1, alignContent: 'start' }}>
        {lists.mine.map(g => <GroupCard key={g.id} g={g} mine many={many} L={L} pal={pal} />)}
        {lists.other.map(g => <GroupCard key={g.id} g={g} mine={false} many={many} L={L} pal={pal} />)}
        {lists.hidden > 0 && (
          <Box sx={{ display: 'grid', placeItems: 'center', p: 1.1, borderRadius: 1.5, border: '1px dashed', borderColor: pal.line }}>
            <Typography sx={{ fontSize: '12.5px', color: 'text.secondary' }}>{L.more(lists.hidden, lists.hiddenAllOk)}</Typography>
          </Box>
        )}
      </Box>
      {s.facts.length > 0 && (
        <Box sx={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: '4px 12px', px: 1.75, py: 1, borderTop: '1px solid', borderColor: pal.line, bgcolor: alpha(pal.text, 0.02) }}>
          {s.facts.map(f => <Typography key={f} sx={{ fontSize: '12px', color: 'text.secondary' }}>{f}</Typography>)}
        </Box>
      )}
    </Box>
  )
}

/** 스토리지 장비 한 대 — 양옆 랙 귀, 앞면 디스크 12칸 (사용률만큼 참) */
const BAYS = 12
function StorageArray({ st, L, pal }: { st: MapStore; L: Text; pal: Pal }) {
  const pct = typeof st.usedPct === 'number' ? Math.min(100, Math.max(0, st.usedPct)) : null
  const hi = pct !== null && pct > 90
  const fill = hi ? pal.state.warn : pal.store
  const on = pct === null ? BAYS : Math.round((pct / 100) * BAYS)
  const metal = pal.dark ? { ear: '#1a2c52', edge: '#2a4170', face: '#10213f', bay: '#0a1530', slat: '#22355f', hole: '#081530' } : { ear: '#dfe6f1', edge: '#b9c6dc', face: '#eef3f9', bay: '#ffffff', slat: '#c9d4e5', hole: '#f5f7fb' }
  const ear = (left: boolean) => (
    <Box sx={{ width: 14, bgcolor: metal.ear, border: `1px solid ${metal.edge}`, borderRadius: left ? '4px 0 0 4px' : '0 4px 4px 0', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', alignItems: 'center', py: 0.75 }}>
      {[0, 1].map(i => <Box key={i} sx={{ width: 5, height: 5, borderRadius: '50%', bgcolor: metal.hole, border: `1px solid ${metal.edge}` }} />)}
    </Box>
  )
  return (
    <Box sx={{ display: 'flex', alignItems: 'stretch', minWidth: 0 }}>
      {ear(true)}
      <Box sx={{ flex: 1, minWidth: 0, bgcolor: metal.face, borderTop: `1px solid ${metal.edge}`, borderBottom: `1px solid ${metal.edge}`, px: 1.25, py: 1 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 0.9, minWidth: 0 }}>
          {st.engine ? <EngineGlyph engine={st.engine} size={15} /> : <Box component='i' className='ri-database-2-line' sx={{ color: pal.store, fontSize: 15 }} aria-hidden='true' />}
          <Typography noWrap sx={{ fontWeight: 600, fontSize: '13.5px', minWidth: 0 }}>{st.name}</Typography>
          <Typography sx={{ ml: 'auto', flexShrink: 0, fontSize: '12px', color: hi ? pal.state.warn : 'text.secondary', fontVariantNumeric: 'tabular-nums' }}>{pct !== null ? L.used(Math.round(pct)) : L.storage}</Typography>
        </Box>
        <Box sx={{ display: 'grid', gridTemplateColumns: `repeat(${BAYS}, 1fr)`, gap: '4px' }} title={pct !== null ? L.used(Math.round(pct)) : undefined}>
          {Array.from({ length: BAYS }, (_, i) => {
            const full = i < on
            return (
              <Box key={i} sx={{ position: 'relative', height: 28, borderRadius: '2px', bgcolor: metal.bay, border: '1px solid', borderColor: full ? alpha(fill, 0.7) : metal.edge,
                '&::before': { content: '""', position: 'absolute', left: 3, right: 3, top: 5, bottom: 5, background: `repeating-linear-gradient(${full ? alpha(fill, 0.55) : metal.slat} 0 2px, transparent 2px 4px)` },
                '&::after': { content: '""', position: 'absolute', right: 2, top: 2, width: 3, height: 3, borderRadius: '50%', bgcolor: full ? pal.state.ok : metal.edge } }} />
            )
          })}
        </Box>
      </Box>
      {ear(false)}
    </Box>
  )
}

function StorePanel({ stores, side, groups, many, L, pal }: { stores: MapStore[]; side: MapSide; groups: MapGroup[]; many: boolean; L: Text; pal: Pal }) {
  const lim = many ? 8 : 12
  const names = (list: MapGroup[]) => list.length ? (
    <>
      {list.slice(0, lim).map(g => (
        <Tip key={g.id} g={g} L={L} pal={pal}>
          <Box component='span' sx={{ fontSize: '12px', px: 0.9, py: 0.2, borderRadius: 0.75, border: '1px solid', borderColor: pal.line, bgcolor: alpha(pal.text, 0.04) }}>
            {g.name}{many && <Box component='span' sx={{ color: 'text.secondary', ml: 0.5 }}>{g.vms.length}</Box>}
          </Box>
        </Tip>
      ))}
      {list.length > lim && <Typography component='span' sx={{ fontSize: '12px', color: 'text.secondary' }}>{L.others(list.length - lim)}</Typography>}
    </>
  ) : <Typography component='span' sx={{ fontSize: '12px', color: 'text.secondary' }}>{L.none}</Typography>
  const sorted = byUrgency(groups)
  const list = stores.length ? stores : [{ name: L.none, usedPct: null }]
  return (
    <Box sx={{ border: '1px solid', borderColor: alpha(pal.store, pal.dark ? 0.45 : 0.4), borderRadius: 1.5, p: 1.25, bgcolor: alpha(pal.store, 0.04), minWidth: 0, display: 'flex', flexDirection: 'column', gap: 1 }}>
      {list.slice(0, 2).map(st => <StorageArray key={st.name} st={st} L={L} pal={pal} />)}
      {list.length > 2 && <Typography sx={{ fontSize: '12px', color: 'text.secondary' }}>{L.others(list.length - 2)}</Typography>}
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, gap: 1.25 }}>
        <Box sx={{ border: '1px solid', borderColor: pal.line, borderRadius: 1, p: 1, minWidth: 0 }}>
          <Typography sx={{ fontSize: '12px', color: 'text.secondary', mb: 0.75 }}>{L.srcDisks}</Typography>
          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5 }}>{names(sorted.filter(g => g.home === side))}</Box>
        </Box>
        <Box sx={{ border: '1px dashed', borderColor: pal.line, borderRadius: 1, p: 1, minWidth: 0 }}>
          <Typography sx={{ fontSize: '12px', color: 'text.secondary', mb: 0.75 }}>{L.received}</Typography>
          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5 }}>{names(sorted.filter(g => g.home !== side))}</Box>
        </Box>
      </Box>
    </Box>
  )
}

function Wire({ label, pal }: { label: string; pal: Pal }) {
  return (
    <Box sx={{ position: 'relative', height: 28, display: 'flex', justifyContent: 'center' }}>
      <Box sx={{ borderLeft: '1px dashed', borderColor: alpha(pal.store, 0.5), height: '100%' }} />
      <Typography sx={{ position: 'absolute', left: 'calc(50% + 8px)', top: 6, fontSize: '12px', color: 'text.secondary' }}>{label}</Typography>
    </Box>
  )
}

/** 사이트 하나 = 점선 구역 (역할 이름표 · 지역) 안에 서버 판과 스토리지 */
function SiteZone({ m, side, many, L, pal }: { m: DrMapModel; side: MapSide; many: boolean; L: Text; pal: Pal }) {
  const s = side === 'a' ? m.a : m.b
  const role = roleOf(side, m.groups)
  const zc = role === 'dr' ? pal.dr : pal.site
  return (
    <Box component='section' aria-label={`${role === 'dr' ? L.roleDr : role === 'both' ? L.roleBoth : L.roleSrc} ${siteTitle(s)}`}
      sx={{ position: 'relative', border: '1.5px dashed', borderColor: alpha(zc, 0.7), borderRadius: 3, p: { xs: 1.25, sm: 2 }, pt: { xs: 3.5, sm: 4 }, bgcolor: alpha(zc, 0.04), minWidth: 0 }}>
      <Box sx={{ position: 'absolute', top: -13, left: 14, display: 'flex', alignItems: 'center', gap: 1, px: 1, bgcolor: 'background.paper', maxWidth: 'calc(100% - 28px)' }}>
        <Box component='span' sx={{ flexShrink: 0, bgcolor: zc, color: '#fff', fontWeight: 700, fontSize: '12px', px: 1.25, py: '3px', borderRadius: 999 }}>
          {role === 'dr' ? L.roleDr : role === 'both' ? L.roleBoth : L.roleSrc}
        </Box>
        <Box component='i' className='ri-map-pin-2-fill' sx={{ color: zc, fontSize: 15 }} aria-hidden='true' />
        <Typography noWrap sx={{ fontWeight: 700, fontSize: '15.5px', minWidth: 0 }} data-testid={`drmap-site-${side}`}>{siteTitle(s)}</Typography>
      </Box>
      <ServerPanel s={s} side={side} role={role} groups={m.groups} many={many} L={L} pal={pal} zc={zc} />
      <Wire label={side === 'a' ? m.linkA : m.linkB} pal={pal} />
      <StorePanel stores={side === 'a' ? m.storesA : m.storesB} side={side} groups={m.groups} many={many} L={L} pal={pal} />
    </Box>
  )
}

function TopologyView({ m, many, L, pal }: { m: DrMapModel; many: boolean; L: Text; pal: Pal }) {
  const sorted = byUrgency(m.groups)
  const shown = many ? sorted.filter(g => groupState(g) !== 'ok') : sorted
  const okN = sorted.length - shown.length
  const speed = [m.latencyMs ? L.latency(Math.round(m.latencyMs)) : null, m.bps ? rate(m.bps) : null].filter(Boolean).join(' · ')
  return (
    <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: 'minmax(0,1fr) minmax(180px,230px) minmax(0,1fr)' }, alignItems: 'stretch', rowGap: 3 }}>
      <SiteZone m={m} side='a' many={many} L={L} pal={pal} />
      {/* 가운데: 떨어진 두 사이트를 잇는 것만 */}
      <Box sx={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 1.75, px: { xs: 0, md: 1.75 } }}>
        <Box>
          <Typography sx={{ fontSize: '12px', textAlign: 'center' }}>{L.sync}</Typography>
          <LinkLine color={pal.sub} dir='both' dashed />
          <Typography sx={{ fontSize: '11.5px', color: 'text.secondary', textAlign: 'center', mt: 0.5 }}>{L.syncWhat}</Typography>
        </Box>
        <Box sx={{ textAlign: 'center' }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, '&::before, &::after': { content: '""', flex: 1, borderTop: '1px dashed', borderColor: pal.line } }}>
            <Typography sx={{ fontSize: '12px', color: 'text.secondary' }}>{L.apart}</Typography>
          </Box>
          <Typography noWrap sx={{ fontSize: '12px', color: 'text.secondary' }}>{siteTitle(m.a)} ↔ {siteTitle(m.b)}</Typography>
        </Box>
        {shown.map(g => {
          const st = groupState(g)
          const c = st === 'ok' ? pal.state.ok : pal.state[st]
          return (
            <Tip key={g.id} g={g} L={L} pal={pal}>
              <Box data-testid={`drmap-link-${g.id}`}>
                <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 1, fontSize: '12px', mb: '2px' }}>
                  <Box component='span' sx={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{g.name} {g.home === 'a' ? '→' : '←'}</Box>
                  <Box component='span' sx={{ color: st === 'ok' ? 'text.secondary' : c, fontVariantNumeric: 'tabular-nums', flexShrink: 0 }}>{st === 'sync' ? L.state.sync : agoText(g.lastSyncAt, L)}</Box>
                </Box>
                <LinkLine color={c} dir={g.home === 'a' ? 'right' : 'left'} moving={st === 'sync'} />
              </Box>
            </Tip>
          )
        })}
        {okN > 0 && (
          <Box>
            <Box sx={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', mb: '2px', color: 'text.secondary' }}><span>{L.okN(okN)}</span></Box>
            <LinkLine color={pal.state.ok} dir='right' />
          </Box>
        )}
        {(m.method.length > 0 || speed) && (
          <Box sx={{ border: '1px solid', borderColor: pal.line, borderRadius: 1.5, p: 1, textAlign: 'center', bgcolor: alpha(pal.text, 0.02) }}>
            <Typography sx={{ fontSize: '12.5px', fontWeight: 600 }}>{L.method}</Typography>
            {m.method.map(x => <Typography key={x} sx={{ fontSize: '12px', color: 'text.secondary', lineHeight: 1.6 }}>{x}</Typography>)}
            {speed && <Typography sx={{ fontSize: '12px', color: 'text.secondary', fontVariantNumeric: 'tabular-nums' }}>{speed}</Typography>}
          </Box>
        )}
      </Box>
      <SiteZone m={m} side='b' many={many} L={L} pal={pal} />
    </Box>
  )
}

// ── 랙 보기 ──────────────────────────────────────────────────────────

const RACK_MAX = 24

function RackView({ m, many, L, pal }: { m: DrMapModel; many: boolean; L: Text; pal: Pal }) {
  const all = byUrgency(m.groups)
  const groups = all.slice(0, RACK_MAX)
  const cut = all.length - groups.length
  const n = Math.max(1, groups.length + (cut ? 1 : 0))
  const U = many || n > 8 ? 30 : 44
  const top = 34
  const rw = 330
  const W = 1140
  const H = top + n * U + 160
  const ax = 30
  const bx = W - 30 - rw
  const x1 = ax + rw - 26
  const x2 = bx + 26
  const c1 = x1 + 70
  const c2 = x2 - 70
  const ty = top + (n * U) / 2 - 3
  const bm = (c1 + c2) / 2
  const frame = pal.dark ? { outer: '#0a1630', inner: '#071026', rail: '#22355f', slot: alpha(pal.site, 0.2), slotLine: alpha(pal.site, 0.45), ghost: alpha(pal.text, 0.22), shelf: pal.dark ? '#0a1836' : '#eef6fb', trunk: alpha(pal.site, 0.16) }
    : { outer: '#e7ecf4', inner: '#f6f8fb', rail: '#c9d3e3', slot: alpha(pal.site, 0.08), slotLine: alpha(pal.site, 0.35), ghost: alpha(pal.text, 0.25), shelf: '#eef6fb', trunk: alpha(pal.site, 0.1) }
  const storeOf = (side: MapSide) => {
    const list = side === 'a' ? m.storesA : m.storesB
    const pct = list.find(s => typeof s.usedPct === 'number')?.usedPct ?? null
    return { label: list.map(s => s.name).slice(0, 2).join(', ') + (list.length > 2 ? ` ${L.others(list.length - 2)}` : ''), pct }
  }
  const rack = (x: number, side: MapSide) => {
    const st = storeOf(side)
    const sy = top + n * U + 10
    return (
      <g key={side}>
        <rect x={x} y={top - 24} width={rw} height={n * U + 132} rx={8} fill={frame.outer} stroke={frame.rail} />
        <rect x={x + 12} y={top - 12} width={rw - 24} height={n * U + 108} fill={frame.inner} />
        {groups.map((g, i) => {
          const y = top + i * U
          const gs = groupState(g)
          const mine = g.home === side
          return (
            <Tip key={g.id} g={g} L={L} pal={pal}>
              <g data-testid={`drmap-rack-${side}-${g.id}`} onClick={g.onOpen} style={{ cursor: g.onOpen ? 'pointer' : 'default' }}>
                {mine ? (
                  <>
                    <rect x={x + 26} y={y} width={rw - 52} height={U - 6} rx={3} fill={frame.slot} stroke={frame.slotLine} />
                    <rect x={x + 30} y={y + 4} width={3} height={U - 14} fill={pal.state[gs]} />
                    <text x={x + 42} y={y + (U - 6) / 2} dominantBaseline='middle' fill={pal.text} fontSize={U < 40 ? 11.5 : 13}>{g.name}</text>
                    {g.vms.slice(0, 22).map((v, k) => <circle key={v.id} cx={x + rw - 40 - k * (U < 40 ? 7 : 11)} cy={y + (U - 6) / 2} r={U < 40 ? 2.4 : 3.4} fill={pal.state[v.state]} />)}
                  </>
                ) : (
                  <>
                    <rect x={x + 26} y={y} width={rw - 52} height={U - 6} rx={3} fill='transparent' stroke={frame.ghost} strokeDasharray='3 3' />
                    <text x={x + 42} y={y + (U - 6) / 2} dominantBaseline='middle' fill={pal.sub} fontSize={U < 40 ? 11 : 12.5}>{g.name} · {L.standbyRack}</text>
                    <text x={x + rw - 36} y={y + (U - 6) / 2} textAnchor='end' dominantBaseline='middle' fill={gs === 'ok' || gs === 'idle' ? pal.sub : pal.state[gs]} fontSize={U < 40 ? 11 : 12}>{gs === 'sync' ? L.receiving : agoText(g.lastSyncAt, L)}</text>
                  </>
                )}
              </g>
            </Tip>
          )
        })}
        {cut > 0 && <text x={x + 42} y={top + groups.length * U + (U - 6) / 2} dominantBaseline='middle' fill={pal.sub} fontSize={11}>{L.others(cut)}</text>}
        <rect x={x + 26} y={sy} width={rw - 52} height={54} rx={3} fill={frame.shelf} stroke={alpha(pal.store, 0.45)} />
        {Array.from({ length: 12 }, (_, b) => {
          const filled = st.pct !== null && b / 12 < st.pct / 100
          return <rect key={b} x={x + 34 + b * ((rw - 68) / 12)} y={sy + 8} width={(rw - 68) / 12 - 4} height={24} rx={2} fill={filled ? (st.pct! > 90 ? pal.state.bad : pal.store) : alpha(pal.store, 0.14)} />
        })}
        <text x={x + 34} y={sy + 46} fill={pal.sub} fontSize={11}>{st.label}{st.pct !== null ? ` · ${Math.round(st.pct)}%` : ''}</text>
      </g>
    )
  }
  const speed = [m.latencyMs ? L.latency(Math.round(m.latencyMs)) : null, m.bps ? rate(m.bps) : null].filter(Boolean).join(' · ')
  return (
    <Box sx={{ overflowX: 'auto' }}>
      <Box component='svg' viewBox={`0 0 ${W} ${H}`} role='img' aria-label={`${siteTitle(m.a)} → ${siteTitle(m.b)}`}
        sx={{ display: 'block', width: '100%', maxWidth: 1100, mx: 'auto', minWidth: 720, height: 'auto', '@keyframes moaviMapFlow': { to: { strokeDashoffset: -14 } }, '& .mv': { animation: 'moaviMapFlow 0.9s linear infinite' }, '@media (prefers-reduced-motion: reduce)': { '& .mv': { animation: 'none' } } }}>
        {rack(ax, 'a')}
        {rack(bx, 'b')}
        <path d={`M${c1} ${ty} H${c2}`} stroke={frame.trunk} strokeWidth={many ? 22 : 18} strokeLinecap='round' />
        <path d={`M${c1} ${ty} H${c2}`} stroke={pal.muted} strokeWidth={1.2} strokeDasharray='2 6' />
        <rect x={bm - 16} y={ty - 20} width={32} height={40} fill={pal.paper} />
        <path d={`M${bm - 12} ${ty - 16} l8 32 M${bm + 4} ${ty - 16} l8 32`} stroke={pal.sub} strokeWidth={1.5} />
        {speed && <text x={bm} y={ty + 40} textAnchor='middle' fill={pal.sub} fontSize={11}>{speed}</text>}
        {groups.map((g, i) => {
          const y = top + i * U + (U - 6) / 2
          const gs = groupState(g)
          const col = gs === 'ok' ? alpha(pal.site, 0.55) : pal.state[gs]
          const w = many ? 1.1 : 1.6
          const tip = g.home === 'a' ? x2 : x1
          const d = g.home === 'a' ? -1 : 1
          return (
            <g key={g.id}>
              <path className={gs === 'sync' ? 'mv' : undefined} d={`M${x1} ${y} C ${x1 + 45} ${y}, ${c1 - 30} ${ty}, ${c1} ${ty}`} fill='none' stroke={col} strokeWidth={w} strokeDasharray={gs === 'sync' ? '4 3' : undefined} />
              <path className={gs === 'sync' ? 'mv' : undefined} d={`M${c2} ${ty} C ${c2 + 30} ${ty}, ${x2 - 45} ${y}, ${x2} ${y}`} fill='none' stroke={col} strokeWidth={w} strokeDasharray={gs === 'sync' ? '4 3' : undefined} />
              <path d={`M${tip} ${y} l${d * 7} -4 v8z`} fill={col} />
            </g>
          )
        })}
        {([['a', ax, m.a], ['b', bx, m.b]] as const).map(([side, x, s]) => (
          <g key={side}>
            <text x={x + rw / 2} y={H - 24} textAnchor='middle' fill={pal.text} fontSize={15} fontWeight={600}>{siteTitle(s)}</text>
            <text x={x + rw / 2} y={H - 6} textAnchor='middle' fill={pal.sub} fontSize={12}>{[s.product, s.location?.trim() ? s.name : null, s.host].filter(Boolean).join(' · ')}</text>
          </g>
        ))}
      </Box>
    </Box>
  )
}

// ── 겉 ───────────────────────────────────────────────────────────────

export interface MoaviDrMapProps {
  model: DrMapModel
  /** 머리 줄 오른쪽 끝 (보기 단추 왼쪽)에 붙일 것 */
  extra?: ReactNode
  /** 판 아래 (예: 수치 띠) */
  footer?: ReactNode
}

export default function MoaviDrMap({ model, extra, footer }: MoaviDrMapProps) {
  const en = useLocale() === 'en'
  const L = TEXT[en ? 'en' : 'ko']
  const pal = usePalette()
  const [view, setView] = useState<DrMapView>('topology')
  useEffect(() => { setView(readView()) }, [])
  // '몇 분 전'이 멈춰 보이지 않게 30초마다 다시 그림
  const [, setTick] = useState(0)
  useEffect(() => {
    const timer = setInterval(() => setTick(x => x + 1), 30_000)
    return () => clearInterval(timer)
  }, [])
  const choose = (v: DrMapView) => {
    setView(v)
    try { window.localStorage.setItem(VIEW_KEY, v) } catch { /* 저장 못 해도 이번 화면은 바뀜 */ }
  }
  const c = useMemo(() => countVms(model.groups), [model.groups])
  const total = c.ok + c.sync + c.warn + c.bad + c.idle
  const many = total > 24 || model.groups.length > 9
  const last = model.groups.map(g => g.lastSyncAt).filter((x): x is string => !!x).sort().pop() ?? null

  const toggle = (
    <Box role='group' aria-label={L.viewLabel} sx={{ display: 'flex', border: '1px solid', borderColor: pal.line, borderRadius: 1.5, overflow: 'hidden', flexShrink: 0 }}>
      {([['topology', L.viewTopo, 'ri-layout-grid-line'], ['rack', L.viewRack, 'ri-server-line']] as const).map(([v, label, icon], i) => (
        <ButtonBase key={v} onClick={() => choose(v)} aria-pressed={view === v} data-testid={`drmap-view-${v}`}
          sx={{ gap: 0.75, px: 1.5, py: 0.6, fontSize: '13px', color: view === v ? 'text.primary' : 'text.secondary', bgcolor: view === v ? alpha(pal.site, 0.22) : 'transparent', borderLeft: i ? '1px solid' : 0, borderColor: pal.line, '&:focus-visible': { outline: `2px solid ${pal.site}`, outlineOffset: -2 } }}>
          <i className={icon} style={{ fontSize: 15 }} aria-hidden='true' />{label}
        </ButtonBase>
      ))}
    </Box>
  )

  return (
    <Box sx={{ border: 1, borderColor: pal.line, borderRadius: 3, px: { xs: 1.75, sm: 3, lg: 4 }, py: { xs: 1.75, sm: 2.5 }, bgcolor: 'background.paper' }} data-testid='drmap'>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap', mb: 2 }}>
        <Typography sx={{ fontWeight: 700, fontSize: '16px', color: c.bad ? pal.state.bad : c.warn ? pal.state.warn : 'text.primary' }} data-testid='drmap-summary'>
          {c.bad ? L.bad(c.bad) : c.warn ? L.warn(c.warn) : L.allOk}
        </Typography>
        <Typography sx={{ fontSize: '13.5px', color: 'text.secondary' }}>
          {[L.vms(total), last ? L.lastSync(agoText(last, L)) : null].filter(Boolean).join(' · ')}
        </Typography>
        <Box sx={{ flex: 1 }} />
        {extra}
        {toggle}
      </Box>
      {/* 아주 넓은 화면에서 양 끝까지 늘어나지 않게 */}
      <Box sx={{ maxWidth: 1320, mx: 'auto', mt: 1 }}>
        {view === 'rack' ? <RackView m={model} many={many} L={L} pal={pal} /> : <TopologyView m={model} many={many} L={L} pal={pal} />}
      </Box>
      {footer}
    </Box>
  )
}
