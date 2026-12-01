'use client'

// MOAVI 백업 대시보드 — 백업 전체 현황 · 최근 7일 결과 · 주의할 항목 · 데이터 흐름(복제 포함) · 테이프 장치
//  전부 실제 자료로 그림: 복제는 PBS 동기화 작업이 있을 때만, 테이프는 드라이브·체인저가 등록돼 있을 때만 나타남
//  애니메이션은 상태 표시이며 전송량이 아님. 움직임을 줄이는 설정(prefers-reduced-motion)이면 멈춤
//  흐름도는 화면 폭에 맞춰 확대하지 않음: 상자·글자 크기는 고정, 열 간격만 늘어남
//  테이프 칸(슬롯) 번호는 그리지 않음: MOAVI API 가 제공하지 않음 (테이프별 위치·상태만 PBS 목록 그대로)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/backup/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useEffect, useMemo, useRef, useState } from 'react'

import { useLocale } from 'next-intl'
import { Box, ButtonBase, Chip, LinearProgress, Tooltip, Typography, useTheme } from '@mui/material'

import { formatDurationSec } from '@/lib/backups/runDisplay'
import { buildBackupFlow, combinedEfficiency, dailyResults, driveActivity, flowColumns, overallHealth, totalPoints, upcomingRuns, storeEfficiency } from '@/lib/moavi/backupConsole'
import { formatBytes } from '@/utils/format'

import { useDateFormat } from './BackupConsoleViews'
import { dedupLabel, useBackupText } from './text'

// 영역 구분: 대시보드 바탕은 background.default(회색), 각 영역은 흰 카드(background.paper)+옅은 그림자, 머리글은 아이콘·굵은 제목·아래 구분선
const CARD_SX = { border: 1, borderColor: 'divider', borderRadius: 1.5, p: 2, minWidth: 0, bgcolor: 'background.paper', boxShadow: '0 1px 3px rgba(0, 0, 0, 0.06)' }
const DS_WARN_PCT = 85
const TAPE_TILE_LIMIT = 48
const REDUCED_MOTION = '@media (prefers-reduced-motion: reduce)'

