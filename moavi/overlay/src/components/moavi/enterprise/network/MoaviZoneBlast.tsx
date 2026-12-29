'use client'

import { NetMetrics, NetPanel, NetSearch, NetSelect, netCard, netHead, netSplit, useNetText } from '@/components/moavi/enterprise/network/NetPanels'

// MOAVI 침해 확산 범위 — 출발 영역을 고르면, 그 영역이 뚫렸을 때 허용 규칙을 타고 닿는 영역을 단계별 고리로
//  계산은 netBlast (화면과 분리 — 시험 대상). 고리 위 영역을 누르면 그 영역을 출발점으로 다시 셈
//  마우스를 올리면 기존 지도처럼 그 경로만 진하게 + 설명 카드. 영역 상자·서비스 글자는 서로 겹치지 않게 자리를 잡음
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/enterprise/network/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useMemo, useState } from 'react'

import { useLocale } from 'next-intl'

import { Box, Button, MenuItem, Select, Tooltip, Typography, alpha, useTheme } from '@mui/material'

import { MOAVI_BLUE } from '../MoaviEnterpriseModule'
import { edgeOfBox, overlaps, placeLabel, textWidth, type Box as LabelBox } from './mapLabels'
import { blastBestCut, blastRadius, flowService, widestBlast, type BlastFlow, type BlastZone } from './netBlast'

const RED = '#BF3434'
const AMBER = '#A45008'
const LEVEL_COLOR = [RED, RED, AMBER, '#846408', '#69603A']

const TEXT = {
  ko: {
    title: '침해 확산 범위', start: '출발 영역', hint: '허용 규칙을 따라 확산 범위를 계산합니다. 영역을 선택하면 출발점이 바뀝니다.',
    ifBreached: '출발 영역이 침해되면', vms: (n: number) => `VM ${n}대`, zones: (z: number, pct: number) => `영역 ${z}곳까지 (전체 VM 의 ${pct}%)`,
    level: (n: number) => `${n}단계`, direct: '바로', through: (n: number) => `${n - 1}번 거쳐서`,
    contained: '다른 영역으로 가는 허용 규칙이 없습니다 — 여기서 막힙니다', unreached: '도달하지 않는 영역',
    cut: '줄이는 방법', cutText: (from: string, to: string, svc: string, n: number) => `${from} → ${to} (${svc}) 규칙을 좁히면 VM ${n}대 줄어듦`,
    open: '이 영역 열기', noZones: '정책에서 영역을 만들면 확산 범위를 확인할 수 있습니다.', origin: '출발점', path: '경로', via: '허용 서비스',
  },
  en: {
    title: 'Blast radius', start: 'Start zone', hint: 'Follows allow rules only · click a zone to start from it',
    ifBreached: 'If this zone is breached', vms: (n: number) => `${n} VMs`, zones: (z: number, pct: number) => `in ${z} zones (${pct}% of all VMs)`,
    level: (n: number) => `Step ${n}`, direct: 'directly', through: (n: number) => `via ${n - 1} zone${n - 1 === 1 ? '' : 's'}`,
    contained: 'No allow rule leads to another zone — it stops here', unreached: 'Not reached',
    cut: 'How to shrink it', cutText: (from: string, to: string, svc: string, n: number) => `Narrow ${from} → ${to} (${svc}) to cut ${n} VMs`,
    open: 'Open this zone', noZones: 'Create a zone in Policy to see its blast radius.', origin: 'start', path: 'Path', via: 'Allowed services',
  },
}

function fitName(name: string, size: number, width: number) {
  if (textWidth(name, size) <= width) return name
  let label = ''
  for (const ch of name) {
    if (textWidth(label + ch + '…', size) > width) break
    label += ch
  }
  return label + '…'
}

