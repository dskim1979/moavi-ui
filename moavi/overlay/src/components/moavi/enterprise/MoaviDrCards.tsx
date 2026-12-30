'use client'

// MOAVI 사이트 복구 현황 — 보호 그룹 카드 (두 탭 공통: Proxmox 클러스터 간 DR · VMware → Proxmox DR)
//  위: 요약 줄(전체 보호 그룹 · 정상 · 지연 · 최근 복제) + 구성도 / 목록 보기
//  구성도는 같은 서버 아이콘을 쓰고 장애 전환 시 화살표 방향과 상태 표시를 바꾼다.
//  행 상세: DR 세부 정보 — 작업 실행(테스트 전환 · 계획 전환 · 지금 동기화) / 상세 정보, 최근 스냅샷, 대역폭 로그
//  그림에 쓰는 값은 모두 호출하는 쪽이 넘긴 모델(DrMapModel)과 자료에서 옴 — 이 파일은 데이터를 가져오지 않음. 자료가 없으면 빈 문구
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/enterprise/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useMemo, type ReactNode } from 'react'

import { Box, Button, ButtonBase, Chip, Skeleton, Tooltip, Typography, useTheme } from '@mui/material'
import { alpha } from '@mui/material/styles'

import { groupState, type DrMapModel, type MapGroup, type MapSide, type MapSite, type MapState } from './MoaviDrMap'
import { useTranslations } from 'next-intl'
import { cardStyle, controlHeight, dashboardGap, headingStyle, useDashboardClock, useDashboardStyle } from './DashboardParts'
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
        snaps: '최근 스냅샷', okBadge: '정상', failBadge: '실패',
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
        snaps: 'Recent snapshots', okBadge: 'OK', failBadge: 'Failed',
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
    panel: dark ? '#0d1628' : 'background.paper',
    box: dark ? '#0b1730' : alpha(C.blue, 0.03),
    boxDr: dark ? '#0b1730' : 'var(--dash-alt)',
    line: dark ? '#1c2a45' : 'var(--dash-line)',
    text: theme.palette.text.primary,
    muted: dark ? theme.palette.text.secondary : 'var(--dash-sub)',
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
  const source = role === 'src'
  const location = site.location || site.name
  const color = pal.dark ? (source ? '#cfe0ff' : '#ffe1b8') : source ? 'var(--dash-blue)' : '#354964'
  const st = storeOf(e, side)
  const pct = st.usedPct != null ? Math.max(0, Math.min(100, Math.round(st.usedPct))) : null
  const vmware = /vmware|vsphere|esxi/i.test(site.product)
  const row = { display: 'flex', alignItems: 'center', gap: '5px', minWidth: 0 }
  const meter = pal.dark ? (source ? C.blueHi : C.orangeHi) : source ? '#3576D4' : '#647DA1'

  return (
    <Box data-testid={tid} sx={{
      display: 'flex', flexDirection: 'column', gap: '5px', minWidth: 0, p: '12px 10px', borderRadius: '6px',
      bgcolor: source ? pal.box : pal.boxDr, border: '1px solid', fontSize: 13, lineHeight: '19px',
      borderColor: pal.dark ? alpha(source ? C.blue : C.orange, 0.78) : '#D5E1F4',
      color: pal.dark ? '#c9d3e6' : pal.muted,
    }}>
      <Box sx={{ ...row, color, fontWeight: 680, fontSize: 14, mb: '5px' }}>
        <Box data-testid='drcard-server' sx={{ display: 'flex' }}><Ic d={P.server} size={21} /></Box>
        <span>{source ? L.source : L.dr}{location && ' · ' + location}</span>
      </Box>
      <Box>
        <Box sx={{ color: 'var(--dash-ink)', fontWeight: 670, fontSize: 14 }}>{site.product}</Box>
        <Box title={site.host || site.name} sx={{ minHeight: 19, overflowWrap: 'anywhere' }}>{site.host || site.name}</Box>
      </Box>
      <Box sx={{ ...row, flexWrap: 'wrap', columnGap: '10px', mt: '3px' }}>
        {site.nodes != null && <Box sx={row}><Ic d={P.server} size={14} />{vmware ? L.esxi(site.nodes) : L.nodes(site.nodes)}</Box>}
        <Box sx={row}><Ic d={P.monitor} size={14} />{L.vms(e.group.vms.length)}</Box>
      </Box>
      {st.name && <Box sx={row}>
        {st.engine ? <EngineGlyph engine={st.engine} size={14} /> : <Ic d={P.db} size={14} />}
        <Box title={st.name} sx={{ overflowWrap: 'anywhere' }}>{st.name}</Box>
      </Box>}
      {pct != null && <Box sx={{ ...row, mt: 'auto' }}>
        <Box aria-label={L.usage + ' ' + pct + '%'} sx={{ flex: 1, height: 7, borderRadius: '5px', bgcolor: pal.dark ? '#22304d' : '#E6EDF6' }}>
          <Box sx={{ width: pct + '%', height: '100%', borderRadius: 'inherit', bgcolor: pct >= 90 ? 'var(--dash-error)' : meter }} />
        </Box>
        <Box component='b' sx={{ color: pct >= 90 ? 'var(--dash-error)' : 'inherit' }}>{pct}%</Box>
      </Box>}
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
  const reverse = e.failedOver
  const stroke = pal.dark ? (good ? C.blueHi : col) : good ? 'var(--dash-accent)' : col === C.gray ? pal.muted : 'var(--dash-error)'
  return (
    <Tooltip arrow placement='top' title={<VmTip e={e} L={L} ko={ko} />}>
      <Box data-testid={'drcard-pipe-' + e.group.id} sx={{ alignSelf: 'center', minWidth: 0, fontSize: 13, textAlign: 'center', color: pal.muted }}>
        <Box data-testid={'drcard-rpo-' + e.group.id} sx={{
          fontWeight: 700, color: stroke,
          '@keyframes drPulse': { '50%': { boxShadow: '0 0 0 3px ' + alpha(col, 0.25) } },
          '@media (prefers-reduced-motion: no-preference)': { animation: good || col === C.gray ? 'none' : 'drPulse 2s ease-in-out infinite' },
        }}>{rpoPill(e, L, ko)}</Box>
        <Box data-testid={'drcard-arrow-' + (reverse ? 'back' : 'fwd')} aria-hidden sx={{
          position: 'relative', height: 2, color: stroke, my: '11px',
          backgroundImage: 'repeating-linear-gradient(90deg,currentColor 0 6px,transparent 6px 10px)',
          '@keyframes drFlow': { to: { backgroundPositionX: '20px' } },
          '@media (prefers-reduced-motion: no-preference)': { animation: !good || reverse ? 'none' : 'drFlow 1.1s linear infinite' },
          transform: reverse ? 'rotate(180deg)' : undefined,
          '&::after': { content: '""', position: 'absolute', right: 0, top: -5, border: '6px solid transparent', borderLeft: '9px solid currentColor', borderRight: 0 },
          '@container (max-width: 400px)': { width: 32, mx: 'auto', my: '22px', transform: reverse ? 'rotate(-90deg)' : 'rotate(90deg)' },
        }} />
        {e.model.method[0] && <Box title={e.model.method.join(' · ')}>{e.model.method[0]}</Box>}
        {reverse && <Box sx={{ color: 'var(--dash-error)' }}>{L.drRunning}</Box>}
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
    <Box data-testid={'drcard-' + e.group.id} onClick={onSelect} sx={{
      ...cardStyle, containerType: 'inline-size', cursor: 'pointer', overflowWrap: 'anywhere', bgcolor: pal.panel,
      borderColor: selected ? 'var(--diagram-border, var(--dash-accent))' : pal.line,
    }}>
      <Box sx={{ ...headingStyle, minHeight: 48 }}>
        <Ic d={P.server} color='var(--dash-blue)' />
        <ButtonBase aria-pressed={selected} title={e.group.name} sx={{ minWidth: 0, font: 'inherit', maxWidth: '100%', overflowWrap: 'anywhere' }}>{e.group.name}</ButtonBase>
        <Box data-testid={'drcard-state-' + e.group.id} sx={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: 13,
          color: good ? (pal.dark ? '#4fe0a0' : 'var(--dash-good)') : col === C.gray ? pal.muted : pal.dark ? '#ffb44d' : 'var(--dash-error)' }}>
          {good ? <i className='ri-checkbox-circle-line' aria-hidden /> : <Ic d={P.warn} size={13} />}
          {e.failedOver ? L.failed : L.state[e.state]}
        </Box>
        <ButtonBase onClick={ev => { ev.stopPropagation(); onSelect(); onRunbook?.() }} data-testid={'drcard-runbook-' + e.group.id}
          sx={{ ml: 'auto', border: '1px solid var(--dash-control)', borderRadius: '5px', height: controlHeight, px: '10px', gap: '8px', fontSize: 13, fontWeight: 630 }}>
          {onRunbook && e.group.id !== '_ungrouped' ? L.runbook : L.panel}<Ic d={P.down} size={14} />
        </ButtonBase>
      </Box>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: '12px', px: '14px', minHeight: 44, color: pal.muted, fontSize: 13, flexWrap: 'wrap' }}>
        <Tooltip arrow placement='bottom-start' title={<VmTip e={e} L={L} ko={ko} />}>
          <Box data-testid={'drcard-vms-' + e.group.id} sx={{ mr: 'auto', color: 'var(--dash-ink)', fontWeight: 700 }}>{vmLine(e.group, L)}</Box>
        </Tooltip>
        <span>{good ? L.rpo + ' ' + (rpo ?? L.never) : rpoPill(e, L, ko)}</span>
        <span>{L.lastSync} · {last ? L.ago(last) : L.never}</span>
      </Box>
      <Box sx={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) minmax(76px,19%) minmax(0,1fr)', gap: dashboardGap, px: '12px', pb: '13px',
        '@container (max-width: 400px)': { gridTemplateColumns: 'minmax(0,1fr)' } }}>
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