/** 영역 머리글: 아이콘 + 굵은 제목 (+ 오른쪽 보조 내용), 아래 구분선 */
function PanelHead({ icon, title, hint, children }) {
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap', pb: 1.25, mb: 1.5, borderBottom: 1, borderColor: 'divider' }}>
      <Box sx={{ width: 26, height: 26, borderRadius: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', bgcolor: 'primary.lightOpacity', color: 'primary.main', flexShrink: 0 }}>
        <Box component='i' className={icon} sx={{ fontSize: 16 }} />
      </Box>
      <Typography variant='subtitle1' sx={{ fontWeight: 600, color: 'text.primary' }}>{title}</Typography>
      {hint && <Typography variant='caption' sx={{ color: 'text.secondary' }}>{hint}</Typography>}
      <Box sx={{ flex: 1 }} />
      {children}
    </Box>
  )
}

function Tile({ icon, label, value, sub, onClick, children, tone }) {
  return (
    <ButtonBase onClick={onClick} sx={{ ...CARD_SX, display: 'block', textAlign: 'left', width: '100%', '&:hover': { bgcolor: 'action.hover' } }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
        <Box component='i' className={icon} sx={{ fontSize: 16, color: 'text.secondary' }} />
        <Typography variant='caption' sx={{ color: 'text.secondary', flex: 1, minWidth: 0 }} noWrap>{label}</Typography>
      </Box>
      <Typography variant='h4' sx={{ fontWeight: 700, color: tone ? `${tone}.main` : 'text.primary', lineHeight: 1.35 }} noWrap>{value}</Typography>
      {children}
      <Typography variant='caption' sx={{ color: 'text.secondary', display: 'block', mt: 0.5 }} noWrap>{sub}</Typography>
    </ButtonBase>
  )
}

/* ---------------- 전체 상태 ---------------- */

const HEALTH = {
  ok: { color: 'success', icon: 'ri-checkbox-circle-fill' },
  warning: { color: 'warning', icon: 'ri-alert-fill' },
  critical: { color: 'error', icon: 'ri-close-circle-fill' },
}

/** 아직 읽는 중: 빈 자료를 '없음'·'정상' 으로 보여 주지 않음 */
function LoadingText() {
  const tx = useBackupText()

  return <Typography variant='body2' sx={{ color: 'text.secondary' }}>{tx('dbLoading')}</Typography>
}

function HealthBar({ health, running, ready }) {
  const tx = useBackupText()

  if (!ready) {
    return (
      <Box sx={{ ...CARD_SX, display: 'flex', alignItems: 'center', gap: 1.5, borderLeft: 4, borderLeftColor: 'divider' }}>
        <Box component='i' className='ri-loader-4-line ri-spin' sx={{ fontSize: 22, color: 'text.secondary' }} />
        <LoadingText />
      </Box>
    )
  }

  const look = HEALTH[health.level]
  const reasons = [
    health.failed > 0 && tx('hlFailed', { count: health.failed }),
    health.warning > 0 && tx('hlWarning', { count: health.warning }),
    health.uncovered > 0 && tx('hlUncovered', { count: health.uncovered }),
    health.fullStores > 0 && tx('hlStores', { count: health.fullStores }),
  ].filter(Boolean)

  return (
    <Box sx={{ ...CARD_SX, display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap', borderLeft: 4, borderLeftColor: `${look.color}.main` }}>
      <Box component='i' className={look.icon} sx={{ fontSize: 22, color: `${look.color}.main` }} />
      <Typography variant='subtitle1' sx={{ fontWeight: 700 }}>{tx(`hl_${health.level}`)}</Typography>
      <Typography variant='body2' sx={{ color: 'text.secondary', flex: 1, minWidth: 200 }}>{reasons.length ? reasons.join(' · ') : tx('hlAllGood')}</Typography>
      {running > 0 && (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, color: 'info.main' }}>
          <i className='ri-loader-4-line ri-spin' />
          <Typography variant='body2'>{tx('hlRunning', { count: running })}</Typography>
        </Box>
      )}
    </Box>
  )
}

/** 상태: 아이콘 + 글자 (색만으로 구분하지 않음) */
function StatusMark({ status }) {
  const tx = useBackupText()
  const look = {
    ok: ['ri-checkbox-circle-line', 'success.main'],
    warning: ['ri-alert-line', 'warning.main'],
    failed: ['ri-close-circle-line', 'error.main'],
    running: ['ri-loader-4-line ri-spin', 'info.main'],
  }[status] || ['ri-question-line', 'text.secondary']

  return (
    <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75, flexShrink: 0, minWidth: 52 }}>
      <Box component='i' className={look[0]} sx={{ color: look[1], fontSize: 15 }} />
      <Typography variant='caption'>{tx(`st_${status}`)}</Typography>
    </Box>
  )
}

const rowSx = { display: 'flex', width: '100%', justifyContent: 'flex-start', gap: 2, alignItems: 'center', py: 1, px: 1, borderRadius: 1, textAlign: 'left', '&:hover': { bgcolor: 'action.hover' } }

/* ---------------- 최근 7일 결과 ---------------- */

const SERIES = [
  { key: 'ok', color: 'success.main', icon: 'ri-checkbox-circle-line' },
  { key: 'warning', color: 'warning.main', icon: 'ri-alert-line' },
  { key: 'failed', color: 'error.main', icon: 'ri-close-circle-line' },
]

function DailyBars({ sessions }) {
  const tx = useBackupText()
  const locale = useLocale()
  const days = useMemo(() => dailyResults(sessions, 7, new Date()), [sessions])
  const max = Math.max(1, ...days.map(d => d.ok + d.warning + d.failed))
  const dateText = d => d.toLocaleDateString(locale, { month: 'numeric', day: 'numeric' })

  return (
    <Box sx={CARD_SX}>
      <PanelHead icon='ri-bar-chart-2-line' title={tx('dbTrend')}>
        {SERIES.map(s => (
          <Box key={s.key} sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
            <Box component='i' className={s.icon} sx={{ color: s.color, fontSize: 14 }} />
            <Typography variant='caption' sx={{ color: 'text.secondary' }}>{tx(`st_${s.key}`)}</Typography>
          </Box>
        ))}
      </PanelHead>
      <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 1, alignItems: 'end', height: 128 }}>
        {days.map(day => {
          const total = day.ok + day.warning + day.failed
          const parts = [
            `${tx('dbTotalRuns', { date: dateText(day.date), total })}`,
            `${tx('st_ok')} ${day.ok}`, `${tx('st_warning')} ${day.warning}`, `${tx('st_failed')} ${day.failed}`,
          ]

          return (
            <Tooltip key={day.key} title={parts.join(' · ')} arrow>
              <Box role='img' aria-label={parts.join(', ')} sx={{ height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', alignItems: 'center', gap: '2px', minWidth: 0 }}>
                <Typography variant='caption' sx={{ color: 'text.secondary', lineHeight: 1.2 }}>{total || ''}</Typography>
                {[...SERIES].reverse().map(s => day[s.key] > 0 && (
                  <Box key={s.key} sx={{ width: '100%', maxWidth: 34, bgcolor: s.color, borderRadius: '3px', height: `${Math.max(3, (day[s.key] / max) * 84)}px` }} />
                ))}
                {total === 0 && <Box sx={{ width: '100%', maxWidth: 34, height: 2, bgcolor: 'divider' }} />}
                <Typography variant='caption' sx={{ color: 'text.secondary', mt: 0.5, lineHeight: 1.2 }}>{dateText(day.date)}</Typography>
              </Box>
            </Tooltip>
          )
        })}
      </Box>
    </Box>
  )
}

