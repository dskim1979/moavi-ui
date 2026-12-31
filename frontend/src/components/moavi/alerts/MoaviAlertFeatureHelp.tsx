'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { Box, Popover, Typography } from '@mui/material'

export default function MoaviAlertFeatureHelp({ showIncidents, showRestore }: { showIncidents: boolean; showRestore: boolean }) {
  const t = useTranslations()
  const tx = useTranslations('alerts.inboxA')
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  const items = [
    { icon: 'ri-inbox-line', title: tx('inbox'), body: tx('scope') },
    { icon: 'ri-checkbox-multiple-line', title: t('alerts.resolveAll'), body: tx('bulk') },
    { icon: 'ri-volume-mute-line', title: tx('mute'), body: tx('silence') },
    ...(showRestore ? [{ icon: 'ri-arrow-go-back-line', title: tx('restore'), body: tx('hypervisor') }] : []),
    ...(showIncidents ? [{ icon: 'ri-alarm-warning-line', title: tx('incidents'), body: tx('incidentHelp') }] : []),
  ]
  return (
    <>
      <button className="ma-btn" data-testid="alerts-feature-help" onClick={e => setAnchor(e.currentTarget)}
        aria-label={tx('help')} aria-expanded={!!anchor}><i className="ri-question-line" /></button>
      <Popover open={!!anchor} anchorEl={anchor} onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }} transformOrigin={{ vertical: 'top', horizontal: 'left' }}>
        <Box data-testid='alerts-feature-help-panel' sx={{ p: 2, maxWidth: 440, display: 'flex', flexDirection: 'column', gap: 1.5 }}>
          {items.map(it => (
            <Box key={it.title} sx={{ display: 'flex', gap: 1.25 }}>
              <i className={it.icon} style={{ fontSize: 17, marginTop: 1, opacity: 0.75 }} />
              <Box>
                <Typography sx={{ fontSize: 13, fontWeight: 600 }}>{it.title}</Typography>
                <Typography sx={{ fontSize: 12.5, color: 'text.secondary', lineHeight: 1.55 }}>{it.body}</Typography>
              </Box>
            </Box>
          ))}
        </Box>
      </Popover>
    </>
  )
}
