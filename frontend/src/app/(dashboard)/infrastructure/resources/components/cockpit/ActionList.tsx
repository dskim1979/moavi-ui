'use client'

import type { ReactNode } from 'react'

import { Box, Button, Chip, Stack, Typography } from '@mui/material'
import { alpha } from '@mui/material/styles'
import { useTranslations } from 'next-intl'

import PagedRows from '@/components/ui/PagedRows'

import type { ActionItem } from '../../algorithms/capacityPlanning'
import { COLORS } from '../../constants'
import { moaviText } from '@/lib/moavi/theme/readableColor'
import { EmptyState, SectionCard } from './ui'

const SEVERITY = { critical: COLORS.error, warning: '#c16b0c', info: COLORS.info }

export default function ActionList({ noData, items, onOpen, open, onToggle, aiOpen, aiDisabled, onToggleAi, children }: {
  noData?: boolean
  items: ActionItem[]
  onOpen: (item: ActionItem) => void
  open: boolean
  onToggle: () => void
  aiOpen: boolean
  aiDisabled?: boolean
  onToggleAi: () => void
  children?: ReactNode
}) {
  const t = useTranslations()
  const critical = items.filter(i => i.severity === 'critical').length

  // MOAVI: the button names where it leads (a table, the simulator, the savings band).
  const destination = (item: ActionItem) => {
    switch (item.target.section) {
      case 'clusters': return t('resources.cockpit.clusters')
      case 'nodes': return t('resources.cockpit.nodeMap')
      case 'pools': return t('resources.cockpit.pools')
      case 'simulator': return t('resources.cockpit.tabs.simulation')
      default: return t('resources.overview.summary')
    }
  }

  const describe = (item: ActionItem) => {
    const params = { ...item.params }

    if (item.kind === 'runway' && typeof params.resource === 'string') {
      params.resource = t(`resources.cockpit.resource.${params.resource}`)
    }

    return t(`resources.cockpit.actions.${item.kind}`, params)
  }

  return (
    <SectionCard
      id="cockpit-todo"
      icon="ri-list-check-3"
      title={t('resources.overview.todo')}
      subtitle={(
        <Stack direction="row" alignItems="center" gap="8px">
          <Chip size="small" color="primary" variant="outlined" label={items.length} sx={{ height: 22, fontWeight: 700 }} />
          <Box component="span" color={critical ? 'error.main' : 'text.secondary'}>{t('resources.overview.criticalCount', { count: critical })}</Box>
        </Stack>
      )}
      open={open}
      onToggle={onToggle}
      action={(
        <Button size="small" variant="outlined" aria-expanded={aiOpen} disabled={aiDisabled} onClick={onToggleAi}
          startIcon={<i className="ri-sparkling-line" />} sx={{ color: moaviText(COLORS.ram), borderColor: alpha(COLORS.ram, 0.4),
            bgcolor: alpha(COLORS.ram, 0.06), fontSize: 12, px: '10px', minHeight: 30 }}>
          {t(aiOpen ? 'resources.overview.hideAi' : 'resources.overview.showAi')}
        </Button>
      )}
      flush
      footer={children}
    >
      {items.length === 0 ? (
        <EmptyState icon="ri-checkbox-circle-line" text={t(noData ? 'resources.overview.empty' : 'resources.cockpit.nothingToHandle')} />
      ) : (
        <Box sx={{ px: '18px' }}>
          <PagedRows items={items}>
            {item => {
              const color = SEVERITY[item.severity]

              return (
                <Stack key={item.id} direction="row" alignItems="center" gap="10px" sx={{ py: '7px', minHeight: 57, borderBottom: '1px solid', borderColor: 'divider', '&:last-of-type': { borderBottom: 0 } }}>
                  <Box component="span" sx={{ px: '8px', py: '3px', fontSize: 12, fontWeight: 700, borderRadius: '5px', bgcolor: alpha(color, 0.11), color: moaviText(color), flexShrink: 0 }}>
                    {t(`resources.overview.${item.severity}`)}
                  </Box>
                  <Typography variant="body2" sx={{ flex: 1, minWidth: 0, fontSize: 14 }}>{describe(item)}</Typography>
                  <Button size="small" onClick={() => onOpen(item)} endIcon={<i className="ri-arrow-right-s-line" />} sx={{ flexShrink: 0, fontSize: 12, px: 0, maxWidth: '34%' }}>
                    {destination(item)}
                  </Button>
                </Stack>
              )
            }}
          </PagedRows>
        </Box>
      )}
    </SectionCard>
  )
}