/* ---------------- 주의할 항목 ---------------- */

function Attention({ sessions, coverage, datastores, ready, onGo, onOpenRun }) {
  const tx = useBackupText()
  const fmt = useDateFormat()
  const since = Date.now() / 1000 - 7 * 86400
  const bad = sessions.filter(s => (s.status === 'failed' || s.status === 'warning') && s.start >= since).slice(0, 5)
  const full = datastores.filter(d => (d.usagePercent || 0) >= DS_WARN_PCT)
    const empty = !bad.length && !full.length && !coverage?.uncovered

  return (
    <Box sx={CARD_SX}>
      <PanelHead icon='ri-error-warning-line' title={tx('dbAttention')} />
      {empty && !ready && <LoadingText />}
      {empty && ready && (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, color: 'text.secondary' }}>
          <Box component='i' className='ri-checkbox-circle-line' sx={{ color: 'success.main' }} />
          <Typography variant='body2'>{tx('dbAllGood')}</Typography>
        </Box>
      )}
      {coverage?.uncovered > 0 && (
        <ButtonBase onClick={() => onGo('uncovered')} sx={rowSx}>
          <Box component='i' className='ri-shield-line' sx={{ color: 'warning.main' }} />
          <Typography variant='body2' noWrap>{tx('dbUncovered', { count: coverage.uncovered })}</Typography>
        </ButtonBase>
      )}
      {full.map(d => (
        <ButtonBase key={d.key} onClick={() => onGo('storage')} sx={rowSx}>
          <Box component='i' className='ri-database-2-line' sx={{ color: d.usagePercent >= 95 ? 'error.main' : 'warning.main' }} />
          <Typography variant='body2' noWrap>{tx('dbDsFull', { name: d.name, pct: d.usagePercent })}</Typography>
        </ButtonBase>
      ))}
      {bad.map(s => (
        <ButtonBase key={s.key} onClick={() => onOpenRun(s.key)} sx={rowSx}>
          <StatusMark status={s.status} />
          <Typography variant='body2' noWrap sx={{ flex: 1, minWidth: 0 }}>{s.name}</Typography>
          <Typography variant='caption' sx={{ color: 'text.secondary', whiteSpace: 'nowrap' }}>{fmt(s.start)}</Typography>
          <Typography variant='caption' sx={{ color: 'text.secondary', whiteSpace: 'nowrap', display: { xs: 'none', xl: 'inline' } }}>{formatDurationSec(s.durationSec)}</Typography>
        </ButtonBase>
      ))}
    </Box>
  )
}

/* ---------------- 데이터 흐름 ---------------- */

const NODE_W = 172
const NODE_H = 58
const ROW_H = 84
const FLOW_MIN_W = 720
const FLOW_MAX_W = 1320
const NODE_ICON = { cluster: '▣', datastore: '▤', external: '▢', tape: '◎' }

const clip = (text, n) => {
  const s = String(text ?? '')

  return s.length > n ? `${s.slice(0, n - 1)}…` : s
}

