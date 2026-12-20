'use client'

// MOAVI DRS 호스트 지도 — 노드마다 VM 블록(크기 = 메모리 또는 쓰는 CPU), 권고 이동은 점선 블록과 아래 화살표
//  계산은 drsModel.drsHostTiles — 여기는 그리기만
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/enterprise/drs/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useCallback, useLayoutEffect, useRef, useState } from 'react'

import { useLocale } from 'next-intl'

import { Box, ToggleButton, ToggleButtonGroup, Tooltip, Typography, alpha, useTheme } from '@mui/material'

import { MOAVI_BLUE } from '../MoaviEnterpriseModule'
import { drsLoadTone, type DrsMetric, type HostTile } from './drsModel'

const TONE = { hot: '#E24B4A', warm: '#EF9F27', ok: '#1D9E75' } as const
const MAX_BLOCKS = 9

const TEXT = {
  ko: {
    title: 'VM 배치 지도', hint: '블록 = VM (크기는 메모리) · 점선 = 추천 이동', hintCpu: '블록 = VM (크기는 쓰는 CPU) · 점선 = 추천 이동',
    memory: '메모리', cpu: 'CPU', vms: (n: number) => `VM ${n}대`, more: (n: number) => `+${n}`, off: '꺼짐', maint: '점검 중',
    avg: (v: number) => `평균 ${v.toFixed(0)}%`, empty: 'VM 없음', moving: (to: string) => `${to} 로 옮기라는 추천`, incoming: (from: string) => `${from} 에서 옮겨 올 VM`,
  },
  en: {
    title: 'Host map', hint: 'Block = VM (sized by memory) · dashed = recommended move', hintCpu: 'Block = VM (sized by CPU in use) · dashed = recommended move',
    memory: 'Memory', cpu: 'CPU', vms: (n: number) => `${n} VM${n === 1 ? '' : 's'}`, more: (n: number) => `+${n}`, off: 'Offline', maint: 'Maintenance',
    avg: (v: number) => `avg ${v.toFixed(0)}%`, empty: 'No VMs', moving: (to: string) => `Recommended to move to ${to}`, incoming: (from: string) => `Coming from ${from}`,
  },
}

export interface MoaviDrsHostMapProps {
  tiles: HostTile[]
  metric: DrsMetric
  onMetric: (m: DrsMetric) => void
  /** 켜진 노드의 평균 사용률 (지금 고른 기준) */
  avg: number
  /** 이동 블록을 누르면 그 권고를 엶 */
  onOpenRec?: (recId: string) => void
}

