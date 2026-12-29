'use client'

// MOAVI 사이트 복구 현황 — 보호 그룹 카드 (두 탭 공통: Proxmox 클러스터 간 DR · VMware → Proxmox DR)
//  위: 요약 줄(전체 보호 그룹 · 정상 · 지연 · 최근 복제) + 구성도 / 목록 보기
//  가운데: 보호 그룹(작업)마다 카드 — 원본 사이트(항상 왼쪽, 파랑) · RPO 알약과 화살표 · DR 사이트(항상 오른쪽, 주황)
//    장애 전환되면 화살표 방향과 색만 바뀜. 사이트 그림: 노드 1대는 랙 캐비닛, 2대 이상은 클러스터
//  오른쪽: DR 세부 정보 — 작업 실행(테스트 전환 · 계획 전환 · 지금 동기화) / 상세 정보, 최근 스냅샷, 대역폭 로그
//  그림에 쓰는 값은 모두 호출하는 쪽이 넘긴 모델(DrMapModel)과 자료에서 옴 — 이 파일은 데이터를 가져오지 않음. 자료가 없으면 빈 문구
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/enterprise/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useId, useMemo, type ReactNode } from 'react'

import { Box, ButtonBase, Chip, Skeleton, Tooltip, Typography, useTheme } from '@mui/material'
import { alpha } from '@mui/material/styles'

import { groupState, type DrMapModel, type MapGroup, type MapSide, type MapSite, type MapState } from './MoaviDrMap'
import { srRate } from './srDashboard'

import EngineGlyph from '@/components/automation/site-recovery/EngineGlyph'

// ── 순수 판단 (테스트 대상) ─────────────────────────────────────────────

export interface DrCardEntry {
  key: string
  model: DrMapModel
  group: MapGroup
  /** 원래 원본 쪽 (항상 왼쪽) */
  source: MapSide
  /** 장애 전환됨 — 지금 DR 쪽에서 운영 */
  failedOver: boolean
  state: MapState
}

/** 모델들 → 카드 목록 (급한 순: 오류 → 늦음 → 복사 중 → 멈춤 → 정상, 같으면 이름 순) */
export function cardEntries(models: DrMapModel[]): DrCardEntry[] {
  const rank: Record<MapState, number> = { bad: 0, warn: 1, sync: 2, idle: 3, ok: 4 }
  const out: DrCardEntry[] = []
  models.forEach((m, i) => {
    for (const g of m.groups) {
      const source = g.source ?? g.home
      out.push({ key: `${i}:${g.id}`, model: m, group: g, source, failedOver: g.home !== source, state: groupState(g) })
    }
  })
  return out.sort((x, y) => rank[x.state] - rank[y.state] || x.group.name.localeCompare(y.group.name))
}

/** 그룹에서 가장 최근 복제 시각 (VM 중 가장 최근) */
export function latestSync(g: MapGroup): string | null {
  const all = [g.lastSyncAt, ...g.vms.map(v => v.lastSyncAt)].filter((x): x is string => !!x && Number.isFinite(Date.parse(x)))
  return all.sort().at(-1) ?? null
}

/** 그룹의 RPO 기준 시각 — 가장 오래된 VM 의 마지막 복제 (모두 맞아야 RPO 를 지킨 것) */
export function oldestSync(g: MapGroup): string | null {
  const vms = g.vms.map(v => v.lastSyncAt).filter((x): x is string => !!x && Number.isFinite(Date.parse(x)))
  return vms.length ? vms.sort()[0] : (g.lastSyncAt ?? null)
}

/** 지난 시간 → "11분" · "3시간" · "2일" */
export function ageText(iso: string | null | undefined, ko: boolean, now = Date.now()): string | null {
  if (!iso) return null
  const t = Date.parse(iso)
  if (!Number.isFinite(t)) return null
  const s = Math.max(0, Math.round((now - t) / 1000))
  if (s < 60) return ko ? '1분 미만' : '<1m'
  const m = Math.round(s / 60)
  if (m < 60) return ko ? `${m}분` : `${m}m`
  const h = Math.round(m / 60)
  if (h < 48) return ko ? `${h}시간` : `${h}h`
  const d = Math.round(h / 24)
  return ko ? `${d}일` : `${d}d`
}

/** 요약 줄 숫자 */
export function cardSummary(entries: DrCardEntry[]) {
  const ok = entries.filter(e => !e.failedOver && (e.state === 'ok' || e.state === 'sync')).length
  const late = entries.filter(e => e.state === 'warn' || e.state === 'bad' || e.state === 'idle' || e.failedOver).length
  const last = entries.map(e => latestSync(e.group)).filter((x): x is string => !!x).sort().at(-1) ?? null
  return { total: entries.length, ok, late, last }
}

// ── 사이트 그림 (직접 그린 SVG — 랙 캐비닛 B · 클러스터 C) ───────────────

type Tone = { t1: string; t2: string; l: string; r: string; a: string; led: string; glow: string }
const TONE: Record<'b' | 'o', Tone> = {
  b: { t1: '#7cc0ff', t2: '#2a6ee0', l: '#163e8c', r: '#0f2d69', a: '#7cc2ff', led: '#5ff0ff', glow: '#2f7cff' },
  o: { t1: '#ffd88a', t2: '#f08a12', l: '#7a4a10', r: '#5a350a', a: '#ffd08a', led: '#fff3a0', glow: '#ff9a1f' },
}
const defs = (k: string, c: Tone) => `<defs><filter id="gl${k}" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="3.5" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
<linearGradient id="tp${k}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c.t1}"/><stop offset="1" stop-color="${c.t2}"/></linearGradient>
<linearGradient id="fr${k}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c.l}"/><stop offset="1" stop-color="#060c18"/></linearGradient>
<radialGradient id="rg${k}"><stop offset="0" stop-color="${c.glow}" stop-opacity=".7"/><stop offset="1" stop-color="${c.glow}" stop-opacity="0"/></radialGradient></defs>`

/** 랙 캐비닛 — 앞면 슬롯 8칸과 LED (노드 1대) */
export function rackSvg(k: string, c: Tone): string {
  let s = `<svg width="150" height="150" viewBox="0 0 120 120" aria-hidden="true">${defs(k, c)}<ellipse cx="60" cy="108" rx="48" ry="11" fill="url(#rg${k})"/><g filter="url(#gl${k})">
<path d="M32 14L68 4L96 16L60 26Z" fill="url(#tp${k})"/><path d="M32 14L60 26V108L32 96Z" fill="url(#fr${k})" stroke="${c.a}" stroke-width=".8"/><path d="M60 26L96 16V98L60 108Z" fill="${c.r}"/>`
  for (let i = 0; i < 8; i++) {
    const y = 22 + i * 9.6
    s += `<path d="M35 ${y}L57 ${y + 9.4}V${y + 16.4}L35 ${y + 7}Z" fill="#0a1426" stroke="${c.a}" stroke-width=".6" opacity=".95"/><circle class="led" style="animation-delay:${(i * 0.37) % 2.2}s" cx="52" cy="${y + 10.4}" r="1.2" fill="${i % 3 === 1 ? '#3ddc97' : c.led}"/><circle cx="48" cy="${y + 8.6}" r="1" fill="${c.led}" opacity=".7"/>`
  }
  return s + `<path d="M60 26V108" stroke="${c.a}" stroke-width="1" opacity=".6"/></g></svg>`
}

