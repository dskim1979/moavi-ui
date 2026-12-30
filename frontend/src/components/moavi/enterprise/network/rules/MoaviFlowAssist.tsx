'use client'

// MOAVI 새 허용 흐름 창 안 — 두 영역 사이 실제로 오간 통신(누르면 칸을 채움), 이미 있는 흐름과 겹침, 적용하면 풀리는 것
// 도착 영역으로 들어온 보류 기록에서 출발 영역으로 좁힌다.
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/enterprise/network/rules/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useMemo } from 'react'

import { useLocale, useTranslations } from 'next-intl'

import { Box, ButtonBase, Typography, alpha } from '@mui/material'

import { useMicrosegSuggestions } from '@/lib/microseg/useMicrosegLists'
import type { MicrosegFlow, MicrosegZone } from '@/lib/microseg/types'

import { MOAVI_BLUE } from '../../MoaviEnterpriseModule'
import { inboundQuery, INBOUND_LIMIT, flowOverlap, observedBetween, unblockedBy, type FlowSides } from './flowAssist'

const TEXT = {
  ko: {
    observed: '실제로 오간 통신', observedHint: '누르면 아래 프로토콜 · 포트 칸에 채웁니다',
    none: '이 두 영역 사이에 막혔거나 막힐 통신이 관찰되지 않았습니다', loading: '관찰된 통신을 읽는 중…', failed: '관찰된 통신을 읽지 못했습니다',
    blocked: '막힘', wouldBlock: '적용하면 막힘', times: (n: number) => `${n.toLocaleString('ko-KR')}회`,
    existing: '이미 있는 흐름', same: '똑같은 허용 흐름이 이미 있습니다', covering: (s: string) => `이미 허용됨 — ${s} 에 들어 있습니다`,
    others: (n: number) => `같은 출발 · 목적의 다른 허용 흐름 ${n}개`, noOverlap: '겹치는 허용 흐름 없음',
    impact: '적용하면', unblocks: (n: number, hits: string) => `관찰된 통신 ${n}종류(${hits})가 지나갑니다`, nothing: '관찰된 통신 중 이 흐름으로 풀리는 것은 없습니다',
    pick: '출발지와 목적지를 영역으로 고르면 실제로 오간 통신을 보여 줍니다',
  },
  en: {
    observed: 'Traffic actually seen', observedHint: 'Click to fill the protocol and port below',
    none: 'No blocked or would-block traffic seen between these zones', loading: 'Reading observed traffic…', failed: 'Observed traffic could not be read',
    blocked: 'blocked', wouldBlock: 'would block', times: (n: number) => `${n.toLocaleString('en-US')} hits`,
    existing: 'Existing flows', same: 'The same allowed flow already exists', covering: (s: string) => `Already allowed by ${s}`,
    others: (n: number) => `${n} other allowed flow(s) between these ends`, noOverlap: 'No overlapping allowed flow',
    impact: 'Once applied', unblocks: (n: number, hits: string) => `${n} observed service(s) (${hits}) will pass`, nothing: 'No observed traffic is opened by this flow',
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
  const ko = useLocale() !== 'en'
  const range = useTranslations('networkRange')
  const L = TEXT[ko ? 'ko' : 'en']
  const bothZones = !!values.src_zone_id && !!values.dst_zone_id
  const pending = useMicrosegSuggestions(bothZones ? connectionId : null, inboundQuery(values.dst_zone_id))
  const limited = (pending.data?.length ?? 0) >= INBOUND_LIMIT
  const observed = useMemo(() => observedBetween(pending.data ?? [], values.src_zone_id, values.dst_zone_id), [pending.data, values.src_zone_id, values.dst_zone_id])
  const overlap = useMemo(() => flowOverlap(flows, values, editingId), [flows, values, editingId])
  const opened = unblockedBy(observed, values.proto, values.dport)
  const zoneName = (id: string) => zones.find(z => z.id === id)?.name ?? id
  const flowLabel = (f: MicrosegFlow) => `${f.src_zone_id ? zoneName(f.src_zone_id) : f.src_cidr} → ${f.dst_zone_id ? zoneName(f.dst_zone_id) : f.dst_cidr} ${service(f.proto, f.dport)}`
  const box = { p: 1.5, borderRadius: 2, border: 1, borderColor: 'divider', bgcolor: 'action.hover' } as const

  return (
    <Box data-testid='moavi-flow-assist' sx={{ display: 'flex', flexDirection: 'column', gap: 1.25 }}>
      <Box sx={box}>
        <Typography sx={{ fontSize: 13, fontWeight: 700 }}>{L.observed}</Typography>
        {!bothZones ? <Typography sx={{ fontSize: 12.5, color: 'text.secondary', mt: 0.5 }}>{L.pick}</Typography>
          : pending.error ? <Typography sx={{ fontSize: 12.5, color: 'text.secondary', mt: 0.5 }}>{L.failed}</Typography>
            : pending.loading || !pending.data ? <Typography sx={{ fontSize: 12.5, color: 'text.secondary', mt: 0.5 }}>{L.loading}</Typography>
              : observed.length === 0 ? <Typography sx={{ fontSize: 12.5, color: 'text.secondary', mt: 0.5 }}>{limited ? range('noMatch', { n: INBOUND_LIMIT }) : L.none}</Typography>
                : <>
                  <Typography sx={{ fontSize: 12, color: 'text.secondary', mb: 0.75 }}>{L.observedHint}{limited && ' · ' + range('inbound', { n: INBOUND_LIMIT })}</Typography>
                  <Box component='ul' sx={{ listStyle: 'none', m: 0, p: 0, display: 'flex', flexDirection: 'column', gap: 0.5, maxHeight: 268, overflow: 'auto' }}>
                    {observed.map(o => {
                      const on = o.proto === values.proto && o.dport === values.dport
                      return (
                        <Box component='li' key={`${o.proto}/${o.dport}`}>
                          <ButtonBase onClick={() => onPick(o.proto, o.dport)} aria-pressed={on} data-testid={`moavi-observed-${o.proto}-${o.dport}`}
                            sx={{ width: '100%', display: 'flex', justifyContent: 'space-between', gap: 1, px: 1.25, py: 0.75, borderRadius: 1.5, border: 1, borderColor: on ? MOAVI_BLUE : 'divider', bgcolor: on ? alpha(MOAVI_BLUE, 0.08) : 'background.paper', fontSize: 13 }}>
                            <Box component='span' sx={{ fontWeight: on ? 700 : 500 }}>{service(o.proto, o.dport)}</Box>
                            <Box component='span' sx={{ color: 'error.main' }}>{L.times(o.hits)} · {o.blocked ? L.blocked : L.wouldBlock}</Box>
                          </ButtonBase>
                        </Box>
                      )
                    })}
                  </Box>
                </>}
      </Box>
      <Box sx={{ ...box, fontSize: 13, lineHeight: 1.6 }}>
        <div><b>{L.existing}</b> — {overlap.same ? <Box component='span' sx={{ color: 'warning.main', fontWeight: 700 }}>{L.same}</Box>
          : overlap.covering ? <Box component='span' sx={{ color: 'warning.main', fontWeight: 700 }}>{L.covering(flowLabel(overlap.covering))}</Box>
            : overlap.others.length ? L.others(overlap.others.length) : L.noOverlap}</div>
        {overlap.others.length > 0 && !overlap.same && (
          <Box component='ul' sx={{ m: 0, pl: 2.5, color: 'text.secondary', fontSize: 12.5 }}>
            {overlap.others.map(f => <li key={f.id}>{flowLabel(f)}</li>)}
          </Box>
        )}
        {bothZones && !pending.error && !pending.loading && observed.length > 0 && (
          <div><b>{L.impact}</b>{limited && ' · ' + range('inbound', { n: INBOUND_LIMIT })} — {opened.length ? L.unblocks(opened.length, L.times(opened.reduce((n, o) => n + o.hits, 0))) : L.nothing}</div>
        )}
      </Box>
    </Box>
  )
}