export default function MoaviDrsHostMap({ tiles, metric, onMetric, avg, onOpenRec }: MoaviDrsHostMapProps) {
  const theme = useTheme()
  const dark = theme.palette.mode === 'dark'
  const L = TEXT[useLocale() === 'en' ? 'en' : 'ko']
  const wrap = useRef<HTMLDivElement | null>(null)
  const cards = useRef(new Map<string, HTMLDivElement>())
  const [xs, setXs] = useState<Record<string, number>>({})
  const [width, setWidth] = useState(0)

  const moves = tiles.flatMap(tile => tile.blocks.filter(b => b.kind === 'incoming').map(b => ({ from: (b as any).from as string, to: tile.node, rec: (b as any).rec as string })))

  const measure = useCallback(() => {
    const box = wrap.current?.getBoundingClientRect()
    if (!box) return
    const next: Record<string, number> = {}
    cards.current.forEach((el, node) => {
      const r = el.getBoundingClientRect()
      next[node] = r.left - box.left + r.width / 2
    })
    setXs(next)
    setWidth(box.width)
  }, [])

  useLayoutEffect(() => {
    measure()
    if (typeof ResizeObserver === 'undefined' || !wrap.current) return
    const ro = new ResizeObserver(() => measure())
    ro.observe(wrap.current)
    return () => ro.disconnect()
  }, [measure, tiles.length])

  const fmt = (v: number) => `${Math.round(v)}%`

  return (
    <Box sx={{ border: 1, borderColor: 'divider', borderRadius: 3, bgcolor: 'background.paper', overflow: 'hidden' }} data-testid='drs-host-map'>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, px: 2, py: 1.25, borderBottom: 1, borderColor: 'divider', flexWrap: 'wrap' }}>
        <i className='ri-node-tree' style={{ fontSize: 18, color: MOAVI_BLUE }} aria-hidden='true' />
        <Typography sx={{ fontWeight: 600, fontSize: '0.9rem' }}>{L.title}</Typography>
        <Typography sx={{ fontSize: '0.74rem', color: 'text.secondary' }}>{metric === 'memory' ? L.hint : L.hintCpu}</Typography>
        <Typography sx={{ fontSize: '0.74rem', color: 'text.secondary', ml: 'auto' }}>{L.avg(avg)}</Typography>
        <ToggleButtonGroup
          size='small' exclusive value={metric} onChange={(_, v) => v && onMetric(v)}
          sx={{ '& .MuiToggleButton-root': { py: 0.25, px: 1.25, fontSize: '0.74rem', textTransform: 'none' }, '& .Mui-selected': { color: `${MOAVI_BLUE} !important`, bgcolor: `${alpha(MOAVI_BLUE, 0.1)} !important`, fontWeight: 600 } }}
        >
          <ToggleButton value='memory'>{L.memory}</ToggleButton>
          <ToggleButton value='cpu'>{L.cpu}</ToggleButton>
        </ToggleButtonGroup>
      </Box>

      <Box ref={wrap} sx={{ position: 'relative', p: 2, pb: moves.length ? 0 : 2 }}>
        <Box sx={{ display: 'grid', gridTemplateColumns: `repeat(auto-fill, minmax(${tiles.length > 6 ? 150 : 180}px, 1fr))`, gap: 1.5 }}>
          {tiles.map(tile => {
            const tone = !tile.online ? null : TONE[drsLoadTone(tile.usage, avg)]
            const color = tone || theme.palette.text.disabled
            const total = tile.blocks.reduce((s, b) => s + b.size, 0) || 1
            const shown = tile.blocks.slice(0, MAX_BLOCKS)
            const hidden = tile.blocks.length - shown.length
            return (
              <Box
                key={tile.node}
                ref={(el: HTMLDivElement | null) => { if (el) cards.current.set(tile.node, el); else cards.current.delete(tile.node) }}
                data-testid={`drs-host-${tile.node}`}
                sx={{ border: '1px solid', borderColor: tone === TONE.hot ? alpha(TONE.hot, 0.7) : 'divider', borderRadius: 2, overflow: 'hidden', opacity: tile.online ? 1 : 0.55 }}
              >
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, px: 1.25, py: 0.75, bgcolor: alpha(color, dark ? 0.2 : 0.1) }}>
                  <i className='ri-server-line' style={{ fontSize: 14, color }} aria-hidden='true' />
                  <Typography noWrap sx={{ fontWeight: 600, fontSize: '0.8rem', color, flex: 1, minWidth: 0 }}>{tile.node}</Typography>
                  {!tile.online ? (
                    <Typography sx={{ fontSize: '0.72rem', fontWeight: 600, color }}>{L.off}</Typography>
                  ) : (
                    <Typography sx={{ fontSize: '0.76rem', fontWeight: 700, color, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
                      {fmt(tile.usage)}{tile.usageAfter !== null && <Box component='span' sx={{ color: MOAVI_BLUE }}> → {fmt(tile.usageAfter)}</Box>}
                    </Typography>
                  )}
                </Box>
                <Box sx={{ height: 4, bgcolor: 'action.hover' }}>
                  <Box sx={{ height: '100%', width: `${Math.min(100, tile.usage)}%`, bgcolor: color }} />
                </Box>
                <Box sx={{ height: 104, p: 0.75, display: 'flex', flexWrap: 'wrap', alignContent: 'flex-start', gap: '3px', overflow: 'hidden' }}>
                  {shown.length === 0 && <Typography sx={{ fontSize: '0.72rem', color: 'text.disabled', m: 'auto' }}>{L.empty}</Typography>}
                  {shown.map(b => {
                    const share = b.size / total
                    const big = share >= 0.3
                    const w = `calc(${Math.min(100, Math.max(big ? 48 : 22, share * 100))}% - 3px)`
                    const incoming = b.kind === 'incoming'
                    const moving = b.kind === 'vm' && !!b.moving
                    const recId = incoming ? (b as any).rec : moving ? (b as any).moving : undefined
                    const tip = incoming ? `${b.name} — ${L.incoming((b as any).from)}` : moving ? `${b.name} — ${L.moving(moves.find(m => m.rec === (b as any).moving)?.to || '')}` : b.name
                    return (
                      <Tooltip key={`${b.kind}-${b.vmid}`} title={tip} arrow disableInteractive>
                        <Box
                          onClick={recId && onOpenRec ? () => onOpenRec(recId) : undefined}
                          data-testid={incoming ? `drs-incoming-${b.vmid}` : moving ? `drs-moving-${b.vmid}` : undefined}
                          sx={{
                            width: w, height: big ? 46 : 22, borderRadius: 0.75, px: 0.6, py: 0.2,
                            fontSize: '0.66rem', lineHeight: '18px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
                            cursor: recId && onOpenRec ? 'pointer' : 'default',
                            ...(incoming
                              ? { border: `1.5px dashed ${MOAVI_BLUE}`, color: MOAVI_BLUE, bgcolor: alpha(MOAVI_BLUE, 0.06), fontWeight: 600 }
                              : {
                                  color: '#fff',
                                  bgcolor: b.kind === 'vm' && !b.running ? theme.palette.action.disabled : alpha(color, 0.55 + Math.min(0.4, share)),
                                  outline: moving ? `2px dashed ${MOAVI_BLUE}` : 'none', outlineOffset: -2,
                                }),
                          }}
                        >
                          {incoming ? `+ ${b.name}` : b.name}
                        </Box>
                      </Tooltip>
                    )
                  })}
                  {hidden > 0 && (
                    <Box sx={{ height: 22, px: 0.75, borderRadius: 0.75, fontSize: '0.66rem', lineHeight: '22px', color: 'text.secondary', bgcolor: 'action.hover' }}>{L.more(hidden)}</Box>
                  )}
                </Box>
                <Box sx={{ display: 'flex', justifyContent: 'space-between', px: 1.25, pb: 0.75 }}>
                  <Typography sx={{ fontSize: '0.68rem', color: 'text.secondary' }}>{L.vms(tile.vmCount)}</Typography>
                  {tile.maintenance && <Typography sx={{ fontSize: '0.68rem', color: 'warning.main', fontWeight: 600 }}>{L.maint}</Typography>}
                </Box>
              </Box>
            )
          })}
        </Box>

        {/* 권고 이동 화살표 — 출발 노드 아래에서 도착 노드 아래로 */}
        {moves.length > 0 && width > 0 && (
          <svg width='100%' height={18 + moves.length * 10} viewBox={`0 0 ${width} ${18 + moves.length * 10}`} style={{ display: 'block' }} aria-hidden='true'>
            <defs>
              <marker id='moavi-drs-arrow' viewBox='0 0 10 10' refX='5' refY='5' markerWidth='6' markerHeight='6' orient='auto'>
                <path d='M0,0 L10,5 L0,10 z' fill={MOAVI_BLUE} />
              </marker>
            </defs>
            {moves.map((m, i) => {
              const a = xs[m.from], b = xs[m.to]
              if (a === undefined || b === undefined) return null
              const depth = 12 + i * 10
              return (
                <path
                  key={m.rec}
                  d={`M ${a - 6} 2 C ${a - 6} ${depth}, ${b + 6} ${depth}, ${b + 6} 3`}
                  fill='none' stroke={MOAVI_BLUE} strokeWidth={1.75} strokeDasharray='5 4' markerEnd='url(#moavi-drs-arrow)'
                />
              )
            })}
          </svg>
        )}
      </Box>
    </Box>
  )
}
