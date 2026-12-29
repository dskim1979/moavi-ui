'use client'

// MOAVI 현황 > 한눈에 보기 — 흐름 관제
//  가로 전체의 큰 흐름 지도(영역 사이 선 · 움직이는 점 · 막힌 곳 ✕). 영역을 누르면 다른 화면으로 가지 않고 지도 오른쪽에 그 영역
//  (들어오기 · 나가기 · 막힌 통신 · 허용 흐름). 그 아래 막히고 있는 통신 표와 스캔 의심
//  대시보드가 이미 읽은 정책 · 관찰 흐름만 씀 (새 요청 없음). 지도를 자세히 보려면 현황 > 흐름 지도 (영역)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/enterprise/network/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useMemo, useState } from 'react'

import { useLocale } from 'next-intl'

import { Box, Button, ButtonBase, Skeleton, Typography, alpha, useTheme } from '@mui/material'

import { zoneEgress, type MicrosegFlow, type MicrosegSuggestion, type MicrosegZone } from '@/lib/microseg/types'
import { EDGE_COLORS } from '@/app/(dashboard)/automation/network/components/microseg/zoneGraph'

import { srAgo } from '../srDashboard'
import MoaviFlowPulse from './MoaviFlowPulse'
import { netWatch, topBlockedPairs } from './netWatch'
import { pulseService, type PortCat } from './flowPulse'

const TEXT = {
  ko: {
    title: '흐름 지도', sub: '영역 사이 실제 통신 · 선이 굵을수록 많이 오감 · 막힌 곳은 ✕ · 영역을 누르면 그 영역의 막힌 통신',
    blockedTitle: '지금 판단할 통신 — 많은 순', blockedSub: '허용 흐름에 없어 막혔거나, 영역을 적용하면 막힐 통신입니다. 업무 통신이면 허용, 아니면 무시하세요. 허용한 것은 정책에 대기로 들어가고 적용하면 반영됩니다.',
    allow: '허용', dismiss: '무시', allowed: '허용함 · 적용 대기', dismissed: '무시함', detail: '자세히',
    pick: '지도에서 영역을 누르면 여기에 그 영역의 상태가 나옵니다', close: '닫기', zIn: '들어오기', zOut: '나가기', zMembers: '구성원끼리', isoOn: '서로 막음', isoOff: '서로 허용',
    st: { disabled: '꺼짐', off: '꺼짐', observe: '관찰', enforce: '적용' } as Record<string, string>,
    zBlocked: '이 영역으로 막힌 통신', zNoBlocked: '막힌 통신 없음', zFlows: (n: number) => `허용 흐름 ${n}개`, zIn2: '들어옴', zOut2: '나감', zMore: (n: number) => `외 ${n}개`, toPolicy: '정책에서 고치기', toBlocked: '막힌 통신에서 판단',
    colSrc: '출발', colDst: '목적', colSvc: '서비스', colHits: '횟수', colState: '상태', colAct: '판단', isBlocked: '막힘', isWould: '적용하면 막힘', decide: '판단하기', outside: '영역 밖', openMap: '흐름 지도에서 자세히', noZones: '영역을 만들면 영역 사이 흐름이 여기에 보입니다.',
    scan: '스캔 의심', scanText: (src: string, zone: string, n: number) => `${src} → ${zone} 포트 ${n}개`, scanHint: '한 출발지가 한 영역의 포트를 많이 두드렸습니다',
    recent: '최근 막힌 흐름', noRecent: '막힌 통신이 없습니다', ports: '많이 막힌 포트', noPorts: '—', allBlocked: '막힌 흐름 모두 보기',
    times: (n: number) => `${n.toLocaleString()}회`, scanRow: (n: number) => `포트 ${n}개 (스캔)`, unknown: '알 수 없음',
    cat: { remote: '원격', web: '웹', db: 'DB', monitor: '감시', name: '이름·공유', other: '기타' } as Record<PortCat, string>,
  },
  en: {
    title: 'Flow map', sub: 'real traffic between zones · thicker = more · ✕ where it is blocked · click a zone for its blocked traffic',
    blockedTitle: 'Traffic to decide — most first', blockedSub: 'Not in an allowed flow: blocked, or would be once the zone is enforced. Allow business traffic, dismiss the rest. Allowed traffic waits in the policy until applied.',
    allow: 'Allow', dismiss: 'Dismiss', allowed: 'allowed · waiting to apply', dismissed: 'dismissed', detail: 'Details',
    pick: 'Click a zone on the map to see its state here', close: 'Close', zIn: 'Inbound', zOut: 'Outbound', zMembers: 'Members', isoOn: 'isolated', isoOff: 'may talk',
    st: { disabled: 'off', off: 'off', observe: 'observe', enforce: 'enforce' } as Record<string, string>,
    zBlocked: 'Blocked towards this zone', zNoBlocked: 'Nothing blocked', zFlows: (n: number) => `${n} allowed flows`, zIn2: 'in', zOut2: 'out', zMore: (n: number) => `${n} more`, toPolicy: 'Change in Policy', toBlocked: 'Decide in Blocked traffic',
    colSrc: 'From', colDst: 'To', colSvc: 'Service', colHits: 'Hits', colState: 'State', colAct: 'Decide', isBlocked: 'blocked', isWould: 'would block', decide: 'Decide', outside: 'outside', openMap: 'Open the flow map', noZones: 'Create zones: the flows between them show here.',
    scan: 'Likely scan', scanText: (src: string, zone: string, n: number) => `${src} → ${zone}, ${n} ports`, scanHint: 'One source knocked on many ports of one zone',
    recent: 'Latest blocked flows', noRecent: 'No blocked flow', ports: 'Most blocked ports', noPorts: '—', allBlocked: 'See all blocked flows',
    times: (n: number) => `${n.toLocaleString()}×`, scanRow: (n: number) => `${n} ports (scan)`, unknown: 'unknown',
    cat: { remote: 'Remote', web: 'Web', db: 'DB', monitor: 'Monitoring', name: 'Naming/shares', other: 'Other' } as Record<PortCat, string>,
  },
}