/** 클러스터 — 랙 세 개가 나란히 (노드 2대 이상) */
export function clusterSvg(k: string, c: Tone): string {
  let s = `<svg width="160" height="140" viewBox="0 0 140 120" aria-hidden="true">${defs(k, c)}<ellipse cx="70" cy="104" rx="62" ry="13" fill="url(#rg${k})"/><g filter="url(#gl${k})">`
  const one = (x: number, y: number, h: number) => {
    let g = `<g transform="translate(${x},${y})"><path d="M0 8L18 0L36 8L18 16Z" fill="url(#tp${k})"/><path d="M0 8L18 16V${16 + h}L0 ${8 + h}Z" fill="url(#fr${k})" stroke="${c.a}" stroke-width=".6"/><path d="M18 16L36 8V${8 + h}L18 ${16 + h}Z" fill="${c.r}"/>`
    for (let i = 0; i < Math.floor(h / 8); i++) {
      const yy = 12 + i * 8
      g += `<path d="M2 ${yy}L16 ${yy + 6.2}" stroke="${c.a}" stroke-width="1" opacity=".55"/><circle class="led" style="animation-delay:${((x + i) * 0.29) % 2.2}s" cx="13" cy="${yy + 6}" r="1.1" fill="${c.led}"/>`
    }
    return g + `</g>`
  }
  s += one(14, 30, 56) + one(52, 20, 66) + one(90, 30, 56)
  return s + `</g></svg>`
}

function SiteArt({ nodes, tone, still }: { nodes: number | null | undefined; tone: 'b' | 'o'; still?: boolean }) {
  // 한 화면에 여러 개 — gradient · filter id 가 겹치지 않게 카드마다 다른 접미사
  const k = useId().replace(/[^a-zA-Z0-9]/g, '')
  const html = (nodes ?? 1) >= 2 ? clusterSvg(`c${k}`, TONE[tone]) : rackSvg(`b${k}`, TONE[tone])

  return <Box aria-hidden sx={{ width: 96, height: 92, flex: 'none', pointerEvents: 'none', '& svg': { width: '100%', height: '100%', display: 'block' },
    '@keyframes drLed': { '0%, 100%': { opacity: 1 }, '50%': { opacity: 0.25 } },
    '& .led': { animation: still ? 'none' : 'drLed 2.2s ease-in-out infinite' },
    '@media (prefers-reduced-motion: reduce)': { '& .led': { animation: 'none' } } }}
    dangerouslySetInnerHTML={{ __html: html }} data-testid={`drcard-art-${(nodes ?? 1) >= 2 ? 'cluster' : 'rack'}`} />
}

// ── 글 ─────────────────────────────────────────────────────────

function text(ko: boolean) {
  return ko
    ? {
        total: '전체 보호 그룹', ok: '정상', late: '확인 필요', last: '최근 복제', ago: (a: string) => `${a} 전`, none: '없음',
        cards: '구성도', list: '목록', source: '원본', dr: 'DR',
        state: { ok: '정상', sync: '복사 중', warn: '늦음', bad: '오류', idle: '멈춤' } as Record<MapState, string>,
        failed: '장애 전환됨', runbook: 'DR 런북 열기', rpo: 'RPO', lastSync: '최근 복제', never: '아직 없음',
        lateVms: (a: string, n: number) => `지연 ${a} · ${n} VM`, stopped: (a: string) => `멈춤 · ${a}`, foAt: (a: string) => `전환됨 · ${a}`,
        copying: '복사 중', drRunning: 'DR 에서 운영 중', nodes: (n: number) => `${n} 노드`, esxi: (n: number) => `ESXi ${n}대`, vms: (n: number) => `${n} VM`, more: (n: number) => `외 ${n}대`,
        usage: '사용률', tipTitle: (n: number) => `복제되는 VM ${n}대`, panel: 'DR 세부 정보', run: '작업 실행', detail: '상세 정보',
        test: '테스트 전환', planned: '계획 전환', sync: '지금 동기화',
        snaps: '최근 스냅샷', noSnaps: '아직 스냅샷이 없습니다', okBadge: '정상', failBadge: '실패',
        bw: '대역폭 로그', noBw: '최근 24시간 전송 기록이 없습니다', pick: '보호 그룹을 고르면 여기에 작업과 기록이 나옵니다',
        empty: '보호 그룹이 없습니다', group: '보호 그룹', stateCol: '상태', path: '경로', method: '방식',
      }
    : {
        total: 'Protection groups', ok: 'Healthy', late: 'Needs attention', last: 'Last sync', ago: (a: string) => `${a} ago`, none: 'none',
        cards: 'Map', list: 'List', source: 'Source', dr: 'DR',
        state: { ok: 'Healthy', sync: 'Copying', warn: 'Late', bad: 'Failing', idle: 'Paused' } as Record<MapState, string>,
        failed: 'Failed over', runbook: 'Open DR runbook', rpo: 'RPO', lastSync: 'Last sync', never: 'never',
        lateVms: (a: string, n: number) => `Late ${a} · ${n} VM`, stopped: (a: string) => `Paused · ${a}`, foAt: (a: string) => `Failed over · ${a}`,
        copying: 'Copying', drRunning: 'running at DR', nodes: (n: number) => `${n} nodes`, esxi: (n: number) => `${n} ESXi`, vms: (n: number) => `${n} VMs`, more: (n: number) => `+${n}`,
        usage: 'Used', tipTitle: (n: number) => `${n} replicated VMs`, panel: 'DR details', run: 'Actions', detail: 'Details',
        test: 'Test failover', planned: 'Planned failover', sync: 'Sync now',
        snaps: 'Recent snapshots', noSnaps: 'No snapshots yet', okBadge: 'OK', failBadge: 'Failed',
        bw: 'Bandwidth log', noBw: 'No transfers in the last 24 hours', pick: 'Pick a protection group to see its actions and history',
        empty: 'No protection groups', group: 'Group', stateCol: 'State', path: 'Path', method: 'Method',
      }
}
type T = ReturnType<typeof text>

// ── 색 ─────────────────────────────────────────────────────────

const C = { blue: '#2f7cff', blueHi: '#2f9bff', orange: '#ff9a1f', orangeHi: '#ffa41f', green: '#21c47f', red: '#ff4d5e', gray: '#8796b5' }
const stateColor = (s: MapState, failedOver: boolean) => (failedOver || s === 'bad' || s === 'warn' ? C.red : s === 'idle' ? C.gray : s === 'sync' ? C.blueHi : C.green)

