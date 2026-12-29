'use client'

// MOAVI 객체 · 설정 > 영역 — 영역마다 한 줄: 들어오기 · 나가기(범위) · 구성원끼리 막기 · 적용 방식 · 예외 · 허용 흐름 수
//  읽기만 하는 표. 고치기는 정책 > 허용 흐름에서 (누르면 그 영역으로 감). 정책은 이미 다른 화면이 읽은 것과 같은 열쇠라 한 번만 읽힘
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/enterprise/network/rules/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useState } from 'react'
import { NetPanel, NetSearch, NetSelect, netDialog, useNetText } from '../NetPanels'
import { pulseService } from '../flowPulse'
import { useLocale } from 'next-intl'

import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Pagination,
  Skeleton,
  Typography
} from '@mui/material'

import { useMicrosegPolicy } from '@/lib/microseg/useMicroseg'
import { zoneEgress } from '@/lib/microseg/types'

import { MOAVI_BLUE } from '../../MoaviEnterpriseModule'
import { flowTouches } from './MoaviZoneRail'

const TEXT = {
  ko: {
    title: '영역',
    sub: '영역별 정책을 확인합니다. 영역 이름을 누르면 정책 › 허용 흐름이 열립니다. 변경할 영역은 목록에서 선택하세요.',
    zone: '영역',
    in: '들어오기',
    out: '나가기',
    scope: '나가기 범위',
    isolate: '구성원끼리',
    how: '적용 방식',
    exc: '예외',
    flows: '허용 흐름',
    state: { disabled: '꺼짐', off: '꺼짐', observe: '관찰', enforce: '적용' } as Record<string, string>,
    scopeAll: '내부망 + 인터넷',
    scopeLocal: '내부망만',
    isolateOn: '서로 막음',
    isolateOff: '서로 허용',
    guest: 'VM 방화벽',
    vnet: '가상 네트워크',
    select: '영역을 보려면 상단에서 연결을 선택하세요.',
    stale: '정책을 갱신하지 못했습니다. 이전에 읽은 영역 정보를 표시합니다.',
    none: '아직 영역이 없습니다. 정책 › 허용 흐름에서 새 영역을 만드세요.',
    failed: '정책을 읽지 못했습니다.',
    open: '정책에서 고치기'
  },
  en: {
    title: 'Zones',
    sub: 'Click a zone name to open Policy › Allowed flows, then select the zone to edit.',
    zone: 'Zone',
    in: 'Inbound',
    out: 'Outbound',
    scope: 'Outbound scope',
    isolate: 'Members',
    how: 'Enforced on',
    exc: 'Exceptions',
    flows: 'Allowed flows',
    state: { disabled: 'off', off: 'off', observe: 'observe', enforce: 'enforce' } as Record<string, string>,
    scopeAll: 'local network + Internet',
    scopeLocal: 'local network',
    isolateOn: 'isolated',
    isolateOff: 'may talk',
    guest: 'VM firewall',
    vnet: 'virtual network',
    select: 'Select a connection above to see zones.',
    stale: 'Policy refresh failed. Showing the last available zone information.',
    none: 'No zone yet. Create one in Policy › Allowed flows.',
    failed: 'The policy could not be read.',
    open: 'Change in Policy'
  }
}

const stateColor = (v: string) =>
  v === 'enforce' ? 'success.main' : v === 'observe' ? 'warning.main' : 'text.secondary'