// ── 행 상세: DR 세부 정보 ────────────────────────────────────────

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
      sx={{ width: '100%', minHeight: 50, display: 'flex', alignItems: 'center', gap: '12px', textAlign: 'left',
        bgcolor: pal.dark ? pal.card : off ? 'var(--dash-alt)' : 'transparent', borderBottom: '1px solid ' + pal.line,
        color: off ? pal.muted : 'var(--dash-blue)', px: '14px', py: '4px', justifyContent: 'flex-start',
        '&:hover': { bgcolor: 'var(--dash-hover)' }, '&:focus-visible': { outline: '2px solid currentColor', outlineOffset: -2 } }}>
      <Ic d={icon} size={20} color={pal.dark ? color : 'currentColor'} />
      <Box sx={{ minWidth: 0 }}>
        <Typography sx={{ fontSize: 14, lineHeight: '20px', fontWeight: 670 }}>{title}</Typography>
        <Typography sx={{ fontSize: 13, lineHeight: '19px', color: pal.muted }}>{a.desc}</Typography>
        {a.note && <Typography role='status' data-testid={`${tid}-note`} sx={{ fontSize: 13, fontWeight: 600, mt: 0.25, color: a.note.ok ? 'var(--dash-good)' : 'var(--dash-error)' }}>{a.note.text}</Typography>}
      </Box>
      <Box sx={{ ml: 'auto', color: pal.muted, display: 'flex' }}><Ic d={P.right} /></Box>
    </ButtonBase>
  )
}

