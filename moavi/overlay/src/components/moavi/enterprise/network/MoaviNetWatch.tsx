'use client'

// MOAVI 현황 > 한눈에 보기 — 흐름 관제
//  가운데 작은 흐름 지도(영역 사이 선 · 움직이는 점 · 막힌 곳 ✕), 오른쪽에 스캔 의심 · 최근 막힌 흐름 · 많이 막힌 포트
//  대시보드가 이미 읽은 정책 · 관찰 흐름만 씀 (새 요청 없음). 지도를 자세히 보려면 영역과 규칙 > 지도
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/enterprise/network/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useMemo } from 'react'

import { useLocale } from 'next-intl'

import { Box, Button, ButtonBase, Skeleton, Typography, alpha, useTheme } from '@mui/material'

import type { MicrosegFlow, MicrosegSuggestion, MicrosegZone } from '@/lib/microseg/types'
import { EDGE_COLORS } from '@/app/(dashboard)/automation/network/components/microseg/zoneGraph'

import { srAgo } from '../srDashboard'
import MoaviFlowPulse from './MoaviFlowPulse'
import { netWatch } from './netWatch'
import type { PortCat } from './flowPulse'

const TEXT = {
  ko: {
    title: '흐름 관제', sub: '영역 사이 실제 통신 · 막힌 곳은 ✕', openMap: '흐름 지도에서 자세히', noZones: '영역을 만들면 영역 사이 흐름이 여기에 보입니다.',
    scan: '스캔 의심', scanText: (src: string, zone: string, n: number) => `${src} → ${zone} 포트 ${n}개`, scanHint: '한 출발지가 한 영역의 포트를 많이 두드렸습니다',
    recent: '최근 막힌 흐름', noRecent: '막힌 흐름이 없습니다', ports: '많이 막힌 포트', noPorts: '—', allBlocked: '막힌 흐름 모두 보기',
    times: (n: number) => `${n.toLocaleString()}회`, scanRow: (n: number) => `포트 ${n}개 (스캔)`, unknown: '알 수 없음',
    cat: { remote: '원격', web: '웹', db: 'DB', monitor: '감시', name: '이름·공유', other: '기타' } as Record<PortCat, string>,
  },
  en: {
    title: 'Flow watch', sub: 'real traffic between zones · ✕ where it is blocked', openMap: 'Open the flow map', noZones: 'Create zones: the flows between them show here.',
    scan: 'Likely scan', scanText: (src: string, zone: string, n: number) => `${src} → ${zone}, ${n} ports`, scanHint: 'One source knocked on many ports of one zone',
    recent: 'Latest blocked flows', noRecent: 'No blocked flow', ports: 'Most blocked ports', noPorts: '—', allBlocked: 'See all blocked flows',
    times: (n: number) => `${n.toLocaleString()}×`, scanRow: (n: number) => `${n} ports (scan)`, unknown: 'unknown',
    cat: { remote: 'Remote', web: 'Web', db: 'DB', monitor: 'Monitoring', name: 'Naming/shares', other: 'Other' } as Record<PortCat, string>,
  },
}

export type NetWatchProps = {
  zones: MicrosegZone[]
  flows: MicrosegFlow[]
  suggestions: MicrosegSuggestion[]
  loading?: boolean
  /** 영역과 규칙 > 지도 */
  onOpenMap: () => void
  /** 막힌 흐름 (관찰) — 영역 · 종류로 */
  onOpenObservation: (focus?: { zoneId?: string; kind?: 'blocked' }) => void
}

