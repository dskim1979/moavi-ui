'use client'

import { useMemo, useState } from 'react'
import { Alert, Box, Button, Chip, IconButton, useTheme } from '@mui/material'
import { useTranslations } from 'next-intl'
import type { MicrosegFlow } from '@/lib/microseg/types'
import { useMicrosegWrite } from '@/app/(dashboard)/automation/network/components/microseg/microsegAccess'
import { useDialogAction } from '@/app/(dashboard)/automation/network/components/microseg/dialogParts'
import MicrosegConfirmDialog from '@/app/(dashboard)/automation/network/components/microseg/MicrosegConfirmDialog'
import { netBorder, netCard, netHead, netRow } from './NetPanels'
import { priorityPath, type PolicyMap } from './blastPolicy'
import { flowService, type BlastResult } from './netBlast'
import { levelColor, type Link } from './PolicyDiagram'

type Props = {
  map: PolicyMap
  result: BlastResult | null
  before: BlastResult | null
  after: BlastResult | null
  removed: MicrosegFlow[]
  pending: boolean
  draft: boolean
  known: boolean
  links: Link[]
  close: () => void
  open: (l: Link) => void
  plan: () => void
  cut: (flow: MicrosegFlow) => Promise<void>
}
export default function ReachPanel({ map, result: r, before, after, pending, removed, draft, known, links, close, open, plan, cut }: Props) {
  const t = useTranslations('networkAdmin')
  const n = useTranslations('networkLayout')
  const [help, setHelp] = useState(false)
  const [confirm, setConfirm] = useState<MicrosegFlow | null>(null)
  const removal = useDialogAction()
  const { canWrite } = useMicrosegWrite()
  const dark = useTheme().palette.mode === 'dark'
  const best = useMemo(() => (r && known && (!pending || draft) ? priorityPath(map, r) : null), [map, r, known, pending, draft])
  const names = new Map(map.nodes.map((z) => [z.id, z.name]))
  const rule = (f: MicrosegFlow) => names.get(f.src_zone_id) + ' → ' + names.get(f.dst_zone_id) + ' · ' + flowService(f).toUpperCase()
  const compare = !!(pending && before && after)
  const lost = compare ? before!.steps.filter((s) => !after!.steps.some((a) => a.zone.id === s.zone.id)) : []
  // Only name removed rules on previously reachable paths. The totals include all draft edits.
  const previous = new Map(before ? [before.start, ...before.steps.map(s => s.zone)].map(z => [z.id, z.name]) : [])
  const removedPaths = removed.filter(f => previous.has(f.src_zone_id) && previous.has(f.dst_zone_id))
  const total = Math.max(1, before?.reachedZones ?? 0, after?.reachedZones ?? 0)
  const metric = (title: string, key: 'reachedZones' | 'reachedVms') => {
    const available = key === 'reachedZones' || known
    const delta = compare ? after![key] - before![key] : 0
    return (
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Box sx={{ ...netRow, justifyContent: 'space-between' }}>
          <strong>{title}</strong>
          {available && compare && (
            <Box sx={{
              px: 1, borderRadius: 1, fontWeight: 750, bgcolor: 'action.hover',
              color: delta < 0 ? (dark ? '#73e4c1' : '#08624a') : delta > 0 ? (dark ? '#ffa8b8' : '#ac1236') : 'text.secondary'
            }}>
              {delta > 0 ? '+' : ''}
              {delta}
            </Box>
          )}
        </Box>
        <Box sx={{ fontSize: 31, fontWeight: 800, lineHeight: 1.6 }}>
          {compare && available && (
            <Box component='span' sx={{ color: 'text.secondary', fontSize: 21 }}>
              {before![key]} →{' '}
            </Box>
          )}
          {available ? (compare ? after![key] : (r?.[key] ?? '—')) : '—'}
        </Box>
      </Box>
    )
  }
  return (
    <>
      <Box sx={netHead}>
        <i className='ri-radar-line' />
        {t('blast')}
        <Chip size='small' label={t('basis')} />
        <IconButton size='small' sx={{ ml: 'auto' }} aria-label={t('limits')} aria-expanded={help} onClick={() => setHelp(!help)}>
          <i className='ri-question-line' />
        </IconButton>
        <IconButton size='small' aria-label={n('close')} onClick={close}>
          <i className='ri-close-line' />
        </IconButton>
      </Box>
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, flex: 1, minHeight: 0, overflowY: 'auto', p: 2, fontSize: 13 }}>
        {help && <Alert severity='info'>{t('limits')}</Alert>}
        {pending && <Box color='text.secondary'>{compare ? t('beforeAfter') : t('noStart')}</Box>}
        {r && (
          <>
            <Box sx={{ ...netRow, gap: 2 }}>
              {metric(t('affectedZones'), 'reachedZones')}
              <Box sx={{ borderLeft: netBorder, height: 64 }} />
              {metric(t('affectedVms'), 'reachedVms')}
            </Box>
            {known && <Box color='text.secondary'>{t('own', { count: r.start.isolate ? 0 : Math.max(0, r.start.members - 1) })}</Box>}
            <Box sx={{ borderTop: netBorder }} />
            {[1, 2, 3].map((level) => {
              const steps = r.steps.filter((s) => Math.min(s.level, 3) === level)
              return (
                <Box key={level}>
                  <Box sx={netRow}>
                    <strong>{level === 1 ? t('direct') : level === 3 ? t('later') : t('level', { count: level })}</strong>
                    <Box sx={{ flex: 1, height: 8, borderRadius: 6, bgcolor: 'action.hover' }}>
                      <Box sx={{ width: (100 * steps.length) / total + '%', height: 8, borderRadius: 6, bgcolor: levelColor(level) }} />
                    </Box>
                    <strong>{steps.length}</strong>
                  </Box>
                  {steps.length
                    ? steps.map((s) => (
                        <Button
                          key={s.zone.id}
                          size='small'
                          color='inherit'
                          onClick={() => open(links.find((l) => l.to === s.zone.id)!)}
                          sx={{ fontSize: 12, minWidth: 0, mr: 1, p: 0.5, color: 'text.secondary' }}
                        >
                          {s.zone.name}
                        </Button>
                      ))
                    : '—'}
                </Box>
              )
            })}
            {removedPaths.length > 0 && (
              <Box sx={{ ...netCard, p: 2, display: 'grid', gap: 1.5 }}>
                <strong><i className='ri-scissors-cut-line' /> {t('removedPath')}</strong>
                {removedPaths.map(f => (
                  <Box key={f.id}>
                    {previous.get(f.src_zone_id)} → {previous.get(f.dst_zone_id)} · {flowService(f).toUpperCase()}
                  </Box>
                ))}
              </Box>
            )}
            {lost.length > 0 && (
              <Box sx={{ ...netCard, p: 1.5 }}>
                <b>{t('lost')}</b>
                <p>{lost.map((s) => s.zone.name).join(' · ')}</p>
              </Box>
            )}
            {best && (
              <Box sx={{ ...netCard, p: 1.75, mt: 'auto', display: 'grid', gap: 1.25 }}>
                <strong>
                  <i className='ri-route-line' /> {t('priority')}
                </strong>
                <Box sx={netRow}>
                  {best.path.map((z, i) => (
                    <Box component='span' key={z.id}>
                      {i > 0 && ' → '}
                      <Chip variant='outlined' size='small' label={z.name} sx={{ borderColor: levelColor(i), fontWeight: 650 }} />
                    </Box>
                  ))}
                </Box>
                <Box sx={{ borderTop: netBorder, pt: 1.5 }}>
                  {rule(best.flow)}
                  <br />
                  {t('saves', { count: best.saves })}
                </Box>
                <Box color='text.secondary' fontSize={12}>
                  {t('warning')}
                </Box>
                <Button
                  variant='contained'
                  disabled={!canWrite}
                  startIcon={<i className='ri-scissors-cut-line' />}
                  onClick={() => {
                    removal.reset()
                    setConfirm(best.flow)
                  }}
                >
                  {t('cut')}
                </Button>
              </Box>
            )}
            {!best && !help && <Box color='text.secondary'>{t('limits')}</Box>}
          </>
        )}
      </Box>
      {pending && (
        <Box sx={{ ...netRow, borderTop: netBorder, justifyContent: 'space-between', p: 1.5 }}>
          {t('pending')}
          <Button variant='contained' onClick={plan}>
            {t('review')} →
          </Button>
        </Box>
      )}
      {confirm && (
        <MicrosegConfirmDialog
          open
          title={t('cut')}
          body={rule(confirm)}
          infoLines={[{ icon: 'ri-alert-line', text: t('warning'), content: <Alert severity='warning'>{t('warning')}</Alert> }]}
          busy={removal.busy}
          error={removal.error}
          confirmDisabled={!canWrite || best?.flow !== confirm}
          confirmLabel={t('draft')}
          color='error'
          onCancel={() => setConfirm(null)}
          onConfirm={async () => {
            if (await removal.run(() => cut(confirm))) setConfirm(null)
          }}
        />
      )}
    </>
  )
}