function usePal() {
  const theme = useTheme()
  const dark = theme.palette.mode === 'dark'

  return {
    dark,
    panel: dark ? '#0d1628' : theme.palette.background.paper,
    box: dark ? '#0b1730' : alpha(C.blue, 0.03),
    boxDr: dark ? '#0b1730' : alpha(C.orange, 0.04),
    line: dark ? '#1c2a45' : theme.palette.divider,
    text: theme.palette.text.primary,
    muted: theme.palette.text.secondary,
    card: dark ? '#0f1b31' : alpha(C.blue, 0.03),
  }
}
type Pal = ReturnType<typeof usePal>

// ── 아이콘 (인라인 SVG) ────────────────────────────────────────

const Ic = ({ d, size = 18, color = 'currentColor', sw = 1.8 }: { d: string; size?: number; color?: string; sw?: number }) => (
  <Box component='svg' viewBox='0 0 24 24' sx={{ width: size, height: size, flex: 'none' }} fill='none' stroke={color} strokeWidth={sw} strokeLinecap='round' strokeLinejoin='round' aria-hidden>
    <path d={d} />
  </Box>
)
const P = {
  server: 'M3 4h18v7H3zM3 13h18v7H3zM7 7.5h.01M7 16.5h.01',
  monitor: 'M3 4h18v12H3zM8 20h8M12 16v4',
  db: 'M5 5.5a7 2.5 0 1 0 14 0a7 2.5 0 1 0-14 0M5 5.5v13c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5v-13M5 12c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5',
  info: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M12 11v5M12 8h.01',
  down: 'M6 9l6 6 6-6',
  right: 'M9 6l6 6-6 6',
  trend: 'M3 17l6-6 4 4 8-8M15 7h6v6',
  warn: 'M12 3L22 20H2zM12 10v4M12 17h.01',
  clock: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M12 7v5l3 2',
  tree: 'M9 3h6v5H9zM3 16h6v5H3zM15 16h6v5h-6zM12 8v4M6 16v-4h12v4',
  list: 'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01',
  flask: 'M9 3h6M10 3v6L4 19a1.5 1.5 0 0 0 1.3 2h13.4a1.5 1.5 0 0 0 1.3-2L14 9V3M7 15h10',
  cal: 'M3 5h18v16H3zM3 10h18M8 3v4M16 3v4M9 15l2 2 4-4',
  sync: 'M20 11a8 8 0 0 0-14.3-4.9L4 8M4 4v4h4M4 13a8 8 0 0 0 14.3 4.9L20 16M20 20v-4h-4',
}

// ── 요약 줄 ─────────────────────────────────────────────────────

export type DrCardsView = 'cards' | 'list'

function SummaryBar({ entries, view, onView, L, ko, pal }: { entries: DrCardEntry[]; view: DrCardsView; onView: (v: DrCardsView) => void; L: T; ko: boolean; pal: Pal }) {
  const s = cardSummary(entries)
  const last = ageText(s.last, ko)
  const cell = (icon: ReactNode, label: string, value: ReactNode, tid: string, last = false) => (
    <Box data-testid={tid} sx={{ display: 'flex', alignItems: 'center', gap: 1.5, flex: '1 1 145px', minWidth: 0, px: 2, borderRight: last ? 0 : `1px solid ${pal.line}`, '&:first-of-type': { pl: 0 } }}>
      {icon}
      <Box sx={{ minWidth: 0 }}>
        <Typography sx={{ fontSize: '0.75rem', color: pal.muted }}>{label}</Typography>
        <Typography sx={{ fontSize: '1.375rem', fontWeight: 700, lineHeight: 1.2, overflowWrap: 'anywhere' }}>{value}</Typography>
      </Box>
    </Box>
  )

  return (
    <Box sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', rowGap: 2, bgcolor: pal.panel, border: `1px solid ${pal.line}`, borderRadius: 3, px: 2.25, py: 1.25 }}>
      {cell(<svg width='28' height='31' viewBox='0 0 40 44' aria-hidden><path d='M20 2l16 6v12c0 10-7 18-16 22C11 38 4 30 4 20V8z' fill={C.blue} /><path d='M13 22l5 5 9-10' fill='none' stroke='#fff' strokeWidth='3.5' strokeLinecap='round' strokeLinejoin='round' /></svg>, L.total, s.total, 'drcards-sum-total')}
      {cell(<svg width='26' height='26' viewBox='0 0 36 36' aria-hidden><circle cx='18' cy='18' r='16' fill={C.green} /><path d='M11 18l5 5 9-10' fill='none' stroke='#062a1a' strokeWidth='3.5' strokeLinecap='round' strokeLinejoin='round' /></svg>, L.ok, s.ok, 'drcards-sum-ok')}
      {cell(<svg width='28' height='25' viewBox='0 0 38 34' aria-hidden><path d='M19 2L36 32H2z' fill={C.red} /><path d='M19 12v9M19 26h.01' stroke='#fff' strokeWidth='3.5' strokeLinecap='round' /></svg>, L.late, s.late, 'drcards-sum-late')}
      {cell(<Ic d={P.clock} size={26} color={pal.muted} />, L.last, last
        ? <>{ko ? <>{last.replace(/[^0-9]/g, '')}<Box component='span' sx={{ fontSize: '0.875rem', fontWeight: 600 }}>{last.replace(/[0-9]/g, '')} 전</Box></> : L.ago(last)}</>
        : <Box component='span' sx={{ fontSize: '0.875rem', fontWeight: 600, color: pal.muted }}>{L.never}</Box>, 'drcards-sum-last', true)}
      <Box sx={{ display: 'flex', border: `1px solid ${pal.line}`, borderRadius: 2.5, overflow: 'hidden', ml: 'auto', flex: 'none' }}>
        {(['cards', 'list'] as DrCardsView[]).map(v => (
          <ButtonBase key={v} onClick={() => onView(v)} aria-pressed={view === v} data-testid={`drcards-view-${v}`}
            sx={{ display: 'flex', alignItems: 'center', gap: 1, px: 2, py: 1.25, fontSize: '0.875rem', color: view === v ? '#fff' : pal.muted, bgcolor: view === v ? C.blue : 'transparent' }}>
            <Ic d={v === 'cards' ? P.tree : P.list} />{v === 'cards' ? L.cards : L.list}
          </ButtonBase>
        ))}
      </Box>
    </Box>
  )
}

// ── 그룹 카드 ───────────────────────────────────────────────────

