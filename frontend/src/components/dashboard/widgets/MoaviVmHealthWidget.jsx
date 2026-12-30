'use client'

// MOAVI 'VM 상태 현황' 위젯 — 관제판 (한국어·영문). VM 상태 감시는 이 위젯 하나로 (별도 메뉴 없음)
//  보기 두 가지 — 위젯 크기로 자동(가로 720px·세로 400px 이상이면 관제판), ⊞ 버튼으로 고정 가능(위젯 설정 view)
//   관제판: 정상률 링·상태별 대수·시계 / 클러스터 → 노드(CPU·메모리) → VM 칸(이름·VMID·IP·CPU·메모리, 이상 VM 은 상태·경과)
//           넓으면(1000px+) 오른쪽에 이상 VM 카드·최근 기록, 좁으면 이상 VM 카드를 위로
//   색 칸:  큰 숫자 카드 · 노드 카드 격자(VM 색 칸) · [이상 VM]/[최근 기록]
//  관제 모드: 관제판을 전체 화면으로 (상황실 모니터)
//  표시할 VM: 전체 / 선택한 VM 만 / 선택한 VM 빼고 — 위젯 설정 vmFilter (사용자·대시보드마다). 경보·메일은 전체 기준
//  VM 을 누르면 VM 창(MoaviVmMaintDialog): 상태·사유·IP, 점검 중 표시(자동 해제·없음)·점검 끝·감시 끄기, 인벤토리에서 열기
//  ⚙ 게스트 에이전트 확인 주기(분)·응답 없음 의심 기준(분, 에이전트 없는 VM) — 설정 관리 권한만
//  데이터: /api/v1/moavi/vm-health?all=1 (서버 감시 결과 + IP 색인 — PVE 를 부르지 않음, 30초마다)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/dashboard/widgets/ 로 복사합니다. 수정은 moavi/overlay 에서.

import React, { useEffect, useMemo, useState } from 'react'

import { useLocale } from 'next-intl'
import {
  Box, Dialog, IconButton, LinearProgress, MenuItem, Popover, TextField, Tooltip, Typography, alpha, useTheme,
} from '@mui/material'

import { useSWRFetch } from '@/hooks/useSWRFetch'
import {
  MOAVI_VM_COLORS, VM_HEALTH_URL, moaviCauseText, moaviElapsed, moaviHealthText, moaviIsOn, moaviIsProblem, moaviNormalizeVmFilter,
  moaviProblemSince, moaviProblemState, moaviStatusText, moaviViewState, moaviVmFilterPass,
} from '@/components/moavi/moaviVmHealth'
import {
  RAIL_MIN_W, moaviBoardGroups, moaviBoardMode, moaviCounts, moaviCpuPct, moaviHealthPct, moaviPct,
} from '@/components/moavi/moaviVmBoard'
import MoaviVmMaintDialog from '@/components/moavi/MoaviVmMaintDialog'
import MoaviVmPickDialog from '@/components/moavi/MoaviVmPickDialog'

import { widgetColors } from './themeColors'

const T = {
  ko: { ok: '정상 운영', bad: '비정상', warn: '주의', admin: '관리자 종료', maint: '점검 중', unit: '대', off: '꺼짐', offSub: n => `그 외 꺼짐 ${n}대`, none: '이상 VM 없음 — 모든 VM 이 정상 운영 중입니다',
    allOk: '모두 정상', problems: n => `이상 ${n}대`, total: n => `전체 ${n}대`, health: '정상률', shown: (a, b) => `표시 ${a} / ${b}대`,
    state: '상태', vm: 'VM', node: '노드', at: '발생', elapsed: '경과', load: 'VM 상태를 불러오지 못했습니다', last: '확인',
    tabProblems: '이상 VM', tabEvents: '최근 기록', noEvents: '기록이 없습니다', what: '내용', by: '작업자', when: '시각',
    suspect: '응답 없음 의심 기준 (에이전트 없는 VM)', agentEvery: '게스트 에이전트 확인 주기', minutes: '분', errors: n => `연결 ${n}곳 확인 실패`,
    viewBoard: '관제판으로 보기', viewTiles: '색 칸으로 보기', viewAuto: '크기에 맞춰 자동', pick: '표시할 VM', full: '관제 모드 (전체 화면)', close: '닫기', settings: '감시 설정',
    nodes: n => `노드 ${n}`, vms: n => `VM ${n}`, nodeOk: '모두 정상', noAgent: '에이전트 없음', ipWait: 'IP 확인 중', staleIp: '마지막으로 알던 IP (지금 확인 안 됨)',
    cpu: 'CPU', mem: '메모리', since: t => `${t}부터`, boardTitle: 'VM 관제',
    kind: { 'unexpected-stop': '예기치 않은 종료', 'admin-stop': '관리자 종료', started: '시작', 'hang-suspect': '응답 없음 의심', unresponsive: '응답 없음', recovered: '회복', 'unexpected-restart': '예기치 않은 재시작', restarted: '관리자 재시작' } },
  en: { ok: 'Running', bad: 'Abnormal', warn: 'Warning', admin: 'Admin stop', maint: 'Maintenance', unit: '', off: 'Off', offSub: n => `+${n} off`, none: 'No problem VMs — all VMs are running normally',
    allOk: 'All normal', problems: n => `${n} problem${n === 1 ? '' : 's'}`, total: n => `${n} VMs`, health: 'Healthy', shown: (a, b) => `Showing ${a} of ${b}`,
    state: 'State', vm: 'VM', node: 'Node', at: 'Since', elapsed: 'For', load: 'Failed to load VM health', last: 'Checked',
    tabProblems: 'Problems', tabEvents: 'History', noEvents: 'No records', what: 'Event', by: 'By', when: 'Time',
    suspect: 'Possibly hung after (VMs without agent)', agentEvery: 'Guest agent check every', minutes: 'min', errors: n => `${n} connection(s) failed`,
    viewBoard: 'Board view', viewTiles: 'Tile view', viewAuto: 'Fit to size', pick: 'VMs to show', full: 'Watch mode (full screen)', close: 'Close', settings: 'Monitoring settings',
    nodes: n => `${n} node${n === 1 ? '' : 's'}`, vms: n => `${n} VM${n === 1 ? '' : 's'}`, nodeOk: 'All normal', noAgent: 'No agent', ipWait: 'Checking IP', staleIp: 'Last known IP (not confirmed now)',
    cpu: 'CPU', mem: 'Memory', since: t => `since ${t}`, boardTitle: 'VM watch',
    kind: { 'unexpected-stop': 'Unexpected stop', 'admin-stop': 'Admin stop', started: 'Started', 'hang-suspect': 'Possibly hung', unresponsive: 'Not responding', recovered: 'Recovered', 'unexpected-restart': 'Unexpected restart', restarted: 'Admin restart' } },
}