export default function MoaviZoneTable({
  connectionId,
  onOpenZone
}: {
  connectionId: string | null
  onOpenZone: (zoneId?: string) => void
}) {
  const L = TEXT[useLocale() === 'en' ? 'en' : 'ko']
  const { data, error, loading } = useMicrosegPolicy(connectionId)

  const tr = useNetText()
  const [query, setQuery] = useState('')
  const [incoming, setIncoming] = useState('')
  const [outgoing, setOutgoing] = useState('')
  const [method, setMethod] = useState('')
  const [detail, setDetail] = useState('')
  const [page, setPage] = useState(1)
  const [ascending, setAscending] = useState<boolean | null>(null)
  if (!connectionId)
    return (
      <Alert severity="info" role="status">
        {L.select}
      </Alert>
    )
  if (loading && !data) return <Skeleton variant="rounded" height={220} />
  if (error && !data) return <Alert severity="warning">{L.failed}</Alert>
  const zones = data?.zones ?? []
  const flows = data?.flows ?? []
  const exceptions = data?.exceptions ?? []

  const filtered = zones.filter(
    (z) =>
      [z.name, z.label].join(' ').toLowerCase().includes(query.trim().toLowerCase()) &&
      (!incoming || z.state === incoming) &&
      (!outgoing || zoneEgress(z) === outgoing) &&
      (!method || (z.enforcement === 'vnet' ? 'vnet' : 'guest') === method)
  )
  if (ascending !== null) filtered.sort((a, b) => a.name.localeCompare(b.name) * (ascending ? 1 : -1))
  const pages = Math.ceil(filtered.length / 12)
  const current = Math.min(page, pages)
  const selected = zones.find((z) => z.id === detail)
  const endpoint = (id: string, addr?: string) => zones.find((z) => z.id === id)?.name || addr || tr('전체', 'Any')
  const show = tr('상세', 'Details')
  return (
    <Box data-testid="moavi-zone-table">
      {!!error && <Alert severity="warning">{L.stale}</Alert>}
      <NetPanel
        title={tr('영역별 보호 설정', 'Zone protection') + ' · ' + filtered.length}
        icon="box-3-line"
        action={
          <>
            <NetSearch
              label={tr('영역 이름 검색', 'Search zones')}
              value={query}
              onChange={(v) => {
                setQuery(v)
                setPage(1)
              }}
            />
            <NetSelect
              label={L.in}
              value={incoming}
              onChange={(v) => {
                setIncoming(v)
                setPage(1)
              }}
              options={[
                ['', tr('들어오기 전체', 'All inbound')],
                ['disabled', L.state.disabled],
                ['observe', L.state.observe],
                ['enforce', L.state.enforce]
              ]}
            />
            <NetSelect
              label={L.out}
              value={outgoing}
              onChange={(v) => {
                setOutgoing(v)
                setPage(1)
              }}
              options={[
                ['', tr('나가기 전체', 'All outbound')],
                ['off', L.state.off],
                ['observe', L.state.observe],
                ['enforce', L.state.enforce]
              ]}
            />
            <NetSelect
              label={L.how}
              value={method}
              onChange={(v) => {
                setMethod(v)
                setPage(1)
              }}
              options={[
                ['', tr('적용 방식 전체', 'All methods')],
                ['guest', L.guest],
                ['vnet', L.vnet]
              ]}
            />
            <Button size="small" variant="contained" onClick={() => onOpenZone()}>
              {L.open}
            </Button>
          </>
        }
      >
        {zones.length === 0 ? (
          <Typography sx={{ px: 2, pb: 2, fontSize: 13, color: 'text.secondary' }}>{L.none}</Typography>
        ) : (
          <Box sx={{ overflowX: 'auto' }}>
            <Box
              component="table"
              sx={{
                width: '100%',
                borderCollapse: 'separate',
                borderSpacing: 0,
                fontSize: 13,
                '& tr > :first-child': {
                  position: 'sticky',
                  left: 0,
                  zIndex: 1,
                  bgcolor: 'background.paper',
                  borderRight: 1,
                  borderColor: 'divider'
                },
                '& th': {
                  textAlign: 'left',
                  fontWeight: 600,
                  color: 'text.secondary',
                  bgcolor: 'action.hover',
                  px: 2,
                  py: 1,
                  whiteSpace: 'nowrap'
                },
                '& td': { px: 2, py: 1, borderTop: 1, borderColor: 'divider', whiteSpace: 'nowrap' }
              }}
            >
              <thead>
                <tr>
                  <th aria-sort={ascending === null ? 'none' : ascending ? 'ascending' : 'descending'}>
                    <Button size="small" onClick={() => setAscending((v) => !v)}>
                      {L.zone} {ascending === null ? '↕' : ascending ? '↑' : '↓'}
                    </Button>
                  </th>
                  <th>{L.in}</th>
                  <th>{L.out}</th>
                  <th>{L.scope}</th>
                  <th>{L.isolate}</th>
                  <th>{L.how}</th>
                  <th style={{ textAlign: 'right' }}>{L.exc}</th>
                  <th style={{ textAlign: 'right' }}>{L.flows}</th>
                  <th>{show}</th>
                </tr>
              </thead>
              <tbody>
                {filtered.slice((current - 1) * 12, current * 12).map((z) => {
                  const out = zoneEgress(z)
                  return (
                    <tr key={z.id} data-testid={`moavi-zone-row-${z.id}`}>
                      <td>
                        <Box
                          component="button"
                          type="button"
                          onClick={() => onOpenZone(z.id)}
                          sx={{
                            all: 'unset',
                            maxWidth: 'min(36vw, 240px)',
                            whiteSpace: 'normal',
                            overflowWrap: 'anywhere',
                            cursor: 'pointer',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 1,
                            fontWeight: 700,
                            '&:hover': { color: MOAVI_BLUE, textDecoration: 'underline' },
                            '&:focus-visible': { outline: `2px solid ${MOAVI_BLUE}`, borderRadius: 1 }
                          }}
                        >
                          <Box
                            component="span"
                            sx={{
                              width: 10,
                              height: 10,
                              flexShrink: 0,
                              borderRadius: '50%',
                              bgcolor: z.color || MOAVI_BLUE
                            }}
                          />
                          {z.name}
                        </Box>
                      </td>
                      <td>
                        <Box component="span" sx={{ color: stateColor(z.state), fontWeight: 600 }}>
                          {L.state[z.state] ?? z.state}
                        </Box>
                      </td>
                      <td>
                        <Box component="span" sx={{ color: stateColor(out), fontWeight: 600 }}>
                          {L.state[out]}
                        </Box>
                      </td>
                      <td>{out === 'off' ? '—' : z.egress_mode === 'all' ? L.scopeAll : L.scopeLocal}</td>
                      <td>{z.isolate_members ? L.isolateOn : L.isolateOff}</td>
                      <td>{z.enforcement === 'vnet' ? L.vnet : L.guest}</td>
                      <td style={{ textAlign: 'right' }}>{exceptions.filter((e) => e.zone_id === z.id).length}</td>
                      <td style={{ textAlign: 'right' }}>{flows.filter((f) => flowTouches(f, z.id)).length}</td>
                      <td>
                        <Button size="small" variant="outlined" onClick={() => setDetail(z.id)}>
                          {show}
                        </Button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </Box>
          </Box>
        )}
        {!!zones.length && !filtered.length && (
          <Typography sx={{ p: 2 }}>{tr('조건에 맞는 영역이 없습니다.', 'No matching zones.')}</Typography>
        )}
        {pages > 1 && <Pagination count={pages} page={current} onChange={(_, v) => setPage(v)} sx={{ p: 1 }} />}
        <Typography sx={{ p: 1.5, fontSize: 12.5, color: 'text.secondary' }}>{L.sub}</Typography>
      </NetPanel>
      {selected && (
        <Dialog open onClose={() => setDetail('')} sx={netDialog} fullWidth maxWidth="sm">
          <DialogTitle>
            {selected.name} · {show}
          </DialogTitle>
          <DialogContent>
            <NetPanel title={L.flows}>
              <Box sx={{ p: 1.5, display: 'grid', gap: 1, fontSize: 13 }}>
                {flows
                  .filter((f) => flowTouches(f, selected.id))
                  .map((f) => (
                    <Box key={f.id}>
                      {endpoint(f.src_zone_id, f.src_cidr)} → {endpoint(f.dst_zone_id, f.dst_cidr)} ·{' '}
                      {pulseService(f.proto, f.dport)}
                    </Box>
                  ))}
                {!flows.some((f) => flowTouches(f, selected.id)) && tr('허용 흐름이 없습니다.', 'No allowed flows.')}
              </Box>
            </NetPanel>
            <NetPanel title={L.exc} sx={{ mt: 1.5 }}>
              <Box sx={{ p: 1.5, display: 'grid', gap: 1, fontSize: 13 }}>
                {exceptions
                  .filter((e) => e.zone_id === selected.id)
                  .map((e) => (
                    <Box key={e.id}>
                      {e.sources.map((g) => g.name || g.vmid).join(', ')} →{' '}
                      {e.destinations.map((g) => g.name || g.vmid).join(', ')} ·{' '}
                      {e.services.map((s) => pulseService(s.proto, s.dport)).join(', ')}
                    </Box>
                  ))}
                {!exceptions.some((e) => e.zone_id === selected.id) && tr('예외가 없습니다.', 'No exceptions.')}
              </Box>
            </NetPanel>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setDetail('')}>{tr('닫기', 'Close')}</Button>
            <Button variant="contained" onClick={() => onOpenZone(selected.id)}>
              {L.open}
            </Button>
          </DialogActions>
        </Dialog>
      )}
    </Box>
  )
}
