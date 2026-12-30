'use client'

import { useEffect, useState, type ComponentProps } from 'react'
import { useTranslations } from 'next-intl'
import { Box, Button, Dialog, DialogActions, DialogContent, DialogTitle } from '@mui/material'

import { useTaskDetail } from '@/hooks/useTaskDetail'
import { PageBar, Panel, Summary, Tasks, jumpTo, stack, type Action } from '@/components/moavi/glance/Glance'
import type { CloudImage } from '@/lib/templates/cloudImages'
import BlueprintsTab from './BlueprintsTab'
import ImageCatalogTab from './ImageCatalogTab'
import DeploymentsTab, { type Deployment, deploymentGroup } from './DeploymentsTab'

type Props = {
  tab?: string | null
  revision: number
  reload: () => void
  resume: (id: string) => void
  onImage: ComponentProps<typeof ImageCatalogTab>['onDeploy']
  onBlueprint: ComponentProps<typeof BlueprintsTab>['onDeploy']
  onRetry: ComponentProps<typeof DeploymentsTab>['onRetry']
}

export default function TemplateOverview({ tab, revision, reload, resume, onImage, onBlueprint, onRetry }: Props) {
  const t = useTranslations()
  const tr = useTranslations('templateGlance')
  const [toolbar, setToolbar] = useState<HTMLDivElement | null>(null)
  const [images, setImages] = useState<(CloudImage & { isCustom?: boolean })[] | null>(null)
  const [blueprints, setBlueprints] = useState<number | null>(null)
  const [rows, setRows] = useState<Deployment[] | null>(null)
  const [status, setStatus] = useState('all')
  const [guide, setGuide] = useState(false)
  const [open, setOpen] = useState(false)
  const [create, setCreate] = useState(0)
  const [at, setAt] = useState<Date | null>(null)
  const id =
    tab === 'blueprints' || tab === '1'
      ? 'blueprints'
      : tab === 'deployments' || tab === '2'
        ? 'deployments'
        : tab
          ? 'catalog'
          : null
  const ready = images !== null && blueprints !== null && rows !== null
  useEffect(() => {
    if (id === 'blueprints') setOpen(true)
    if (id) jumpTo(id)
  }, [id, ready])
  useEffect(() => {
    if (ready) setAt(new Date())
  }, [images, blueprints, rows, ready])
  const show = (s: string) => {
    setStatus(s)
    jumpTo('deployments')
  }
  const custom = images?.filter(i => i.isCustom).length ?? 0
  const active = rows?.filter(d => deploymentGroup(d.status) === 'active')
  const running = active?.[0]
  const { data: task } = useTaskDetail(running?.connectionId, running?.node, running?.taskUpid ?? undefined, !!running)
  const progress =
    typeof task?.progress === 'number' && Number.isFinite(task.progress) ? Math.round(task.progress) : null
  const failed = rows?.filter(d => d.status === 'failed')
  const completed = rows?.filter(d => d.status === 'completed')
  const iso = completed?.find(d => images?.some(i => i.slug === d.imageSlug && i.format.toLowerCase() === 'iso'))
  const tasks: Action[] = []
  const label = (d: Deployment) => d.vmName || 'VM ' + d.vmid
  if (failed?.length) {
    const d = failed[0]
    tasks.push({
      icon: 'ri-alert-line',
      tone: 'red',
      label: tr('failure', { vm: label(d) }),
      note: d.error || d.node,
      action: onRetry ? tr('retry') : tr('list'),
      onClick: () => (onRetry ? onRetry(d) : show('failed'))
    })
  }
  if (active?.length) {
    const d = active[0]
    tasks.push({
      icon: 'ri-download-2-line',
      tone: 'blue',
      label: tr('deploying', { vm: label(d) }),
      note: t('templates.deployments.status.' + d.status) + (progress == null ? '' : ' · ' + progress + '%'),
      action: tr('resume'),
      onClick: () => resume(d.id)
    })
  }
  if (iso)
    tasks.push({
      icon: 'ri-computer-line',
      tone: 'amber',
      label: tr('manual'),
      note: label(iso) + ' · ' + iso.imageSlug,
      action: tr('guide'),
      onClick: () => setGuide(true)
    })
  return (
    <Box sx={stack}>
      <PageBar title={t('templates.title')} at={at} refresh={reload}>
        <Box ref={setToolbar} sx={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }} />
        {onBlueprint && (
          <Button variant='contained' startIcon={<i className='ri-add-line' />} onClick={() => setCreate(n => n + 1)}>
            {t('templates.blueprints.create')}
          </Button>
        )}
      </PageBar>
      <Summary
        items={[
          {
            label: tr('images'),
            icon: 'ri-cloud-line',
            tone: 'blue',
            value: images?.length,
            unit: tr('unit'),
            note: images && tr('sources', { builtin: images.length - custom, custom }),
            onClick: () => jumpTo('catalog')
          },
          {
            label: tr('blueprint'),
            icon: 'ri-draft-line',
            tone: 'purple',
            value: blueprints,
            unit: tr('unit'),
            note: tr('saved'),
            onClick: () => {
              setOpen(true)
              jumpTo('blueprints')
            }
          },
          {
            label: tr('active'),
            icon: 'ri-timer-line',
            tone: 'blue',
            value: active?.length,
            unit: tr('count'),
            note: tr('progress'),
            onClick: () => show('active')
          },
          {
            label: tr('completed'),
            icon: 'ri-checkbox-circle-line',
            tone: 'green',
            value: completed?.length,
            unit: tr('count'),
            note: rows && tr('recent', { count: rows.length }),
            onClick: () => show('completed')
          },
          {
            label: tr('failed'),
            icon: 'ri-error-warning-line',
            tone: 'red',
            value: failed?.length,
            unit: tr('count'),
            note: failed?.length ? tr('check') : null,
            onClick: () => show('failed')
          }
        ]}
      />
      <Tasks items={tasks} />
      <ImageCatalogTab onDeploy={onImage} toolbar={toolbar} revision={revision} onImages={setImages} />
      <Panel
        id='blueprints'
        title={t('templates.tabs.blueprints')}
        icon='ri-draft-line'
        count={blueprints ?? undefined}
        hint={tr('useSaved')}
        keepMounted
        open={open}
        toggle={() => setOpen(!open)}
      >
        <BlueprintsTab onDeploy={onBlueprint} revision={revision} onCount={setBlueprints} createRequest={create} />
      </Panel>
      <DeploymentsTab
        measurement={running && progress != null ? { id: running.id, progress } : undefined}
        onRetry={onRetry}
        onResume={resume}
        onRows={setRows}
        revision={revision}
        status={status}
        onStatus={setStatus}
      />
      <Dialog open={guide} onClose={() => setGuide(false)} maxWidth='xs' fullWidth>
        <DialogTitle>{tr('manual')}</DialogTitle>
        <DialogContent>{tr('install')}</DialogContent>
        <DialogActions>
          <Button onClick={() => setGuide(false)}>{t('common.close')}</Button>
        </DialogActions>
      </Dialog>
    </Box>
  )
}