const BLINK = { '@keyframes moaviBlink': { '0%,100%': { opacity: 1 }, '50%': { opacity: 0.35 } }, animation: 'moaviBlink 1.2s ease-in-out infinite', '@media (prefers-reduced-motion: reduce)': { animation: 'none' } }
const MONO = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace'
const TABLE = {
  width: '100%', borderCollapse: 'collapse', fontSize: '0.72rem',
  '& td, & th': { py: 0.4, px: 0.5, textAlign: 'left', whiteSpace: 'nowrap' },
  '& th': { fontSize: '0.65rem', color: 'text.secondary', fontWeight: 700, position: 'sticky', top: 0, bgcolor: 'background.paper' },
}

/** 요소 크기 — [ref 콜백, { w, h }]. 요소가 생길 때 측정을 검 (ResizeObserver 가 없으면 0 → 설정한 보기 또는 색 칸) */
function useSize() {
  const [el, setEl] = useState(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  useEffect(() => {
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(([e]) => {
      const r = e.contentRect
      setSize(s => (Math.abs(s.w - r.width) < 4 && Math.abs(s.h - r.height) < 4 ? s : { w: Math.round(r.width), h: Math.round(r.height) }))
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [el])
  return [setEl, size]
}

function Clock({ en }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [])
  const d = new Date(now)
  return (
    <Box sx={{ textAlign: 'right', lineHeight: 1.15, flexShrink: 0 }}>
      <Typography sx={{ fontSize: '1.25rem', fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
        {d.toLocaleTimeString(en ? 'en-US' : 'ko-KR', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })}
      </Typography>
      <Typography sx={{ fontSize: '0.7rem', color: 'text.secondary' }}>
        {d.toLocaleDateString(en ? 'en-US' : 'ko-KR', { month: 'long', day: 'numeric', weekday: 'short' })}
      </Typography>
    </Box>
  )
}

/** 정상률 링 — 상태별 비율 조각 + 가운데 정상률 */
function Ring({ k, pct, size = 64, L }) {
  const r = 26
  const C = 2 * Math.PI * r
  const parts = [
    [k.ok, MOAVI_VM_COLORS.running], [k.bad, MOAVI_VM_COLORS.unresponsive], [k.suspect, MOAVI_VM_COLORS['hang-suspect']],
    [k.admin + k.off, MOAVI_VM_COLORS['admin-stop']], [k.maint, MOAVI_VM_COLORS.maintenance],
  ].filter(([n]) => n > 0)
  const sum = parts.reduce((s, [n]) => s + n, 0) || 1
  let off = 0
  return (
    <Box component='svg' viewBox='0 0 64 64' sx={{ width: size, height: size, flexShrink: 0 }} role='img' aria-label={`${L.health} ${pct ?? '—'}%`}>
      <circle cx='32' cy='32' r={r} fill='none' stroke='currentColor' strokeOpacity='0.12' strokeWidth='8' />
      {parts.map(([n, color], i) => {
        const len = (n / sum) * C
        const el = <circle key={i} cx='32' cy='32' r={r} fill='none' stroke={color} strokeWidth='8' strokeDasharray={`${len} ${C - len}`} strokeDashoffset={-off} transform='rotate(-90 32 32)' />
        off += len
        return el
      })}
      <text x='32' y='35' textAnchor='middle' fontSize='12' fontWeight='700' fill='currentColor'>{pct == null ? '—' : `${Math.round(pct)}%`}</text>
    </Box>
  )
}

function Lamp({ label, value, color, blink, c, unit, sub, icon }) {
  const hot = value && (blink || color === MOAVI_VM_COLORS['hang-suspect'])
  return (
    <Box sx={{ flex: '1 1 0', minWidth: 0, px: 1.25, py: 0.75, borderRadius: 1.5, bgcolor: 'transparent', border: 0 /* MOAVI: 상태는 숫자·아이콘 색으로만 */ }}>
      <Typography noWrap sx={{ fontSize: '0.72rem', fontWeight: 700, color: hot ? color : 'text.secondary', display: 'flex', alignItems: 'center', gap: 0.5 }}>
        {icon && <i className={icon} style={{ fontSize: 14 }} />}{label}
      </Typography>
      <Typography noWrap sx={{ fontSize: '1.7rem', fontWeight: 800, lineHeight: 1.1, color: value ? color : 'text.disabled', fontVariantNumeric: 'tabular-nums', ...(blink && value ? BLINK : {}) }}>
        {value}<span style={{ fontSize: '0.8rem', fontWeight: 600, marginLeft: 2 }}>{unit}</span>
      </Typography>
      {sub ? <Typography noWrap title={sub} sx={{ fontSize: '0.66rem', fontWeight: 600, color, lineHeight: 1.2 }}>{sub}</Typography> : null}
    </Box>
  )
}

function Tab({ on, onClick, children, count, color }) {
  return (
    <Box component='button' type='button' onClick={onClick}
      sx={{ border: 0, bgcolor: 'transparent', cursor: 'pointer', px: 0.75, py: 0.4, fontSize: '0.75rem', fontWeight: 700, color: on ? 'text.primary' : 'text.secondary',
        borderBottom: '2px solid', borderColor: on ? 'primary.main' : 'transparent' }}>
      {children}{count ? <span style={{ marginLeft: 4, color }}>{count}</span> : null}
    </Box>
  )
}

function Bar({ pct, color, label }) {
  return (
    <Box title={pct == null ? undefined : `${label} ${pct}%`} sx={{ flex: 1, height: 4, borderRadius: 2, bgcolor: 'action.hover', overflow: 'hidden' }}>
      {pct != null && <Box sx={{ width: `${Math.max(pct, 2)}%`, height: '100%', bgcolor: color }} />}
    </Box>
  )
}

const loadColor = (pct, base) => (pct == null ? base : pct >= 90 ? MOAVI_VM_COLORS['unexpected-stop'] : pct >= 70 ? MOAVI_VM_COLORS['hang-suspect'] : base)

/** 관제판 VM 칸 */
function VmChip({ v, onClick, en, L, now }) {
  const s = moaviViewState(v)
  const color = MOAVI_VM_COLORS[s] || MOAVI_VM_COLORS.stopped
  const problem = moaviIsProblem(v)
  const on = moaviIsOn(v)
  const ps = moaviProblemState(v)
  const cpu = on ? moaviCpuPct(v.cpu) : null
  const mem = on ? moaviPct(v.mem, v.maxmem) : null
  const ipText = v.ip || (on ? (v.type === 'qemu' && v.agentOn === false ? L.noAgent : L.ipWait) : '—')
  const status = problem
    ? `${moaviStatusText(ps, en)} · ${ps === 'unexpected-restart' ? (en ? `${moaviElapsed(moaviProblemSince(v), en, now)} ago` : moaviElapsed(moaviProblemSince(v), en, now).replace('째', ' 전')) : moaviElapsed(moaviProblemSince(v), en, now)}`
    : !on || v.maintenance ? `${moaviStatusText(s, en)}${v.state === 'admin-stop' && v.by ? ` · ${v.by}` : ''}` : ''
  return (
    <Tooltip title={<Box sx={{ fontSize: '0.75rem' }}><b>{v.name}</b> ({v.vmid}) · {v.node}{v.ip ? <> · {v.ip}</> : null}<br />{moaviHealthText(v, en) || moaviStatusText(s, en)}{cpu != null ? <><br />{L.cpu} {cpu}% · {L.mem} {mem ?? '—'}%</> : null}</Box>} placement='top' arrow disableInteractive>
      <Box component='button' type='button' onClick={onClick} aria-label={`${v.name} (${v.vmid})`}
        sx={{
          textAlign: 'left', font: 'inherit', cursor: 'pointer', minWidth: 0, p: '4px 7px 5px', borderRadius: '0 4px 4px 0',
          border: '1px solid', borderColor: problem ? alpha(color, 0.55) : 'divider', borderLeft: `3px solid ${color}`,
          bgcolor: problem ? alpha(color, 0.1) : 'background.paper', color: 'text.primary', opacity: !on && !problem && !v.maintenance ? 0.6 : 1,
          '&:hover': { borderColor: alpha(color, 0.8) }, '&:focus-visible': { outline: `2px solid ${color}`, outlineOffset: 1 },
        }}>
        <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 0.5, minWidth: 0 }}>
          <Typography component='span' noWrap sx={{ fontSize: '0.78rem', fontWeight: 700, minWidth: 0, color: problem ? color : 'inherit', ...(problem && (ps === 'unexpected-stop' || ps === 'unresponsive') ? BLINK : {}) }}>{v.name}</Typography>
          <Typography component='span' sx={{ fontSize: '0.66rem', color: 'text.secondary', ml: 'auto', flexShrink: 0 }}>{v.vmid}</Typography>
        </Box>
        <Typography noWrap title={v.ipStale ? L.staleIp : undefined} sx={{ fontFamily: v.ip ? MONO : undefined, fontSize: '0.68rem', color: v.ip && !v.ipStale ? 'text.secondary' : 'text.disabled', mt: '1px' }}>{ipText}</Typography>
        {status ? (
          <Typography noWrap sx={{ fontSize: '0.66rem', fontWeight: problem ? 700 : 500, color: problem ? color : 'text.secondary', mt: '2px' }}>{status}</Typography>
        ) : (
          <Box sx={{ display: 'flex', gap: 0.5, mt: '4px' }}>
            <Bar pct={cpu} color={loadColor(cpu, MOAVI_VM_COLORS.running)} label={L.cpu} />
            <Bar pct={mem} color={loadColor(mem, '#378ADD')} label={L.mem} />
          </Box>
        )}
      </Box>
    </Tooltip>
  )
}

function ProblemCard({ v, onClick, en, L, now }) {
  const ps = moaviProblemState(v)
  const color = MOAVI_VM_COLORS[ps]
  const since = moaviProblemSince(v)
  return (
    <Box component='button' type='button' onClick={onClick}
      sx={{ textAlign: 'left', font: 'inherit', cursor: 'pointer', width: '100%', p: '8px 10px', border: '1px solid', borderColor: alpha(color, 0.5), borderLeft: `4px solid ${color}`, borderRadius: '0 6px 6px 0', bgcolor: alpha(color, 0.1), color: 'text.primary' }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
        <Box component='span' sx={{ px: 0.75, py: 0.1, borderRadius: 0.5, bgcolor: color, color: '#fff', fontWeight: 700, fontSize: '0.68rem' }}>{moaviStatusText(ps, en)}</Box>
        <Typography sx={{ ml: 'auto', fontSize: '1rem', fontWeight: 800, color, fontVariantNumeric: 'tabular-nums' }}>
          {ps === 'unexpected-restart' ? (en ? `${moaviElapsed(since, en, now)} ago` : moaviElapsed(since, en, now).replace('째', ' 전')) : moaviElapsed(since, en, now)}
        </Typography>
      </Box>
      <Typography noWrap sx={{ fontSize: '0.88rem', fontWeight: 700, mt: 0.5 }}>{v.name} <span style={{ fontWeight: 400, color: 'var(--mui-palette-text-secondary)' }}>({v.vmid})</span></Typography>
      <Typography noWrap sx={{ fontSize: '0.72rem', color: 'text.secondary' }}>{v.cluster} · {v.node}{since ? ` · ${L.since(new Date(since).toLocaleTimeString(en ? 'en-US' : 'ko-KR', { hour: '2-digit', minute: '2-digit' }))}` : ''}</Typography>
      {v.ip && <Typography noWrap sx={{ fontFamily: MONO, fontSize: '0.72rem', color: 'text.secondary' }}>{v.ip}</Typography>}
    </Box>
  )
}

function EventsList({ events, vms, onSelect, en, L, limit = 30 }) {
  if (!events?.length) return <Typography sx={{ py: 0.75, fontSize: '0.75rem', color: 'text.secondary' }}>{L.noEvents}</Typography>
  const mdhm = ms => new Date(ms).toLocaleString(en ? 'en-US' : 'ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })
  return (
    <Box>
      {events.slice(0, limit).map((e, i) => {
        const col = e.kind === 'started' || e.kind === 'recovered' ? MOAVI_VM_COLORS.running : e.kind === 'restarted' ? MOAVI_VM_COLORS['admin-stop'] : MOAVI_VM_COLORS[e.kind] || 'inherit'
        const has = !!vms?.[e.key]
        const why = e.cause ? moaviCauseText(e.cause, en) : ''
        return (
          <Box key={`${e.key}-${e.at}-${i}`} onClick={() => has && onSelect(e.key)} title={why || undefined}
            sx={{ display: 'flex', gap: 0.75, alignItems: 'baseline', py: 0.35, borderTop: i ? '1px solid' : 0, borderColor: 'divider', fontSize: '0.72rem', cursor: has ? 'pointer' : 'default', '&:hover': has ? { bgcolor: 'action.hover' } : {} }}>
            <Box component='span' sx={{ color: 'text.secondary', fontVariantNumeric: 'tabular-nums', flexShrink: 0 }}>{mdhm(e.at)}</Box>
            <Box component='span' sx={{ color: col, fontWeight: 700, flexShrink: 0 }}>{L.kind[e.kind] || e.kind}</Box>
            <Box component='span' sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{e.name}{e.by ? ` · ${e.by}` : ''}</Box>
          </Box>
        )
      })}
    </Box>
  )
}

/** 관제판 */
function Board({ data, list, groups, problems, k, pct, width, onSelect, en, L, c }) {
  const now = Date.now()
  const rail = width >= RAIL_MIN_W
  const hm = ms => new Date(ms).toLocaleTimeString(en ? 'en-US' : 'ko-KR', { hour: '2-digit', minute: '2-digit' })
  const stat = (n, label, color, blink) => (
    <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 0.5 }}>
      <Typography sx={{ fontSize: '1.35rem', fontWeight: 800, lineHeight: 1, color: n ? color : 'text.disabled', fontVariantNumeric: 'tabular-nums', ...(blink && n ? BLINK : {}) }}>{n}</Typography>
      <Typography sx={{ fontSize: '0.74rem', color: n && blink ? color : 'text.secondary', fontWeight: 600 }}>{label}</Typography>
    </Box>
  )
  const problemCards = problems.length ? (
    <Box sx={{ display: 'grid', gap: 0.75, gridTemplateColumns: rail ? '1fr' : 'repeat(auto-fill, minmax(230px, 1fr))' }}>
      {problems.map(v => <ProblemCard key={v._k} v={v} onClick={() => onSelect(v._k)} en={en} L={L} now={now} />)}
    </Box>
  ) : (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, py: 0.5, fontSize: '0.8rem', color: 'text.secondary' }}>
      <i className='ri-checkbox-circle-fill' style={{ color: MOAVI_VM_COLORS.running, fontSize: 18 }} />{L.none}
    </Box>
  )

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.25, minHeight: 0, flex: 1 }}>
      {/* 요약 */}
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.75, pb: 1.25, borderBottom: '1px solid', borderColor: 'divider', flexWrap: 'wrap' }}>
        <Ring k={k} pct={pct} L={L} />
        <Box sx={{ minWidth: 0 }}>
          <Typography sx={{ fontSize: '0.72rem', color: 'text.secondary', fontWeight: 600 }}>{L.health} · {L.total(list.length)}{data?.lastRunAt ? ` · ${L.last} ${hm(data.lastRunAt)}` : ''}</Typography>
          <Box sx={{ display: 'flex', gap: 2, flexWrap: 'wrap', mt: 0.5 }}>
            {stat(k.ok, L.ok, MOAVI_VM_COLORS.running)}
            {stat(k.bad, L.bad, k.stop || !k.hung ? MOAVI_VM_COLORS['unexpected-stop'] : MOAVI_VM_COLORS.unresponsive, true)}
            {stat(k.warn, L.warn, MOAVI_VM_COLORS['hang-suspect'])}
            {stat(k.admin, L.admin, MOAVI_VM_COLORS['admin-stop'])}
            {k.off > 0 && stat(k.off, L.off, MOAVI_VM_COLORS['admin-stop'])}{/* MOAVI: 꺼진 VM 도 세어 합계가 전체와 맞게 */}
            {stat(k.maint, L.maint, MOAVI_VM_COLORS.maintenance)}
          </Box>
        </Box>
        <Box sx={{ flex: 1 }} />
        <Clock en={en} />
      </Box>

      {!rail && problems.length > 0 && problemCards}

      <Box sx={{ display: 'grid', gridTemplateColumns: rail ? 'minmax(0, 1fr) 250px' : 'minmax(0, 1fr)', gap: 1.5, minHeight: 0, flex: 1 }}>
        {/* 클러스터 → 노드 → VM */}
        <Box sx={{ overflowY: 'auto', minHeight: 0, pr: 0.5 }}>
          {groups.map(g => (
            <Box key={g.key} sx={{ mb: 1.5 }}>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, mb: 0.75 }}>
                <Box component='i' className='ri-building-2-line' sx={{ fontSize: 16, color: 'text.secondary' }} />
                <Typography sx={{ fontSize: '0.85rem', fontWeight: 800 }}>{g.cluster}</Typography>
                <Typography sx={{ fontSize: '0.72rem', color: 'text.secondary' }}>{L.nodes(g.nodes.length)} · {L.vms(g.vmCount)}</Typography>
                <Typography sx={{ ml: 'auto', fontSize: '0.72rem', fontWeight: 700, color: g.problems ? MOAVI_VM_COLORS.unresponsive : MOAVI_VM_COLORS.running }}>
                  {g.problems ? L.problems(g.problems) : L.nodeOk}
                </Typography>
              </Box>
              {g.nodes.map(n => {
                const u = n.usage
                const ncpu = u ? moaviCpuPct(u.cpu) : null
                const nmem = u ? moaviPct(u.mem, u.maxmem) : null
                return (
                  <Box key={n.key} sx={{ border: '1px solid', borderColor: n.problems ? alpha(MOAVI_VM_COLORS.unresponsive, 0.6) : 'divider', borderRadius: 1.5, p: 1, mb: 0.75, bgcolor: n.problems ? alpha(MOAVI_VM_COLORS.unresponsive, 0.03) : 'transparent' }}>
                    <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 0.75, mb: 0.75 }}>
                      <Typography sx={{ fontSize: '0.8rem', fontWeight: 800 }}>{n.node}</Typography>
                      <Typography sx={{ fontSize: '0.7rem', color: 'text.secondary' }}>{L.vms(n.vms.length)}</Typography>
                      {n.problems > 0 && <Typography sx={{ fontSize: '0.7rem', fontWeight: 700, color: MOAVI_VM_COLORS.unresponsive }}>{L.problems(n.problems)}</Typography>}
                      {u && u.status !== 'online' && <Typography sx={{ fontSize: '0.7rem', fontWeight: 700, color: MOAVI_VM_COLORS['unexpected-stop'] }}>{u.status}</Typography>}
                      {ncpu != null && (
                        <Typography sx={{ ml: 'auto', fontSize: '0.7rem', color: 'text.secondary', fontVariantNumeric: 'tabular-nums' }}>
                          {L.cpu} <b style={{ color: loadColor(ncpu, 'inherit') }}>{ncpu}%</b> · {L.mem} <b style={{ color: loadColor(nmem, 'inherit') }}>{nmem ?? '—'}%</b>
                        </Typography>
                      )}
                    </Box>
                    <Box sx={{ display: 'grid', gap: 0.5, gridTemplateColumns: 'repeat(auto-fill, minmax(132px, 1fr))' }}>
                      {n.vms.map(v => <VmChip key={v._k} v={v} onClick={() => onSelect(v._k)} en={en} L={L} now={now} />)}
                    </Box>
                  </Box>
                )
              })}
            </Box>
          ))}
        </Box>

        {/* 오른쪽: 이상 VM · 최근 기록 */}
        <Box sx={{ display: rail ? 'flex' : 'none', flexDirection: 'column', gap: 1, minHeight: 0, overflowY: 'auto' }}>
          <Typography sx={{ fontSize: '0.8rem', fontWeight: 800, color: problems.length ? MOAVI_VM_COLORS.unresponsive : 'text.secondary', display: 'flex', alignItems: 'center', gap: 0.5 }}>
            <i className='ri-alarm-warning-line' style={{ fontSize: 16 }} />{L.tabProblems} {problems.length || ''}
          </Typography>
          {problemCards}
          <Typography sx={{ fontSize: '0.8rem', fontWeight: 800, color: 'text.secondary', mt: 1, display: 'flex', alignItems: 'center', gap: 0.5 }}>
            <i className='ri-history-line' style={{ fontSize: 16 }} />{L.tabEvents}
          </Typography>
          <EventsList events={data?.events} vms={data?.vms} onSelect={onSelect} en={en} L={L} limit={20} />
        </Box>
      </Box>

      {!rail && (
        <Box sx={{ borderTop: '1px solid', borderColor: 'divider', pt: 0.75, maxHeight: 160, overflowY: 'auto', flexShrink: 0 }}>
          <Typography sx={{ fontSize: '0.75rem', fontWeight: 800, color: 'text.secondary', mb: 0.25 }}>{L.tabEvents}</Typography>
          <EventsList events={data?.events} vms={data?.vms} onSelect={onSelect} en={en} L={L} limit={10} />
        </Box>
      )}
    </Box>
  )
}

