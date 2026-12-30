'use client'

import { NetPanel } from '@/components/moavi/enterprise/network/NetPanels'

// MOAVI 새 허용 흐름 창 안 — 두 영역 사이 실제로 오간 통신(누르면 칸을 채움), 이미 있는 흐름과 겹침, 적용하면 풀리는 것
// 관찰 통신은 지도 · 현황과 같은 목록(대기 중 200개)을 씀 — 새로 읽지 않음.
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/enterprise/network/rules/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useMemo } from 'react'

import { useFormatter, useLocale } from 'next-intl'

import { Box, ButtonBase, Typography, alpha } from '@mui/material'

import type { ListSuggestionsParams } from '@/lib/microseg/api'
import { useMicrosegSuggestions } from '@/lib/microseg/useMicrosegLists'
import type { MicrosegFlow, MicrosegZone } from '@/lib/microseg/types'

import { MOAVI_BLUE } from '../../MoaviEnterpriseModule'
import { flowOverlap, observedBetween, unblockedBy, type FlowSides } from './flowAssist'

/** 지도 · 현황과 같은 읽기 (같은 열쇠라 한 번만 읽힘) */
const PENDING_OBSERVED: ListSuggestionsParams = { status: 'pending', limit: 200 }

const TEXT = {
  ko: {
    observed: '실제로 오간 통신', observedHint: '통신을 선택하면 서비스와 포트가 입력됩니다.',
    none: '이 두 영역 사이에 막혔거나 막힐 통신이 관찰되지 않았습니다', loading: '관찰된 통신을 읽는 중…', failed: '관찰된 통신을 읽지 못했습니다',
    blocked: '막힘', wouldBlock: '적용하면 막힘', times: (n: number) => `${n.toLocaleString('ko-KR')}회`,
    existing: '이미 있는 흐름', same: '똑같은 허용 흐름이 이미 있습니다', covering: (s: string) => `이미 허용됨 — ${s} 에 들어 있습니다`,
    others: (n: number) => `같은 출발 · 목적의 다른 허용 흐름 ${n}개`, noOverlap: '겹치는 허용 흐름 없음',
    impact: '일치하는 서비스', unblocks: (n: number, hits: string) => `관찰된 통신 ${n}종류(${hits})가 일치합니다`, nothing: '관찰된 통신 중 이 흐름으로 풀리는 것은 없습니다',
    pick: '출발지와 목적지를 영역으로 고르면 실제로 오간 통신을 보여 줍니다',
  },
  en: {
    observed: 'Traffic actually seen', observedHint: 'Select traffic to fill in the service and port',
    none: 'No blocked or would-block traffic seen between these zones', loading: 'Reading observed traffic…', failed: 'Observed traffic could not be read',
    blocked: 'blocked', wouldBlock: 'would block', times: (n: number) => `${n.toLocaleString('en-US')} hits`,
    existing: 'Existing flows', same: 'The same allowed flow already exists', covering: (s: string) => `Already allowed by ${s}`,
    others: (n: number) => `${n} other allowed flow(s) between these ends`, noOverlap: 'No overlapping allowed flow',
    impact: 'Matching services', unblocks: (n: number, hits: string) => `${n} observed service(s) (${hits}) match`, nothing: 'No observed traffic is opened by this flow',
    pick: 'Pick zones on both sides to see the traffic actually seen',
  },
}

const service = (proto: string, dport: string) => (dport ? `${proto}/${dport}` : proto)