function FlowDiagram({ flow }) {
  const tx = useBackupText()
  const theme = useTheme()
  const palette = {
    running: theme.palette.primary.main,
    ok: theme.palette.success.main,
    warning: theme.palette.warning.main,
    failed: theme.palette.error.main,
    off: theme.palette.text.disabled,
  }

  const box = useRef(null)
  const [measured, setMeasured] = useState(0)

  useEffect(() => {
    const el = box.current

    if (!el) return undefined
    const update = () => setMeasured(el.clientWidth)

    update()
    if (typeof ResizeObserver === 'undefined') return undefined
    const observer = new ResizeObserver(update)

    observer.observe(el)

    return () => observer.disconnect()
  }, [])

  const width = Math.min(FLOW_MAX_W, Math.max(FLOW_MIN_W, measured || FLOW_MIN_W))

  const layout = useMemo(() => {
    const colX = flowColumns(flow.nodes.map(n => n.col), width, NODE_W)
    const byCol = new Map()

    for (const n of flow.nodes) byCol.set(n.col, [...(byCol.get(n.col) || []), n])
    const rows = Math.max(1, ...Array.from(byCol.values()).map(list => list.length))
    const pos = new Map()

    for (const [col, list] of byCol) {
      const offset = ((rows - list.length) * ROW_H) / 2

      list.forEach((n, i) => pos.set(n.id, { x: colX.get(col), y: 12 + offset + i * ROW_H, node: n }))
    }

    return { pos, height: rows * ROW_H + 12 }
  }, [flow, width])

  const edgeText = e => (e.state === 'running' ? tx(`flowRun_${e.kind}`) : `${tx(`flow_${e.kind}`)} · ${tx(`flow_${e.state}`)}`)

  return (
    <Box ref={box} sx={{ overflowX: 'auto' }}>
      <Box
        component='svg'
        width={width}
        height={layout.height}
        viewBox={`0 0 ${width} ${layout.height}`}
        role='img'
        aria-label={flow.edges.map(e => `${layout.pos.get(e.from)?.node.title} → ${layout.pos.get(e.to)?.node.title}: ${edgeText(e)}`).join('; ')}
        sx={{
          display: 'block',
          mx: 'auto',
          visibility: measured ? 'visible' : 'hidden',
          '@keyframes moaviFlowDash': { to: { strokeDashoffset: -24 } },
          '& .flow-running': { strokeDasharray: '10 6', strokeWidth: 3, animation: 'moaviFlowDash 0.7s linear infinite' },
          '& .flow-ok': { strokeDasharray: '6 6', strokeWidth: 2, opacity: 0.7, animation: 'moaviFlowDash 3.5s linear infinite' },
          '& .flow-warning': { strokeDasharray: '6 6', strokeWidth: 2, animation: 'moaviFlowDash 3.5s linear infinite' },
          '& .flow-failed': { strokeWidth: 2.5 },
          '& .flow-off': { strokeDasharray: '2 6', strokeWidth: 1.5 },
          [REDUCED_MOTION]: { '& path': { animation: 'none !important' }, '& .flow-packet': { display: 'none' } },
        }}
      >
        {flow.edges.map(e => {
          const a = layout.pos.get(e.from)
          const b = layout.pos.get(e.to)

          if (!a || !b) return null
          const x1 = a.x + NODE_W
          const y1 = a.y + NODE_H / 2
          const x2 = b.x
          const y2 = b.y + NODE_H / 2
          const mid = (x1 + x2) / 2
          const d = `M${x1},${y1} C${mid},${y1} ${mid},${y2} ${x2},${y2}`
          const color = palette[e.state]

          return (
            <g key={e.id}>
              <title>{`${edgeText(e)}: ${e.jobs.join(', ')}`}</title>
              <path d={d} fill='none' stroke={color} className={`flow-${e.state}`} />
              <path d={`M${x2 - 8},${y2 - 5} L${x2},${y2} L${x2 - 8},${y2 + 5}`} fill='none' stroke={color} strokeWidth={2} />
              {e.state === 'running' && [0, 0.5, 1].map(begin => (
                <circle key={begin} r='4.5' fill={color} className='flow-packet'>
                  <animateMotion dur='1.5s' repeatCount='indefinite' begin={`${begin}s`} path={d} />
                </circle>
              ))}
              <text x={mid} y={Math.min(y1, y2) + (y1 === y2 ? -8 : (Math.abs(y2 - y1) / 2) - 6)} textAnchor='middle' fontSize='12' fontWeight={e.state === 'running' ? 700 : 400} fill={e.state === 'off' ? theme.palette.text.disabled : theme.palette.text.secondary}>
                {edgeText(e)}
              </text>
            </g>
          )
        })}
        {Array.from(layout.pos.values()).map(({ x, y, node }) => (
          <g key={node.id}>
            <title>{`${node.title} (${node.sub})`}</title>
            <rect x={x} y={y} width={NODE_W} height={NODE_H} rx='6' fill={theme.palette.background.paper} stroke={theme.palette.divider} strokeWidth='1.5' />
            <text x={x + 14} y={y + 35} fontSize='18' fill={theme.palette.primary.main}>{NODE_ICON[node.kind]}</text>
            <text x={x + 38} y={y + 25} fontSize='13.5' fontWeight='600' fill={theme.palette.text.primary}>{clip(node.title, 16)}</text>
            <text x={x + 38} y={y + 43} fontSize='11.5' fill={theme.palette.text.secondary}>{clip(node.sub, 18)}</text>
          </g>
        ))}
      </Box>
    </Box>
  )
}

