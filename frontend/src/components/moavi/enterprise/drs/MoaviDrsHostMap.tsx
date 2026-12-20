'use client'

// MOAVI DRS 호스트 지도 — 노드마다 VM 블록(크기 = 메모리 또는 쓰는 CPU), 권고 이동은 번호 붙은 점선 블록과 아래 목록 (카드가 여러 줄이어도 맞게)
//  계산은 drsModel.drsHostTiles — 여기는 그리기만
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/enterprise/drs/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useLocale } from 'next-intl'

import { Box, ToggleButton, ToggleButtonGroup, Tooltip, Typography, alpha, useTheme } from '@mui/material'

import { MOAVI_BLUE } from '../MoaviEnterpriseModule'
import { drsLoadTone, drsTileLayout, type DrsMetric, type HostTile } from './drsModel'

const TONE = { hot: '#E24B4A', warm: '#EF9F27', ok: '#1D9E75' } as const
const INK = { hot: '#fff', warm: '#2b1a00', ok: '#fff' } as const

const TEXT = {
  ko: {
    title: 'VM 배치 지도', hint: '블록 = VM (메모리 많이 쓰는 순) · 점선 = 추천 이동', hintCpu: '블록 = VM (CPU 많이 쓰는 순) · 점선 = 추천 이동',
    memory: '메모리', cpu: 'CPU', vms: (n: number) => `VM ${n}대`, more: (n: number) => `+${n}`, off: '꺼짐', maint: '점검 중',
    avg: (v: number) => `평균 ${v.toFixed(0)}%`, empty: 'VM 없음', moving: (to: string) => `${to} 로 옮기라는 추천`, incoming: (from: string) => `${from} 에서 옮겨 올 VM`,
  },
  en: {
    title: 'Host map', hint: 'Block = VM (most memory first) · dashed = recommended move', hintCpu: 'Block = VM (most CPU first) · dashed = recommended move',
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

  const moves = tiles.flatMap(tile => tile.blocks.flatMap(b => (b.kind === 'incoming' ? [{ vmid: b.vmid, name: b.name, from: b.from, to: tile.node, rec: b.rec }] : [])))
  const numberOf = new Map(moves.map((m, i) => [m.rec, i + 1]))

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

      <Box sx={{ p: 2 }}>
        <Box sx={{ display: 'grid', gridTemplateColumns: `repeat(auto-fill, minmax(220px, 1fr))`, gap: 1.5 }}>
          {tiles.map(tile => {
            const level = drsLoadTone(tile.usage, avg)
            const tone = !tile.online ? null : TONE[level]
            const color = tone || theme.palette.text.disabled
            const { shown, hidden } = drsTileLayout(tile.blocks)
            return (
              <Box
                key={tile.node}
                data-testid={`drs-host-${tile.node}`}
                sx={{ border: '1px solid', borderColor: tone === TONE.hot ? alpha(TONE.hot, 0.7) : 'divider', borderRadius: 2, overflow: 'hidden', opacity: tile.online ? 1 : 0.55 }}
              >
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, px: 1.25, py: 0.75, bgcolor: alpha(color, dark ? 0.2 : 0.1) }}>
                  <i className='ri-server-line' style={{ fontSize: 14, color }} aria-hidden='true' />
                  <Typography noWrap title={tile.node} sx={{ fontWeight: 600, fontSize: '0.8rem', color, flex: 1, minWidth: 0 }}>{tile.node}</Typography>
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
                <Box sx={{ height: 109, p: 0.75, display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gridAutoRows: 22, gridAutoFlow: 'row dense', gap: '3px', overflow: 'hidden' }}>
                  {shown.length === 0 && <Typography sx={{ fontSize: '0.72rem', color: 'text.disabled', gridColumn: 'span 2', gridRow: 'span 4', placeSelf: 'center' }}>{L.empty}</Typography>}
                  {shown.map(({ block: b, cols, rows }) => {
                    const incoming = b.kind === 'incoming'
                    const recId = b.kind === 'incoming' ? b.rec : b.moving
                    const no = recId ? numberOf.get(recId) : undefined
                    const off = b.kind === 'vm' && !b.running
                    const tip = b.kind === 'incoming' ? `${b.name} — ${L.incoming(b.from)}` : recId ? `${b.name} — ${L.moving(moves.find(m => m.rec === recId)?.to || '')}` : b.name
                    return (
                      <Tooltip key={`${b.kind}-${b.vmid}`} title={tip} arrow disableInteractive>
                        <Box
                          onClick={recId && onOpenRec ? () => onOpenRec(recId) : undefined}
                          data-testid={incoming ? `drs-incoming-${b.vmid}` : recId ? `drs-moving-${b.vmid}` : undefined}
                          sx={{
                            gridColumn: `span ${cols}`, gridRow: `span ${rows}`, minWidth: 0, borderRadius: 0.75, px: 0.6, py: 0.2,
                            fontSize: '0.68rem', lineHeight: '18px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
                            cursor: recId && onOpenRec ? 'pointer' : 'default',
                            ...(incoming
                              ? { border: `1.5px dashed ${MOAVI_BLUE}`, lineHeight: '15px', color: MOAVI_BLUE, bgcolor: alpha(MOAVI_BLUE, 0.06), fontWeight: 600 }
                              : {
                                  color: off ? 'text.secondary' : INK[level],
                                  bgcolor: off ? 'action.disabledBackground' : alpha(color, 0.85),
                                  outline: recId ? `2px dashed ${MOAVI_BLUE}` : 'none', outlineOffset: -2,
                                }),
                          }}
                        >
                          {no !== undefined && <MoveNo n={no} />}{incoming ? `+ ${b.name}` : b.name}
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

        {/* 추천 이동 목록 — 번호는 위 점선 블록과 같음 */}
        {moves.length > 0 && (
          <Box data-testid='drs-map-moves' sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(320px, 100%), 1fr))', columnGap: 2, rowGap: 0.25, mt: 1.25 }}>
            {moves.map(m => (
              <Box
                key={m.rec} component={onOpenRec ? 'button' : 'div'} type={onOpenRec ? 'button' : undefined} onClick={onOpenRec ? () => onOpenRec(m.rec) : undefined}
                sx={{
                  display: 'flex', alignItems: 'center', minWidth: 0, textAlign: 'left', border: 0, bgcolor: 'transparent', color: 'text.primary', font: 'inherit', fontSize: '0.76rem',
                  px: 0.5, py: 0.4, borderRadius: 1, cursor: onOpenRec ? 'pointer' : 'default', '&:hover': onOpenRec ? { bgcolor: 'action.hover' } : undefined,
                }}
              >
                <MoveNo n={numberOf.get(m.rec)!} />
                <Box component='span' sx={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', mr: 1 }}>{m.name}</Box>
                <Box component='span' sx={{ color: 'text.secondary', whiteSpace: 'nowrap' }}>{m.from} → {m.to}</Box>
              </Box>
            ))}
          </Box>
        )}
      </Box>
    </Box>
  )
}

/** 추천 이동 번호 — 점선 블록과 아래 목록을 잇는 표시 */
function MoveNo({ n }: { n: number }) {
  return (
    <Box component='span' sx={{ display: 'inline-block', flexShrink: 0, minWidth: 14, height: 14, px: '3px', mr: '4px', borderRadius: '7px', bgcolor: MOAVI_BLUE, color: '#fff', fontSize: '0.6rem', fontWeight: 700, lineHeight: '14px', textAlign: 'center', verticalAlign: '1px' }}>{n}</Box>
  )
}
