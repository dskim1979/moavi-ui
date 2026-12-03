'use client'

// MOAVI 침해 확산 범위 — 출발 영역을 고르면, 그 영역이 뚫렸을 때 허용 규칙을 타고 닿는 영역을 단계별 고리로
//  계산은 netBlast (화면과 분리 — 시험 대상). 고리 위 영역을 누르면 그 영역을 출발점으로 다시 셈
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/enterprise/network/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useMemo, useState } from 'react'

import { useLocale } from 'next-intl'

import { Box, Button, MenuItem, Select, Typography, alpha, useTheme } from '@mui/material'

import { MOAVI_BLUE } from '../MoaviEnterpriseModule'
import { blastBestCut, blastRadius, flowService, widestBlast, type BlastFlow, type BlastZone } from './netBlast'

const RED = '#E24B4A'
const AMBER = '#EF9F27'
const LEVEL_COLOR = [RED, RED, AMBER, '#D4A72C', '#9C8F55']

const TEXT = {
  ko: {
    title: '침해 확산 범위', start: '출발 영역', hint: '허용 규칙만 따라감 · 영역을 누르면 그곳에서 다시 셈',
    ifBreached: '이 영역이 뚫리면', vms: (n: number) => `VM ${n}대`, zones: (z: number, pct: number) => `영역 ${z}곳까지 (전체 VM 의 ${pct}%)`,
    level: (n: number) => `${n}단계`, direct: '바로', through: (n: number) => `${n - 1}번 거쳐서`,
    contained: '다른 영역으로 가는 허용 규칙이 없습니다 — 여기서 막힙니다', unreached: '닿지 않음',
    cut: '줄이는 방법', cutText: (from: string, to: string, svc: string, n: number) => `${from} → ${to} (${svc}) 규칙을 좁히면 VM ${n}대 줄어듦`,
    open: '이 영역 열기', noZones: '영역이 없습니다', origin: '출발점',
  },
  en: {
    title: 'Blast radius', start: 'Start zone', hint: 'Follows allow rules only · click a zone to start from it',
    ifBreached: 'If this zone is breached', vms: (n: number) => `${n} VMs`, zones: (z: number, pct: number) => `in ${z} zones (${pct}% of all VMs)`,
    level: (n: number) => `Step ${n}`, direct: 'directly', through: (n: number) => `via ${n - 1} zone${n - 1 === 1 ? '' : 's'}`,
    contained: 'No allow rule leads to another zone — it stops here', unreached: 'Not reached',
    cut: 'How to shrink it', cutText: (from: string, to: string, svc: string, n: number) => `Narrow ${from} → ${to} (${svc}) to cut ${n} VMs`,
    open: 'Open this zone', noZones: 'No zone', origin: 'start',
  },
}