export default function MoaviFlowAssist({ connectionId, flows, zones, values, editingId, onPick }: {
  connectionId: string
  flows: readonly MicrosegFlow[]
  zones: readonly MicrosegZone[]
  values: FlowSides
  editingId?: string
  onPick: (proto: string, dport: string) => void
}) {
  const format = useFormatter()
  const ko = useLocale() === 'ko'
  const L = TEXT[ko ? 'ko' : 'en']
  const bothZones = !!values.src_zone_id && !!values.dst_zone_id
  const pending = useMicrosegSuggestions(connectionId, PENDING_OBSERVED)
  const observed = useMemo(() => observedBetween(pending.data ?? [], values.src_zone_id, values.dst_zone_id), [pending.data, values.src_zone_id, values.dst_zone_id])
  const overlap = useMemo(() => flowOverlap(flows, values, editingId), [flows, values, editingId])
  const opened = unblockedBy(observed, values.proto, values.dport)
  const zoneName = (id: string) => zones.find(z => z.id === id)?.name ?? id
  const flowLabel = (f: MicrosegFlow) => `${f.src_zone_id ? zoneName(f.src_zone_id) : f.src_cidr} → ${f.dst_zone_id ? zoneName(f.dst_zone_id) : f.dst_cidr} ${service(f.proto, f.dport)}`
  const box = { p: 1.5, borderRadius: '3px', border: 1, borderColor: 'divider', bgcolor: 'action.hover' } as const

  return (
    <Box data-testid='moavi-flow-assist' sx={{ display: 'flex', flexDirection: 'column', gap: 1.25 }}>
      <NetPanel title={L.observed} icon="pulse-line">
        <Box sx={{ p: 1.5 }}>
        {!bothZones ? <Typography sx={{ fontSize: 12.5, color: 'text.secondary', mt: 0.5 }}>{L.pick}</Typography>
          : pending.error ? <Typography sx={{ fontSize: 12.5, color: 'text.secondary', mt: 0.5 }}>{L.failed}</Typography>
            : !pending.data ? <Typography sx={{ fontSize: 12.5, color: 'text.secondary', mt: 0.5 }}>{L.loading}</Typography>
              : observed.length === 0 ? <Typography sx={{ fontSize: 12.5, color: 'text.secondary', mt: 0.5 }}>{L.none}</Typography>
                : <>
                  <Typography sx={{ fontSize: 12, color: 'text.secondary', mb: 0.75 }}>{L.observedHint}</Typography>
                  <Box component='ul' sx={{ listStyle: 'none', m: 0, p: 0, display: 'flex', flexDirection: 'column', gap: 0.5 }}>
                    {observed.map(o => {
                      const lastSeen = Date.parse(o.lastSeen)
                      const on = o.proto === values.proto && o.dport === values.dport
                      return (
                        <Box component='li' key={`${o.proto}/${o.dport}`}>
                          <ButtonBase onClick={() => onPick(o.proto, o.dport)} aria-pressed={on} data-testid={`moavi-observed-${o.proto}-${o.dport}`}
                            sx={{ width: '100%', display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 1, px: 1.25, py: 0.75, borderRadius: '3px', border: 1, borderColor: on ? MOAVI_BLUE : 'divider', bgcolor: on ? alpha(MOAVI_BLUE, 0.08) : 'background.paper', fontSize: 13 }}>
                            <Box component='span' sx={{ fontWeight: on ? 700 : 500 }}>{service(o.proto, o.dport)}</Box>
                            <Box component='span' sx={{ color: 'error.main' }}>{L.times(o.hits)} · {o.blocked ? L.blocked : L.wouldBlock}</Box>
                            {Number.isFinite(lastSeen) && (
                              <Box component="time" dateTime={o.lastSeen} sx={{ fontSize: 12, color: 'text.secondary' }}>
                                {ko ? '최근 통신' : 'Last seen'} · {format.dateTime(lastSeen, {dateStyle:'medium', timeStyle:'short'})}
                              </Box>
                            )}
                          </ButtonBase>
                        </Box>
                      )
                    })}
                  </Box>
                </>}
        </Box>
      </NetPanel>
      <Box sx={{ ...box, fontSize: 13, lineHeight: 1.6 }}>
        <div><b>{L.existing}</b> — {overlap.same ? <Box component='span' sx={{ color: 'warning.main', fontWeight: 700 }}>{L.same}</Box>
          : overlap.covering ? <Box component='span' sx={{ color: 'warning.main', fontWeight: 700 }}>{L.covering(flowLabel(overlap.covering))}</Box>
            : overlap.others.length ? L.others(overlap.others.length) : L.noOverlap}</div>
        {overlap.others.length > 0 && !overlap.same && (
          <Box component='ul' sx={{ m: 0, pl: 2.5, color: 'text.secondary', fontSize: 12.5 }}>
            {overlap.others.slice(0, 4).map(f => <li key={f.id}>{flowLabel(f)}</li>)}
          </Box>
        )}
        {bothZones && observed.length > 0 && (
          <div><b>{L.impact}</b> — {opened.length ? L.unblocks(opened.length, L.times(opened.reduce((n, o) => n + o.hits, 0))) : L.nothing}</div>
        )}
      </Box>
    </Box>
  )
}