/* ---------------- 테이프 장치 ---------------- */

function TapeDrive({ drive, activity }) {
  const tx = useBackupText()
  const theme = useTheme()
  const busy = !!activity
  const known = ['writing', 'reading', 'rewinding', 'loading', 'unloading', 'cleaning']
  const label = busy ? tx(known.includes(activity) ? `act_${activity}` : 'act_other') : tx('dbIdleDrive')
  const stroke = busy ? theme.palette.primary.main : theme.palette.text.disabled
  const reel = cx => (
    <g>
      <circle cx={cx} cy='24' r='15' fill='none' stroke={stroke} strokeWidth='2' />
      <g className={busy ? 'tape-reel' : undefined} style={{ transformOrigin: `${cx}px 24px` }}>
        <circle cx={cx} cy='24' r='3.5' fill={stroke} />
        {[0, 120, 240].map(a => <rect key={a} x={cx - 1} y='11' width='2' height='9' fill={stroke} transform={`rotate(${a} ${cx} 24)`} />)}
      </g>
    </g>
  )

  return (
    <Box sx={{ display: 'flex', gap: 1.5, alignItems: 'center', border: 1, borderColor: busy ? 'primary.main' : 'divider', borderRadius: 1, p: 1, minWidth: 260, flex: '1 1 260px' }}>
      <Box
        component='svg'
        viewBox='0 0 110 48'
        role='img'
        aria-label={`${drive.name}: ${label}`}
        sx={{
          width: 110,
          height: 48,
          flexShrink: 0,
          '@keyframes moaviReel': { to: { transform: 'rotate(360deg)' } },
          '& .tape-reel': { animation: 'moaviReel 1.6s linear infinite' },
          [REDUCED_MOTION]: { '& .tape-reel': { animation: 'none' } },
        }}
      >
        {reel(28)}
        {reel(82)}
        <path d='M28,39 L82,39' stroke={stroke} strokeWidth='2' />
      </Box>
      <Box sx={{ minWidth: 0 }}>
        <Typography variant='body2' noWrap sx={{ fontWeight: 600 }}>{tx('dbDrive')} {drive.name}</Typography>
        <Typography variant='caption' noWrap sx={{ display: 'block', color: 'text.secondary' }}>{[drive.vendor, drive.model].filter(Boolean).join(' ') || drive.path || ''}</Typography>
        <Chip size='small' color={busy ? 'primary' : 'default'} variant={busy ? 'filled' : 'outlined'} label={label} sx={{ height: 20, mt: 0.25 }} />
      </Box>
    </Box>
  )
}

function Cartridges({ title, list }) {
  const tx = useBackupText()

  if (!list.length) return null
  const statusColor = { writable: 'success.main', full: 'info.main', damaged: 'error.main', retired: 'text.disabled' }
  const shown = list.slice(0, TAPE_TILE_LIMIT)

  return (
    <Box sx={{ mt: 1 }}>
      <Typography variant='caption' sx={{ color: 'text.secondary' }}>{title}</Typography>
      <Box sx={{ display: 'flex', gap: 0.75, flexWrap: 'wrap', mt: 0.5, alignItems: 'center' }}>
        {shown.map((m, i) => {
          const name = m['label-text'] || m.label || m.uuid || '—'
          const status = ['writable', 'full', 'unknown', 'damaged', 'retired'].includes(m.status) ? tx(`ms_${m.status}`) : (m.status || '')

          return (
            <Tooltip key={`${name}-${i}`} title={[name, m.pool, status].filter(Boolean).join(' · ')} arrow>
              <Box sx={{ border: 1, borderColor: 'divider', borderRadius: 0.75, overflow: 'hidden', width: 92, bgcolor: 'action.hover' }}>
                <Box sx={{ height: 4, bgcolor: statusColor[m.status] || 'text.secondary' }} />
                <Box sx={{ px: 0.75, py: 0.25 }}>
                  <Typography noWrap sx={{ fontFamily: 'monospace', fontSize: 11, lineHeight: 1.4 }}>{name}</Typography>
                  <Typography noWrap sx={{ fontSize: 10.5, color: 'text.secondary', lineHeight: 1.3 }}>{status}</Typography>
                </Box>
              </Box>
            </Tooltip>
          )
        })}
        {list.length > shown.length && <Typography variant='caption' sx={{ color: 'text.secondary' }}>{tx('tapeMore', { count: list.length - shown.length })}</Typography>}
      </Box>
    </Box>
  )
}

