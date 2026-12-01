'use client'

// MOAVI 'VM 상태 현황' 위젯 — 관제 화면 형식 (한국어·영문). VM 상태 감시는 이 위젯 하나로 (별도 메뉴 없음)
//  ① 신호등 숫자: 정상 운영 · 비정상(예기치 않은 종료·응답 없음, 깜박임) · 주의(응답 없음 의심·예기치 않은 재시작) · 관리자 종료 · 점검 중
//  ② 상태 지도: 노드별 VM 칸 색 — 마우스를 올리면 사유, 누르면 VM 창
//  ③ [이상 VM] 상태 · VM · 노드 · 발생 시각 · 경과 시간('47분째') — 위험 먼저, 오래된 것 먼저 / [최근 기록] 종료·회복·응답 없음 기록
//  VM 창(MoaviVmMaintDialog): 상태·사유·경과, 점검 중 표시(자동 해제)·점검 끝·감시 끄기, 인벤토리에서 열기
//  ⚙ 게스트 에이전트 확인 주기(분)·응답 없음 의심 기준(분, 에이전트 없는 VM) — 설정 관리 권한만
//  데이터: /api/v1/moavi/vm-health?all=1 (서버 감시 결과 — PVE 를 부르지 않음, 30초마다)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/dashboard/widgets/ 로 복사합니다. 수정은 moavi/overlay 에서.

import React, { useMemo, useState } from 'react'

import { useLocale } from 'next-intl'
import { Box, IconButton, LinearProgress, MenuItem, Popover, TextField, Tooltip, Typography, useTheme } from '@mui/material'

import { useSWRFetch } from '@/hooks/useSWRFetch'
import {
  MOAVI_PROBLEM_RANK, MOAVI_VM_COLORS, VM_HEALTH_URL, moaviCauseText, moaviElapsed, moaviHealthText, moaviIsProblem, moaviProblemSince, moaviProblemState,
  moaviStatusText, moaviViewState,
} from '@/components/moavi/moaviVmHealth'
import MoaviVmMaintDialog from '@/components/moavi/MoaviVmMaintDialog'

import { widgetColors } from './themeColors'

const T = {
  ko: { ok: '정상 운영', bad: '비정상', warn: '주의', admin: '관리자 종료', maint: '점검 중', unit: '대', none: '이상 VM 없음 — 모든 VM 이 정상 운영 중입니다',
    state: '상태', vm: 'VM', node: '노드', at: '발생', elapsed: '경과', load: 'VM 상태를 불러오지 못했습니다', last: '확인',
    tabProblems: '이상 VM', tabEvents: '최근 기록', noEvents: '기록이 없습니다', what: '내용', by: '작업자', when: '시각',
    suspect: '응답 없음 의심 기준 (에이전트 없는 VM)', agentEvery: '게스트 에이전트 확인 주기', minutes: '분', errors: n => `연결 ${n}곳 확인 실패`,
    kind: { 'unexpected-stop': '예기치 않은 종료', 'admin-stop': '관리자 종료', started: '시작', 'hang-suspect': '응답 없음 의심', unresponsive: '응답 없음', recovered: '회복', 'unexpected-restart': '예기치 않은 재시작', restarted: '관리자 재시작' } },
  en: { ok: 'Running', bad: 'Abnormal', warn: 'Warning', admin: 'Admin stop', maint: 'Maintenance', unit: '', none: 'No problem VMs — all VMs are running normally',
    state: 'State', vm: 'VM', node: 'Node', at: 'Since', elapsed: 'For', load: 'Failed to load VM health', last: 'Checked',
    tabProblems: 'Problems', tabEvents: 'History', noEvents: 'No records', what: 'Event', by: 'By', when: 'Time',
    suspect: 'Possibly hung after (VMs without agent)', agentEvery: 'Guest agent check every', minutes: 'min', errors: n => `${n} connection(s) failed`,
    kind: { 'unexpected-stop': 'Unexpected stop', 'admin-stop': 'Admin stop', started: 'Started', 'hang-suspect': 'Possibly hung', unresponsive: 'Not responding', recovered: 'Recovered', 'unexpected-restart': 'Unexpected restart', restarted: 'Admin restart' } },
}

const BLINK = { '@keyframes moaviBlink': { '0%,100%': { opacity: 1 }, '50%': { opacity: 0.35 } }, animation: 'moaviBlink 1.2s ease-in-out infinite' }
const TABLE = {
  width: '100%', borderCollapse: 'collapse', fontSize: '0.72rem',
  '& td, & th': { py: 0.4, px: 0.5, textAlign: 'left', whiteSpace: 'nowrap' },
  '& th': { fontSize: '0.65rem', color: 'text.secondary', fontWeight: 700, position: 'sticky', top: 0, bgcolor: 'background.paper' },
}