export type NetWatchProps = {
  mapOnly?: boolean
  onZone?: (id: string) => void
  zones: MicrosegZone[]
  flows: MicrosegFlow[]
  suggestions: MicrosegSuggestion[]
  loading?: boolean
  /** 영역과 규칙 > 지도 */
  onOpenMap: () => void
  /** 막힌 흐름 (관찰) — 영역 · 종류로 */
  onOpenObservation: (focus?: { zoneId?: string; kind?: 'blocked' }) => void
  /** 정책 > 허용 흐름 */
  onOpenPolicy?: () => void
  /** 있으면 막히는 통신 표에서 바로 허용 · 무시 (같은 처리: accept / dismiss — 허용은 초안에 들어가고 적용해야 반영) */
  onResolve?: (ids: string[], action: 'accept' | 'dismiss') => Promise<boolean>
  canWrite?: boolean
}

export default function MoaviNetWatch({ mapOnly, onZone, zones, flows, suggestions, loading, onOpenMap, onOpenObservation, onOpenPolicy, onResolve, canWrite = true }: NetWatchProps) {
  const [picked, setPicked] = useState<string | null>(null)
  const [doing, setDoing] = useState<string | null>(null)
  const [done, setDone] = useState<Record<string, 'accept' | 'dismiss'>>({})
  const theme = useTheme()
  const dark = theme.palette.mode === 'dark'
  const en = useLocale() === 'en'
  const L = TEXT[en ? 'en' : 'ko']
  const w = useMemo(() => netWatch(suggestions), [suggestions])
  const pairs = useMemo(() => topBlockedPairs(suggestions), [suggestions])
  const key = (p: { srcZone: string; src: string; dstZone: string; dst: string; service: string }) => `${p.srcZone || p.src}>${p.dstZone || p.dst}>${p.service}`
  const act = async (p: (typeof pairs)[number], action: 'accept' | 'dismiss') => {
    if (!onResolve) return
    setDoing(key(p))
    try { if (await onResolve(p.ids, action)) setDone(d => ({ ...d, [key(p)]: action })) } finally { setDoing(null) }
  }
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

  if (mapOnly) return (
    <Box data-testid='net-watch' sx={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column',
      '& [data-testid="flow-pulse"]': { minHeight: 220 },
      '& [data-testid="flow-pulse"] > div': { borderRadius: '2px' },
    }}>
      {loading ? <Skeleton height={300} /> : !zones.length ? (
        <Typography sx={{ p: 2, color: 'text.secondary' }}>{L.noZones}</Typography>
      ) : (
        <MoaviFlowPulse compact input={input} onSelectZone={onZone} onPickLink={onOpenMap}
          onOpenObservation={id => id && onZone ? onZone(id) : onOpenMap()} />
      )}
    </Box>
  )

  return (
    <Box data-testid='net-watch' sx={{ border: 1, borderColor: 'divider', borderRadius: 4, bgcolor: 'background.paper', p: { xs: 2, md: 2.5 }, mb: 2.5 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, mb: 1.75, flexWrap: 'wrap' }}>
        <Box sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: theme.palette.success.main, boxShadow: `0 0 0 4px ${alpha(theme.palette.success.main, 0.18)}` }} />
        <Typography sx={{ fontWeight: 700, fontSize: '1rem' }}>{L.title}</Typography>
        <Typography sx={{ fontSize: '0.78rem', color: 'text.secondary' }}>{L.sub}</Typography>
        <Box sx={{ flex: 1 }} />
        <Button size='small' variant='outlined' onClick={onOpenMap} endIcon={<i className='ri-arrow-right-line' />} sx={{ textTransform: 'none', borderRadius: 2 }} data-testid='net-watch-map'>{L.openMap}</Button>
      </Box>

      {loading ? (
        <Skeleton variant='rounded' height={420} />
      ) : (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', lg: 'minmax(0, 1fr) 320px' }, gap: 2 }}>
          <Box sx={{ minWidth: 0, display: 'flex', minHeight: 440 }}>
            {zones.length ? (
              <MoaviFlowPulse compact input={input} onSelectZone={setPicked} onOpenObservation={zoneId => (zoneId ? setPicked(zoneId) : onOpenObservation({}))} />
            ) : (
              <Box sx={{ flex: 1, minHeight: 200, display: 'grid', placeItems: 'center', color: 'text.secondary', border: 1, borderColor: 'divider', borderRadius: 3, borderStyle: 'dashed' }}>{L.noZones}</Box>
            )}
          </Box>
          <ZonePeek zone={zones.find(z => z.id === picked) ?? null} zones={zones} flows={flows} suggestions={suggestions} L={L}
            onClose={() => setPicked(null)} onOpenPolicy={onOpenPolicy} onOpenBlocked={zoneId => onOpenObservation({ zoneId, kind: 'blocked' })} />
          </Box>

          {/* MOAVI: 막히고 있는 통신 — 많은 순, 누르면 막힌 통신에서 판단 */}
          <Box sx={{ ...panel, p: 0, overflow: 'hidden' }} data-testid='net-watch-blocked'>
            <Box sx={{ px: 1.75, pt: 1.5, pb: 1 }}>
              <Typography sx={{ fontWeight: 700, fontSize: '0.92rem' }}>{L.blockedTitle}</Typography>
              <Typography sx={{ fontSize: '0.76rem', color: 'text.secondary' }}>{L.blockedSub}</Typography>
            </Box>
            {!pairs.length ? <Typography sx={{ px: 1.75, pb: 1.5, fontSize: '0.8rem', color: 'text.secondary' }}>{L.noRecent}</Typography> : (
              <Box sx={{ overflowX: 'auto' }}>
                <Box component='table' sx={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.82rem', '& th': { textAlign: 'left', fontWeight: 600, color: 'text.secondary', bgcolor: 'action.hover', px: 1.75, py: 0.9, whiteSpace: 'nowrap' }, '& td': { px: 1.75, py: 0.8, borderTop: 1, borderColor: 'divider' } }}>
                  <thead><tr><th>{L.colSrc}</th><th>{L.colDst}</th><th>{L.colSvc}</th><th style={{ textAlign: 'right' }}>{L.colHits}</th><th>{L.colState}</th><th>{L.colAct}</th></tr></thead>
                  <tbody>
                    {pairs.map(p => (
                      <tr key={key(p)}>
                        <td>{zoneName(p.srcZone) || p.src || L.outside}</td>
                        <td>{zoneName(p.dstZone) || p.dst || L.outside}</td>
                        <td>{p.service}</td>
                        <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums', fontWeight: 600 }}>{L.times(p.hits)}</td>
                        <td><Box component='span' sx={{ color: p.blocked ? 'error.main' : (dark ? 'warning.light' : 'warning.dark'), fontWeight: 600 }}>{p.blocked ? L.isBlocked : L.isWould}</Box></td>
                        <td style={{ whiteSpace: 'nowrap' }}>
                          {done[key(p)] ? <Box component='span' sx={{ color: done[key(p)] === 'accept' ? 'success.main' : 'text.secondary', fontWeight: 600 }}>{done[key(p)] === 'accept' ? L.allowed : L.dismissed}</Box>
                            : onResolve ? <Box sx={{ display: 'inline-flex', gap: 0.75 }}>
                              <Button size='small' variant='contained' disableElevation disabled={!canWrite || !!doing} onClick={() => void act(p, 'accept')} sx={{ textTransform: 'none', borderRadius: 1.5, py: 0.25, minWidth: 0 }}>{L.allow}</Button>
                              <Button size='small' variant='outlined' disabled={!canWrite || !!doing} onClick={() => void act(p, 'dismiss')} sx={{ textTransform: 'none', borderRadius: 1.5, py: 0.25, minWidth: 0 }}>{L.dismiss}</Button>
                              <Button size='small' onClick={() => onOpenObservation({ zoneId: p.dstZone || undefined, kind: p.blocked ? 'blocked' : undefined })} sx={{ textTransform: 'none', minWidth: 0 }}>{L.detail}</Button>
                            </Box>
                              : <Button size='small' variant='contained' disableElevation onClick={() => onOpenObservation({ zoneId: p.dstZone || undefined, kind: p.blocked ? 'blocked' : undefined })} sx={{ textTransform: 'none', borderRadius: 1.5, py: 0.25 }}>{L.decide}</Button>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </Box>
              </Box>
            )}
          </Box>

          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: 'repeat(2, minmax(0, 1fr))' }, gap: 1.5, minWidth: 0 }}>
            {w.scans.map(sc => (
              <ButtonBase key={`${sc.src}>${sc.dstZone}`} data-testid='net-watch-scan' onClick={() => onOpenObservation({ zoneId: sc.dstZone, kind: 'blocked' })}
                sx={{ display: 'flex', alignItems: 'flex-start', gap: 1.25, textAlign: 'left', p: 1.5, borderRadius: 3, border: 1, borderColor: alpha(WARN, 0.6), bgcolor: alpha(WARN, dark ? 0.12 : 0.08), justifyContent: 'flex-start' }}>
                <Box sx={{ width: 30, height: 30, borderRadius: 2, display: 'grid', placeItems: 'center', bgcolor: WARN, color: '#fff', flexShrink: 0 }}><i className='ri-radar-line' /></Box>
                <Box sx={{ minWidth: 0 }}>
                  <Typography sx={{ fontSize: '0.74rem', fontWeight: 700, color: dark ? 'warning.light' : 'warning.dark' }}>{L.scan} · {srAgo(sc.lastSeen, en)}</Typography>
                  <Typography sx={{ fontSize: '0.84rem', fontWeight: 700 }} noWrap>{L.scanText(sc.src || L.unknown, zoneName(sc.dstZone) || L.unknown, sc.ports)}</Typography>
                  <Typography sx={{ fontSize: '0.72rem', color: 'text.secondary' }}>{L.scanHint}</Typography>
                </Box>
              </ButtonBase>
            ))}
          </Box>
        </Box>
      )}
    </Box>
  )
}

