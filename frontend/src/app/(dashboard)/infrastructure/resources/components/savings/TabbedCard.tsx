'use client'

import { Box, Card, Tab, Tabs } from '@mui/material'

import { BareSections, SECTION_HEADER_HEIGHT, sectionHeaderSx } from '../cockpit/ui'

export type CardTab<K extends string> = { value: K; label: string; badge?: number }

/**
 * MOAVI: one card whose header is a row of tabs, same height as the other card
 * headers. The sections inside drop their own header.
 */
export default function TabbedCard<K extends string>({ id, tabs, value, onChange, children }: {
  id?: string
  tabs: CardTab<K>[]
  value: K
  onChange: (next: K) => void
  children: React.ReactNode
}) {
  return (
    <Card id={id} variant="outlined" sx={{ borderRadius: 1.5, scrollMarginTop: 88 }}>
      <Box sx={{ ...sectionHeaderSx, px: 0.5 }}>
        <Tabs
          value={value}
          onChange={(_e, next: K) => onChange(next)}
          variant="scrollable"
          sx={{ minHeight: SECTION_HEADER_HEIGHT, '& .MuiTab-root': { minHeight: SECTION_HEADER_HEIGHT, py: 0, fontWeight: 700, textTransform: 'none' } }}
        >
          {tabs.map(tab => (
            <Tab
              key={tab.value}
              value={tab.value}
              label={(
                <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75 }}>
                  {tab.label}
                  {tab.badge ? <Box component="span" sx={{ px: 0.75, borderRadius: 5, fontSize: 11, bgcolor: 'rgba(239,68,68,0.12)', color: '#b91c1c' }}>{tab.badge}</Box> : null}
                </Box>
              )}
            />
          ))}
        </Tabs>
      </Box>
      <BareSections>{children}</BareSections>
    </Card>
  )
}