function Lamp({ label, value, color, blink, c, unit, sub }) {
  return (
    <Box sx={{ flex: '1 1 0', minWidth: 0, px: 1, py: 0.6, borderRadius: 1, bgcolor: c.surfaceHover, borderLeft: `4px solid ${value ? color : c.border}` }}>
      <Typography noWrap sx={{ fontSize: '0.68rem', fontWeight: 700, color: 'text.secondary' }}>{label}</Typography>
      <Typography noWrap sx={{ fontSize: '1.25rem', fontWeight: 800, lineHeight: 1.15, color: value ? color : 'text.disabled', fontVariantNumeric: 'tabular-nums', ...(blink && value ? BLINK : {}) }}>
        {value}<span style={{ fontSize: '0.7rem', fontWeight: 600, marginLeft: 2 }}>{unit}</span>
      </Typography>
      {/* 세부(예: 종료 1 · 무응답 1)는 숫자 옆이 아니라 아랫줄 — 좁은 화면에서 잘리지 않게, 잘리면 마우스를 올려 전체 */}
      {sub ? <Typography noWrap title={sub} sx={{ fontSize: '0.62rem', fontWeight: 600, color, opacity: 0.85, lineHeight: 1.2 }}>{sub}</Typography> : null}
    </Box>
  )
}

function Tab({ on, onClick, children, count, color }) {
  return (
    <Box component='button' type='button' onClick={onClick}
      sx={{ border: 0, bgcolor: 'transparent', cursor: 'pointer', px: 0.75, py: 0.4, fontSize: '0.72rem', fontWeight: 700, color: on ? 'text.primary' : 'text.secondary',
        borderBottom: '2px solid', borderColor: on ? 'primary.main' : 'transparent' }}>
      {children}{count ? <span style={{ marginLeft: 4, color }}>{count}</span> : null}
    </Box>
  )
}

