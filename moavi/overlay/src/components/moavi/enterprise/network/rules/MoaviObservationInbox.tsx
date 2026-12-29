'use client'

import { NetSearch } from '@/components/moavi/enterprise/network/NetPanels'

// MOAVI 막힌 흐름 받은 편지함 — 결정할 통신을 한 줄 문장으로, 버튼 두 개로 바로 처리
//  급함 = 지켜보기 영역에서 "막기"로 바꾸면 끊길 통신 / 막힘 = 막기 영역이 실제로 막은 통신 / 미확인 주소 = 어느 영역에도 없는 출발지
//  처리는 지금 화면과 같은 기능 (허용 = accept, 주소로 허용 = accept_cidr, 무시·계속 막기 = dismiss)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/enterprise/network/rules/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useMemo, useState } from 'react'

import { useLocale } from 'next-intl'

import { Alert, Box, Button, ButtonBase, CircularProgress, Skeleton, Typography, alpha, useTheme } from '@mui/material'

import type { MicrosegPolicy, MicrosegSuggestion, SuggestionAction } from '@/lib/microseg/types'
import { useMicrosegSuggestions } from '@/lib/microseg/useMicrosegLists'
import { useResolveSuggestions } from '@/app/(dashboard)/automation/network/components/microseg/observationParts'

import { MOAVI_BLUE } from '../../MoaviEnterpriseModule'
import { srAgo } from '../../srDashboard'
import { serviceOf } from './MoaviPolicyCards'

const RED = '#e53935'
const BLOCK = '#1565c0'
const AMBER = '#EF9F27'
const GREEN = '#1D9E75'

type Group = 'urgent' | 'blocked' | 'unknown'
const SHOWN = 12

const TEXT = {
  ko: {
    title: (n: number) => `처리할 흐름 ${n}`, sub: '급한 것부터 · 처리한 것은 목록에서 빠짐', handled: (n: number) => `이번에 ${n}개 처리`,
    groups: { urgent: '급함', blocked: '막힘', unknown: '미확인 주소' } as Record<Group, string>,
    urgent: (zone: string, src: string, dst: string, svc: string) => `${zone} 영역을 적용하면 ${src} → ${dst} ${svc} 가 끊깁니다`,
    blocked: (src: string, dst: string, svc: string, hits: string) => `${src} → ${dst} ${svc} 가 ${hits}번 막혔습니다`,
    unknown: (ip: string, dst: string, svc: string, hits: string) => `미확인 주소 ${ip} 가 ${dst} 에 ${svc} 로 ${hits}번 접속`,
    out: (src: string, dst: string, svc: string, hits: string) => `${src} 에서 바깥 ${dst} 로 ${svc} ${hits}번`,
    urgentSub: (n: string, ago: string) => `관찰 중 · ${n}번 · ${ago}`, blockedSub: (ago: string) => `의도한 차단이면 그대로 두세요 · ${ago}`, unknownSub: (ago: string) => `어느 영역에도 없는 주소 · ${ago}`,
    allow: '허용하기', cut: '끊겨도 됨', keep: '계속 막기', allowIp: '이 주소 허용', ignore: '무시', more: (n: number) => `+${n}개 더 — 표로 보기에서 전체`,
    empty: '처리할 통신이 없습니다.', filtered: '선택한 분류에 해당하는 통신이 없습니다. 같은 분류를 다시 누르면 전체 목록이 보입니다.', failed: '일부 통신 기록을 불러오지 못했습니다. 연결 상태를 확인하고 다시 시도하세요.', anywhere: '바깥',
  },
  en: {
    title: (n: number) => `${n} flows to handle`, sub: 'most urgent first · handled ones leave the list', handled: (n: number) => `${n} handled`,
    groups: { urgent: 'Urgent', blocked: 'Blocked', unknown: 'Unknown source' } as Record<Group, string>,
    urgent: (zone: string, src: string, dst: string, svc: string) => `Blocking ${zone} would cut ${src} → ${dst} ${svc}`,
    blocked: (src: string, dst: string, svc: string, hits: string) => `${src} → ${dst} ${svc} was blocked ${hits} times`,
    unknown: (ip: string, dst: string, svc: string, hits: string) => `Unknown address ${ip} reached ${dst} on ${svc} ${hits} times`,
    out: (src: string, dst: string, svc: string, hits: string) => `${src} to outside ${dst} on ${svc}, ${hits} times`,
    urgentSub: (n: string, ago: string) => `watching · ${n} times · ${ago}`, blockedSub: (ago: string) => `leave it if the block is intended · ${ago}`, unknownSub: (ago: string) => `address in no zone · ${ago}`,
    allow: 'Allow', cut: 'Cut it', keep: 'Keep blocking', allowIp: 'Allow this address', ignore: 'Ignore', more: (n: number) => `+${n} more — see the table`,
    empty: 'No traffic needs review.', filtered: 'No traffic matches this filter. Select it again to show all traffic.', failed: 'Some traffic records could not be loaded. Check the connection and try again.', anywhere: 'outside',
  },
}