export default function MoaviZoneBlast( { zones, flows, onOpenZone, members, onOpenVm }: {
  members?: ReadonlyMap<string, { key: string; name: string; ips: string[] }[]> | null
  onOpenVm?: (key: string) => void
  zones: BlastZone[]
  flows: BlastFlow[]
  onOpenZone?: (zoneId: string) => void
}) {
  const theme = useTheme()
  const tr = useNetText()
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('')
  const dark = theme.palette.mode === 'dark'
  const L = TEXT[useLocale() === 'en' ? 'en' : 'ko']
  const widest = useMemo(() => widestBlast(zones, flows), [zones, flows])
  const [picked, setPicked] = useState<string | null>(null)
  // 마우스가 올라간 영역 id (선이면 그 선이 닿는 영역)
  const [hover, setHover] = useState<string | null>(null)
  const startId = picked && zones.some(z => z.id === picked) ? picked : widest?.start.id ?? zones[0]?.id ?? null
  const result = useMemo(() => (startId ? blastRadius(zones, flows, startId) : null), [zones, flows, startId])
  const cut = useMemo(() => (startId ? blastBestCut(zones, flows, startId) : null), [zones, flows, startId])

  if (!zones.length || !result) return <Box sx={{ flex: 1, display: 'grid', placeItems: 'center', color: 'text.secondary' }}>{L.noZones}</Box>

  const name = (id: string) => zones.find(z => z.id === id)?.name ?? id
  const reachedIds = new Set(result.steps.map(s => s.zone.id))
  const unreached = zones.filter(z => z.id !== result.start.id && !reachedIds.has(z.id))
  const levels = Math.max(1, result.maxLevel)
  const W = 640, H = 460, cx = W / 2, cy = H / 2
  const ringR = (lv: number) => 78 + (lv / levels) * 140
  const ink = dark ? '#E8EDF5' : '#1F2633'
  const paper = dark ? '#1B2436' : '#fff'
  const boxW = (z: BlastZone) => Math.min(150, Math.max(78, textWidth(z.name, 12.5) + 30))
  const BOX_H = 34

  // 자리: 같은 고리 위에 고르게, 다른 상자와 겹치면 고리를 따라 조금씩 돌림
  const pos = new Map<string, { x: number; y: number }>([[result.start.id, { x: cx, y: cy }]])
  const boxes: LabelBox[] = [{ x: cx, y: cy, w: 120, h: 120 }]
  for (let lv = 1; lv <= result.maxLevel; lv++) {
    const here = result.steps.filter(s => s.level === lv)
    here.forEach((s, i) => {
      const w = boxW(s.zone)
      const base = -Math.PI / 2 + (i / here.length) * Math.PI * 2 + lv * 0.45
      let p = { x: cx, y: cy }
      for (let k = 0; k < 24; k++) {
        const a = base + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.12
        const r = ringR(lv) + (k >= 12 ? 18 : 0)
        p = { x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r * 0.82 }
        if (!boxes.some(o => overlaps({ x: p.x, y: p.y, w, h: BOX_H }, o, 6))) break
      }
      pos.set(s.zone.id, p)
      boxes.push({ x: p.x, y: p.y, w, h: BOX_H })
    })
  }
  const pct = result.totalVms ? Math.round((result.reachedVms / result.totalVms) * 100) : 0

  // 고른(마우스) 영역까지의 경로 — 출발점에서 거쳐 온 영역들
  const stepOf = new Map(result.steps.map(s => [s.zone.id, s]))
  const chainTo = (id: string) => {
    const out: string[] = []
    for (let cur: string | undefined = id; cur && cur !== result.start.id && out.length < 20; cur = stepOf.get(cur)?.via.from) out.unshift(cur)
    return [result.start.id, ...out]
  }
  const chain = hover && stepOf.has(hover) ? chainTo(hover) : null
  const onChain = (id: string) => !chain || chain.includes(id)
  const lineOn = (to: string) => !chain || (chain.includes(to) && chain.indexOf(to) > 0)
  const tipOf = (id: string) => {
    const s = stepOf.get(id)
    if (!s) return ''
    return (
      <Box sx={{ p: 0.5, overflowWrap: 'anywhere' }}>
        <Typography sx={{ fontSize: '0.8rem', fontWeight: 700 }}>{s.zone.name} · {L.level(s.level)} · {L.vms(s.zone.members)}</Typography>
        <Typography sx={{ fontSize: '0.74rem', mt: 0.25 }}>{L.path}: {chainTo(id).map(name).join(' → ')}</Typography>
        <Typography sx={{ fontSize: '0.74rem' }}>{L.via}: {s.via.services.join(', ')}</Typography>
      </Box>
    )
  }

  // 선(화살표 끝은 상자 가장자리)과 서비스 글자 자리
  const lines = result.steps.flatMap(s => {
    const a = pos.get(s.via.from), b = pos.get(s.zone.id)
    if (!a || !b) return []
    const from = s.via.from === result.start.id ? { hw: 50, hh: 50 } : { hw: boxW(stepOf.get(s.via.from)!.zone) / 2, hh: BOX_H / 2 }
    const A = edgeOfBox(b, a, from.hw, from.hh, 2)
    const B = edgeOfBox(a, b, boxW(s.zone) / 2, BOX_H / 2, 3)
    const text = s.via.services.slice(0, 2).join(', ') + (s.via.services.length > 2 ? ' …' : '')
    return [{ s, A, B, text, color: LEVEL_COLOR[Math.min(s.level, 4)] }]
  })
  const taken = [...boxes]
  const labelAt = new Map(lines.map(l => [l.s.zone.id, l.text ? placeLabel(t => ({ x: l.A.x + (l.B.x - l.A.x) * t, y: l.A.y + (l.B.y - l.A.y) * t }), textWidth(l.text, 10.5) + 14, 18, taken) : null]))
  const rows = zones.filter(z => !filter || filter === z.id).flatMap(z => (members?.get(z.id) ?? [])
    .filter(vm => [vm.name, z.name, ...vm.ips].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
    .map(vm => ({ z, vm, step: stepOf.get(z.id) })))
  const hoverProps = (id: string) => ({ onMouseEnter: () => setHover(id), onMouseLeave: () => setHover(null) })

  return (
    <Box data-testid="zone-blast" sx={{ flex: 1, minHeight: 0, overflow: 'auto', p: 1.5 }}>
      <NetMetrics items={[
        { label: L.start, value: result.start.name, hint: L.vms(result.start.members), icon: 'focus-3-line' },
        { label: tr('도달 가능 영역', 'Reachable zones'), value: result.reachedZones, total: zones.length - 1, color: 'error.main' },
        { label: tr('도달 가능 VM', 'Reachable VMs'), value: result.reachedVms, total: result.totalVms, icon: 'computer-line', color: 'error.main' },
        { label: tr('바로 도달', 'Directly reachable'), value: result.steps.filter(s => s.level === 1).length, icon: 'route-line' },
        { label: tr('최대 확산 단계', 'Maximum steps'), value: result.maxLevel, icon: 'git-branch-line' },
        { label: L.unreached, value: unreached.length, total: zones.length - 1, color: 'success.main', icon: 'shield-check-line' },
      ]} />
      <Box sx={netSplit}>
      <Box sx={{ ...netCard, position: 'relative', minHeight: 420 }}>
        <Box sx={netHead}>
          {L.title}
          <Select size='small' value={result.start.id} onChange={e => setPicked(String(e.target.value))} inputProps={{ 'aria-label': L.start }} sx={{ bgcolor: 'background.paper', fontSize: 13, height: 30, minWidth: 150, maxWidth: '100%' }}>
            {zones.map(z => <MenuItem key={z.id} value={z.id} sx={{ whiteSpace: 'normal', overflowWrap: 'anywhere' }}>{z.name}</MenuItem>)}
          </Select>
        </Box>
        <Box component='svg' viewBox={`0 0 ${W} ${H}`} sx={{ width: W, maxWidth: '100%', height: 'auto', display: 'block', mx: 'auto' }} role='group' aria-label={`${L.title}: ${result.start.name}`}>
          <defs>
            {LEVEL_COLOR.map((c, i) => (
              <marker key={i} id={`blast-arrow-${i}`} viewBox='0 0 10 10' refX='9' refY='5' markerWidth='6' markerHeight='6' orient='auto'><path d='M0,0 L10,5 L0,10 z' fill={c} /></marker>
            ))}
          </defs>
          {Array.from({ length: levels }, (_, i) => levels - i).map(lv => (
            <ellipse key={lv} cx={cx} cy={cy} rx={ringR(lv)} ry={ringR(lv) * 0.82} fill={alpha(LEVEL_COLOR[Math.min(lv, 4)], dark ? 0.08 : 0.05)} stroke={alpha(LEVEL_COLOR[Math.min(lv, 4)], 0.45)} strokeDasharray='5 5' />
          ))}
          {lines.map(l => {
            const on = lineOn(l.s.zone.id)
            return (
              <Tooltip key={`l-${l.s.zone.id}`} title={tipOf(l.s.zone.id)} followCursor disableInteractive>
                <g data-testid={`blast-line-${l.s.zone.id}`} style={{ opacity: on ? 1 : 0.15, transition: 'opacity .2s', cursor: 'pointer' }} {...hoverProps(l.s.zone.id)}>
                  <line x1={l.A.x} y1={l.A.y} x2={l.B.x} y2={l.B.y} stroke='transparent' strokeWidth={14} />
                  <line x1={l.A.x} y1={l.A.y} x2={l.B.x} y2={l.B.y} stroke={l.color} strokeWidth={(l.s.level === 1 ? 3 : 2.25) + (chain && on ? 1 : 0)} strokeDasharray={l.s.level > 1 ? '7 4' : undefined} markerEnd={`url(#blast-arrow-${Math.min(l.s.level, 4)})`} opacity={0.9} />
                </g>
              </Tooltip>
            )
          })}
          {/* 출발점 */}
          <g data-testid='blast-start'>
            <title>{result.start.name}</title>
            <circle cx={cx} cy={cy} r={46} fill={alpha(RED, 0.18)} stroke={RED} strokeWidth={3} />
            <circle cx={cx} cy={cy} r={58} fill='none' stroke={alpha(RED, 0.35)} strokeWidth={2} />
            <text x={cx} y={cy - 2} textAnchor='middle' style={{ fontSize: 14, fontWeight: 700, fill: dark ? '#FFB3B2' : '#A32D2D' }}>{fitName(result.start.name, 14, 80)}</text>
            <text x={cx} y={cy + 15} textAnchor='middle' style={{ fontSize: 11, fill: dark ? '#FFB3B2' : '#A32D2D' }}>{L.origin}</text>
          </g>
          {result.steps.map(s => {
            const p = pos.get(s.zone.id)!
            const c = LEVEL_COLOR[Math.min(s.level, 4)]
            const w = boxW(s.zone)
            const on = onChain(s.zone.id)
            return (
              <Tooltip key={s.zone.id} title={tipOf(s.zone.id)} disableInteractive>
                <g data-testid={`blast-zone-${s.zone.id}`} data-level={s.level}
                  role='button' tabIndex={0} aria-label={s.zone.name}
                  onFocus={() => setHover(s.zone.id)} onBlur={() => setHover(null)}
                  onKeyDown={e => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      setPicked(s.zone.id)
                    }
                  }}
                  style={{ cursor: 'pointer', opacity: on ? 1 : 0.3, transition: 'opacity .2s' }} onClick={() => setPicked(s.zone.id)} {...hoverProps(s.zone.id)}>
                  <rect x={p.x - w / 2} y={p.y - BOX_H / 2} width={w} height={BOX_H} rx={12} fill={c} stroke={hover === s.zone.id ? ink : 'none'} strokeWidth={2} />
                  <text x={p.x} y={p.y - 1} textAnchor='middle' style={{ fontSize: 12.5, fontWeight: 700, fill: '#fff' }}>{fitName(s.zone.name, 12.5, w - 24)}</text>
                  <text x={p.x} y={p.y + 12} textAnchor='middle' style={{ fontSize: 10, fill: '#fff', opacity: 0.9 }}>VM {s.zone.members}</text>
                </g>
              </Tooltip>
            )
          })}
          {/* 서비스 글자 — 기존 지도처럼 흰 바탕 · 선 색 테두리, 자리가 없으면 숨김(마우스를 올리면 카드) */}
          {lines.map(l => {
            const box = labelAt.get(l.s.zone.id)
            if (!box) return null
            return (
              <Tooltip key={`t-${l.s.zone.id}`} title={tipOf(l.s.zone.id)} disableInteractive>
                <g transform={`translate(${box.x} ${box.y})`} style={{ opacity: lineOn(l.s.zone.id) ? 1 : 0.15, transition: 'opacity .2s', cursor: 'pointer' }} {...hoverProps(l.s.zone.id)}>
                  <rect x={-box.w / 2} y={-box.h / 2} width={box.w} height={box.h} rx={5} fill={paper} stroke={l.color} strokeWidth={1.2} strokeDasharray={l.s.level > 1 ? '4 3' : undefined} />
                  <text x={0} y={3.5} textAnchor='middle' style={{ fontSize: 10.5, fontWeight: 600, fill: ink }}>{l.text}</text>
                </g>
              </Tooltip>
            )
          })}
        </Box>
        <Box sx={{ px: 2, pb: 2 }}>
          <Typography variant='caption' color='text.secondary'>{L.hint}</Typography>
          {unreached.length > 0 && (
            <Box sx={{ mt: 1.5 }}>
              <Typography variant='body2' fontWeight={600}>{L.unreached}</Typography>
              <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, mt: 1 }}>
                {unreached.map(z => (
                  <Button key={z.id} size='small' variant='outlined' color='inherit' onClick={() => setPicked(z.id)}
                    sx={{ maxWidth: '100%', overflowWrap: 'anywhere', textTransform: 'none', bgcolor: paper }}>
                    {z.name}
                  </Button>
                ))}
              </Box>
            </Box>
          )}
        </Box>
      </Box>

      {/* 오른쪽 요약 */}
      <Box sx={{ ...netCard, display: 'flex', flexDirection: 'column', gap: 1.5, pb: 2, '& > :not(:first-child)': { mx: 1.5 } }}>
        <Box sx={netHead}>{L.ifBreached}</Box>
        <Box>
          <Typography data-testid='blast-reached' sx={{ fontSize: '1.5rem', fontWeight: 700, color: result.reachedVms ? 'error.main' : 'var(--mui-palette-success-main)', lineHeight: 1.2 }}>{L.vms(result.reachedVms)}</Typography>
          <Typography sx={{ fontSize: '0.72rem', color: 'text.secondary' }}>{result.steps.length ? L.zones(result.reachedZones, pct) : L.contained}</Typography>
        </Box>
        {Array.from({ length: result.maxLevel }, (_, i) => i + 1).map(lv => {
          const here = result.steps.filter(s => s.level === lv)
          const c = LEVEL_COLOR[Math.min(lv, 4)]
          return (
            <Box key={lv} sx={{ display: 'flex', gap: 1.25, alignItems: 'flex-start', pt: 1.25, borderTop: 1, borderColor: 'divider' }}>
              <Box sx={{ width: 22, height: 22, borderRadius: '50%', bgcolor: c, color: '#fff', fontSize: 11, fontWeight: 700, display: 'grid', placeItems: 'center', flexShrink: 0 }}>{lv}</Box>
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <Typography sx={{ fontSize: '0.78rem', fontWeight: 700, overflowWrap: 'anywhere' }}>{here.map(s => s.zone.name).join(', ')}</Typography>
                <Typography sx={{ fontSize: '0.72rem', color: 'text.secondary' }}>{lv === 1 ? L.direct : L.through(lv)}</Typography>
              </Box>
              <Typography sx={{ fontSize: '0.74rem', color: 'text.secondary', flexShrink: 0 }}>{L.vms(here.reduce((n, s) => n + s.zone.members, 0))}</Typography>
            </Box>
          )
        })}
        {cut && (
          <Box data-testid='blast-cut' sx={{ overflowWrap: 'anywhere', mt: 0.5, p: 1.5, borderRadius: '3px', bgcolor: alpha(MOAVI_BLUE, 0.07) }}>
            <Typography sx={{ fontSize: '0.76rem', fontWeight: 700, color: MOAVI_BLUE, display: 'flex', alignItems: 'center', gap: 0.5 }}><i className='ri-lightbulb-flash-line' aria-hidden='true' />{L.cut}</Typography>
            <Typography sx={{ fontSize: '0.72rem', color: 'text.secondary', mt: 0.5 }}>{L.cutText(name(cut.flow.src_zone_id), name(cut.flow.dst_zone_id), flowService(cut.flow), cut.saves)}</Typography>
          </Box>
        )}
        {onOpenZone && (
          <Button size='small' variant='outlined' onClick={() => onOpenZone(result.start.id)} sx={{ mt: 'auto', textTransform: 'none', alignSelf: 'flex-start' }}>{L.open}</Button>
        )}
      </Box>
      </Box>
      {members && <NetPanel sx={{ mt: 1.5 }} title={tr('VM별 도달 범위', 'Reachability by VM')} icon="route-line" action={<>
        <NetSearch label={tr('영역, VM 검색', 'Zone or VM')} value={query} onChange={setQuery} />
        <NetSelect label={tr('영역', 'Zone')} value={filter} options={[[ '', tr('전체 영역','All zones') ], ...zones.map((z): [string,string] => [z.id,z.name])]} onChange={setFilter} />
      </>}>
        <Box component="table" sx={{ width: '100%', textAlign: 'left', borderCollapse: 'collapse', '& td': { borderTop: '1px solid var(--mui-palette-divider)' } }}>
          <thead><tr><th>VM</th><th>{tr('소속 영역','Zone')}</th><th>{tr('도달 단계','Step')}</th><th>{L.path}</th><th>{L.via}</th></tr></thead>
          <tbody>{rows.map(({vm,z,step}) => <Box component="tr" key={vm.key} {...hoverProps(z.id)} sx={{ '&:hover': { bgcolor: 'action.hover' } }}>
            <td>{onOpenVm ? <Button size="small" onClick={() => onOpenVm(vm.key)}>{vm.name}</Button> : vm.name}</td><td>{z.name}</td>
            <td>{step ? L.level(step.level) : z.id === startId ? L.origin : L.unreached}</td>
            <td>{step ? chainTo(z.id).map(name).join(' → ') : '—'}</td><td>{step?.via.services.join(', ') || '—'}</td>
          </Box>)}</tbody>
        </Box>
        {!rows.length && <Box sx={{ p: 2 }}>{tr('표시할 VM이 없습니다.', 'No matching VMs.')}</Box>}
      </NetPanel>}
    </Box>
  )
}