/** 이 그룹 VM 이 그 쪽에서 쓰는 저장소 (첫 번째) — 사용률은 모델의 저장소 목록에서 */
function storeOf(e: DrCardEntry, side: MapSide) {
  const name = e.group.vms.map(v => (side === 'a' ? v.storeA : v.storeB)).find((x): x is string => !!x) ?? null
  const list = side === 'a' ? e.model.storesA : e.model.storesB
  const st = (name && list.find(s => s.name === name)) || list[0] || null

  return { name: name ?? st?.name ?? null, usedPct: st?.usedPct ?? null, engine: st?.engine ?? null }
}

function SiteBox({ e, side, role, L, pal, tid }: { e: DrCardEntry; side: MapSide; role: 'src' | 'dr'; L: T; pal: Pal; tid: string }) {
  const site: MapSite = side === 'a' ? e.model.a : e.model.b
  const hue = role === 'src' ? C.blue : C.orange
  const hi = role === 'src' ? C.blueHi : C.orangeHi
  const st = storeOf(e, side)
  const pct = st.usedPct != null ? Math.max(0, Math.min(100, Math.round(st.usedPct))) : null
  const lit = pct != null ? Math.round(pct / 10) : 0
  const vmware = /vmware|vsphere|esxi/i.test(site.product)

  // 원본은 그림이 오른쪽(가운데 쪽), DR 은 왼쪽(가운데 쪽) — 두 상자가 화살표를 사이에 두고 마주 봄
  const mirror = role === 'dr'
  const art = <SiteArt nodes={site.nodes} tone={role === 'src' ? 'b' : 'o'} still={e.state === 'idle'} />

  return (
    <Box data-testid={tid} sx={{
      minWidth: 0, borderRadius: 3, px: 1.75, py: 1.5, bgcolor: role === 'src' ? pal.box : pal.boxDr,
      border: `1.5px solid ${alpha(hue, 0.78)}`,
      boxShadow: pal.dark ? `0 0 18px ${alpha(hue, 0.22)}, inset 0 0 24px ${alpha(hue, 0.06)}` : `0 0 10px ${alpha(hue, 0.12)}`,
    }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25, flexDirection: mirror ? 'row-reverse' : 'row' }}>
        <Box sx={{ minWidth: 0, flex: 1, textAlign: mirror ? 'right' : 'left' }}>
          <Box component='span' sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75, fontSize: '0.75rem', fontWeight: 600, px: 1.1, py: 0.35, borderRadius: 999, maxWidth: '100%',
            bgcolor: alpha(hue, pal.dark ? 0.2 : 0.12), color: pal.dark ? (role === 'src' ? '#cfe0ff' : '#ffe1b8') : (role === 'src' ? 'var(--mui-palette-primary-main)' : 'var(--mui-palette-warning-main)'), border: `1px solid ${alpha(hue, 0.5)}` }}>
            <Box component='span' sx={{ width: 7, height: 7, borderRadius: '50%', bgcolor: hi, flex: 'none' }} />
            <Box component='span' title={site.location || site.name} sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{role === 'src' ? L.source : L.dr} · {site.location || site.name}</Box>
          </Box>
          <Typography sx={{ fontSize: '0.9375rem', fontWeight: 700, mt: 0.9, lineHeight: 1.3 }}>{site.product}</Typography>
          <Typography title={site.host || site.name} sx={{ fontSize: '0.8125rem', color: pal.dark ? '#c9d3e6' : pal.muted, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{site.host || site.name}</Typography>
          <Box sx={{ display: 'flex', flexWrap: 'wrap', justifyContent: mirror ? 'flex-end' : 'flex-start', columnGap: 1.5, rowGap: 0.25, fontSize: '0.75rem', color: pal.dark ? '#c9d3e6' : pal.text, mt: 0.9 }}>
            {site.nodes != null && <Box component='span' sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}><Ic d={P.server} size={14} />{vmware ? L.esxi(site.nodes) : L.nodes(site.nodes)}</Box>}
            <Box component='span' sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}><Ic d={P.monitor} size={14} />{L.vms(e.group.vms.length)}</Box>
            {st.name && <Box component='span' sx={{ display: 'flex', alignItems: 'center', gap: 0.5, minWidth: 0 }}>{st.engine ? <EngineGlyph engine={st.engine} size={14} /> : <Ic d={P.db} size={14} />}<Box component='span' sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={st.name}>{st.name}</Box></Box>}
          </Box>
        </Box>
        {art}
      </Box>
      {pct != null && (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mt: 1.25, flexDirection: mirror ? 'row-reverse' : 'row' }}>
          <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(10, 1fr)', gap: '3px', flex: 1, direction: mirror ? 'rtl' : 'ltr' }} aria-label={`${L.usage} ${pct}%`}>
            {Array.from({ length: 10 }, (_, i) => (
              <Box key={i} sx={{ height: 8, borderRadius: '2px', bgcolor: i < lit ? (pct >= 90 ? C.red : hi) : (pal.dark ? '#22304d' : alpha(pal.muted, 0.15)), boxShadow: i < lit && pal.dark ? `0 0 5px ${alpha(pct >= 90 ? C.red : hi, 0.55)}` : 'none' }} />
            ))}
          </Box>
          <Typography sx={{ fontSize: '0.8125rem', fontWeight: 600, width: 38, textAlign: mirror ? 'left' : 'right', color: pct >= 90 ? C.red : 'inherit' }}>{pct}%</Typography>
        </Box>
      )}
    </Box>
  )
}

/** 가운데 RPO 알약 글 */
export function rpoPill(e: DrCardEntry, L: T, ko: boolean, now = Date.now()): string {
  const age = ageText(oldestSync(e.group), ko, now)
  const notOk = e.group.vms.filter(v => v.state !== 'ok' && v.state !== 'sync').length || e.group.vms.length
  if (e.failedOver) return L.foAt(ageText(latestSync(e.group), ko, now) ?? L.never)
  if (e.state === 'idle') return L.stopped(age ?? L.never)
  if (e.state === 'warn' || e.state === 'bad') return L.lateVms(age ?? L.never, notOk)
  if (e.state === 'sync' && !age) return L.copying

  return `${L.rpo} ${age ?? L.never}`
}

/** 마우스를 올리면 복제되는 VM — 이름 · 상태 · 마지막 복제 */
function VmTip({ e, L, ko }: { e: DrCardEntry; L: T; ko: boolean }) {
  return (
    <Box sx={{ py: 0.25, minWidth: 200 }} data-testid={`drcard-tip-${e.group.id}`}>
      <Typography sx={{ fontSize: '0.75rem', fontWeight: 700, mb: 0.5 }}>{L.tipTitle(e.group.vms.length)}</Typography>
      {e.group.vms.slice(0, 12).map(v => {
        const a = ageText(v.lastSyncAt, ko)
        const store = [v.storeA, v.storeB].filter(Boolean).join(' → ')

        return (
          <Box key={v.id} sx={{ display: 'flex', alignItems: 'baseline', gap: 1, fontSize: '0.75rem', lineHeight: 1.6 }}>
            <Box component='span' sx={{ width: 7, height: 7, borderRadius: '50%', bgcolor: stateColor(v.state, false), flex: 'none', alignSelf: 'center' }} />
            <Box component='span' sx={{ fontWeight: 600 }}>{v.name}</Box>
            <Box component='span' sx={{ opacity: 0.75 }}>{L.state[v.state]} · {a ? L.ago(a) : L.never}{store ? ` · ${store}` : ''}</Box>
          </Box>
        )
      })}
      {e.group.vms.length > 12 && <Typography sx={{ fontSize: '0.7rem', color: 'var(--mui-palette-text-secondary)' }}>{L.more(e.group.vms.length - 12)}</Typography>}
    </Box>
  )
}