function TapeDevices({ entry, jobs }) {
  const tx = useBackupText()
  const online = entry.media.filter(m => String(m.location || '').startsWith('online'))
  const vault = entry.media.filter(m => String(m.location || '').startsWith('vault'))
  const others = entry.media.filter(m => !online.includes(m) && !vault.includes(m))
  const libraries = entry.changers.map(c => c.name).join(', ')

  return (
    <Box sx={CARD_SX}>
      <PanelHead icon='ri-archive-drawer-line' title={tx('dbTape')} hint={`${entry.conn.name || entry.conn.id}${libraries ? ` · ${tx('dbLibrary')} ${libraries}` : ''}`} />
      <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
        {entry.drives.map(d => <TapeDrive key={d.name} drive={d} activity={driveActivity(d, jobs, entry.conn.id)} />)}
      </Box>
      {entry.media.length === 0 && <Typography variant='body2' sx={{ color: 'text.secondary', mt: 1 }}>{tx('tapeNone')}</Typography>}
      <Cartridges title={tx('tapeInLibrary', { count: online.length })} list={online} />
      <Cartridges title={tx('tapeVault', { count: vault.length })} list={vault} />
      <Cartridges title={tx('tapeOffline', { count: others.length })} list={others} />
    </Box>
  )
}

/* ---------------- 저장소 용량 · 다음 실행 · 최근 실행 ---------------- */

function Capacity({ datastores, ready, onOpen }) {
  const tx = useBackupText()

  return (
    <Box sx={CARD_SX}>
      <PanelHead icon='ri-hard-drive-2-line' title={tx('dbCapacity')} />
      {datastores.length === 0 && !ready && <LoadingText />}
      {datastores.length === 0 && ready && <Typography variant='body2' sx={{ color: 'text.secondary' }}>{tx('dbNoCapacity')}</Typography>}
      {datastores.map(d => {
        const pct = d.usagePercent || 0
        let color = 'primary'

        if (pct >= 95) color = 'error'
        else if (pct >= DS_WARN_PCT) color = 'warning'

        return (
          <ButtonBase key={d.key} onClick={() => onOpen(d)} sx={{ display: 'block', width: '100%', textAlign: 'left', py: 1, px: 1, borderRadius: 1, '&:hover': { bgcolor: 'action.hover' } }}>
            <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 2 }}>
              <Typography variant='body2' noWrap sx={{ fontWeight: 600, minWidth: 0 }}>{d.name}</Typography>
              <Typography variant='caption' noWrap sx={{ color: 'text.secondary', flex: 1, minWidth: 0 }}>{d.serverName}</Typography>
              <Typography variant='caption' sx={{ fontWeight: 600 }}>{pct}%</Typography>
            </Box>
            <LinearProgress variant='determinate' value={Math.min(pct, 100)} color={color} sx={{ height: 5, borderRadius: 1, my: 0.75 }} />
            <Typography variant='caption' sx={{ color: 'text.secondary' }}>{formatBytes(d.used || 0)} / {formatBytes(d.total || 0)} · {tx('dbCapacityFree', { free: formatBytes(d.available || 0) })}{storeEfficiency(d.gcStatus) ? ` · ${tx('dbCapacityDedup', { n: storeEfficiency(d.gcStatus).factor.toFixed(1) })}` : ''}</Typography>
          </ButtonBase>
        )
      })}
    </Box>
  )
}