export default function MoaviNetWatch({ zones, flows, suggestions, loading, onOpenMap, onOpenObservation }: NetWatchProps) {
  const theme = useTheme()
  const dark = theme.palette.mode === 'dark'
  const en = useLocale() === 'en'
  const L = TEXT[en ? 'en' : 'ko']
  const w = useMemo(() => netWatch(suggestions), [suggestions])
  const input = useMemo(() => ({ zones, flows, suggestions, members: null }), [zones, flows, suggestions])
  const zoneName = (id: string) => zones.find(z => z.id === id)?.name ?? ''
  const WARN = theme.palette.warning.main
  const BLUE = EDGE_COLORS.blocked
  const maxHits = Math.max(1, ...w.ports.map(p => p.hits))
  const panel = { border: 1, borderColor: 'divider', borderRadius: 3, bgcolor: 'background.paper', p: 1.75 }
  const head = (text: string, extra?: React.ReactNode) => (
    <Box sx={{ display: 'flex', alignItems: 'center', mb: 1 }}>
      <Typography sx={{ fontWeight: 700, fontSize: '0.86rem', flex: 1 }}>{text}</Typography>
      {extra}
    </Box>
  )

  return (
    <Box data-testid='net-watch' sx={{ border: 1, borderColor: 'divider', borderRadius: 4, bgcolor: 'background.paper', p: { xs: 2, md: 2.5 }, mb: 2.5 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, mb: 1.75, flexWrap: 'wrap' }}>
        <Box sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: theme.palette.success.main, boxShadow: `0 0 0 4px ${alpha(theme.palette.success.main, 0.18)}` }} />
        <Typography sx={{ fontWeight: 800, fontSize: '1rem' }}>{L.title}</Typography>
        <Typography sx={{ fontSize: '0.78rem', color: 'text.secondary' }}>{L.sub}</Typography>
        <Box sx={{ flex: 1 }} />
        <Button size='small' variant='outlined' onClick={onOpenMap} endIcon={<i className='ri-arrow-right-line' />} sx={{ textTransform: 'none', borderRadius: 2 }} data-testid='net-watch-map'>{L.openMap}</Button>
      </Box>

      {loading ? (
        <Skeleton variant='rounded' height={420} />
      ) : (
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', lg: 'minmax(0, 1fr) 320px' }, gap: 2 }}>
          <Box sx={{ minWidth: 0, display: 'flex' }}>
            {zones.length ? (
              <MoaviFlowPulse compact input={input} onSelectZone={zoneId => onOpenObservation({ zoneId })} onOpenObservation={zoneId => onOpenObservation({ zoneId })} />
            ) : (
              <Box sx={{ flex: 1, minHeight: 200, display: 'grid', placeItems: 'center', color: 'text.secondary', border: 1, borderColor: 'divider', borderRadius: 3, borderStyle: 'dashed' }}>{L.noZones}</Box>
            )}
          </Box>

          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, minWidth: 0 }}>
            {w.scans.map(sc => (
              <ButtonBase key={`${sc.src}>${sc.dstZone}`} data-testid='net-watch-scan' onClick={() => onOpenObservation({ zoneId: sc.dstZone, kind: 'blocked' })}
                sx={{ display: 'flex', alignItems: 'flex-start', gap: 1.25, textAlign: 'left', p: 1.5, borderRadius: 3, border: 1, borderColor: alpha(WARN, 0.6), bgcolor: alpha(WARN, dark ? 0.12 : 0.08), justifyContent: 'flex-start' }}>
                <Box sx={{ width: 30, height: 30, borderRadius: 2, display: 'grid', placeItems: 'center', bgcolor: WARN, color: '#fff', flexShrink: 0 }}><i className='ri-radar-line' /></Box>
                <Box sx={{ minWidth: 0 }}>
                  <Typography sx={{ fontSize: '0.74rem', fontWeight: 800, color: dark ? 'warning.light' : 'warning.dark' }}>{L.scan} · {srAgo(sc.lastSeen, en)}</Typography>
                  <Typography sx={{ fontSize: '0.84rem', fontWeight: 700 }} noWrap>{L.scanText(sc.src || L.unknown, zoneName(sc.dstZone) || L.unknown, sc.ports)}</Typography>
                  <Typography sx={{ fontSize: '0.72rem', color: 'text.secondary' }}>{L.scanHint}</Typography>
                </Box>
              </ButtonBase>
            ))}

            <Box sx={panel} data-testid='net-watch-recent'>
              {head(L.recent, <Button size='small' onClick={() => onOpenObservation({ kind: 'blocked' })} sx={{ textTransform: 'none', minWidth: 0, fontSize: '0.74rem' }}>{L.allBlocked}</Button>)}
              {!w.recent.length && <Typography sx={{ fontSize: '0.8rem', color: 'text.secondary' }}>{L.noRecent}</Typography>}
              {w.recent.map(r => (
                <ButtonBase key={r.id} onClick={() => onOpenObservation({ zoneId: r.dstZone || undefined, kind: 'blocked' })}
                  sx={{ display: 'flex', width: '100%', gap: 1, alignItems: 'center', py: 0.6, px: 0.5, borderRadius: 1.5, justifyContent: 'flex-start', textAlign: 'left', '&:hover': { bgcolor: 'action.hover' } }}>
                  <Box sx={{ width: 18, height: 18, borderRadius: '50%', border: 2, borderColor: r.scan ? WARN : BLUE, color: r.scan ? WARN : BLUE, display: 'grid', placeItems: 'center', fontSize: 10, fontWeight: 900, flexShrink: 0 }}>✕</Box>
                  <Box sx={{ minWidth: 0, flex: 1 }}>
                    <Typography sx={{ fontSize: '0.8rem', fontWeight: 600 }} noWrap>{zoneName(r.srcZone) || r.src || L.unknown} → {zoneName(r.dstZone) || r.dst}</Typography>
                    <Typography sx={{ fontSize: '0.72rem', color: r.scan ? (dark ? 'warning.light' : 'warning.dark') : 'text.secondary', fontWeight: r.scan ? 700 : 400 }} noWrap>
                      {r.scan ? L.scanRow(w.scans.find(s => s.src === r.src && s.dstZone === r.dstZone)?.ports ?? 0) : r.service} · {L.times(r.hits)}
                    </Typography>
                  </Box>
                  <Typography sx={{ fontSize: '0.7rem', color: 'text.secondary', flexShrink: 0 }}>{srAgo(r.lastSeen, en)}</Typography>
                </ButtonBase>
              ))}
            </Box>

            <Box sx={panel} data-testid='net-watch-ports'>
              {head(L.ports)}
              {!w.ports.length && <Typography sx={{ fontSize: '0.8rem', color: 'text.secondary' }}>{L.noPorts}</Typography>}
              {w.ports.map(p => (
                <Box key={p.service} sx={{ py: 0.5 }}>
                  <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 0.75, mb: 0.4 }}>
                    <Typography sx={{ fontSize: '0.8rem', fontWeight: 600, flex: 1, minWidth: 0 }} noWrap>{p.service}</Typography>
                    <Typography sx={{ fontSize: '0.68rem', color: 'text.secondary' }}>{L.cat[p.cat]}</Typography>
                    <Typography sx={{ fontSize: '0.76rem', fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>{L.times(p.hits)}</Typography>
                  </Box>
                  <Box sx={{ height: 6, borderRadius: 3, bgcolor: alpha(BLUE, 0.12), overflow: 'hidden' }}>
                    <Box sx={{ height: '100%', width: `${Math.max(4, (p.hits / maxHits) * 100)}%`, borderRadius: 3, background: `linear-gradient(90deg, ${alpha(BLUE, 0.6)}, ${BLUE})` }} />
                  </Box>
                </Box>
              ))}
            </Box>
          </Box>
        </Box>
      )}
    </Box>
  )
}