export default function MoaviZoneBlast({ zones, flows, onOpenZone }: {
  zones: BlastZone[]
  flows: BlastFlow[]
  onOpenZone?: (zoneId: string) => void
}) {
  const theme = useTheme()
  const dark = theme.palette.mode === 'dark'
  const L = TEXT[useLocale() === 'en' ? 'en' : 'ko']
  const widest = useMemo(() => widestBlast(zones, flows), [zones, flows])
  const [picked, setPicked] = useState<string | null>(null)
  const startId = picked && zones.some(z => z.id === picked) ? picked : widest?.start.id ?? zones[0]?.id ?? null
  const result = useMemo(() => (startId ? blastRadius(zones, flows, startId) : null), [zones, flows, startId])
  const cut = useMemo(() => (startId ? blastBestCut(zones, flows, startId) : null), [zones, flows, startId])

  if (!zones.length || !result) return <Box sx={{ flex: 1, display: 'grid', placeItems: 'center', color: 'text.secondary' }}>{L.noZones}</Box>

  const name = (id: string) => zones.find(z => z.id === id)?.name ?? id
  const reachedIds = new Set(result.steps.map(s => s.zone.id))
  const unreached = zones.filter(z => z.id !== result.start.id && !reachedIds.has(z.id))
  const levels = Math.max(1, result.maxLevel)
  const W = 640, H = 460, cx = W / 2, cy = H / 2
  const ringR = (lv: number) => 70 + (lv / levels) * 140
  const pos = new Map<string, { x: number; y: number }>([[result.start.id, { x: cx, y: cy }]])
  for (let lv = 1; lv <= result.maxLevel; lv++) {
    const here = result.steps.filter(s => s.level === lv)
    here.forEach((s, i) => {
      const a = -Math.PI / 2 + (i / here.length) * Math.PI * 2 + lv * 0.45
      pos.set(s.zone.id, { x: cx + Math.cos(a) * ringR(lv), y: cy + Math.sin(a) * ringR(lv) * 0.82 })
    })
  }
  const pct = result.totalVms ? Math.round((result.reachedVms / result.totalVms) * 100) : 0

  return (
    <Box data-testid='zone-blast' sx={{ flex: 1, minHeight: 0, display: 'grid', gridTemplateColumns: { xs: '1fr', md: 'minmax(0, 1fr) 280px' }, bgcolor: dark ? '#0F1626' : '#F6F8FC' }}>
      <Box sx={{ position: 'relative', minHeight: 420 }}>
        <Box sx={{ position: 'absolute', top: 10, left: 12, zIndex: 2, display: 'flex', alignItems: 'center', gap: 1 }}>
          <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75, px: 1.25, py: 0.5, borderRadius: 5, bgcolor: RED, color: '#fff', fontSize: 12, fontWeight: 700 }}>
            <i className='ri-focus-3-line' aria-hidden='true' />{L.title}
          </Box>
          <Select size='small' value={result.start.id} onChange={e => setPicked(String(e.target.value))} inputProps={{ 'aria-label': L.start }} sx={{ bgcolor: 'background.paper', fontSize: 13, height: 30, minWidth: 150 }}>
            {zones.map(z => <MenuItem key={z.id} value={z.id}>{z.name}</MenuItem>)}
          </Select>
        </Box>
        <Box component='svg' viewBox={`0 0 ${W} ${H}`} sx={{ width: W, maxWidth: '100%', height: 'auto', display: 'block', mx: 'auto', pt: 5 }} role='img' aria-label={`${L.title}: ${result.start.name}`}>
          {Array.from({ length: levels }, (_, i) => levels - i).map(lv => (
            <ellipse key={lv} cx={cx} cy={cy} rx={ringR(lv)} ry={ringR(lv) * 0.82} fill={alpha(LEVEL_COLOR[Math.min(lv, 4)], dark ? 0.08 : 0.05)} stroke={alpha(LEVEL_COLOR[Math.min(lv, 4)], 0.45)} strokeDasharray='5 5' />
          ))}
          {result.steps.map(s => {
            const a = pos.get(s.via.from), b = pos.get(s.zone.id)
            if (!a || !b) return null
            const c = LEVEL_COLOR[Math.min(s.level, 4)]
            return (
              <g key={`l-${s.zone.id}`}>
                <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={c} strokeWidth={s.level === 1 ? 3.5 : 2.5} strokeDasharray={s.level > 1 ? '7 4' : undefined} opacity={0.85} />
                <text x={(a.x + b.x) / 2} y={(a.y + b.y) / 2 - 6} textAnchor='middle' style={{ fontSize: 11, fontWeight: 600, fill: c }}>{s.via.services.slice(0, 2).join(', ')}{s.via.services.length > 2 ? ' …' : ''}</text>
              </g>
            )
          })}
          {/* 출발점 */}
          <g data-testid='blast-start'>
            <circle cx={cx} cy={cy} r={46} fill={alpha(RED, 0.18)} stroke={RED} strokeWidth={3} />
            <circle cx={cx} cy={cy} r={58} fill='none' stroke={alpha(RED, 0.35)} strokeWidth={2} />
            <text x={cx} y={cy - 2} textAnchor='middle' style={{ fontSize: 14, fontWeight: 800, fill: dark ? '#FFB3B2' : '#A32D2D' }}>{result.start.name}</text>
            <text x={cx} y={cy + 15} textAnchor='middle' style={{ fontSize: 11, fill: dark ? '#FFB3B2' : '#A32D2D' }}>{L.origin}</text>
          </g>
          {result.steps.map(s => {
            const p = pos.get(s.zone.id)!
            const c = LEVEL_COLOR[Math.min(s.level, 4)]
            const w = Math.max(78, s.zone.name.length * 8 + 30)
            return (
              <g key={s.zone.id} data-testid={`blast-zone-${s.zone.id}`} data-level={s.level} style={{ cursor: 'pointer' }} onClick={() => setPicked(s.zone.id)}>
                <rect x={p.x - w / 2} y={p.y - 17} width={w} height={34} rx={12} fill={c} />
                <text x={p.x} y={p.y - 1} textAnchor='middle' style={{ fontSize: 12.5, fontWeight: 700, fill: '#fff' }}>{s.zone.name}</text>
                <text x={p.x} y={p.y + 12} textAnchor='middle' style={{ fontSize: 10, fill: '#fff', opacity: 0.9 }}>VM {s.zone.members}</text>
              </g>
            )
          })}
          {unreached.map((z, i) => {
            const x = 24 + i * 96, y = H - 26
            return (
              <g key={z.id} style={{ cursor: 'pointer' }} onClick={() => setPicked(z.id)}>
                <rect x={x} y={y - 14} width={88} height={26} rx={10} fill={dark ? '#1B2436' : '#fff'} stroke={dark ? '#3A4660' : '#D6DCE6'} />
                <text x={x + 44} y={y + 3} textAnchor='middle' style={{ fontSize: 11, fill: dark ? '#9AA5B8' : '#667085' }}>{z.name}</text>
              </g>
            )
          })}
          {unreached.length > 0 && <text x={24} y={H - 48} style={{ fontSize: 11, fill: dark ? '#9AA5B8' : '#667085' }}>{L.unreached}</text>}
          <text x={W - 14} y={24} textAnchor='end' style={{ fontSize: 11, fill: dark ? '#9AA5B8' : '#667085' }}>{L.hint}</text>
        </Box>
      </Box>

      {/* 오른쪽 요약 */}
      <Box sx={{ borderLeft: { md: 1 }, borderTop: { xs: 1, md: 0 }, borderColor: 'divider', bgcolor: 'background.paper', p: 2.25, display: 'flex', flexDirection: 'column', gap: 1.5 }}>
        <Box>
          <Typography sx={{ fontSize: '0.75rem', color: 'text.secondary' }}>{L.ifBreached}</Typography>
          <Typography data-testid='blast-reached' sx={{ fontSize: '1.5rem', fontWeight: 800, color: result.reachedVms ? RED : '#1D9E75', lineHeight: 1.2 }}>{L.vms(result.reachedVms)}</Typography>
          <Typography sx={{ fontSize: '0.72rem', color: 'text.secondary' }}>{result.steps.length ? L.zones(result.reachedZones, pct) : L.contained}</Typography>
        </Box>
        {Array.from({ length: result.maxLevel }, (_, i) => i + 1).map(lv => {
          const here = result.steps.filter(s => s.level === lv)
          const c = LEVEL_COLOR[Math.min(lv, 4)]
          return (
            <Box key={lv} sx={{ display: 'flex', gap: 1.25, alignItems: 'flex-start', pt: 1.25, borderTop: 1, borderColor: 'divider' }}>
              <Box sx={{ width: 22, height: 22, borderRadius: '50%', bgcolor: c, color: '#fff', fontSize: 11, fontWeight: 700, display: 'grid', placeItems: 'center', flexShrink: 0 }}>{lv}</Box>
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <Typography sx={{ fontSize: '0.78rem', fontWeight: 700 }} noWrap>{here.map(s => s.zone.name).join(', ')}</Typography>
                <Typography sx={{ fontSize: '0.72rem', color: 'text.secondary' }}>{lv === 1 ? L.direct : L.through(lv)}</Typography>
              </Box>
              <Typography sx={{ fontSize: '0.74rem', color: 'text.secondary', flexShrink: 0 }}>{L.vms(here.reduce((n, s) => n + s.zone.members, 0))}</Typography>
            </Box>
          )
        })}
        {cut && (
          <Box data-testid='blast-cut' sx={{ mt: 0.5, p: 1.5, borderRadius: 3, bgcolor: alpha(MOAVI_BLUE, 0.07) }}>
            <Typography sx={{ fontSize: '0.76rem', fontWeight: 700, color: MOAVI_BLUE, display: 'flex', alignItems: 'center', gap: 0.5 }}><i className='ri-lightbulb-flash-line' aria-hidden='true' />{L.cut}</Typography>
            <Typography sx={{ fontSize: '0.72rem', color: 'text.secondary', mt: 0.5 }}>{L.cutText(name(cut.flow.src_zone_id), name(cut.flow.dst_zone_id), flowService(cut.flow), cut.saves)}</Typography>
          </Box>
        )}
        {onOpenZone && (
          <Button size='small' variant='outlined' onClick={() => onOpenZone(result.start.id)} sx={{ mt: 'auto', textTransform: 'none', alignSelf: 'flex-start' }}>{L.open}</Button>
        )}
      </Box>
    </Box>
  )
}