/** 색 칸 (작은 위젯) */
function Tiles({ data, groups, problems, k, onSelect, en, L, c }) {
  const [tab, setTab] = useState('problems')
  const now = Date.now()
  const hm = ms => new Date(ms).toLocaleTimeString(en ? 'en-US' : 'ko-KR', { hour: '2-digit', minute: '2-digit' })
  const nodes = groups.flatMap(g => g.nodes.map(n => ({ ...n, cluster: g.cluster })))
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1, minHeight: 0, flex: 1 }}>
      <Box sx={{ display: 'flex', gap: 0.75 }}>
        <Lamp label={L.ok} value={k.ok} color={MOAVI_VM_COLORS.running} c={c} unit={L.unit} icon='ri-checkbox-circle-line' />
        <Lamp label={L.bad} value={k.bad} color={k.stop || !k.hung ? MOAVI_VM_COLORS['unexpected-stop'] : MOAVI_VM_COLORS.unresponsive} blink c={c} unit={L.unit} icon='ri-error-warning-line'
          sub={k.stop && k.hung ? (en ? `stop ${k.stop} · hung ${k.hung}` : `종료 ${k.stop} · 무응답 ${k.hung}`) : ''} />
        <Lamp label={L.warn} value={k.warn} color={MOAVI_VM_COLORS['hang-suspect']} c={c} unit={L.unit} icon='ri-alert-line' />
        <Lamp label={L.admin} value={k.admin} color={MOAVI_VM_COLORS['admin-stop']} c={c} unit={L.unit} icon='ri-stop-circle-line' sub={k.off > 0 ? L.offSub(k.off) : ''} />
        <Lamp label={L.maint} value={k.maint} color={MOAVI_VM_COLORS.maintenance} c={c} unit={L.unit} icon='ri-tools-line' />
      </Box>

      <Box sx={{ flex: '1 1 50%', minHeight: 60, overflowY: 'auto', pr: 0.5, display: 'grid', gap: 0.75, gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', alignContent: 'start' }}>
        {nodes.map(n => (
          <Box key={n.key} sx={{ border: '1px solid', borderColor: n.problems ? alpha(MOAVI_VM_COLORS.unresponsive, 0.7) : 'divider', borderRadius: 1.5, p: 0.75, bgcolor: n.problems ? alpha(MOAVI_VM_COLORS.unresponsive, 0.06) : 'transparent' }}>
            <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 0.5, mb: 0.5 }}>
              <Typography noWrap title={n.cluster} sx={{ fontSize: '0.74rem', fontWeight: 800, minWidth: 0 }}>{n.node}</Typography>
              <Typography sx={{ ml: 'auto', fontSize: '0.66rem', fontWeight: n.problems ? 700 : 400, color: n.problems ? MOAVI_VM_COLORS.unresponsive : 'text.secondary', flexShrink: 0 }}>
                {n.problems ? L.problems(n.problems) : `${n.vms.length}${L.unit}`}
              </Typography>
            </Box>
            <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: '3px' }}>
              {n.vms.map(v => {
                const s = moaviViewState(v)
                const bad = moaviIsProblem(v)
                return (
                  <Tooltip key={v._k} title={<Box sx={{ fontSize: '0.75rem' }}><b>{v.name}</b> ({v.vmid}){v.ip ? ` · ${v.ip}` : ''}<br />{moaviHealthText(v, en) || moaviStatusText(s, en)}</Box>} placement='top' arrow disableInteractive>
                    <Box component='button' type='button' aria-label={`${v.name} (${v.vmid})`} onClick={() => onSelect(v._k)}
                      sx={{ width: 14, height: 14, p: 0, border: 0, cursor: 'pointer', borderRadius: '3px', bgcolor: MOAVI_VM_COLORS[s] || MOAVI_VM_COLORS.stopped, display: 'block',
                        outline: bad ? `2px solid ${alpha(MOAVI_VM_COLORS[s], 0.45)}` : 'none', ...(bad && (s === 'unexpected-stop' || s === 'unresponsive') ? BLINK : {}), '&:hover': { transform: 'scale(1.3)' } }} />
                  </Tooltip>
                )
              })}
            </Box>
          </Box>
        ))}
      </Box>

      <Box sx={{ flex: '0 1 auto', maxHeight: '42%', minHeight: 34, display: 'flex', flexDirection: 'column', borderTop: '1px solid', borderColor: 'divider' }}>
        <Box sx={{ display: 'flex', gap: 0.5 }}>
          <Tab on={tab === 'problems'} onClick={() => setTab('problems')} count={problems.length} color={k.bad ? MOAVI_VM_COLORS.unresponsive : MOAVI_VM_COLORS['hang-suspect']}>{L.tabProblems}</Tab>
          <Tab on={tab === 'events'} onClick={() => setTab('events')}>{L.tabEvents}</Tab>
        </Box>
        <Box sx={{ overflowY: 'auto', minHeight: 0 }}>
          {tab === 'problems' ? (
            !problems.length ? (
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, py: 0.75, fontSize: '0.75rem', color: 'text.secondary' }}>
                <i className='ri-checkbox-circle-fill' style={{ color: MOAVI_VM_COLORS.running, fontSize: 16 }} />{L.none}
              </Box>
            ) : (
              <Box component='table' sx={TABLE}>
                <thead><tr><th>{L.state}</th><th>{L.vm}</th><th>{L.node}</th><th>{L.at}</th><th>{L.elapsed}</th></tr></thead>
                <tbody>
                  {problems.map(v => {
                    const ps = moaviProblemState(v)
                    const col = MOAVI_VM_COLORS[ps]
                    const since = moaviProblemSince(v)
                    return (
                      <Box component='tr' key={v._k} onClick={() => onSelect(v._k)} title={moaviHealthText(v, en)} sx={{ cursor: 'pointer', borderTop: '1px solid', borderColor: 'divider', '&:hover': { bgcolor: c.surfaceHover } }}>
                        <td><Box component='span' sx={{ px: 0.6, py: 0.1, borderRadius: 0.5, bgcolor: col, color: '#fff', fontWeight: 700, fontSize: '0.66rem' }}>{moaviStatusText(ps, en)}</Box></td>
                        <td style={{ maxWidth: 160, overflow: 'hidden', textOverflow: 'ellipsis' }}><b>{v.name}</b> <span style={{ color: 'var(--mui-palette-text-secondary)' }}>({v.vmid})</span></td>
                        <td>{v.node}</td>
                        <td style={{ fontVariantNumeric: 'tabular-nums' }}>{since ? hm(since) : '—'}</td>
                        <td style={{ fontWeight: 700, color: col, fontVariantNumeric: 'tabular-nums' }}>{ps === 'unexpected-restart' ? (en ? `${moaviElapsed(since, en, now)} ago` : moaviElapsed(since, en, now).replace('째', ' 전')) : moaviElapsed(since, en, now)}</td>
                      </Box>
                    )
                  })}
                </tbody>
              </Box>
            )
          ) : (
            <EventsList events={data?.events} vms={data?.vms} onSelect={onSelect} en={en} L={L} limit={50} />
          )}
        </Box>
      </Box>
    </Box>
  )
}