function MoaviVmHealthWidget() {
  const en = useLocale() === 'en'
  const L = T[en ? 'en' : 'ko']
  const theme = useTheme()
  const c = widgetColors(theme.palette.mode === 'dark')
  const { data, error, isLoading, mutate } = useSWRFetch(`${VM_HEALTH_URL}?all=1`, { refreshInterval: 30_000 })
  const [selKey, setSelKey] = useState(null)
  const [tab, setTab] = useState('problems')
  const [cfgEl, setCfgEl] = useState(null)
  const [saving, setSaving] = useState(false)

  const { byNode, problems, k } = useMemo(() => {
    const all = Object.entries(data?.vms || {}).map(([key, v]) => ({ ...v, _k: key }))
    const byNode = new Map()
    for (const v of [...all].sort((a, b) => (a.vmid || 0) - (b.vmid || 0))) {
      const key = `${v.cluster || ''}|${v.node || '?'}`
      if (!byNode.has(key)) byNode.set(key, { node: v.node || '?', cluster: v.cluster, vms: [] })
      byNode.get(key).vms.push(v)
    }
    const problems = all.filter(moaviIsProblem).sort((a, b) => MOAVI_PROBLEM_RANK[moaviProblemState(a)] - MOAVI_PROBLEM_RANK[moaviProblemState(b)] || (moaviProblemSince(a) || 0) - (moaviProblemSince(b) || 0))
    const live = all.filter(v => !v.maintenance)
    const k = {
      ok: live.filter(v => v.state === 'running' || (v.watch === false && (v.state === 'hang-suspect' || v.state === 'unresponsive'))).length,
      bad: problems.filter(v => v.state === 'unexpected-stop' || v.state === 'unresponsive').length,
      stop: problems.filter(v => v.state === 'unexpected-stop').length,
      hung: problems.filter(v => v.state === 'unresponsive').length,
      warn: problems.filter(v => v.state === 'hang-suspect' || moaviProblemState(v) === 'unexpected-restart').length,
      admin: live.filter(v => v.state === 'admin-stop').length,
      maint: all.length - live.length,
    }
    return { byNode: [...byNode.values()].sort((a, b) => String(a.node).localeCompare(String(b.node))), problems, k }
  }, [data])

  if (isLoading && !data) return <Box sx={{ p: 2 }}><LinearProgress /></Box>
  if (error || data?.error) return <Box sx={{ p: 2, fontSize: '0.8rem', color: 'text.secondary' }}>{L.load}</Box>

  const now = Date.now()
  const hm = ms => new Date(ms).toLocaleTimeString(en ? 'en-US' : 'ko-KR', { hour: '2-digit', minute: '2-digit' })
  const mdhm = ms => new Date(ms).toLocaleString(en ? 'en-US' : 'ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })
  const tileTip = v => (
    <Box sx={{ fontSize: '0.75rem' }}>
      <b>{v.name}</b> ({v.vmid}) · {v.node}<br />
      <span style={{ color: MOAVI_VM_COLORS[moaviViewState(v)] }}>■</span> {moaviStatusText(moaviViewState(v), en)}
      {v.state !== 'running' || v.maintenance || v.watch === false ? <><br />{moaviHealthText(v, en)}</> : null}
    </Box>
  )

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

  return (
    <Box sx={{ height: '100%', display: 'flex', flexDirection: 'column', gap: 1, p: 1.25, overflow: 'hidden' }}>
      {/* ① 신호등 */}
      <Box sx={{ display: 'flex', gap: 0.75 }}>
        <Lamp label={L.ok} value={k.ok} color={MOAVI_VM_COLORS.running} c={c} unit={L.unit} />
        <Lamp label={L.bad} value={k.bad} color={k.stop || !k.hung ? MOAVI_VM_COLORS['unexpected-stop'] : MOAVI_VM_COLORS.unresponsive} blink c={c} unit={L.unit}
          sub={k.stop && k.hung ? (en ? `stop ${k.stop} · hung ${k.hung}` : `종료 ${k.stop} · 무응답 ${k.hung}`) : ''} />
        <Lamp label={L.warn} value={k.warn} color={MOAVI_VM_COLORS['hang-suspect']} c={c} unit={L.unit} />
        <Lamp label={L.admin} value={k.admin} color={MOAVI_VM_COLORS['admin-stop']} c={c} unit={L.unit} />
        <Lamp label={L.maint} value={k.maint} color={MOAVI_VM_COLORS.maintenance} c={c} unit={L.unit} />
      </Box>

      {/* ② 상태 지도 */}
      <Box sx={{ flex: '1 1 50%', minHeight: 60, overflowY: 'auto', pr: 0.5 }}>
        {byNode.map(g => (
          <Box key={`${g.cluster}|${g.node}`} sx={{ display: 'flex', alignItems: 'flex-start', gap: 0.75, py: 0.35, borderTop: '1px dashed', borderColor: 'divider', '&:first-of-type': { borderTop: 0 } }}>
            <Typography noWrap title={g.cluster} sx={{ width: 84, flexShrink: 0, fontSize: '0.68rem', fontWeight: 700, color: 'text.secondary', lineHeight: '14px' }}>{g.node}</Typography>
            <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: '3px' }}>
              {g.vms.map(v => {
                const s = moaviViewState(v)
                const bad = moaviIsProblem(v)
                return (
                  <Tooltip key={v._k} title={tileTip(v)} placement='top' arrow disableInteractive>
                    <Box component='button' type='button' aria-label={`${v.name} (${v.vmid})`} onClick={() => setSelKey(v._k)}
                      sx={{ width: 12, height: 12, p: 0, border: 0, cursor: 'pointer', borderRadius: '2px', bgcolor: MOAVI_VM_COLORS[s] || MOAVI_VM_COLORS.stopped, display: 'block',
                        outline: bad ? `2px solid ${MOAVI_VM_COLORS[s]}55` : 'none', ...(bad && (s === 'unexpected-stop' || s === 'unresponsive') ? BLINK : {}), '&:hover': { transform: 'scale(1.35)' } }} />
                  </Tooltip>
                )
              })}
            </Box>
          </Box>
        ))}
      </Box>

      {/* 범례 · 마지막 확인 · ⚙ */}
      <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', columnGap: 1.25, rowGap: 0.25, fontSize: '0.65rem', color: 'text.secondary' }}>
        {['running', 'unexpected-stop', 'unresponsive', 'hang-suspect', 'unexpected-restart', 'admin-stop', 'stopped', 'maintenance'].map(s => (
          <Box key={s} sx={{ display: 'flex', alignItems: 'center', gap: 0.4 }}>
            <Box sx={{ width: 8, height: 8, borderRadius: '2px', bgcolor: MOAVI_VM_COLORS[s] }} />{moaviStatusText(s, en)}
          </Box>
        ))}
        <Box sx={{ flex: 1 }} />
        {data?.errors > 0 && <span style={{ color: MOAVI_VM_COLORS['hang-suspect'] }}>{L.errors(data.errors)}</span>}
        {data?.lastRunAt && <span>{L.last} {hm(data.lastRunAt)}</span>}
        {data?.canSettings && (
          <Tooltip title={`${L.agentEvery}: ${data.agentMinutes}${L.minutes} · ${L.suspect}: ${data.suspectMinutes}${L.minutes}`}>
            <IconButton size='small' sx={{ p: 0.25 }} onClick={e => setCfgEl(e.currentTarget)}><i className='ri-settings-3-line' style={{ fontSize: 14 }} /></IconButton>
          </Tooltip>
        )}
      </Box>
      <Popover open={!!cfgEl} anchorEl={cfgEl} onClose={() => setCfgEl(null)} anchorOrigin={{ vertical: 'top', horizontal: 'right' }} transformOrigin={{ vertical: 'bottom', horizontal: 'right' }}>
        <Box sx={{ p: 1.5, width: 280, display: 'flex', flexDirection: 'column', gap: 1.5 }}>
          <TextField select size='small' fullWidth label={L.agentEvery} value={data?.agentMinutes || 3} disabled={saving} onChange={e => saveSettings({ agentMinutes: Number(e.target.value) })}>
            {[1, 2, 3, 5, 10, 15, 30].map(m => <MenuItem key={m} value={m}>{m} {L.minutes}</MenuItem>)}
          </TextField>
          <TextField select size='small' fullWidth label={L.suspect} value={data?.suspectMinutes || 5} disabled={saving} onChange={e => saveSettings({ suspectMinutes: Number(e.target.value) })}>
            {[2, 3, 5, 10, 15, 30, 60].map(m => <MenuItem key={m} value={m}>{m} {L.minutes}</MenuItem>)}
          </TextField>
        </Box>
      </Popover>

      {/* ③ 이상 VM / 최근 기록 */}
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
                      <Tooltip key={v._k} title={moaviHealthText(v, en)} placement='top-start' disableInteractive>
                        <Box component='tr' onClick={() => setSelKey(v._k)} sx={{ cursor: 'pointer', borderTop: '1px solid', borderColor: 'divider', '&:hover': { bgcolor: c.surfaceHover } }}>
                          <td><Box component='span' sx={{ px: 0.6, py: 0.1, borderRadius: 0.5, bgcolor: col, color: '#fff', fontWeight: 700, fontSize: '0.66rem' }}>{moaviStatusText(ps, en)}</Box></td>
                          <td style={{ maxWidth: 160, overflow: 'hidden', textOverflow: 'ellipsis' }}><b>{v.name}</b> <span style={{ opacity: 0.6 }}>({v.vmid})</span></td>
                          <td>{v.node}</td>
                          <td style={{ fontVariantNumeric: 'tabular-nums' }}>{since ? hm(since) : '—'}</td>
                          <td style={{ fontWeight: 700, color: col, fontVariantNumeric: 'tabular-nums' }}>{ps === 'unexpected-restart' ? (en ? `${moaviElapsed(since, en, now)} ago` : moaviElapsed(since, en, now).replace('째', ' 전')) : moaviElapsed(since, en, now)}</td>
                        </Box>
                      </Tooltip>
                    )
                  })}
                </tbody>
              </Box>
            )
          ) : !data?.events?.length ? (
            <Box sx={{ py: 0.75, fontSize: '0.75rem', color: 'text.secondary' }}>{L.noEvents}</Box>
          ) : (
            <Box component='table' sx={TABLE}>
              <thead><tr><th>{L.when}</th><th>{L.vm}</th><th>{L.node}</th><th>{L.what}</th><th>{L.by}</th></tr></thead>
              <tbody>
                {data.events.slice(0, 50).map((e, i) => {
                  const col = e.kind === 'started' || e.kind === 'recovered' ? MOAVI_VM_COLORS.running : e.kind === 'restarted' ? MOAVI_VM_COLORS['admin-stop'] : MOAVI_VM_COLORS[e.kind] || 'inherit'
                  const why = e.cause ? moaviCauseText(e.cause, en) + (e.cause === 'node-failure' && e.from ? ` (${e.from} → ${e.node})` : '') : ''
                  const has = !!data.vms?.[e.key]
                  return (
                    <Box component='tr' key={`${e.key}-${e.at}-${i}`} onClick={() => has && setSelKey(e.key)} sx={{ cursor: has ? 'pointer' : 'default', borderTop: '1px solid', borderColor: 'divider', '&:hover': { bgcolor: c.surfaceHover } }}>
                      <td style={{ fontVariantNumeric: 'tabular-nums' }}>{mdhm(e.at)}</td>
                      <td style={{ maxWidth: 140, overflow: 'hidden', textOverflow: 'ellipsis' }}>{e.name} <span style={{ opacity: 0.6 }}>({e.vmid})</span></td>
                      <td>{e.node}</td>
                      <td style={{ color: col, fontWeight: 700 }} title={why}>{L.kind[e.kind] || e.kind}{why ? <span style={{ fontWeight: 400, opacity: 0.8 }}> · {why}</span> : null}</td>
                      <td>{e.by || '—'}</td>
                    </Box>
                  )
                })}
              </tbody>
            </Box>
          )}
        </Box>
      </Box>

      <MoaviVmMaintDialog vm={selKey ? data?.vms?.[selKey] : null} open={!!selKey && !!data?.vms?.[selKey]} onClose={() => setSelKey(null)} onChanged={() => mutate()} canEdit={!!data?.canEdit} />
    </Box>
  )
}

export default React.memo(MoaviVmHealthWidget)