type Peek = (typeof TEXT)['ko']

/** 지도에서 누른 영역 — 다른 화면으로 가지 않고 지도 옆에서 상태를 봄 */
function ZonePeek({ zone, zones, flows, suggestions, L, onClose, onOpenPolicy, onOpenBlocked }: {
  zone: MicrosegZone | null
  zones: readonly MicrosegZone[]
  flows: readonly MicrosegFlow[]
  suggestions: readonly MicrosegSuggestion[]
  L: Peek
  onClose: () => void
  onOpenPolicy?: () => void
  onOpenBlocked: (zoneId: string) => void
}) {
  const theme = useTheme()
  const dark = theme.palette.mode === 'dark'
  const box = { border: 1, borderColor: 'divider', borderRadius: 3, bgcolor: 'background.paper', p: 1.75, minWidth: 0 } as const
  if (!zone) {
    return (
      <Box data-testid='net-watch-peek' sx={{ ...box, display: 'grid', placeItems: 'center', textAlign: 'center', color: 'text.secondary', borderStyle: 'dashed', fontSize: '0.84rem', minHeight: 160 }}>
        <span><i className='ri-cursor-line' style={{ fontSize: 22, display: 'block', marginBottom: 6 }} />{L.pick}</span>
      </Box>
    )
  }
  const name = (id: string) => zones.find(z => z.id === id)?.name ?? ''
  const out = zoneEgress(zone)
  const tone = (v: string) => (v === 'enforce' ? (dark ? 'success.light' : 'success.dark') : v === 'observe' ? (dark ? 'warning.light' : 'warning.dark') : 'text.secondary')
  const blocked = topBlockedPairs(suggestions.filter(s => s.dst_zone_id === zone.id), 5)
  const mine = flows.filter(f => f.src_zone_id === zone.id || f.dst_zone_id === zone.id)
  const peer = (f: MicrosegFlow) => (f.dst_zone_id === zone.id
    ? `${L.zIn2} ← ${f.src_zone_id ? name(f.src_zone_id) : f.src_cidr || '*'}`
    : `${L.zOut2} → ${f.dst_zone_id ? name(f.dst_zone_id) : f.dst_cidr || '*'}`)
  const row = (label: string, value: string, color: string) => (
    <Box sx={{ display: 'flex', justifyContent: 'space-between', py: 0.4, fontSize: '0.84rem' }}>
      <span style={{ color: theme.palette.text.secondary }}>{label}</span>
      <Box component='span' sx={{ fontWeight: 700, color }}>{value}</Box>
    </Box>
  )

  return (
    <Box data-testid='net-watch-peek' sx={{ ...box, borderTop: `4px solid ${zone.color || EDGE_COLORS.blocked}`, display: 'flex', flexDirection: 'column', gap: 1.25 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
        <Box sx={{ width: 12, height: 12, borderRadius: '50%', bgcolor: zone.color || EDGE_COLORS.blocked }} />
        <Typography sx={{ fontWeight: 700, fontSize: '1.05rem', flex: 1, minWidth: 0 }} noWrap>{zone.name}</Typography>
        <Button size='small' onClick={onClose} sx={{ minWidth: 0, textTransform: 'none' }} aria-label={L.close}><i className='ri-close-line' /></Button>
      </Box>
      <Box>
        {row(L.zIn, L.st[zone.state] ?? zone.state, tone(zone.state))}
        {row(L.zOut, L.st[out], tone(out))}
        {row(L.zMembers, zone.isolate_members ? L.isoOn : L.isoOff, zone.isolate_members ? tone('enforce') : 'text.secondary')}
      </Box>
      <Box>
        <Typography sx={{ fontSize: '0.78rem', fontWeight: 700, color: 'text.secondary', mb: 0.5 }}>{L.zBlocked}</Typography>
        {!blocked.length ? <Typography sx={{ fontSize: '0.82rem', color: 'text.secondary' }}>{L.zNoBlocked}</Typography>
          : blocked.map(b => (
            <Box key={`${b.srcZone || b.src}>${b.service}`} sx={{ display: 'flex', gap: 1, py: 0.3, fontSize: '0.82rem' }}>
              <Box component='span' sx={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{name(b.srcZone) || b.src || L.outside} · {b.service}</Box>
              <Box component='span' sx={{ color: b.blocked ? 'error.main' : tone('observe'), fontWeight: 600, whiteSpace: 'nowrap' }}>{L.times(b.hits)}</Box>
            </Box>
          ))}
      </Box>
      <Box>
        <Typography sx={{ fontSize: '0.78rem', fontWeight: 700, color: 'text.secondary', mb: 0.5 }}>{L.zFlows(mine.length)}</Typography>
        {mine.slice(0, 5).map(f => (
          <Box key={f.id} sx={{ display: 'flex', gap: 1, py: 0.3, fontSize: '0.82rem' }}>
            <Box component='span' sx={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{peer(f)}</Box>
            <Box component='span' sx={{ color: 'text.secondary', whiteSpace: 'nowrap' }}>{pulseService(f.proto, f.dport)}</Box>
          </Box>
        ))}
        {mine.length > 5 && <Typography sx={{ fontSize: '0.76rem', color: 'text.secondary' }}>{L.zMore(mine.length - 5)}</Typography>}
      </Box>
      <Box sx={{ display: 'flex', gap: 1, mt: 'auto', flexWrap: 'wrap' }}>
        {blocked.length > 0 && <Button size='small' variant='contained' disableElevation onClick={() => onOpenBlocked(zone.id)} sx={{ textTransform: 'none', borderRadius: 2 }}>{L.toBlocked}</Button>}
        {onOpenPolicy && <Button size='small' variant='outlined' onClick={onOpenPolicy} sx={{ textTransform: 'none', borderRadius: 2 }}>{L.toPolicy}</Button>}
      </Box>
    </Box>
  )
}
