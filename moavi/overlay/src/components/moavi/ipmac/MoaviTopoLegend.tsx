'use client'

// MOAVI 네트워크 구성 — 선 색 범례 (구성도·네트워크 탭 왼쪽 아래, 접기·펴기)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/ipmac/ 로 복사합니다. 수정은 moavi/overlay 에서.
import { useEffect, useMemo, useState } from 'react'

import { Box, IconButton, Typography } from '@mui/material'
import { Panel, type Edge, type Node } from '@xyflow/react'
import { useLocale } from 'next-intl'

import { legendNote, legendTitle, topoLegend } from '@/lib/moavi/ipmac/topoLegend'

const KEY = 'moavi.topo.legend.open'

export default function MoaviTopoLegend({ nodes, edges }: { nodes: Node[]; edges: Edge[] }) {
  const en = useLocale() === 'en'
  // 처음엔 작은 단추로 접어 둠 (그림을 가리지 않게), 펼친 상태는 기억
  const [open, setOpen] = useState(false)
  useEffect(() => {
    try { setOpen(localStorage.getItem(KEY) === '1') } catch { /* 저장소 못 씀 */ }
  }, [])
  const toggle = () => setOpen(o => {
    try { localStorage.setItem(KEY, o ? '0' : '1') } catch { /* 저장소 못 씀 */ }
    return !o
  })
  const rows = useMemo(() => topoLegend(nodes, edges, en), [nodes, edges, en])

  if (rows.length === 0) return null

  return (
    <Panel position='bottom-left' style={{ margin: 8 }}>
      {!open ? (
        <Box
          component='button'
          type='button'
          data-testid='moavi-topo-legend'
          onClick={toggle}
          aria-expanded={false}
          sx={{
            display: 'flex', alignItems: 'center', gap: 0.5, cursor: 'pointer', font: 'inherit', fontSize: 12,
            color: 'text.secondary', bgcolor: 'background.paper', border: 1, borderColor: 'divider', borderRadius: 1,
            px: 1, py: 0.25, opacity: 0.85, '&:hover': { opacity: 1, color: 'text.primary' },
          }}
        >
          <i className='ri-palette-line' style={{ fontSize: 14 }} />
          {legendTitle(en)}
          <i className='ri-arrow-up-s-line' style={{ fontSize: 14 }} />
        </Box>
      ) : (
        <Box
          data-testid='moavi-topo-legend'
          sx={{
            bgcolor: 'background.paper', border: 1, borderColor: 'divider', borderRadius: 1.5,
            px: 1.25, py: 0.75, maxWidth: 300, opacity: 0.94,
          }}
        >
          <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1 }}>
            <Typography variant='caption' sx={{ fontWeight: 700, fontSize: 12 }}>{legendTitle(en)}</Typography>
            <IconButton size='small' onClick={toggle} aria-expanded aria-label={en ? 'Hide legend' : '범례 접기'} sx={{ p: 0.25 }}>
              <i className='ri-arrow-down-s-line' style={{ fontSize: 16 }} />
            </IconButton>
          </Box>
          <Box component='ul' sx={{ listStyle: 'none', m: 0, mt: 0.25, p: 0 }}>
            {rows.map(r => (
              <Box component='li' key={r.key} sx={{ display: 'flex', alignItems: 'center', gap: 1, py: 0.125 }}>
                <Box sx={{ width: 22, height: 3, borderRadius: 1, bgcolor: r.color, flexShrink: 0 }} />
                <Typography variant='caption' sx={{ fontSize: 11.5, lineHeight: 1.3 }}>{r.label}</Typography>
              </Box>
            ))}
          </Box>
          <Typography variant='caption' color='text.secondary' sx={{ display: 'block', mt: 0.5, fontSize: 11, lineHeight: 1.35 }}>
            {legendNote(en)}
          </Typography>
        </Box>
      )}
    </Panel>
  )
}