/** 머리줄: 이상 대수 띠 · 표시 대수 · 버튼 */
function HeadBar({ k, shownOf, problems, mode, view, onView, onPick, onFull, filtered, cfgBtn, L }) {
  const bad = problems > 0
  const color = k.bad ? MOAVI_VM_COLORS['unexpected-stop'] : MOAVI_VM_COLORS['hang-suspect']
  const nextView = view === 'board' ? 'tiles' : view === 'tiles' ? 'auto' : 'board'
  const viewIcon = mode === 'board' ? 'ri-layout-grid-line' : 'ri-dashboard-3-line'
  const viewTip = nextView === 'board' ? L.viewBoard : nextView === 'tiles' ? L.viewTiles : L.viewAuto
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, px: 1.25, py: 0.4, borderRadius: 5, border: '1px solid',
        borderColor: bad ? alpha(color, 0.5) : alpha(MOAVI_VM_COLORS.running, 0.45), bgcolor: bad ? alpha(color, 0.12) : alpha(MOAVI_VM_COLORS.running, 0.1) }}>
        <Box sx={{ width: 9, height: 9, borderRadius: '50%', bgcolor: bad ? color : MOAVI_VM_COLORS.running, ...(k.bad ? BLINK : {}) }} />
        <Typography sx={{ fontSize: '0.85rem', fontWeight: 800, color: bad ? color : MOAVI_VM_COLORS.running }}>{bad ? L.problems(problems) : L.allOk}</Typography>
      </Box>
      {filtered && <Typography sx={{ fontSize: '0.72rem', color: 'text.secondary' }}>{L.shown(shownOf[0], shownOf[1])}</Typography>}
      <Box sx={{ flex: 1 }} />
      <Tooltip title={viewTip}><IconButton size='small' aria-label={viewTip} onClick={() => onView(nextView)}><i className={viewIcon} style={{ fontSize: 17 }} /></IconButton></Tooltip>
      <Tooltip title={L.pick}><IconButton size='small' aria-label={L.pick} onClick={onPick} color={filtered ? 'primary' : 'default'}><i className='ri-filter-3-line' style={{ fontSize: 17 }} /></IconButton></Tooltip>
      {onFull && <Tooltip title={L.full}><IconButton size='small' aria-label={L.full} onClick={onFull}><i className='ri-fullscreen-line' style={{ fontSize: 17 }} /></IconButton></Tooltip>}
      {cfgBtn}
    </Box>
  )
}