function Pipe({ e, L, ko, pal }: { e: DrCardEntry; L: T; ko: boolean; pal: Pal }) {
  const col = stateColor(e.state, e.failedOver)
  const good = col === C.green || col === C.blueHi
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '')
  const reverse = e.failedOver
  // 흐름: 복제 방향으로 점선이 흐름. 멈춤이면 멈춤, 늦음 · 오류 · 전환됨이면 알약이 천천히 깜빡임
  const flowing = e.state !== 'idle'
  const stroke = good ? C.blueHi : col

  return (
    <Tooltip arrow placement='top' title={<VmTip e={e} L={L} ko={ko} />}>
      <Box data-testid={`drcard-pipe-${e.group.id}`} sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 1, minWidth: 0, cursor: 'default',
        '@keyframes drFlow': { to: { strokeDashoffset: -32 } },
        '@keyframes drPulse': { '0%, 100%': { boxShadow: `0 0 0 0 ${alpha(col, 0.45)}` }, '50%': { boxShadow: `0 0 0 6px ${alpha(col, 0)}` } },
        '& .drflow': { animation: flowing ? 'drFlow 1.1s linear infinite' : 'none' },
        '@media (prefers-reduced-motion: reduce)': { '& .drflow, & .drpill': { animation: 'none' } } }}>
        <Box className='drpill' data-testid={`drcard-rpo-${e.group.id}`} sx={{ fontSize: '0.9375rem', fontWeight: 800, px: 2, py: 0.6, borderRadius: 999, whiteSpace: 'nowrap', maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis',
          color: pal.dark ? (good ? '#5ff0b0' : col === C.gray ? '#c4cee3' : 'color-mix(in srgb, #ff8a96 55%, var(--mui-palette-text-primary))') : col, border: `1.5px solid ${alpha(col, 0.85)}`, bgcolor: alpha(col, 0.1),
          animation: good || col === C.gray ? 'none' : 'drPulse 2s ease-in-out infinite' }}>
          {rpoPill(e, L, ko)}
        </Box>
        <svg width='100%' height='16' viewBox='0 0 220 16' preserveAspectRatio='none' aria-hidden data-testid={`drcard-arrow-${reverse ? 'back' : 'fwd'}`}>
          <defs><marker id={`ah${uid}`} viewBox='0 0 10 10' refX='5' refY='5' markerWidth='4' markerHeight='4' orient='auto-start-reverse'><path d='M0 0L10 5L0 10z' fill={stroke} /></marker></defs>
          <path d={reverse ? 'M212 8H10' : 'M8 8H210'} stroke={alpha(stroke, 0.25)} strokeWidth='2.5' vectorEffect='non-scaling-stroke' />
          <path className='drflow' d={reverse ? 'M212 8H10' : 'M8 8H210'} stroke={stroke} strokeWidth='2.5' strokeDasharray='9 7' markerEnd={`url(#ah${uid})`} vectorEffect='non-scaling-stroke' />
        </svg>
        {e.model.method[0] && (
          <Box title={e.model.method.join(' · ')} sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 0.5, fontSize: '0.71875rem', lineHeight: 1.35, textAlign: 'center', color: pal.dark ? '#c9d3e6' : pal.text, border: `1px solid ${pal.dark ? '#2b3c5f' : pal.line}`, bgcolor: pal.box, borderRadius: 2, px: 1.25, py: 0.4, maxWidth: '100%' }}>
            <span>{e.model.method[0]}</span>
          </Box>
        )}
        {e.failedOver && <Typography sx={{ fontSize: '0.71875rem', color: C.red }}>{L.drRunning}</Typography>}
      </Box>
    </Tooltip>
  )
}

function vmLine(g: MapGroup, L: T) {
  const names = g.vms.map(v => v.name)

  return names.length > 2 ? `${names[0]} ${L.more(names.length - 1)}` : names.join(' · ')
}

function GroupCard({ e, selected, onSelect, onRunbook, L, ko, pal }: { e: DrCardEntry; selected: boolean; onSelect: () => void; onRunbook?: () => void; L: T; ko: boolean; pal: Pal }) {
  const col = stateColor(e.state, e.failedOver)
  const good = col === C.green || col === C.blueHi
  const last = ageText(latestSync(e.group), ko)
  const rpo = ageText(oldestSync(e.group), ko)
  const other: MapSide = e.source === 'a' ? 'b' : 'a'

  return (
    <Box data-testid={`drcard-${e.group.id}`} onClick={onSelect} sx={{ bgcolor: pal.panel, border: `1px solid ${selected ? alpha(C.blue, 0.7) : pal.line}`, borderLeft: `5px solid ${C.blue}`, borderRadius: '6px 14px 14px 6px', cursor: 'pointer' }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, px: 2, py: 1.25, borderBottom: `1px solid ${pal.line}`, flexWrap: 'wrap' }}>
        <Box sx={{ width: 34, height: 34, borderRadius: 2, display: 'grid', placeItems: 'center', color: 'color-mix(in srgb, #7fb0ff 55%, var(--mui-palette-text-primary))', bgcolor: alpha(C.blue, 0.12), flex: 'none' }}><Ic d={P.server} size={18} /></Box>
        <Box sx={{ minWidth: 0 }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25, minWidth: 0 }}>
            <Typography component='button' type='button' aria-pressed={selected} title={e.group.name} sx={{ p: 0, border: 0, background: 'transparent', cursor: 'pointer', color: 'inherit', fontSize: '1rem', fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{e.group.name}</Typography>
            <Box component='span' data-testid={`drcard-state-${e.group.id}`} sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.6, fontSize: '0.75rem', fontWeight: 600, px: 1.25, py: 0.4, borderRadius: 999, flex: 'none',
              bgcolor: alpha(good ? C.green : col === C.gray ? C.gray : C.orange, 0.16), color: good ? (pal.dark ? '#4fe0a0' : 'var(--mui-palette-success-main)') : col === C.gray ? pal.muted : (pal.dark ? '#ffb44d' : 'var(--mui-palette-warning-main)') }}>
              {good ? <Box component='span' sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: C.green }} /> : <Ic d={P.warn} size={13} />}
              {e.failedOver ? L.failed : L.state[e.state]}
            </Box>
          </Box>
          <Tooltip arrow placement='bottom-start' title={<VmTip e={e} L={L} ko={ko} />}><Typography data-testid={`drcard-vms-${e.group.id}`} sx={{ fontSize: '0.75rem', color: pal.muted, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', cursor: 'default', width: 'fit-content', maxWidth: '100%' }}>{vmLine(e.group, L)}</Typography></Tooltip>
        </Box>
        <Box sx={{ ml: 'auto', display: 'flex', alignItems: 'center', gap: 1.5, fontSize: '0.8125rem', flexWrap: 'wrap', maxWidth: '100%' }}>
          <Ic d={good ? P.trend : P.warn} size={15} color={good ? '#6aa6ff' : C.red} />
          <span>{good ? `${L.rpo} ${rpo ?? L.never}` : rpoPill(e, L, ko)}</span>
          <Box sx={{ width: '1px', height: 16, bgcolor: pal.line }} />
          <span>{L.lastSync}: {last ? L.ago(last) : L.never}</span>
          <ButtonBase onClick={ev => { ev.stopPropagation(); onSelect(); onRunbook?.() }} data-testid={`drcard-runbook-${e.group.id}`}
            sx={{ border: `1px solid ${pal.dark ? '#33456a' : pal.line}`, borderRadius: 2, px: 1.25, py: 0.6, display: 'flex', alignItems: 'center', gap: 0.75, fontSize: '0.8125rem' }}>
            {onRunbook && e.group.id !== '_ungrouped' ? L.runbook : L.panel}<Ic d={P.down} size={14} />
          </ButtonBase>
        </Box>
      </Box>
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: 'minmax(0,1fr) minmax(150px,200px) minmax(0,1fr)' }, gap: 1.5, alignItems: 'center', px: 2, py: 1.5 }}>
        <SiteBox e={e} side={e.source} role='src' L={L} pal={pal} tid={`drcard-src-${e.group.id}`} />
        <Pipe e={e} L={L} ko={ko} pal={pal} />
        <SiteBox e={e} side={other} role='dr' L={L} pal={pal} tid={`drcard-dr-${e.group.id}`} />
      </Box>
    </Box>
  )
}

