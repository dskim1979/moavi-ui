'use client'

// MOAVI 사이트 복구 구성도 — 사이트 복구 두 탭(VMware → Proxmox, Proxmox ↔ Proxmox) 맨 위
//  두 사이트를 마주 세우고, 같은 보호 그룹(작업)은 양쪽 같은 줄에 → 복제 선이 가로로 곧게 이어짐
//  아래쪽은 저장소 장비. 어느 저장소에서 어느 저장소로 복제되는지 선으로 잇고 그룹 이름을 붙임
//  보기 두 가지를 사용자가 고름 (브라우저에 기억) — 구성도: 글이 많은 판, 랙: 랙 장비 모양. 줄 배치는 같음
//  보호 그룹에 마우스를 올리면 그 안의 VM (상태 · 크기 · 마지막 복제)
//  그림에 쓰는 값은 모두 호출하는 쪽이 넘긴 모델(DrMapModel)에서 옴 — 이 파일은 데이터를 가져오지 않음
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/enterprise/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useEffect, useId, useMemo, useState, type ReactElement, type ReactNode } from 'react'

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
  /** 사이트 A · B 에서 이 VM 디스크가 있는 저장소 이름 (storesA · storesB 의 name) — 저장소끼리 복제 선 */
  storeA?: string | null
  storeB?: string | null
}