/** MOAVI: 목록 행의 동작 칸 — 테스트 전환 · 계획 전환(또는 되돌리기) · 지금 동기화를 행에서 바로. 설명은 풀이(툴팁)로, 결과 한 줄은 단추 아래 */
export function DrRowActions({ actions, failedOver, ko }: { actions: DrCardActions; failedOver?: boolean; ko: boolean }) {
  const L = text(ko)
  const items: [string, string, DrCardAction, string][] = [
    ['test', 'ri-flask-line', actions.test, L.test],
    ['planned', 'ri-calendar-check-line', actions.planned, actions.plannedTitle ?? L.planned],
    ...(failedOver ? [] : [['sync', 'ri-refresh-line', actions.sync, L.sync] as [string, string, DrCardAction, string]])
  ]
  const notes = items.filter(([, , a]) => a.note)
  return (
    <Box onClick={e => e.stopPropagation()} onKeyDown={e => e.stopPropagation()} sx={{ display: 'grid', gap: 0.25 }}>
      <Box sx={{ display: 'flex', gap: 0.5, flexWrap: 'nowrap', alignItems: 'center' }}>
        {items.map(([k, icon, a, title]) => {
          const off = !a.onClick || !!a.busy
          return (
            <Tooltip key={k} title={a.desc} arrow>
              <span>
                <Button size='small' variant='outlined' disabled={off} onClick={a.onClick} data-testid={'drcards-act-' + k} aria-busy={!!a.busy}
                  startIcon={<i className={a.busy ? 'ri-loader-4-line animate-spin' : icon} aria-hidden />}
                  // MOAVI: 못 누르는 단추도 글자는 읽히게 (다크에서 거의 안 보였음) — 점선 테두리로 구분
                  sx={{ whiteSpace: 'nowrap', textTransform: 'none', '&.Mui-disabled': { color: 'text.secondary', borderStyle: 'dashed', borderColor: 'divider', opacity: 0.85 } }}>
                  {title}
                  <Box component='span' sx={{ position: 'absolute', width: '1px', height: '1px', overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap' }}> — {a.desc}</Box>
                </Button>
              </span>
            </Tooltip>
          )
        })}
      </Box>
      {notes.map(([k, , a]) => (
        <Typography key={k} role='status' data-testid={`drcards-act-${k}-note`} sx={{ fontSize: 12, fontWeight: 600, color: a.note!.ok ? 'var(--dash-good)' : 'var(--dash-error)', whiteSpace: 'normal' }}>{a.note!.text}</Typography>
      ))}
    </Box>
  )
}

export function bandwidthLog(samples: DrCardBw[]) {
  const pts = samples.map(s => ({ t: Date.parse(s.at), v: Math.max(0, Number(s.bps) || 0) }))
    .filter(p => Number.isFinite(p.t)).sort((a, b) => a.t - b.t)
  if (!pts.length) return null
  const last = pts[pts.length - 1]
  return { start: pts[0].t, end: last.t, rate: last.v }
}

type ReadErrors = { snapshotFailed?: boolean; bandwidthFailed?: boolean }

export function RecentSnapshots({ ko, snaps, snapshotFailed }: {
  ko: boolean; snaps: DrCardSnap[] | null; snapshotFailed?: boolean
}) {
  const pal = usePal()
  const L = text(ko)
  const fmt = (iso: string) => new Date(iso).toLocaleString(ko ? 'ko-KR' : 'en-US', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
  const t = useTranslations('dashboardDisplay')
  return <Box component='details' sx={cardStyle}>
    <Box component='summary' sx={{ ...headingStyle, minHeight: 48, cursor: 'pointer' }}>
      <i className='ri-camera-line' aria-hidden />{L.snaps}
      {snaps?.[0] && <small>{fmt(snaps[0].at)}</small>}
      <i className='ri-arrow-down-s-line' aria-hidden style={{ marginLeft: 'auto' }} />
    </Box>
      <Box data-testid='drcards-snaps' sx={{ fontSize: 13 }}>
        {snapshotFailed ? <Box role='status' sx={{ p: '14px', color: pal.muted }}>{t('snapshotError')}</Box>
          : snaps == null ? <Box role='status' aria-busy sx={{ p: '14px' }}>{t('snapshotLoading')}</Box>
          : !snaps.length ? <Box data-empty-snapshots role='status' sx={{ p: '12px 14px', color: pal.muted }}>{t('snapshotEmpty')}</Box>
          : snaps.slice(0, 3).map((s, i) => (
            <Box key={s.at + i} sx={{ display: 'flex', alignItems: 'center', gap: '10px', minHeight: 55, px: '14px', py: '6px',
              borderTop: i ? '1px solid ' + pal.line : 0 }}>
              <Box component='time' sx={{ color: pal.muted, flexShrink: 0 }}>{fmt(s.at)}</Box>
              <Box sx={{ whiteSpace: 'nowrap', color: s.ok ? 'var(--dash-good)' : 'var(--dash-error)', fontWeight: 650 }}>
                <i className={s.ok ? 'ri-checkbox-circle-line' : 'ri-error-warning-line'} aria-hidden /> {s.ok ? L.okBadge : L.failBadge}
              </Box>
              <span>{s.text}</span>
            </Box>
          ))}
      </Box>
  </Box>
}

function DetailPanel({ embedded, headActions, e, tab, onTab, actions, snaps, bw, details, L, ko, pal, snapshotFailed, bandwidthFailed }: ReadErrors & {
  embedded?: boolean; headActions?: boolean; e: DrCardEntry | null; tab: 'run' | 'detail'; onTab: (t: 'run' | 'detail') => void
  actions: DrCardActions | null
  snaps: DrCardSnap[] | null; bw: DrCardBw[] | null; details?: ReactNode; L: T; ko: boolean; pal: Pal
}) {
  const t = useTranslations('dashboardDisplay')
  const clock = useDashboardClock()
  const log = bandwidthLog(bw ?? [])
  const dates = !!log && new Date(log.start).toDateString() !== new Date(log.end).toDateString()
  const panel = { ...cardStyle, bgcolor: pal.panel, overflowWrap: 'anywhere' }
  // MOAVI: 목록 안에 펼칠 때(embedded)는 동작이 행의 단추로 나가 있으므로 탭 없이 상세 + 대역폭 기록만
  if (embedded) tab = 'detail'
  const run = !!e && tab === 'run' && !!actions
  const bwLine = (
    <Box data-testid='drcards-bw' sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '10px', px: '14px', minHeight: 45, fontSize: 13, borderTop: embedded ? '1px solid ' + pal.line : 0 }}>
      <b><i className='ri-pulse-line' aria-hidden /> {L.bw}</b>
      {bandwidthFailed ? <span role='status'>{t('bandwidthError')}</span> : bw == null ? <Skeleton width='50%' /> : !log ? L.noBw : <>
        <Box component='span' sx={{ color: pal.muted }}>{clock(log.start, dates)} → {clock(log.end, dates)}</Box>
        {' '}<Box component='b' sx={{ ml: 'auto', fontSize: 14 }}>{srRate(log.rate)}</Box>
      </>}
    </Box>
  )
  return (
    <Box sx={{ display: 'grid', gap: dashboardGap, gridTemplateColumns: 'minmax(0,1fr)' }}>
    <Box data-testid='drcards-panel' sx={panel}>
      <Box sx={{ ...headingStyle, minHeight: 48 }}><i className='ri-stack-line' aria-hidden />{L.panel}{e ? ' · ' + e.group.name : ''}
        {/* MOAVI: 구성도 보기에는 행이 없으므로 동작 단추를 상세 제목 줄 오른쪽에 */}
        {headActions && e && actions && <Box sx={{ ml: 'auto' }}><DrRowActions actions={actions} failedOver={e.failedOver} ko={ko} /></Box>}
      </Box>
      {!embedded && <Box sx={{ display: 'flex', px: '6px', borderBottom: '1px solid ' + pal.line }}>
        {(['run', 'detail'] as const).map(t => (
          <ButtonBase key={t} onClick={() => onTab(t)} aria-pressed={tab === t} data-testid={`drcards-tab-${t}`}
            sx={{ height: 39, px: '14px', fontSize: 14, fontWeight: 650, color: tab === t ? 'var(--dash-blue)' : pal.muted,
              borderBottom: '3px solid', borderColor: tab === t ? 'var(--dash-accent)' : 'transparent' }}>
            {t === 'run' ? L.run : L.detail}
          </ButtonBase>
        ))}
      </Box>}
      {!e && <Typography sx={{ fontSize: '0.8125rem', color: pal.muted, py: 2 }}>{L.pick}</Typography>}
      {run && actions && (
        <>
          <ActionCard icon={P.flask} color='#a78bfa' title={L.test} a={actions.test} tid='drcards-act-test' pal={pal} />
          <ActionCard icon={P.cal} color='#3ddc97' title={actions.plannedTitle ?? L.planned} a={actions.planned} tid='drcards-act-planned' pal={pal} />
          {!e.failedOver && <ActionCard icon={P.sync} color='#5aa2ff' title={L.sync} a={actions.sync} tid='drcards-act-sync' pal={pal} />}

          {bwLine}
        </>
      )}
      {e && tab === 'detail' && (
        <Box data-testid='drcards-detail' sx={{ p: '14px', display: 'flex', flexDirection: 'column', gap: 1.5 }}>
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
      {e && embedded && bwLine}
    </Box>
    {run && !embedded && <RecentSnapshots ko={ko} snaps={snaps} snapshotFailed={snapshotFailed} />}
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

export function ClusterDetails({ entry, ko, panelTab, onPanelTab, actions, snapshots, bandwidth, details, headActions, ...errors }: ReadErrors &
  Pick<MoaviDrCardsProps, 'ko' | 'panelTab' | 'onPanelTab' | 'actions' | 'snapshots' | 'bandwidth' | 'details'> & { entry: DrCardEntry; headActions?: boolean }) {
  const pal = usePal()
  return <DetailPanel embedded headActions={headActions} {...errors} e={entry} tab={panelTab} onTab={onPanelTab} actions={actions(entry)} snaps={snapshots} bw={bandwidth} details={details} L={text(ko)} ko={ko} pal={pal} />
}

export default function MoaviDrCards({ models, ko, view, onView, selected, onSelect, panelTab, onPanelTab, actions, snapshots, bandwidth, details, onRunbook }: MoaviDrCardsProps) {
  const L = text(ko)
  const pal = usePal()
  const entries = useMemo(() => cardEntries(models), [models])
  const style = useDashboardStyle()
  const cur = entries.find(e => e.key === selected) ?? entries[0] ?? null

  return (
    <Box sx={{ ...style, display: 'grid', gap: dashboardGap, gridTemplateColumns: { xs: '1fr', lg: 'minmax(0, 1fr) 454px' }, alignItems: 'start' }} data-testid='drcards'>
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