function ListView({ entries, selected, onSelect, L, ko, pal }: { entries: DrCardEntry[]; selected: string | null; onSelect: (k: string) => void; L: T; ko: boolean; pal: Pal }) {
  const head = [L.group, L.stateCol, L.rpo, L.lastSync, L.path, L.method]

  return (
    <Box sx={{ bgcolor: pal.panel, border: `1px solid ${pal.line}`, borderRadius: 3.5, overflow: 'auto' }}>
      <Box component='table' sx={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.875rem', '& td, & th': { px: 2, py: 1.25, borderBottom: `1px solid ${pal.line}`, textAlign: 'left', whiteSpace: 'nowrap' }, '& th': { color: pal.muted, fontWeight: 500 } }}>
        <thead><tr>{head.map(h => <th key={h}>{h}</th>)}</tr></thead>
        <tbody>
          {entries.map(e => {
            const src = e.source === 'a' ? e.model.a : e.model.b
            const dr = e.source === 'a' ? e.model.b : e.model.a
            const last = ageText(latestSync(e.group), ko)

            return (
              <Box component='tr' key={e.key} onClick={() => onSelect(e.key)} data-testid={`drcards-row-${e.group.id}`} sx={{ cursor: 'pointer', bgcolor: selected === e.key ? alpha(C.blue, 0.1) : 'transparent' }}>
                <td><ButtonBase aria-pressed={selected === e.key} sx={{ fontWeight: 700, '&:focus-visible': { outline: '2px solid currentColor' } }}>{e.group.name}</ButtonBase> <Box component='span' sx={{ color: pal.muted }}>{vmLine(e.group, L)}</Box></td>
                <td><Box component='span' sx={{ color: stateColor(e.state, e.failedOver) }}>{e.failedOver ? L.failed : L.state[e.state]}</Box></td>
                <td>{rpoPill(e, L, ko)}</td>
                <td>{last ? L.ago(last) : L.never}</td>
                <td>{src.location || src.name} {e.failedOver ? '←' : '→'} {dr.location || dr.name}</td>
                <td>{e.model.method[0] ?? '—'}</td>
              </Box>
            )
          })}
        </tbody>
      </Box>
    </Box>
  )
}

// ── 오른쪽: DR 세부 정보 ────────────────────────────────────────

export interface DrCardAction {
  /** 누르면 하는 일 — 없으면 흐리게 */
  onClick?: () => void
  /** 설명 (못 할 때는 그 이유) */
  desc: string
  /** 누른 뒤 결과 한 줄 (요청함 · 실패 이유) — ok=false 면 빨강 */
  note?: { text: string; ok: boolean } | null
  /** 요청 중 — 다시 누를 수 없음 */
  busy?: boolean
}
/** 작업 실행 카드 셋 — 장애 전환된 뒤에는 계획 전환 자리에 되돌리기 등 다른 이름 (plannedTitle) */
export interface DrCardActions { test: DrCardAction; planned: DrCardAction; sync: DrCardAction; plannedTitle?: string }
export interface DrCardSnap { at: string; ok: boolean; text: string }
export interface DrCardBw { at: string; bps: number }

function ActionCard({ icon, color, title, a, tid, pal }: { icon: string; color: string; title: string; a: DrCardAction; tid: string; pal: Pal }) {
  const off = !a.onClick || !!a.busy

  return (
    <ButtonBase onClick={a.onClick} disabled={off} data-testid={tid} aria-disabled={off} aria-busy={!!a.busy}
      sx={{ width: '100%', display: 'flex', alignItems: 'center', gap: 1.25, textAlign: 'left', bgcolor: pal.card, border: `1px solid ${pal.dark ? '#22355a' : pal.line}`, borderRadius: 2.5, px: 1.25, py: 1, mb: 1, opacity: off ? 0.5 : 1, justifyContent: 'flex-start' }}>
      <Box sx={{ width: 32, height: 32, borderRadius: 2, display: 'grid', placeItems: 'center', bgcolor: alpha(color, 0.17), flex: 'none' }}><Ic d={icon} size={18} color={color} sw={2} /></Box>
      <Box sx={{ minWidth: 0 }}>
        <Typography sx={{ fontSize: '0.8125rem', fontWeight: 700 }}>{title}</Typography>
        <Typography sx={{ fontSize: '0.71875rem', color: pal.muted }}>{a.desc}</Typography>
        {a.note && <Typography role='status' data-testid={`${tid}-note`} sx={{ fontSize: '0.71875rem', fontWeight: 600, mt: 0.25, color: a.note.ok ? C.green : C.red }}>{a.note.text}</Typography>}
      </Box>
      <Box sx={{ ml: 'auto', color: pal.muted, display: 'flex' }}><Ic d={P.right} /></Box>
    </ButtonBase>
  )
}

/** 대역폭 선 그래프 — 아래 면을 채우고 마지막 값 표시 */
export function bwPath(samples: DrCardBw[], w: number, h: number) {
  const pts = samples.map(s => ({ t: Date.parse(s.at), v: Math.max(0, Number(s.bps) || 0) })).filter(p => Number.isFinite(p.t)).sort((a, b) => a.t - b.t)
  if (!pts.length) return null
  const t0 = pts[0].t
  const t1 = pts.length > 1 ? pts[pts.length - 1].t : t0 + 1
  const max = Math.max(...pts.map(p => p.v)) || 1
  const xy = pts.map(p => [((p.t - t0) / (t1 - t0 || 1)) * w, h - (p.v / max) * h * 0.9] as const)
  const line = xy.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ')
  const last = xy[xy.length - 1]

  return { line, area: `${line} L${last[0].toFixed(1)} ${h} L${xy[0][0].toFixed(1)} ${h} Z`, last, lastValue: pts[pts.length - 1].v, max, t0, t1 }
}

function BwChart({ samples, L, ko, pal }: { samples: DrCardBw[]; L: T; ko: boolean; pal: Pal }) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '')
  const W = 250
  const H = 96
  const p = useMemo(() => bwPath(samples, W, H), [samples])
  if (!p) return <Typography sx={{ fontSize: '0.8125rem', color: pal.muted, py: 2 }}>{L.noBw}</Typography>
  const tick = (t: number) => new Date(t).toLocaleTimeString(ko ? 'ko-KR' : 'en-US', { hour: '2-digit', minute: '2-digit', hour12: false })
  const [lx, ly] = p.last
  const label = srRate(p.lastValue)

  return (
    <Box sx={{ bgcolor: pal.dark ? '#0a1426' : alpha(C.blue, 0.03), borderRadius: 2.5, p: 1 }} data-testid='drcards-bw'>
      <svg width='100%' viewBox={`-44 -14 ${W + 52} ${H + 34}`} aria-label={`${L.bw} ${label}`}>
        <defs><linearGradient id={`bw${uid}`} x1='0' y1='0' x2='0' y2='1'><stop offset='0' stopColor={C.blue} stopOpacity='.55' /><stop offset='1' stopColor={C.blue} stopOpacity='0' /></linearGradient></defs>
        <g fontSize='10' fill={pal.muted}>
          <text x='-6' y='8' textAnchor='end'>{srRate(p.max)}</text><text x='-6' y={H} textAnchor='end'>0</text>
          <text x='0' y={H + 16}>{tick(p.t0)}</text><text x={W} y={H + 16} textAnchor='end'>{tick(p.t1)}</text>
        </g>
        <path d={`M0 ${H}H${W}M0 ${H / 2}H${W}M0 4H${W}`} stroke={pal.line} />
        <path d={p.area} fill={`url(#bw${uid})`} />
        <path d={p.line} fill='none' stroke='#3d8bff' strokeWidth='2.2' />
        <path d={`M${lx} ${ly}V${H}`} stroke='#3d8bff' strokeDasharray='3 3' opacity='.6' />
        <circle cx={lx} cy={ly} r='5' fill={pal.dark ? '#0a1426' : '#fff'} stroke='#5aa2ff' strokeWidth='2.5' />
        <rect x={Math.min(lx - 30, W - 62)} y={Math.max(ly - 30, -12)} width='62' height='18' rx='5' fill='#1d4ea8' />
        <text x={Math.min(lx - 30, W - 62) + 31} y={Math.max(ly - 30, -12) + 13} textAnchor='middle' fontSize='11' fontWeight='700' fill='#dbe8ff'>{label}</text>
      </svg>
    </Box>
  )
}