export interface MapGroup {
  id: string
  name: string
  /** 이 그룹이 운영 중인 사이트 — 반대편이 복구 사이트 */
  home: MapSide
  /** 원래 원본 사이트 (주지 않으면 home) — 장애 전환되면 home 만 반대편으로 바뀜 */
  source?: MapSide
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
  /** 노드(ESXi 호스트) 수 — 모르면 비움 (사이트 그림: 1대면 랙 하나, 2대 이상이면 클러스터) */
  nodes?: number | null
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

export type MapRole = 'src' | 'srcPlus' | 'dr' | 'drPlus'

/** 운영 그룹이 더 많은 쪽이 운영 사이트(같으면 A), 다른 쪽이 재해 복구 사이트. 반대 방향 그룹도 있으면 '겸용' */
export function roleOf(side: MapSide, groups: MapGroup[]): MapRole {
  const n = (x: MapSide) => groups.filter(g => g.home === x).length
  const me = n(side)
  const ot = n(side === 'a' ? 'b' : 'a')
  const main = me > ot || (me === ot && side === 'a')
  return main ? (ot ? 'srcPlus' : 'src') : (me ? 'drPlus' : 'dr')
}

export interface MapFlow {
  /** 보내는 사이트 */
  from: MapSide
  fromStore: string
  toStore: string
  groups: MapGroup[]
  state: MapState
}

/** 저장소 → 저장소 복제 경로: 그룹이 운영 중인 쪽 저장소에서 반대편 저장소로 (VM 마다 보고 같은 경로는 묶음) */
export function storeFlows(groups: MapGroup[]): MapFlow[] {
  const out = new Map<string, MapFlow>()
  for (const g of byUrgency(groups)) {
    for (const v of g.vms) {
      const fs = g.home === 'a' ? v.storeA : v.storeB
      const ts = g.home === 'a' ? v.storeB : v.storeA
      if (!fs || !ts) continue
      const key = `${g.home}|${fs}|${ts}`
      const f = out.get(key) ?? { from: g.home, fromStore: fs, toStore: ts, groups: [], state: 'ok' as MapState }
      if (!f.groups.includes(g)) f.groups.push(g)
      f.state = worst([f.state, v.state])
      out.set(key, f)
    }
  }
  return [...out.values()]
}

/** 이 저장소에 디스크가 있는 그룹 이름 */
export function storeGroups(groups: MapGroup[], side: MapSide, store: string): string[] {
  return byUrgency(groups).filter(g => g.vms.some(v => (side === 'a' ? v.storeA : v.storeB) === store)).map(g => g.name)
}

/** 보일 저장소: 많이 쓴 순 lim 개, 나머지는 한 줄 */
export function storeRows(stores: MapStore[], lim = 3) {
  const l = [...stores].sort((x, y) => (y.usedPct ?? -1) - (x.usedPct ?? -1))
  const rest = l.slice(lim)
  const pcts = rest.map(x => x.usedPct).filter((x): x is number => typeof x === 'number')
  return { show: l.slice(0, lim), rest, restMax: pcts.length ? Math.round(Math.max(...pcts)) : null }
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
    roleSrc: '운영 사이트 · 원본', roleDr: '재해 복구 사이트 · DR', roleSrcPlus: '운영 사이트 · DR 겸용', roleDrPlus: '재해 복구 사이트 · 운영 겸용',
    restStores: (n: number, p: number | null) => `외 ${n}개${p !== null ? ` · 가장 많이 쓴 곳 ${p}%` : ''}`, replicaN: (n: number) => `대기 · 복제본 ${n}대`,
    kindSrcHv: '원본 하이퍼바이저', kindSrc: '원본 클러스터', kindDr: '복구 클러스터', apart: '떨어진 사이트', storage: '저장소',
    flow: { ok: '복제 중', sync: '복제 중', warn: '늦음', bad: '오류', idle: '멈춤' } as Record<MapState, string>,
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
    roleSrc: 'Production site · source', roleDr: 'Disaster recovery site · DR', roleSrcPlus: 'Production site · also DR', roleDrPlus: 'Disaster recovery site · also production',
    restStores: (n: number, p: number | null) => `+${n} more${p !== null ? ` · fullest ${p}%` : ''}`, replicaN: (n: number) => `standby · ${n} replica${n === 1 ? '' : 's'}`,
    kindSrcHv: 'source hypervisor', kindSrc: 'source cluster', kindDr: 'recovery cluster', apart: 'separate sites', storage: 'storage',
    flow: { ok: 'Replicating', sync: 'Replicating', warn: 'Late', bad: 'Failing', idle: 'Paused' } as Record<MapState, string>,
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
    // 입체: 빛은 위에서 — 윗변 밝게(hi), 바로 밑 두께(deep), 퍼진 그림자(lo)
    hi: dark ? 'rgba(255,255,255,0.12)' : 'rgba(255,255,255,0.9)',
    deep: dark ? 'rgba(0,0,0,0.45)' : 'rgba(30,50,90,0.16)',
    lo: dark ? 'rgba(0,0,0,0.6)' : 'rgba(30,50,90,0.22)',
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
        <Typography sx={{ ml: 'auto', fontSize: '12px', color: 'var(--mui-palette-text-secondary)' }}>{L.vms(g.vms.length)} · {L.state[st]}</Typography>
      </Box>
      {g.vms.slice(0, MAX).map(v => (
        <Box key={v.id} sx={{ display: 'grid', gridTemplateColumns: '10px minmax(0,1fr) auto auto', gap: 1, alignItems: 'center', py: 0.3, borderTop: '1px solid', borderColor: alpha('#fff', 0.08), fontSize: '12.5px' }}>
          <Box sx={{ width: 8, height: 8, borderRadius: 0.5, bgcolor: pal.state[v.state] }} />
          <Box component='span' sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{v.name}</Box>
          <Box component='span' sx={{ color: 'text.secondary', fontVariantNumeric: 'tabular-nums' }}>{gb(v.bytes)}</Box>
          <Box component='span' sx={{ fontVariantNumeric: 'tabular-nums', color: v.state === 'ok' || v.state === 'idle' ? 'inherit' : pal.state[v.state], opacity: v.state === 'ok' ? 0.75 : 1 }}>
            {v.state === 'sync' ? L.state.sync : agoText(v.lastSyncAt, L)}
          </Box>
        </Box>
      ))}
      {g.vms.length > MAX && <Typography sx={{ fontSize: '12px', color: 'var(--mui-palette-text-secondary)', pt: 0.3 }}>{L.andMore(g.vms.length - MAX)}</Typography>}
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

// ── 제품 로고 (VMware vSphere 대표 아이콘 · Proxmox 심볼) ─────────────────

const PX_X = 'M137.9 34.1c-10.5 0-19.7 1.9-28.5 5.7-8.6 3.8-16.2 8.9-22.9 15.6l170 186.4L426.1 55.3c-6.7-6.7-14.3-11.8-23.4-15.6-8.3-3.8-18-5.7-28-5.7-10.5 0-20.5 2.2-29.4 6.2-9.2 4-16.7 10-23.7 17l-65.2 72.2-66-72.2c-6.7-7-14.3-12.9-23.7-17-8.3-4-18.3-6.1-28.8-6.1M256.4 270l-170 186.7c6.7 6.5 14.3 11.8 22.9 15.6 8.9 3.8 18.1 5.7 28 5.7 11 0 20.5-2.4 29.4-6.2 9.4-4.3 17.5-10 24.2-17l65.5-72.2 65.4 72.2c6.7 7 14.3 12.7 23.4 17 8.9 3.8 18.6 6.2 29.4 6.2 10 0 19.7-1.9 28-5.7 9.2-3.8 16.7-9.2 23.4-15.6z'
const PX_O = 'M56 90.1c-10.8.3-21.3 2.4-30.7 6.5-9.7 4-18 9.7-25.3 16.7L129.8 256 0 398.5c7.3 7.3 15.6 12.9 25.3 17.2 9.4 4.3 19.9 6.2 30.7 6.7 11.6-.5 22.4-2.4 32.3-7.3q15-6.9 25.8-18.6l128-140.5-127.9-140.3c-7.8-7.5-16.2-13.7-26.1-18.6-10-4.6-20.5-6.7-32.1-7m399.7 0c-11.6.3-21.8 2.4-31.8 7-10 4.8-18.6 11-26.1 18.6L270.4 256l127.4 140.6q11.25 11.7 26.1 18.6c10 4.8 20.2 6.7 31.8 7.3 11.6-.5 21.5-2.4 31-6.7 10.2-4.3 18-10 25.3-17.2L382.5 256 512 113.3c-7.3-7-15.1-12.7-25.3-16.7-9.4-4.1-19.4-6.2-31-6.5'

/** 제품 이름으로 로고를 고름. 모르는 제품이면 서버 아이콘 */
export function ProductLogo({ product, size, color, dark }: { product: string; size: number; color: string; dark: boolean }) {
  const id = `moaviVs${useId().replace(/[^a-zA-Z0-9]/g, '')}`
  if (/vmware|vsphere|esxi/i.test(product)) {
    return (
      <Box component='svg' viewBox='0 0 100 100' role='img' aria-label='VMware vSphere' sx={{ width: size, height: size, flexShrink: 0 }}>
        <defs>
          <mask id={id}>
            <rect width='100' height='100' fill='#fff' />
            <rect x='20.8' y='37.5' width='39.6' height='39.5' rx='5' fill='#000' />
            <rect x='39.6' y='18.75' width='39.6' height='39.5' rx='5' fill='#000' />
          </mask>
        </defs>
        <g mask={`url(#${id})`} fill='#7FB344'>
          <rect x='10.4' y='27' width='58.4' height='60.5' rx='10' />
          <rect x='29.2' y='8.3' width='60.4' height='60.5' rx='10' />
        </g>
        <g fill='#F9C02E'>
          <rect x='29.2' y='45.8' width='22.9' height='22.9' rx='4' />
          <rect x='47.9' y='27' width='22.9' height='22.9' rx='4' />
        </g>
      </Box>
    )
  }
  if (/proxmox/i.test(product)) {
    return (
      <Box component='svg' viewBox='0 34 512 444' role='img' aria-label='Proxmox' sx={{ width: size, height: size, flexShrink: 0 }}>
        <path fill={dark ? '#fff' : '#1b1b1b'} fillRule='evenodd' d={PX_X} />
        <path fill='#E57000' fillRule='evenodd' d={PX_O} />
      </Box>
    )
  }
  return <Box component='i' className='ri-server-line' sx={{ color, fontSize: size - 3 }} aria-hidden='true' />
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

// ── 판 (구성도 · 랙 공통 줄 배치) ─────────────────────────────────────
//  세 칸 격자: A 사이트 | 가운데 (복제 선) | B 사이트. 줄마다 양쪽과 가운데가 같은 높이라 선이 가로로 곧게 이어짐
//  사이트 구역(점선 테두리 · 랙 틀)은 같은 칸에 여러 줄에 걸쳐 뒤에 깔림

const GROUP_LIM = 10

function roleText(r: MapRole, L: Text) {
  return r === 'src' ? L.roleSrc : r === 'srcPlus' ? L.roleSrcPlus : r === 'dr' ? L.roleDr : L.roleDrPlus
}

/** 스토리지 장비 한 대 — 양옆 랙 귀, 앞면 디스크 12칸 (사용률만큼 참), 아래에 이 저장소를 쓰는 그룹 */
const BAYS = 12
function StorageArray({ st, holds, h, L, pal }: { st: MapStore; holds: string[]; h: number; L: Text; pal: Pal }) {
  const pct = typeof st.usedPct === 'number' ? Math.min(100, Math.max(0, st.usedPct)) : null
  const hi = pct !== null && pct > 90
  const fill = hi ? pal.state.warn : pal.store
  const on = pct === null ? BAYS : Math.round((pct / 100) * BAYS)
  const metal = pal.dark ? { ear: '#1a2c52', edge: '#2a4170', face: '#10213f', bay: '#0a1530', slat: '#22355f', hole: '#081530' } : { ear: '#dfe6f1', edge: '#b9c6dc', face: '#eef3f9', bay: '#ffffff', slat: '#c9d4e5', hole: '#f5f7fb' }
  const ear = (left: boolean) => (
    <Box sx={{ width: 12, flexShrink: 0, bgcolor: metal.ear, background: `linear-gradient(${left ? 90 : 270}deg, ${metal.edge}, ${metal.ear})`, boxShadow: `inset 0 1px 0 ${pal.hi}`, border: `1px solid ${metal.edge}`, borderRadius: left ? '4px 0 0 4px' : '0 4px 4px 0', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', alignItems: 'center', py: 0.75 }}>
      {[0, 1].map(i => <Box key={i} sx={{ width: 5, height: 5, borderRadius: '50%', bgcolor: metal.hole, border: `1px solid ${metal.edge}` }} />)}
    </Box>
  )
  return (
    <Box sx={{ display: 'flex', alignItems: 'stretch', minWidth: 0, height: h, borderRadius: '5px', boxShadow: `0 3px 0 ${pal.deep}, 0 12px 18px -8px ${pal.lo}` }} data-testid='drmap-store'>
      {ear(true)}
      <Box sx={{ flex: 1, minWidth: 0, bgcolor: metal.face, boxShadow: `inset 0 1px 0 ${pal.hi}`, borderTop: `1px solid ${metal.edge}`, borderBottom: `1px solid ${metal.edge}`, px: 1.25, py: 0.75, display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 0.6 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, minWidth: 0 }}>
          {st.engine ? <EngineGlyph engine={st.engine} size={15} /> : <Box component='i' className='ri-database-2-line' sx={{ color: pal.store, fontSize: 15 }} aria-hidden='true' />}
          <Typography noWrap sx={{ fontWeight: 600, fontSize: '13px', minWidth: 0 }}>{st.name}</Typography>
          <Typography sx={{ ml: 'auto', flexShrink: 0, fontSize: '12px', color: hi ? pal.state.warn : 'text.secondary', fontVariantNumeric: 'tabular-nums' }}>{pct !== null ? L.used(Math.round(pct)) : L.storage}</Typography>
        </Box>
        <Box sx={{ display: 'grid', gridTemplateColumns: `repeat(${BAYS}, 1fr)`, gap: '4px' }} title={pct !== null ? L.used(Math.round(pct)) : undefined}>
          {Array.from({ length: BAYS }, (_, i) => {
            const full = i < on
            return (
              <Box key={i} sx={{ position: 'relative', height: 20, borderRadius: '2px', bgcolor: metal.bay, border: '1px solid', borderColor: full ? alpha(fill, 0.7) : metal.edge, boxShadow: `inset 0 2px 3px ${pal.deep}`,
                '&::before': { content: '""', position: 'absolute', left: 3, right: 3, top: 4, bottom: 4, background: `repeating-linear-gradient(${full ? alpha(fill, 0.55) : metal.slat} 0 2px, transparent 2px 4px)` },
                '&::after': { content: '""', position: 'absolute', right: 2, top: 2, width: 3, height: 3, borderRadius: '50%', bgcolor: full ? pal.state.ok : metal.edge, boxShadow: full ? `0 0 5px 1px ${alpha(pal.state.ok, 0.8)}` : 'none' } }} />
            )
          })}
        </Box>
        <Typography noWrap sx={{ fontSize: '11.5px', color: 'text.secondary' }}>{holds.length ? holds.join(' · ') : L.none}</Typography>
      </Box>
      {ear(false)}
    </Box>
  )
}

/** 가운데 저장소 칸: 저장소 → 저장소 케이블. 보내는 쪽에서 받는 쪽으로 데이터가 흐름, 케이블 가운데에 그룹 이름 · 상태 */
function FlowCables({ flows, yA, yB, height, L, pal }: { flows: MapFlow[]; yA: (n: string) => number; yB: (n: string) => number; height: number; L: Text; pal: Pal }) {
  // 한 저장소에서 여러 곳으로 가면 위아래로 벌림
  const fan = new Map<MapFlow, number>()
  const bySrc = new Map<string, MapFlow[]>()
  for (const f of flows) {
    const k = `${f.from}|${f.fromStore}`
    bySrc.set(k, [...(bySrc.get(k) ?? []), f])
  }
  for (const list of bySrc.values()) list.forEach((f, i) => fan.set(f, (i - (list.length - 1) / 2) * 17))
  const ends = (f: MapFlow) => {
    const off = fan.get(f) ?? 0
    return f.from === 'a' ? [yA(f.fromStore) + off, yB(f.toStore)] : [yA(f.toStore), yB(f.fromStore) + off]
  }
  const colorOf = (f: MapFlow) => (f.state === 'ok' || f.state === 'sync' ? pal.store : pal.state[f.state])
  // 멈춤 · 오류는 흐르지 않음
  const moving = (f: MapFlow) => f.state !== 'idle' && f.state !== 'bad'
  return (
    <>
      <Box component='svg' viewBox={`0 0 200 ${height}`} preserveAspectRatio='none' aria-hidden='true'
        sx={{ position: 'absolute', inset: 0, width: '100%', height,
          filter: `drop-shadow(0 4px 3px ${pal.lo}) drop-shadow(0 0 6px ${alpha(pal.store, pal.dark ? 0.6 : 0.35)})`,
          '@keyframes moaviCableA': { to: { strokeDashoffset: -32 } }, '@keyframes moaviCableB': { to: { strokeDashoffset: 32 } },
          '& .fa': { animation: 'moaviCableA 1.1s linear infinite' }, '& .fb': { animation: 'moaviCableB 1.1s linear infinite' },
          '@media (prefers-reduced-motion: reduce)': { '& .fa, & .fb': { animation: 'none' } } }}>
        {flows.map(f => {
          const [ya, yb] = ends(f)
          return <path key={`${f.from}${f.fromStore}${f.toStore}`} className={moving(f) ? (f.from === 'a' ? 'fa' : 'fb') : undefined} d={`M0 ${ya} H60 C 100 ${ya}, 100 ${yb}, 140 ${yb} H200`} fill='none' stroke={colorOf(f)} strokeOpacity={0.95}
            strokeWidth={Math.min(4, 2 + f.groups.length * 0.5)} strokeDasharray={f.state === 'idle' ? '3 5' : '12 4'} vectorEffect='non-scaling-stroke' />
        })}
      </Box>
      {flows.map(f => {
        const [ya, yb] = ends(f)
        const names = f.groups.map(g => g.name).join(' · ')
        const c = colorOf(f)
        return (
          <Box key={`l${f.from}${f.fromStore}${f.toStore}`} title={`${f.fromStore} → ${f.toStore} · ${names} · ${L.flow[f.state]}`} data-testid='drmap-flow'
            sx={{ position: 'absolute', top: (ya + yb) / 2, left: '50%', transform: 'translate(-50%, -50%)', maxWidth: '78%', display: 'flex', alignItems: 'center', gap: 0.5, whiteSpace: 'nowrap',
              fontSize: '11px', lineHeight: '18px', px: 1.25, borderRadius: 999, border: '1px solid', borderColor: alpha(c, 0.65), color: 'text.primary',
              bgcolor: pal.paper, backgroundImage: `linear-gradient(180deg, ${alpha(pal.text, pal.dark ? 0.08 : 0.02)}, transparent)`, boxShadow: `inset 0 1px 0 ${pal.hi}, 0 4px 8px -2px ${pal.lo}` }}>
            {f.from === 'b' && <span aria-hidden='true'>←</span>}
            <Box component='b' sx={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', minWidth: 0 }}>{names}</Box>
            <Box component='span' sx={{ flexShrink: 0, color: c, fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: '4px',
              '&::before': { content: '""', width: 6, height: 6, borderRadius: '50%', bgcolor: 'currentColor', boxShadow: '0 0 6px currentColor', animation: moving(f) ? 'moaviMapPulse 2.4s ease-in-out infinite' : 'none' },
              '@keyframes moaviMapPulse': { '0%, 100%': { opacity: 1 }, '50%': { opacity: 0.4 } }, '@media (prefers-reduced-motion: reduce)': { '&::before': { animation: 'none' } } }}>{L.flow[f.state]}</Box>
            {f.from === 'a' && <span aria-hidden='true'>→</span>}
          </Box>
        )
      })}
    </>
  )
}

function Board({ m, rack, L, pal }: { m: DrMapModel; rack: boolean; L: Text; pal: Pal }) {
  const sorted = byUrgency(m.groups)
  const shown = sorted.slice(0, GROUP_LIM)
  const hidden = sorted.slice(GROUP_LIM)
  const hiddenOk = hidden.every(g => groupState(g) === 'ok')
  const sr = { a: storeRows(m.storesA), b: storeRows(m.storesB) }
  const nStore = Math.max(1, sr.a.show.length, sr.b.show.length)
  const restRow = sr.a.rest.length > 0 || sr.b.rest.length > 0
  const flows = storeFlows(m.groups)
  const speed = [m.latencyMs ? L.latency(Math.round(m.latencyMs)) : null, m.bps ? rate(m.bps) : null].filter(Boolean).join(' · ')
  const roles = { a: roleOf('a', m.groups), b: roleOf('b', m.groups) }
  const zc = (side: MapSide) => (roles[side].startsWith('dr') ? pal.dr : pal.site)

  // 줄 높이 (px) — 가운데 선이 양쪽 칸 가운데를 지나게 고정
  const GAP = 6
  const H = rack ? { head: 0, eng: 32, g: 34, more: 30, mid: 44, st: 86, rest: 32 } : { head: 42, eng: 34, g: 50, more: 32, mid: 64, st: 86, rest: 32 }
  let r = 2
  const row = { head: rack ? 0 : r++, eng: r++, g0: r, more: 0, mid: 0, st0: 0, rest: 0, foot: 0 }
  r += shown.length
  if (hidden.length) row.more = r++
  row.mid = r++
  row.st0 = r
  r += nStore
  if (restRow) row.rest = r++
  const zoneEnd = r
  if (rack) row.foot = r++
  const lastRow = r

  // 사이트 상자 안쪽 여백 (랙은 상자 안에 랙 틀이 한 겹 더 — 틀 10px + 레일 22px)
  const pad = rack ? '32px' : '16px'
  const BAND = 46
  const cell = (side: MapSide | 'm', gridRow: number, h: number, children: ReactNode, key: string, extra: object = {}) => (
    <Box key={key} sx={{ gridColumn: side === 'a' ? 1 : side === 'm' ? 2 : 3, gridRow, height: h, minWidth: 0, position: 'relative', zIndex: 1, px: side === 'm' ? 1 : pad, ...extra }}>{children}</Box>
  )
  const frame = pal.dark ? { rack: '#0a1630', rail: '#22355f', unit: '#12264f', blank: '#0d1b3a' } : { rack: '#eef2f8', rail: '#c9d3e3', unit: '#ffffff', blank: '#e5eaf2' }
  const unitSx = (c: string, dashed = false) => ({ height: '100%', display: 'flex', alignItems: 'center', gap: 1, px: 1.25, borderRadius: rack ? '3px' : 1.5, border: '1px solid', borderStyle: dashed ? 'dashed' : 'solid', borderColor: c, minWidth: 0 })
  // 입체: 올라온 것 = 지금 도는 것(서버 · 엔진 · 운영 그룹), 파인 것 = 비어 있는 자리(대기 복제본)
  const raised = (c: string) => ({ backgroundImage: `linear-gradient(180deg, ${alpha(c, pal.dark ? 0.26 : 0.12)}, ${alpha(c, pal.dark ? 0.1 : 0.04)})`, boxShadow: `inset 0 1px 0 ${pal.hi}, 0 3px 0 ${pal.deep}, 0 10px 16px -8px ${pal.lo}` })
  const sunken = { bgcolor: alpha('#000', pal.dark ? 0.22 : 0.035), boxShadow: `inset 0 3px 8px ${pal.deep}` }
  const lift = { transition: 'transform .15s, box-shadow .15s', '&:hover': { transform: 'translateY(-2px)', boxShadow: `inset 0 1px 0 ${pal.hi}, 0 5px 0 ${pal.deep}, 0 16px 20px -8px ${pal.lo}` }, '@media (prefers-reduced-motion: reduce)': { transition: 'none', '&:hover': { transform: 'none' } } }
  const led = (c: string) => ({ boxShadow: `0 0 0 2px ${alpha('#000', 0.25)}, 0 0 8px 1px ${alpha(c, 0.8)}`, animation: 'moaviMapPulse 2.4s ease-in-out infinite', '@keyframes moaviMapPulse': { '0%, 100%': { opacity: 1 }, '50%': { opacity: 0.45 } }, '@media (prefers-reduced-motion: reduce)': { animation: 'none' } })

  const side = (s: MapSide) => {
    const site = s === 'a' ? m.a : m.b
    const z = zc(s)
    const role = roles[s]
    const out: ReactNode[] = []
    // 사이트 상자 — 역할 색 테두리 · 옅은 배경, 맨 위 진한 띠(건물 · 역할 · 지역)로 운영 · 재해 복구 사이트를 나눔
    out.push(
      <Box key={`site${s}`} component='section' aria-label={`${roleText(role, L)} ${siteTitle(site)}`}
        sx={{ gridColumn: s === 'a' ? 1 : 3, gridRow: `1 / ${lastRow}`, alignSelf: 'stretch', mb: '-12px', zIndex: 0, borderRadius: 3, overflow: 'hidden',
          border: '1.5px solid', borderColor: alpha(z, pal.dark ? 0.6 : 0.5), bgcolor: alpha(z, pal.dark ? 0.09 : 0.05),
          backgroundImage: `linear-gradient(180deg, ${alpha(z, pal.dark ? 0.12 : 0.06)}, transparent 70%)`, boxShadow: `inset 0 1px 0 ${pal.hi}, 0 8px 0 -1px ${alpha(z, pal.dark ? 0.3 : 0.18)}, 0 26px 40px -14px ${pal.lo}` }}>
        <Box sx={{ height: BAND, display: 'flex', alignItems: 'center', gap: 1, px: 1.75, minWidth: 0, bgcolor: alpha(z, pal.dark ? 0.24 : 0.14), backgroundImage: `linear-gradient(180deg, ${alpha(z, pal.dark ? 0.2 : 0.1)}, transparent)`, boxShadow: `inset 0 1px 0 ${pal.hi}, 0 3px 8px -2px ${pal.deep}`, borderBottom: '1px solid', borderColor: alpha(z, 0.5) }}>
          <Box component='i' className='ri-building-2-line' sx={{ color: z, fontSize: 19, flexShrink: 0, filter: `drop-shadow(0 0 4px ${alpha(z, 0.7)})` }} aria-hidden='true' />
          <Box component='span' sx={{ flexShrink: 0, bgcolor: z, backgroundImage: `linear-gradient(180deg, ${alpha('#fff', 0.25)}, transparent)`, boxShadow: `0 2px 0 ${pal.deep}, 0 0 12px -2px ${z}`, color: '#fff', fontWeight: 700, fontSize: '12px', px: 1.25, py: '3px', borderRadius: 999 }}>{roleText(role, L)}</Box>
          <Box component='i' className='ri-map-pin-2-fill' sx={{ color: z, fontSize: 15 }} aria-hidden='true' />
          <Typography noWrap sx={{ fontWeight: 700, fontSize: '16px', minWidth: 0 }} data-testid={`drmap-site-${s}`}>{siteTitle(site)}</Typography>
        </Box>
      </Box>,
    )
    // 랙 틀 (랙 보기만)
    if (rack) {
      out.push(
        <Box key={`rack${s}`} aria-hidden='true'
          sx={{ gridColumn: s === 'a' ? 1 : 3, gridRow: `${row.eng} / ${zoneEnd}`, alignSelf: 'stretch', mt: '-10px', mb: '-10px', mx: '10px', zIndex: 0, position: 'relative', borderRadius: '6px',
            bgcolor: frame.rack, border: `2px solid ${alpha(z, 0.85)}`, borderTopWidth: 4, boxShadow: `inset 0 14px 22px -8px ${pal.deep}, inset 0 -10px 18px -8px ${pal.deep}, 0 22px 34px -12px ${pal.lo}`,
            '&::before, &::after': { content: '""', position: 'absolute', top: 6, bottom: 6, width: 8, background: `repeating-linear-gradient(${frame.rail} 0 3px, transparent 3px 8px)` }, '&::before': { left: 6 }, '&::after': { right: 6 } }} />,
      )
    }
    // 띠 자리 (띠는 사이트 상자 안에 그림)
    out.push(cell(s, 1, BAND, null, `band${s}`, { mb: '8px' }))
    // 서버 머리 (구성도만)
    if (!rack) {
      const hv = !/proxmox/i.test(site.product)
      const kind = role.startsWith('dr') ? L.kindDr : hv ? L.kindSrcHv : L.kindSrc
      out.push(cell(s, row.head, H.head, (
        <Box sx={{ ...unitSx(alpha(z, 0.7)), bgcolor: alpha(z, pal.dark ? 0.18 : 0.08), ...raised(z) }}>
          <ProductLogo product={site.product} size={20} color={z} dark={pal.dark} />
          <Typography noWrap sx={{ fontWeight: 700, fontSize: '14.5px', minWidth: 0 }}>{site.product}</Typography>
          <Box component='span' sx={{ flexShrink: 0, fontSize: '11px', px: 0.9, py: '1px', borderRadius: 0.75, border: '1px solid', borderColor: alpha(z, 0.6) }}>{kind}</Box>
          <Typography noWrap sx={{ ml: 'auto', fontSize: '12px', color: 'text.secondary', fontVariantNumeric: 'tabular-nums', flexShrink: 0 }}>{site.host || (site.location?.trim() ? site.name : '')}</Typography>
        </Box>
      ), `head${s}`))
    }
    // 복제 엔진
    out.push(cell(s, row.eng, H.eng, (
      <Box sx={{ ...unitSx(pal.line), bgcolor: rack ? frame.unit : 'transparent', ...raised(pal.sub) }}>
        {rack ? <Box sx={{ width: 4, alignSelf: 'stretch', my: 0.75, bgcolor: z, borderRadius: 1 }} /> : <Box component='i' className='ri-settings-5-line' sx={{ fontSize: 14, color: 'text.secondary' }} aria-hidden='true' />}
        <Typography noWrap sx={{ fontSize: '13px', fontWeight: rack ? 600 : 400 }}>{L.engine}</Typography>
        <Typography noWrap sx={{ ml: 'auto', fontSize: '12px', color: 'text.secondary', minWidth: 0 }}>{site.engine}</Typography>
      </Box>
    ), `eng${s}`))
    // 보호 그룹 — 운영 중인 쪽은 꽉 찬 칸, 반대편은 점선 대기 칸
    shown.forEach((g, i) => {
      const st = groupState(g)
      const mine = g.home === s
      const late = st === 'bad' || st === 'warn'
      const when = <Box component='span' sx={{ color: late ? pal.state[st] : 'inherit', fontWeight: late ? 600 : 400 }}>{st === 'sync' ? L.receiving : agoText(g.lastSyncAt, L)}</Box>
      const tid = rack ? `drmap-rack-${s}-${g.id}` : mine ? `drmap-group-${g.id}` : `drmap-standby-${g.id}`
      const names = g.vms.map(v => v.name)
      const body = rack ? (
        mine ? (
          <Box data-testid={tid} onClick={g.onOpen} sx={{ ...unitSx(alpha(z, 0.55)), bgcolor: alpha(z, pal.dark ? 0.16 : 0.08), ...raised(z), ...lift, cursor: g.onOpen ? 'pointer' : 'default' }}>
            <Box sx={{ width: 4, alignSelf: 'stretch', my: 0.75, bgcolor: pal.state[st], borderRadius: 1, flexShrink: 0, boxShadow: `0 0 6px ${alpha(pal.state[st], 0.8)}` }} />
            <Typography noWrap sx={{ fontSize: '13px', fontWeight: 600, flexShrink: 0, maxWidth: '45%' }}>{g.name}</Typography>
            <Box sx={{ display: 'flex', gap: '3px', overflow: 'hidden', minWidth: 0 }}>
              {g.vms.slice(0, 16).map(v => <Box key={v.id} sx={{ width: 7, height: 7, borderRadius: '50%', flexShrink: 0, bgcolor: pal.state[v.state], boxShadow: `0 0 4px ${alpha(pal.state[v.state], 0.8)}` }} />)}
            </Box>
            <Typography noWrap sx={{ ml: 'auto', fontSize: '12px', color: 'text.secondary', flexShrink: 0 }}>{L.running}</Typography>
          </Box>
        ) : (
          <Box data-testid={tid} onClick={g.onOpen} sx={{ ...unitSx(alpha(pal.text, 0.28), true), ...sunken, cursor: g.onOpen ? 'pointer' : 'default' }}>
            <Typography noWrap sx={{ fontSize: '13px', color: 'text.secondary', minWidth: 0 }}>{g.name}</Typography>
            <Typography noWrap sx={{ ml: 'auto', fontSize: '12px', color: 'text.secondary', flexShrink: 0 }}>{L.replicaN(g.vms.length)}</Typography>
          </Box>
        )
      ) : mine ? (
        <Box data-testid={tid} onClick={g.onOpen} sx={{ ...unitSx(alpha(z, 0.35)), flexDirection: 'column', alignItems: 'stretch', justifyContent: 'center', gap: '2px', bgcolor: alpha(z, pal.dark ? 0.1 : 0.05), ...raised(z), ...lift, cursor: g.onOpen ? 'pointer' : 'default' }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, minWidth: 0 }}>
            <Box sx={{ width: 9, height: 9, borderRadius: '50%', bgcolor: pal.state[st], flexShrink: 0, ...led(pal.state[st]) }} />
            <Typography noWrap sx={{ fontWeight: 600, fontSize: '13.5px', minWidth: 0 }}>{g.name}</Typography>
            <Box component='span' sx={{ ml: 'auto', flexShrink: 0, fontSize: '11px', px: 0.75, borderRadius: 0.75, border: '1px solid', borderColor: alpha(z, 0.6), bgcolor: alpha(z, 0.22) }}>{L.running}</Box>
          </Box>
          <Typography noWrap sx={{ fontSize: '12px', color: 'text.secondary' }}>{names.slice(0, 4).join(' · ')}{names.length > 4 ? ` ${L.andMore(names.length - 4)}` : ''}</Typography>
        </Box>
      ) : (
        <Box data-testid={tid} onClick={g.onOpen} sx={{ ...unitSx(alpha(pal.text, 0.3), true), ...sunken, flexDirection: 'column', alignItems: 'stretch', justifyContent: 'center', gap: '2px', cursor: g.onOpen ? 'pointer' : 'default' }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, minWidth: 0 }}>
            <Typography noWrap sx={{ fontSize: '13.5px', color: 'text.secondary', minWidth: 0 }}>{g.name}</Typography>
            <Box component='span' sx={{ ml: 'auto', flexShrink: 0, fontSize: '11px', px: 0.75, borderRadius: 0.75, border: '1px solid', borderColor: pal.line, color: 'text.secondary' }}>{L.standby}</Box>
          </Box>
          <Typography noWrap sx={{ fontSize: '12px', color: 'text.secondary' }}>{L.replicas(g.vms.length)} · {when} · {L.failoverHere}</Typography>
        </Box>
      )
      out.push(cell(s, row.g0 + i, H.g, <Tip g={g} L={L} pal={pal}>{body}</Tip>, `g${s}${g.id}`))
    })
    if (hidden.length) {
      out.push(cell(s, row.more, H.more, (
        <Box sx={{ ...unitSx(pal.line, true), justifyContent: 'center' }}>
          <Typography sx={{ fontSize: '12px', color: 'text.secondary' }}>{L.more(hidden.length, hiddenOk)}</Typography>
        </Box>
      ), `more${s}`))
    }
    // 기반 정보 · 저장소 연결 (랙은 빈 패널)
    out.push(cell(s, row.mid, H.mid, rack ? (
      <Box sx={{ height: '100%', borderRadius: '3px', bgcolor: frame.blank, backgroundImage: `repeating-linear-gradient(90deg, ${alpha(pal.text, 0.05)} 0 2px, transparent 2px 6px)` }} />
    ) : (
      <Box sx={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
        <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: '4px 12px', px: 0.5, pt: 0.5, minWidth: 0, overflow: 'hidden' }}>
          {site.facts.map(f => <Typography key={f} noWrap sx={{ fontSize: '12px', color: 'text.secondary' }}>{f}</Typography>)}
        </Box>
        <Box sx={{ flex: 1, position: 'relative', display: 'flex', justifyContent: 'center' }}>
          <Box sx={{ borderLeft: '1px dashed', borderColor: alpha(pal.store, 0.55) }} />
          <Typography sx={{ position: 'absolute', left: 'calc(50% + 8px)', top: '50%', transform: 'translateY(-50%)', fontSize: '12px', color: 'text.secondary' }}>{s === 'a' ? m.linkA : m.linkB}</Typography>
        </Box>
      </Box>
    ), `mid${s}`))
    // 저장소 장비
    const rows = sr[s]
    for (let i = 0; i < nStore; i++) {
      const st = rows.show[i] ?? (i === 0 && !rows.show.length ? { name: L.none, usedPct: null } : null)
      out.push(cell(s, row.st0 + i, H.st, st
        ? <StorageArray st={st} holds={storeGroups(m.groups, s, st.name)} h={H.st} L={L} pal={pal} />
        : rack ? <Box sx={{ height: '100%', borderRadius: '3px', bgcolor: frame.blank }} /> : null, `st${s}${i}`))
    }
    if (restRow) {
      out.push(cell(s, row.rest, H.rest, rows.rest.length ? (
        <Box sx={{ ...unitSx(alpha(pal.store, 0.4)), bgcolor: alpha(pal.store, 0.05) }}>
          <Typography noWrap sx={{ fontSize: '12px', color: 'text.secondary' }} title={rows.rest.map(x => x.name).join(', ')}>{L.restStores(rows.rest.length, rows.restMax)}</Typography>
        </Box>
      ) : null, `rest${s}`))
    }
    if (rack) {
      out.push(cell(s, row.foot, 40, (
        <Box sx={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 0.75, mt: '12px', minWidth: 0 }}>
          <ProductLogo product={site.product} size={15} color={z} dark={pal.dark} />
          <Typography noWrap sx={{ fontSize: '12px', color: 'text.secondary' }}>{[site.product, site.location?.trim() ? site.name : null, site.host].filter(Boolean).join(' · ')}</Typography>
        </Box>
      ), `foot${s}`))
    }
    return out
  }

  // 가운데
  const mid: ReactNode[] = []
  mid.push(cell('m', row.eng, H.eng, (
    <Box sx={{ height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
      <Typography title={L.syncWhat} sx={{ fontSize: '11.5px', textAlign: 'center', color: 'text.secondary' }}>{L.sync}</Typography>
      <LinkLine color={pal.sub} dir='both' dashed />
    </Box>
  ), 'meng', { mx: '-6px' }))
  shown.forEach((g, i) => {
    const st = groupState(g)
    const c = st === 'ok' ? pal.state.ok : pal.state[st]
    mid.push(cell('m', row.g0 + i, H.g, (
      <Tip g={g} L={L} pal={pal}>
        <Box data-testid={`drmap-link-${g.id}`} sx={{ height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
          <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 1, fontSize: '12px', mb: '2px' }}>
            <Box component='span' sx={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{g.name} {g.home === 'a' ? '→' : '←'}</Box>
            <Box component='span' sx={{ color: st === 'ok' ? 'text.secondary' : c, fontVariantNumeric: 'tabular-nums', flexShrink: 0 }}>{st === 'sync' ? L.state.sync : agoText(g.lastSyncAt, L)}</Box>
          </Box>
          <LinkLine color={c} dir={g.home === 'a' ? 'right' : 'left'} moving={st === 'sync'} />
        </Box>
      </Tip>
    ), `m${g.id}`, { mx: '-6px' }))
  })
  if (hidden.length) {
    mid.push(cell('m', row.more, H.more, (
      <Box sx={{ height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
        <Typography sx={{ fontSize: '12px', color: 'text.secondary' }}>{hiddenOk ? L.okN(hidden.length) : L.more(hidden.length, false)}</Typography>
        <LinkLine color={hiddenOk ? pal.state.ok : pal.state.warn} dir='right' />
      </Box>
    ), 'mmore', { mx: '-6px' }))
  }
  mid.push(cell('m', row.mid, H.mid, (
    <Box sx={{ height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'center', textAlign: 'center', border: rack ? 0 : '1px solid', borderColor: pal.line, borderRadius: 1.5, bgcolor: rack ? 'transparent' : alpha(pal.text, 0.02), boxShadow: rack ? 'none' : `inset 0 1px 0 ${pal.hi}, 0 10px 18px -10px ${pal.lo}`, px: 0.5, overflow: 'hidden' }}>
      {!rack && m.method.length > 0 && <Typography noWrap sx={{ fontSize: '11.5px', color: 'text.secondary' }}><Box component='b' sx={{ color: 'text.primary', fontWeight: 600 }}>{L.method}</Box> · {m.method.join(' · ')}</Typography>}
      <Typography noWrap sx={{ fontSize: '11.5px', color: 'text.secondary' }}>{L.apart} · {siteTitle(m.a)} ↔ {siteTitle(m.b)}</Typography>
      {speed && <Typography noWrap sx={{ fontSize: '11.5px', color: 'text.secondary', fontVariantNumeric: 'tabular-nums' }}>{speed}</Typography>}
    </Box>
  ), 'mmid'))
  // 저장소 → 저장소
  const stH = nStore * (H.st + GAP) - GAP + (restRow ? GAP + H.rest : 0)
  const yOf = (rows: ReturnType<typeof storeRows>) => (name: string) => {
    const i = rows.show.findIndex(x => x.name === name)
    if (i >= 0) return i * (H.st + GAP) + H.st / 2
    if (rows.rest.some(x => x.name === name)) return nStore * (H.st + GAP) + H.rest / 2
    return H.st / 2
  }
  if (flows.length) {
    mid.push(
      <Box key='mflows' sx={{ gridColumn: 2, gridRow: `${row.st0} / span ${nStore + (restRow ? 1 : 0)}`, position: 'relative', zIndex: 2, mx: rack ? '-32px' : '-16px', height: stH }}>
        <FlowCables flows={flows} yA={yOf(sr.a)} yB={yOf(sr.b)} height={stH} L={L} pal={pal} />
      </Box>,
    )
  }

  return (
    <Box sx={{ overflowX: 'auto', overflowY: 'hidden', pb: 0.5 }}>
      <Box sx={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) minmax(170px,230px) minmax(0,1fr)', columnGap: 0, rowGap: `${GAP}px`, alignItems: 'start', minWidth: 820, pb: '14px' }}>
        {side('a')}
        {mid}
        {side('b')}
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
        <Board m={model} rack={view === 'rack'} L={L} pal={pal} />
      </Box>
      {footer}
    </Box>
  )
}
