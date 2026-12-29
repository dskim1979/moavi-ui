'use client'

import { Box } from '@mui/material'
import { netBorder, netCard, netDialog, netRow } from '@/components/moavi/enterprise/network/NetPanels'

export const split = {
  display: 'grid', gap: 2, gridTemplateColumns: { xs: 'minmax(0,1fr)', md: 'repeat(2,minmax(0,1fr))' },
  '& > *': { minWidth: 0 }
}

export const sheet = (large = false) => ({
  ...netDialog,
  '& .MuiDialog-paper': {
    borderRadius: '3px', m: { xs: 1, sm: 3 }, width: 'calc(100% - 16px)', maxWidth: large ? 1070 : 815,
    maxHeight: 'calc(100% - 24px)', overflowWrap: 'anywhere'
  },
  '& .MuiDialogTitle-root': {
    ...netRow, minHeight: 62, px: 2.5, py: 1.25, borderBottom: netBorder, fontSize: 19,
    '& > div:first-of-type': { borderRadius: '3px' }
  },
  '& .MuiDialogActions-root': { ...netRow, borderTop: netBorder, p: 1.75, bgcolor: 'action.hover' },
  '& .MuiDialogContent-root': { px: { xs: 1.5, sm: 2.5 }, py: '18px !important' },
  '& .MuiChip-root, & .MuiPaper-rounded, & .MuiTabs-root': { borderRadius: '3px' }
})

export function RouteStrip({ from, to, label, hint }: { from: string; to: string; label: string; hint?: string }) {
  const end = (name: string) => (
    <Box sx={{ ...netRow, justifyContent: 'center', fontWeight: 700, fontSize: 14 }}>
      <Box component='i' className='ri-server-line' aria-hidden sx={{ color: 'primary.main', fontSize: 20 }} />
      {name}
    </Box>
  )
  return (
    <Box sx={{ ...netCard, p: 1.5, display: 'grid', alignItems: 'center', gap: 1, gridTemplateColumns: '1fr 1.3fr 1fr' }}>
      {end(from)}
      <Box sx={{ textAlign: 'center', fontSize: 13 }}>
        <b>{label}</b>
        <Box aria-hidden sx={{ display: 'flex', alignItems: 'center', color: 'primary.main', '&:before': { content: '""', flex: 1, borderTop: '2px solid' } }}>
          <i className='ri-arrow-right-s-fill' />
        </Box>
        <Box sx={{ color: 'text.secondary', fontSize: 12 }}>{hint}</Box>
      </Box>
      {end(to)}
    </Box>
  )
}