function DetailPanel({ e, tab, onTab, actions, snaps, bw, details, L, ko, pal }: {
  e: DrCardEntry | null; tab: 'run' | 'detail'; onTab: (t: 'run' | 'detail') => void
  actions: DrCardActions | null
  snaps: DrCardSnap[] | null; bw: DrCardBw[] | null; details?: ReactNode; L: T; ko: boolean; pal: Pal
}) {
  const fmt = (iso: string) => new Date(iso).toLocaleString(ko ? 'ko-KR' : 'en-US', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false })

  return (
    <Box data-testid='drcards-panel' sx={{ minWidth: 0, overflowWrap: 'anywhere', bgcolor: pal.panel, border: `1px solid ${pal.line}`, borderRadius: 3, px: 1.75, py: 1.5, alignSelf: 'start', position: { lg: 'sticky' }, top: { lg: 16 } }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25 }}>
        <svg width='26' height='22' viewBox='0 0 26 22' aria-hidden><rect x='1' y='1' width='24' height='6' rx='2' fill={C.orange} /><rect x='1' y='9' width='24' height='5' rx='2' fill='#ffb44d' /><rect x='1' y='16' width='24' height='5' rx='2' fill={C.orange} /></svg>
        <Typography sx={{ fontSize: '0.9375rem', fontWeight: 700, minWidth: 0 }}>{L.panel}{e ? ` · ${e.group.name}` : ''}</Typography>
      </Box>
      <Box sx={{ display: 'flex', gap: 3, mt: 2, mb: 1.75, borderBottom: `1px solid ${pal.line}` }}>
        {(['run', 'detail'] as const).map(t => (
          <ButtonBase key={t} onClick={() => onTab(t)} aria-pressed={tab === t} data-testid={`drcards-tab-${t}`}
            sx={{ pb: 0.75, pt: 0.5, px: 0.5, fontSize: '0.8125rem', color: tab === t ? 'color-mix(in srgb, #6aa6ff 55%, var(--mui-palette-text-primary))' : pal.muted, borderBottom: tab === t ? `2px solid ${C.blue}` : '2px solid transparent', mb: '-1px' }}>
            {t === 'run' ? L.run : L.detail}
          </ButtonBase>
        ))}
      </Box>
      {!e && <Typography sx={{ fontSize: '0.8125rem', color: pal.muted, py: 2 }}>{L.pick}</Typography>}
      {e && tab === 'run' && actions && (
        <>
          <ActionCard icon={P.flask} color='#a78bfa' title={L.test} a={actions.test} tid='drcards-act-test' pal={pal} />
          <ActionCard icon={P.cal} color='#3ddc97' title={actions.plannedTitle ?? L.planned} a={actions.planned} tid='drcards-act-planned' pal={pal} />
          <ActionCard icon={P.sync} color='#5aa2ff' title={L.sync} a={actions.sync} tid='drcards-act-sync' pal={pal} />

          <Typography sx={{ fontSize: '0.8125rem', fontWeight: 700, mt: 1.75, mb: 1 }}>{L.snaps}</Typography>
          {snaps == null ? <Skeleton height={80} /> : snaps.length === 0
            ? <Typography sx={{ fontSize: '0.8125rem', color: pal.muted }}>{L.noSnaps}</Typography>
            : (
              <Box data-testid='drcards-snaps' sx={{ position: 'relative', pl: '26px', ml: '2px', '&:before': { content: '""', position: 'absolute', left: '6px', top: '8px', bottom: '12px', width: '2px', bgcolor: pal.dark ? '#24406f' : alpha(C.blue, 0.3) } }}>
                {snaps.slice(0, 3).map((s, i) => (
                  <Box key={`${s.at}-${i}`} sx={{ position: 'relative', mb: 1.25, '&:before': { content: '""', position: 'absolute', left: '-25px', top: '3px', width: '10px', height: '10px', borderRadius: '50%', bgcolor: s.ok ? C.blueHi : C.red, boxShadow: `0 0 0 3px ${alpha(s.ok ? C.blueHi : C.red, 0.25)}` } }}>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, fontSize: '0.75rem' }}>
                      {fmt(s.at)}
                      <Box component='span' sx={{ fontSize: '0.6875rem', fontWeight: 600, px: 1, py: 0.1, borderRadius: 999, bgcolor: alpha(s.ok ? C.green : C.red, 0.15), color: s.ok ? (pal.dark ? '#4fe0a0' : 'var(--mui-palette-success-main)') : C.red }}>{s.ok ? L.okBadge : L.failBadge}</Box>
                    </Box>
                    <Typography sx={{ fontSize: '0.71875rem', color: pal.muted, mt: 0.25 }}>{s.text}</Typography>
                  </Box>
                ))}
              </Box>
            )}

          <Typography sx={{ fontSize: '0.8125rem', fontWeight: 700, mt: 1.5, mb: 1 }}>{L.bw}</Typography>
          {bw == null ? <Skeleton height={110} /> : <BwChart samples={bw} L={L} ko={ko} pal={pal} />}
        </>
      )}
      {e && tab === 'detail' && (
        <Box data-testid='drcards-detail' sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75 }}>
            {e.model.method.map(m => <Chip key={m} size='small' label={m} variant='outlined' />)}
            {e.model.latencyMs != null && <Chip size='small' variant='outlined' label={`${ko ? '응답' : 'latency'} ${Math.round(e.model.latencyMs)} ms`} />}
          </Box>
          <Box component='table' sx={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8125rem', '& td': { py: 0.75, borderBottom: `1px solid ${pal.line}` } }}>
            <tbody>
              {e.group.vms.map(v => (
                <tr key={v.id}>
                  <td>{v.name}</td>
                  <Box component='td' sx={{ color: stateColor(v.state, false) }}>{L.state[v.state]}</Box>
                  <Box component='td' sx={{ textAlign: 'right', color: pal.muted }}>{ageText(v.lastSyncAt, ko) ? L.ago(ageText(v.lastSyncAt, ko)!) : L.never}</Box>
                </tr>
              ))}
            </tbody>
          </Box>
          {details}
        </Box>
      )}
    </Box>
  )
}