function Upcoming({ jobs, ready, onOpenJob }) {
  const tx = useBackupText()
  const fmt = useDateFormat()
  const list = useMemo(() => upcomingRuns(jobs, 5), [jobs])

  return (
    <Box sx={CARD_SX}>
      <PanelHead icon='ri-calendar-event-line' title={tx('dbUpcoming')} />
      {list.length === 0 && !ready && <LoadingText />}
      {list.length === 0 && ready && <Typography variant='body2' sx={{ color: 'text.secondary' }}>{tx('dbNoUpcoming')}</Typography>}
      {list.map(j => (
        <ButtonBase key={j.key} onClick={() => onOpenJob(j.key)} sx={rowSx}>
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <Typography variant='body2' noWrap>{j.name}</Typography>
            <Typography variant='caption' noWrap sx={{ display: 'block', color: 'text.secondary' }}>{tx(`type_${j.type}`)}</Typography>
          </Box>
          <Typography variant='caption' sx={{ color: 'text.secondary', whiteSpace: 'nowrap' }}>{fmt(j.nextRun)}</Typography>
        </ButtonBase>
      ))}
    </Box>
  )
}

function Recent({ sessions, ready, onOpenRun }) {
  const tx = useBackupText()
  const fmt = useDateFormat()
  const list = useMemo(() => [...sessions].sort((a, b) => b.start - a.start).slice(0, 5), [sessions])

  return (
    <Box sx={CARD_SX}>
      <PanelHead icon='ri-history-line' title={tx('dbRecent')} />
      {list.length === 0 && !ready && <LoadingText />}
      {list.length === 0 && ready && <Typography variant='body2' sx={{ color: 'text.secondary' }}>{tx('dbNoRecent')}</Typography>}
      {list.map(r => (
        <ButtonBase key={r.key} onClick={() => onOpenRun(r.key)} sx={rowSx}>
          <StatusMark status={r.status} />
          <Typography variant='body2' noWrap sx={{ flex: 1, minWidth: 0 }}>{r.name}</Typography>
          <Typography variant='caption' sx={{ color: 'text.secondary', whiteSpace: 'nowrap' }}>{fmt(r.start)}</Typography>
        </ButtonBase>
      ))}
    </Box>
  )
}

/* ---------------- 대시보드 ---------------- */