function MoaviVmHealthWidget({ config, onUpdateSettings }) {
  const en = useLocale() === 'en'
  const L = T[en ? 'en' : 'ko']
  const theme = useTheme()
  const c = widgetColors(theme.palette.mode === 'dark')
  const { data, error, isLoading, mutate } = useSWRFetch(`${VM_HEALTH_URL}?all=1`, { refreshInterval: 30_000 })
  const [selKey, setSelKey] = useState(null)
  const [cfgEl, setCfgEl] = useState(null)
  const [saving, setSaving] = useState(false)
  const [pickOpen, setPickOpen] = useState(false)
  const [full, setFull] = useState(false)
  // 위젯 설정을 저장할 수 없는 자리(미리 보기 등)에서도 바로 반영되게 화면 쪽에도 기억
  const [local, setLocal] = useState({})
  const settings = { ...(config?.settings || {}), ...local }
  const view = settings.view === 'board' || settings.view === 'tiles' ? settings.view : 'auto'
  const vmFilterSetting = settings.vmFilter
  const filter = useMemo(() => moaviNormalizeVmFilter(vmFilterSetting), [vmFilterSetting])
  const update = s => {
    setLocal(prev => ({ ...prev, ...s }))
    onUpdateSettings?.(s)
  }

  const [boxRef, size] = useSize()
  const mode = moaviBoardMode(view, size.w, size.h)
  const [fullRef, fullSize] = useSize()

  const derived = useMemo(() => {
    const pass = moaviVmFilterPass(filter)
    const all = Object.entries(data?.vms || {}).map(([key, v]) => ({ ...v, _k: key }))
    const list = all.filter(v => pass(v._k))
    const problems = list.filter(moaviIsProblem).sort((a, b) => {
      const ra = { unresponsive: 0, 'unexpected-stop': 1, 'hang-suspect': 2, 'unexpected-restart': 3 }
      return ra[moaviProblemState(a)] - ra[moaviProblemState(b)] || (moaviProblemSince(a) || 0) - (moaviProblemSince(b) || 0)
    })
    const k = moaviCounts(list)
    return { all, list, problems, k, pct: moaviHealthPct(k), groups: moaviBoardGroups(list, data?.nodes) }
  }, [data, filter])

  if (isLoading && !data) return <Box sx={{ p: 2 }}><LinearProgress /></Box>
  if (error || data?.error) return <Box sx={{ p: 2, fontSize: '0.8rem', color: 'text.secondary' }}>{L.load}</Box>

  const saveSettings = async body => {
    setSaving(true)
    try {
      await fetch(`${VM_HEALTH_URL}?action=settings`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      await mutate()
    } finally {
      setSaving(false)
      setCfgEl(null)
    }
  }

  const filtered = filter.mode !== 'all'
  const cfgBtn = data?.canSettings ? (
    <Tooltip title={`${L.settings} — ${L.agentEvery}: ${data.agentMinutes}${L.minutes} · ${L.suspect}: ${data.suspectMinutes}${L.minutes}`}>
      <IconButton size='small' aria-label={L.settings} onClick={e => setCfgEl(e.currentTarget)}><i className='ri-settings-3-line' style={{ fontSize: 17 }} /></IconButton>
    </Tooltip>
  ) : null
  const bodyProps = { data, list: derived.list, groups: derived.groups, problems: derived.problems, k: derived.k, pct: derived.pct, onSelect: setSelKey, en, L, c }
  const head = (onFull, m) => (
    <HeadBar k={derived.k} problems={derived.problems.length} shownOf={[derived.list.length, derived.all.length]} mode={m} view={view}
      onView={v => update({ view: v })} onPick={() => setPickOpen(true)} onFull={onFull} filtered={filtered} cfgBtn={cfgBtn} L={L} />
  )

  return (
    <Box sx={{ height: '100%', display: 'flex', flexDirection: 'column', gap: 1, p: 1.25, overflow: 'hidden' }}>
      {head(() => setFull(true), mode)}
      <Box ref={boxRef} sx={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
        {mode === 'board' ? <Board {...bodyProps} width={size.w} /> : <Tiles {...bodyProps} />}
      </Box>
      {data?.errors > 0 && <Typography sx={{ fontSize: '0.68rem', color: MOAVI_VM_COLORS['hang-suspect'] }}>{L.errors(data.errors)}</Typography>}

      <Popover open={!!cfgEl} anchorEl={cfgEl} onClose={() => setCfgEl(null)} anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }} transformOrigin={{ vertical: 'top', horizontal: 'right' }}>
        <Box sx={{ p: 1.5, width: 280, display: 'flex', flexDirection: 'column', gap: 1.5 }}>
          <TextField select size='small' fullWidth label={L.agentEvery} value={data?.agentMinutes || 3} disabled={saving} onChange={e => saveSettings({ agentMinutes: Number(e.target.value) })}>
            {[1, 2, 3, 5, 10, 15, 30].map(m => <MenuItem key={m} value={m}>{m} {L.minutes}</MenuItem>)}
          </TextField>
          <TextField select size='small' fullWidth label={L.suspect} value={data?.suspectMinutes || 5} disabled={saving} onChange={e => saveSettings({ suspectMinutes: Number(e.target.value) })}>
            {[2, 3, 5, 10, 15, 30, 60].map(m => <MenuItem key={m} value={m}>{m} {L.minutes}</MenuItem>)}
          </TextField>
        </Box>
      </Popover>

      {/* 관제 모드 — 전체 화면 관제판 */}
      <Dialog fullScreen open={full} onClose={() => setFull(false)}>
        <Box sx={{ height: '100%', display: 'flex', flexDirection: 'column', gap: 1, p: 2, bgcolor: 'background.default' }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            <i className='ri-pulse-ai-line' style={{ fontSize: 22, color: theme.palette.primary.main }} />
            <Typography sx={{ fontSize: '1.1rem', fontWeight: 800 }}>{L.boardTitle}</Typography>
            <Box sx={{ flex: 1 }}>{head(null, 'board')}</Box>
            <Tooltip title={L.close}><IconButton aria-label={L.close} onClick={() => setFull(false)}><i className='ri-close-line' /></IconButton></Tooltip>
          </Box>
          <Box ref={fullRef} sx={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
            {full && <Board {...bodyProps} width={fullSize.w || (typeof window !== 'undefined' ? window.innerWidth : 0)} />}
          </Box>
        </Box>
      </Dialog>

      <MoaviVmPickDialog open={pickOpen} vms={data?.vms} value={filter} onClose={() => setPickOpen(false)} onSave={f => { update({ vmFilter: f }); setPickOpen(false) }} />
      <MoaviVmMaintDialog vm={selKey ? data?.vms?.[selKey] : null} open={!!selKey && !!data?.vms?.[selKey]} onClose={() => setSelKey(null)} onChanged={() => mutate()} canEdit={!!data?.canEdit} />
    </Box>
  )
}

export default React.memo(MoaviVmHealthWidget)