export default function MoaviObservationInbox({ connectionId, policy, reloadPolicy, canWrite = true }: {
  connectionId: string
  policy: MicrosegPolicy
  reloadPolicy: () => Promise<unknown>
  canWrite?: boolean
}) {
  const theme = useTheme()
  const dark = theme.palette.mode === 'dark'
  const en = useLocale() === 'en'
  const L = TEXT[en ? 'en' : 'ko']
  const would = useMicrosegSuggestions(connectionId, { kind: 'would_block', status: 'pending', limit: 100 })
  const blocked = useMicrosegSuggestions(connectionId, { kind: 'blocked', status: 'pending', limit: 100 })
  const reloadBoth = async () => { await Promise.all([would.reload(), blocked.reload()]) }
  const { resolve, busy } = useResolveSuggestions(connectionId, policy.version, reloadPolicy, reloadBoth)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Group | null>(null)
  const [handled, setHandled] = useState(0)
  const [gone, setGone] = useState<Set<string>>(new Set())

  const zoneName = useMemo(() => {
    const m = new Map(policy.zones.map(z => [z.id, z]))
    return (id: string) => m.get(id)
  }, [policy.zones])

  const items = useMemo(() => {
    const all = [...(would.data ?? []), ...(blocked.data ?? [])].filter(s => !gone.has(s.id))
    const groupOf = (s: MicrosegSuggestion): Group => (!s.src_zone_id && s.direction !== 'out' ? 'unknown' : s.kind === 'would_block' ? 'urgent' : 'blocked')
    const rank: Record<Group, number> = { urgent: 0, blocked: 1, unknown: 2 }
    return all.map(s => ({ s, g: groupOf(s) })).sort((a, b) => rank[a.g] - rank[b.g] || b.s.hits - a.s.hits)
  }, [would.data, blocked.data, gone])
  const counts = useMemo(() => {
    const c: Record<Group, number> = { urgent: 0, blocked: 0, unknown: 0 }
    for (const i of items) c[i.g]++
    return c
  }, [items])
  const shown = items.filter(({ s, g }) => (!filter || g === filter) && [zoneName(s.src_zone_id)?.name, zoneName(s.dst_zone_id)?.name,
    s.src_ip, s.dst_ip, serviceOf(s.proto, s.dport).name, s.dport].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
  const failed = !!(would.error || blocked.error)
  const loading = (would.loading || blocked.loading) && !items.length

  const act = async (s: MicrosegSuggestion, action: SuggestionAction) => {
    const r = await resolve([s.id], action)
    if (r?.resolved) {
      setHandled(n => n + 1)
      setGone(prev => new Set(prev).add(s.id))
    }
  }

  const ep = (zoneId: string, ip: string) => zoneName(zoneId)?.name ?? (ip || L.anywhere)
  const tone: Record<Group, { color: string; icon: string }> = {
    urgent: { color: RED, icon: 'ri-error-warning-line' },
    blocked: { color: BLOCK, icon: 'ri-hand' },
    unknown: { color: AMBER, icon: 'ri-question-line' },
  }
  const total = items.length + handled

  return (
    <Box data-testid='moavi-inbox' sx={{ border: 1, borderColor: 'divider', borderRadius: '3px', bgcolor: 'background.paper', overflow: 'hidden' }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, flexWrap: 'wrap', px: 2.5, py: 2, borderBottom: 1, borderColor: 'divider' }}>
        <Box>
          <Typography sx={{ fontSize: '1rem', fontWeight: 700 }}>{L.title(items.length)}</Typography>
          <Typography sx={{ fontSize: '0.72rem', color: 'text.secondary' }}>{L.sub}</Typography>
        </Box>
        {handled > 0 && (
          <Box sx={{ width: 200 }}>
            <Box sx={{ height: 8, borderRadius: '3px', bgcolor: 'action.hover', overflow: 'hidden' }}>
              <Box sx={{ height: '100%', width: `${(handled / Math.max(1, total)) * 100}%`, bgcolor: GREEN, transition: 'width .3s' }} />
            </Box>
            <Typography sx={{ fontSize: '0.72rem', color: GREEN, fontWeight: 600, mt: 0.4 }}>{L.handled(handled)}</Typography>
          </Box>
        )}
        <NetSearch label={en ? 'Zone, address, service' : '영역, 주소, 서비스 검색'} value={query} onChange={setQuery} />
        <Box sx={{ ml: 'auto', display: 'flex', flexWrap: 'wrap', gap: 0.75 }}>
          {(['urgent', 'blocked', 'unknown'] as Group[]).map(g => {
            const on = filter === g
            return (
              <ButtonBase key={g} aria-pressed={on} data-testid={`moavi-inbox-filter-${g}`} onClick={() => setFilter(on ? null : g)}
                sx={{ px: 1.5, py: 0.6, borderRadius: '3px', fontSize: '0.76rem', fontWeight: 600, bgcolor: on ? tone[g].color : alpha(tone[g].color, 0.1), color: on ? '#fff' : tone[g].color }}>
                {L.groups[g]} {counts[g]}
              </ButtonBase>
            )
          })}
        </Box>
      </Box>

      {failed && <Alert severity='warning'>{L.failed}</Alert>}
      {loading ? (
        <Box sx={{ p: 2, display: 'flex', flexDirection: 'column', gap: 1 }}>{[0, 1, 2].map(i => <Skeleton key={i} variant='rounded' height={60} />)}</Box>
      ) : !shown.length && failed ? null : !shown.length ? (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25, px: 2.5, py: 3, color: 'text.secondary' }}>
          <i className={filter ? 'ri-filter-line' : 'ri-checkbox-circle-line'} style={{ fontSize: 22, color: filter ? MOAVI_BLUE : GREEN }} />
          <Typography role='status'>{filter || query.trim() ? L.filtered : L.empty}</Typography>
        </Box>
      ) : (
        shown.slice(0, SHOWN).map(({ s, g }) => {
          const svc = serviceOf(s.proto, s.dport).name
          const src = ep(s.src_zone_id, s.src_ip)
          const dst = ep(s.dst_zone_id, s.dst_ip)
          const hits = s.hits.toLocaleString()
          const ago = srAgo(s.last_seen, en)
          const out = s.direction === 'out' && !s.dst_zone_id
          const title = out ? L.out(src, dst, svc, hits)
            : g === 'urgent' ? L.urgent(zoneName(s.dst_zone_id)?.name ?? dst, src, dst, svc)
              : g === 'unknown' ? L.unknown(s.src_ip, dst, svc, hits)
                : L.blocked(src, dst, svc, hits)
          const sub = g === 'urgent' ? L.urgentSub(hits, ago) : g === 'unknown' ? L.unknownSub(ago) : L.blockedSub(ago)
          const c = tone[g].color
          return (
            <Box key={s.id} data-testid={`moavi-inbox-${s.id}`} data-group={g}
              sx={{ display: 'grid', gridTemplateColumns: { xs: '40px minmax(0,1fr)', md: '44px minmax(0,1fr) auto' }, gap: 1.75, alignItems: 'center', px: 2.5, py: 1.6, borderTop: 1, borderColor: 'divider', bgcolor: g === 'urgent' ? alpha(RED, dark ? 0.08 : 0.035) : 'transparent', '&:hover': { bgcolor: 'action.hover' } }}>
              <Box sx={{ width: 40, height: 40, borderRadius: '3px', bgcolor: c, color: '#fff', display: 'grid', placeItems: 'center' }}><i className={tone[g].icon} style={{ fontSize: 19 }} /></Box>
              <Box sx={{ minWidth: 0 }}>
                <Typography sx={{ fontWeight: 700, fontSize: '0.82rem', overflowWrap: 'anywhere' }}>{title}</Typography>
                <Typography sx={{ fontSize: '0.74rem', color: 'text.secondary' }}>{sub}</Typography>
              </Box>
              <Box sx={{ display: 'flex', gap: 0.75, flexWrap: 'wrap', gridColumn: { xs: '2', md: 'auto' } }}>
                {busy && <CircularProgress size={16} sx={{ alignSelf: 'center' }} />}
                {g === 'unknown' ? (
                  <Button size='small' variant='outlined' disabled={busy || !canWrite || !s.src_ip} onClick={() => void act(s, 'accept_cidr')} sx={{ textTransform: 'none', borderRadius: '3px' }}>{L.allowIp}</Button>
                ) : !out && (
                  <Button size='small' variant={g === 'urgent' ? 'contained' : 'outlined'} disableElevation disabled={busy || !canWrite} onClick={() => void act(s, 'accept')}
                    sx={{ textTransform: 'none', borderRadius: '3px', ...(g === 'urgent' ? { bgcolor: GREEN, '&:hover': { bgcolor: '#178A66' } } : {}) }}>{L.allow}</Button>
                )}
                <Button size='small' disabled={busy || !canWrite} onClick={() => void act(s, 'dismiss')} sx={{ textTransform: 'none', borderRadius: '3px', bgcolor: 'action.hover', color: 'text.secondary' }}>
                  {g === 'urgent' ? L.cut : g === 'unknown' ? L.ignore : L.keep}
                </Button>
              </Box>
            </Box>
          )
        })
      )}
      {shown.length > SHOWN && (
        <Typography sx={{ px: 2.5, py: 1.25, borderTop: 1, borderColor: 'divider', fontSize: '0.74rem', color: MOAVI_BLUE }}>{L.more(shown.length - SHOWN)}</Typography>
      )}
    </Box>
  )
}