export default function BackupDashboard({ jobs, sessions, counts, coverage, pve, overview, isLoading, jobsReady, coverageReady, onGo, onOpenRun, onOpenJob, onOpenStore }) {
  const tx = useBackupText()
  const fmt = useDateFormat()
  const datastores = useMemo(() => overview.flatMap(e => e.datastoreRows.map(d => ({ ...d, key: `${e.conn.id}:${d.name}`, connId: e.conn.id, serverName: e.conn.name || e.conn.id }))), [overview])
  const totals = useMemo(() => ({
    size: datastores.reduce((n, d) => n + (d.total || 0), 0),
    used: datastores.reduce((n, d) => n + (d.used || 0), 0),
    points: totalPoints(overview),
  }), [datastores, overview])
  const storesReady = !isLoading
  const allReady = jobsReady && coverageReady && storesReady

  const flow = useMemo(() => {
    const pveStorages = Object.fromEntries(Object.entries(pve || {}).map(([id, v]) => [id, v.storages || []]))

    return buildBackupFlow({ jobs, pbs: overview, pveStorages })
  }, [jobs, overview, pve])

  const finished = counts.ok + counts.warning + counts.failed
  const successPct = finished ? Math.round((counts.ok / finished) * 100) : null
  const protectedPct = coverage?.total ? Math.round((coverage.covered / coverage.total) * 100) : null
  const usedPct = totals.size ? Math.round((totals.used / totals.size) * 100) : null
  const enabledJobs = jobs.filter(j => j.enabled)
  const nextRun = enabledJobs.map(j => j.nextRun).filter(Boolean).sort((a, b) => a - b)[0]
  const tapes = overview.filter(e => e.drives.length > 0 || e.changers.length > 0)
  const efficiency = combinedEfficiency(datastores)
  const health = overallHealth({ counts, uncovered: coverage?.uncovered ?? 0, usages: datastores.map(d => d.usagePercent || 0) })

  let successTone

  if (successPct !== null) {
    if (counts.failed) successTone = 'error'
    else if (counts.warning) successTone = 'warning'
    else successTone = 'success'
  }

  let usedColor = 'primary'

  if (usedPct > 90) usedColor = 'error'
  else if (usedPct > 75) usedColor = 'warning'

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3, p: { xs: 1.5, md: 2.5 }, borderRadius: 2, bgcolor: 'background.default' }}>
      <HealthBar health={health} running={counts.running} ready={allReady} />

      {/* 백업 전체 현황 */}
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'repeat(2, minmax(0, 1fr))', md: 'repeat(4, minmax(0, 1fr))', xl: 'repeat(7, minmax(0, 1fr))' }, gap: 3 }}>
        <Tile
          icon='ri-shield-check-line'
          label={tx('dbProtection')}
          value={protectedPct === null ? '—' : `${protectedPct}%`}
          sub={coverage ? tx('dbProtectionSub', { covered: coverage.covered, total: coverage.total }) : ''}
          onClick={() => onGo(coverage?.uncovered ? 'uncovered' : 'protected')}
        >
          <LinearProgress variant='determinate' value={protectedPct ?? 0} color={coverage?.uncovered ? 'warning' : 'success'} sx={{ height: 5, borderRadius: 1, my: 0.25 }} />
        </Tile>
        <Tile
          icon='ri-checkbox-circle-line'
          label={tx('dbSuccess')}
          value={!jobsReady ? '—' : (successPct === null ? tx('dbNoRuns') : `${successPct}%`)}
          tone={successTone}
          sub={jobsReady ? tx('dbSuccessSub', counts) : tx('dbLoading')}
          onClick={() => onGo(counts.failed ? 'failed' : (counts.warning ? 'warning' : 'ok'))}
        />
        <Tile icon='ri-loader-4-line' label={tx('dbRunning')} value={jobsReady ? counts.running : '—'} tone={counts.running ? 'info' : undefined} sub={jobsReady ? tx('dbRunningSub', { count: counts.running }) : tx('dbLoading')} onClick={() => onGo('running')} />
        <Tile
          icon='ri-calendar-schedule-line'
          label={tx('dbJobs')}
          value={jobsReady ? enabledJobs.length : '—'}
          sub={!jobsReady ? tx('dbLoading') : (nextRun ? tx('dbNext', { when: fmt(nextRun) }) : tx('dbJobsSub', { total: jobs.length }))}
          onClick={() => onGo('jobs')}
        />
        <Tile icon='ri-history-line' label={tx('dbPoints')} value={totals.points === null ? '—' : totals.points.toLocaleString()} sub={tx('dbPointsSub', { count: overview.length })} onClick={() => onGo('points')} />
        <Tile
          icon='ri-database-2-line'
          label={tx('dbStorage')}
          value={usedPct === null ? '—' : `${usedPct}%`}
          sub={tx('dbStorageSub', { used: formatBytes(totals.used), total: formatBytes(totals.size) })}
          onClick={() => onGo('storage')}
        >
          <LinearProgress variant='determinate' value={Math.min(usedPct ?? 0, 100)} color={usedColor} sx={{ height: 5, borderRadius: 1, my: 0.25 }} />
        </Tile>
        <Tile
          icon='ri-contract-line'
          label={tx('dsDedup')}
          value={dedupLabel(efficiency, tx)}
          sub={efficiency ? tx('dbDedupSub', { original: formatBytes(efficiency.original), disk: formatBytes(efficiency.disk) }) : tx('dsDedupNone')}
          onClick={() => onGo('storage')}
        />
      </Box>

      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: 'minmax(0, 3fr) minmax(0, 2fr)' }, gap: 3 }}>
        <DailyBars sessions={sessions} />
        <Attention sessions={sessions} coverage={coverage} datastores={datastores} ready={allReady} onGo={onGo} onOpenRun={onOpenRun} />
      </Box>

      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: 'repeat(3, minmax(0, 1fr))' }, gap: 3 }}>
        <Capacity datastores={datastores} ready={storesReady} onOpen={onOpenStore} />
        <Upcoming jobs={jobs} ready={jobsReady} onOpenJob={onOpenJob} />
        <Recent sessions={sessions} ready={jobsReady} onOpenRun={onOpenRun} />
      </Box>

      {/* 복제 포함 데이터 흐름 */}
      <Box sx={CARD_SX}>
        <PanelHead icon='ri-flow-chart' title={tx('dbFlow')} hint={tx('dbFlowHint')} />
        {flow.edges.length > 0 && <FlowDiagram flow={flow} />}
        {flow.edges.length === 0 && !jobsReady && <LoadingText />}
        {flow.edges.length === 0 && jobsReady && <Typography variant='body2' sx={{ color: 'text.secondary', py: 2 }}>{tx('dbNoFlow')}</Typography>}
      </Box>

      {tapes.map(entry => <TapeDevices key={entry.conn.id} entry={entry} jobs={jobs} />)}
    </Box>
  )
}