// ── 본체 ───────────────────────────────────────────────────────

export interface MoaviDrCardsProps {
  models: DrMapModel[]
  ko: boolean
  view: DrCardsView
  onView: (v: DrCardsView) => void
  /** 고른 카드 key (cardEntries 의 key) */
  selected: string | null
  onSelect: (key: string) => void
  panelTab: 'run' | 'detail'
  onPanelTab: (t: 'run' | 'detail') => void
  /** 고른 그룹의 작업 실행 · 최근 스냅샷 · 대역폭 (null = 불러오는 중) */
  actions: (e: DrCardEntry) => DrCardActions
  snapshots: DrCardSnap[] | null
  bandwidth: DrCardBw[] | null
  /** 상세 정보 탭 아래에 붙일 것 (수치 띠 등) */
  details?: ReactNode
  /** DR 런북 열기 — 그 그룹(작업)의 작업 창 (지금 동기화 · 재개 · 일시 중지 · 편집). 없으면 고르기만 */
  onRunbook?: (e: DrCardEntry) => void
}

// 클러스터 현황의 목록과 구성도에서 같은 작업과 상세 창을 사용한다.
export function ClusterDiagram({ entry, selected, ko, onSelect, onRunbook }: {
  entry: DrCardEntry; selected: boolean; ko: boolean; onSelect: () => void; onRunbook: () => void
}) {
  const pal = usePal()
  return <GroupCard e={entry} selected={selected} onSelect={onSelect} onRunbook={onRunbook} L={text(ko)} ko={ko} pal={pal} />
}

export function ClusterDetails({ entry, ko, panelTab, onPanelTab, actions, snapshots, bandwidth, details }:
  Pick<MoaviDrCardsProps, 'ko' | 'panelTab' | 'onPanelTab' | 'actions' | 'snapshots' | 'bandwidth' | 'details'> & { entry: DrCardEntry }) {
  const pal = usePal()
  return <DetailPanel e={entry} tab={panelTab} onTab={onPanelTab} actions={actions(entry)} snaps={snapshots} bw={bandwidth} details={details} L={text(ko)} ko={ko} pal={pal} />
}

export default function MoaviDrCards({ models, ko, view, onView, selected, onSelect, panelTab, onPanelTab, actions, snapshots, bandwidth, details, onRunbook }: MoaviDrCardsProps) {
  const L = text(ko)
  const pal = usePal()
  const entries = useMemo(() => cardEntries(models), [models])
  const cur = entries.find(e => e.key === selected) ?? entries[0] ?? null

  return (
    <Box sx={{ display: 'grid', gap: 2.5, gridTemplateColumns: { xs: '1fr', lg: 'minmax(0, 1fr) 300px' }, alignItems: 'start' }} data-testid='drcards'>
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2.25, minWidth: 0 }}>
        <SummaryBar entries={entries} view={view} onView={onView} L={L} ko={ko} pal={pal} />
        {entries.length === 0 && <Typography sx={{ color: pal.muted, py: 3, textAlign: 'center' }}>{L.empty}</Typography>}
        {view === 'cards'
          ? entries.map(e => <GroupCard key={e.key} e={e} selected={cur?.key === e.key} onSelect={() => onSelect(e.key)} onRunbook={onRunbook ? () => onRunbook(e) : undefined} L={L} ko={ko} pal={pal} />)
          : entries.length > 0 && <ListView entries={entries} selected={cur?.key ?? null} onSelect={onSelect} L={L} ko={ko} pal={pal} />}
      </Box>
      <DetailPanel e={cur} tab={panelTab} onTab={onPanelTab} actions={cur ? actions(cur) : null} snaps={cur ? snapshots : []} bw={cur ? bandwidth : []} details={details} L={L} ko={ko} pal={pal} />
    </Box>
  )
}
