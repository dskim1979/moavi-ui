'use client'

import { useFlowTime } from './flowTime'

import { useState } from 'react'
import { Box, Pagination, Table, TableHead, TableBody, TableRow, TableCell } from '@mui/material'
import { useLocale } from 'next-intl'
import type { MicrosegSuggestion } from '@/lib/microseg/types'
import { NetPanel, useNetText } from './NetPanels'
import { pulseService } from './flowPulse'

export default function NetObserved({ rows, name }: { rows: MicrosegSuggestion[]; name: (id: string) => string }) {
  const tr = useNetText()
  const locale = useLocale()
  const { dateTime } = useFlowTime()
  const [page, setPage] = useState(1)
  const pages = Math.ceil(rows.length / 4)
  const end = Math.min(page, pages) * 4
  const sorted = [...rows].sort((a, b) => b.hits - a.hits)
  return (
    <NetPanel title={tr('관찰 상세', 'Observed traffic') + ' · ' + rows.length} icon="route-line">
      <Table size="small">
        <TableHead>
          <TableRow>
            {[
              tr('출발', 'Source'),
              tr('도착', 'Destination'),
              tr('서비스', 'Service'),
              tr('판정', 'Verdict'),
              tr('관찰', 'Hits'),
              tr('최근', 'Last seen')
            ].map((title) => (
              <TableCell key={title}>{title}</TableCell>
            ))}
          </TableRow>
        </TableHead>
        <TableBody>
          {sorted.slice(end - 4, end).map((s) => (
            <TableRow key={s.connection_id + s.id}>
              <TableCell>{s.src_zone_id ? name(s.src_zone_id) : s.src_ip || s.src_key}</TableCell>
              <TableCell>{s.dst_zone_id ? name(s.dst_zone_id) : s.dst_ip || s.dst_key}</TableCell>
              <TableCell>{pulseService(s.proto, s.dport)}</TableCell>
              <TableCell sx={{ color: s.kind === 'blocked' ? 'error.main' : 'warning.main', whiteSpace: 'nowrap' }}>
                {s.kind === 'blocked' ? tr('차단', 'Blocked') : tr('적용 시 차단', 'Would block')}
              </TableCell>
              <TableCell>{s.hits.toLocaleString(locale)}</TableCell>
              <TableCell sx={{ whiteSpace: 'nowrap' }}>
                {dateTime(s.last_seen)}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {!rows.length && (
        <Box sx={{ p: 2, fontSize: 13 }}>{tr('표시할 관찰 항목이 없습니다.', 'No observations to display.')}</Box>
      )}
      {pages > 1 && (
        <Pagination size="small" count={pages} page={end / 4} onChange={(_, v) => setPage(v)} sx={{ p: 1 }} />
      )}
    </NetPanel>
  )
}
