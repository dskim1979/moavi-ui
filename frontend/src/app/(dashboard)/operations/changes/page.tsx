'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'

import { useTranslations } from 'next-intl'

import {
  Alert,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,

  Slider,
  Tooltip,
  Typography
} from '@mui/material'

import { ATTRIBUTION_META, isAttribution } from '@/lib/changes/attribution'
import { buildChangesCsv } from '@/lib/changes/csv'
import { RESOURCE_LABELS, actionMeta } from '@/lib/changes/journal'
import type { JournalChange } from '@/lib/changes/journal'
import { dateStamp, downloadCsv } from '@/lib/export/download'
import { ApiError, jsonInit, requireOk } from '@/lib/api/fetchJsonSafe'

import { usePageTitle } from '@/contexts/PageTitleContext'
import { useToast } from '@/contexts/ToastContext'
import { Features, useLicense } from '@/contexts/LicenseContext'
import { useRBAC } from '@/contexts/RBACContext'
import { useTenant } from '@/contexts/TenantContext'
import { CHANGES_MAX_RECORDS, useAllChanges } from '@/hooks/useChanges'
import { useGuestStatus } from '@/hooks/useGuestStatus'
import { useSWRFetch } from '@/hooks/useSWRFetch'

import { Header, Overview } from '@/components/moavi/operations/Overview'
import { useRefreshInterval } from '@/hooks/useRefreshInterval'
import ChangeJournal from '@/components/changes/ChangeJournal'
import EmptyState from '@/components/EmptyState'
import EnterpriseGuard from '@/components/guards/EnterpriseGuard'
import { CardsSkeleton } from '@/components/skeletons'


export default function ChangesPage() {
  const t = useTranslations()
  const toast = useToast()
  const tr = useTranslations('opsOverview')
  const interval = useRefreshInterval(30000)
  const { hasFeature, loading: licenseLoading } = useLicense()

  const { setPageInfo } = usePageTitle()

  useEffect(() => {
    setPageInfo(t('changes.title'), '', 'ri-git-commit-line')

    return () => setPageInfo('', '', '')
  }, [setPageInfo, t])

  const [purgeOpen, setPurgeOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [purging, setPurging] = useState(false)
  const [savingSettings, setSavingSettings] = useState(false)
  const [retentionDays, setRetentionDays] = useState(30)

  // Retention and purge act on the whole fleet's journal: provider tenant and
  // admin.settings, as their routes require (requireProviderAdmin).
  const { hasPermission } = useRBAC()
  const { currentTenant } = useTenant()
  const canManage = currentTenant?.id === 'default' && hasPermission('admin.settings')

  const { data: response, isLoading, isValidating, error, mutate } = useAllChanges()
  const { data: settingsData, mutate: mutateSettings } = useSWRFetch('/api/v1/changes/settings')
  const guestStatus = useGuestStatus()

  const changes: JournalChange[] = useMemo(() => response?.data || [], [response])
  const currentRetention = settingsData?.retentionDays || 30
  const totalRecords = response?.total ?? changes.length

  const writeError = useCallback((e: unknown) => {
    if (e instanceof ApiError && (e.status === 401 || e.status === 403)) return t('changes.forbidden')

    return `${t('common.error')}: ${e instanceof Error ? e.message : String(e)}`
  }, [t])

  const handlePurge = useCallback(async () => {
    setPurging(true)

    try {
      await requireOk('/api/v1/changes', jsonInit('DELETE'))
      await mutate()
      setPurgeOpen(false)
    } catch (e) {
      // The journal was not purged: the dialog stays open with the reason.
      toast.error(writeError(e))
    } finally {
      setPurging(false)
    }
  }, [mutate, toast, writeError])

  // The CSV carries what the filters select, every page of it, not just the
  // rows currently on screen.
  const exportCsv = useCallback((rows: JournalChange[]) => {
    const csv = buildChangesCsv(rows, {
      headers: [
        t('changes.csvDate'),
        t('changes.csvResourceType'),
        t('changes.csvResourceId'),
        t('changes.csvResourceName'),
        t('changes.csvAction'),
        t('changes.csvUser'),
        t('changes.csvNode'),
        t('changes.csvConnection'),
        t('changes.csvFieldCount'),
        t('changes.csvDetails'),
        t('changes.csvAttribution')
      ],
      resourceType: type => RESOURCE_LABELS[type || ''] || type || '',
      action: action => (action ? t(actionMeta(action).label) : ''),
      attribution: level => (isAttribution(level) ? t(ATTRIBUTION_META[level].label) : '')
    })

    downloadCsv(csv, `changes-${dateStamp()}.csv`)
  }, [t])

  const handleOpenSettings = useCallback(() => {
    setRetentionDays(currentRetention)
    setSettingsOpen(true)
  }, [currentRetention])

  const handleSaveSettings = useCallback(async () => {
    setSavingSettings(true)

    try {
      await requireOk('/api/v1/changes/settings', jsonInit('PUT', { retentionDays }))
      await mutateSettings()
      setSettingsOpen(false)
    } catch (e) {
      toast.error(writeError(e))
    } finally {
      setSavingSettings(false)
    }
  }, [retentionDays, mutateSettings, toast, writeError])

  if (!licenseLoading && !hasFeature(Features.CHANGE_TRACKING)) {
    return <EnterpriseGuard requiredFeature={Features.CHANGE_TRACKING} featureName={t('changes.title')}><span /></EnterpriseGuard>
  }

  if (isLoading) return <CardsSkeleton count={3} />

  const toolbar = (filtered: JournalChange[], period = '30d') => (
    <Header title={t('changes.title')} badge={t('changes.period.' + period)} interval={interval} refresh={() => mutate()} busy={isValidating}>
      {canManage && <>
        <Tooltip describeChild title={t('changes.retentionInfo', { days: currentRetention })}>
          <Button size='small' variant='outlined' startIcon={<i className='ri-settings-3-line' />} onClick={handleOpenSettings}>
            {tr('retention')}
          </Button>
        </Tooltip>
        <Button size='small' color='error' variant='outlined' startIcon={<i className='ri-delete-bin-line' />}
          disabled={!totalRecords || !!error} onClick={() => setPurgeOpen(true)}>
          {tr('purge')}
        </Button>
      </>}
      <Button size='small' variant='contained' startIcon={<i className='ri-download-line' />}
        onClick={() => exportCsv(filtered)} disabled={!filtered.length}>
        {tr('csv')}
      </Button>
    </Header>
  )

  return (
    <Overview>
      {error && <Alert severity='error' action={<Button onClick={() => mutate()}>{t('common.retry')}</Button>}>
        {t('common.error')}
      </Alert>}
      {response?.truncated && (
        <Alert severity='info'>{t('changes.truncated', { shown: CHANGES_MAX_RECORDS, total: response.total })}</Alert>
      )}

      {changes.length === 0 && toolbar([])}
      {changes.length === 0 ? !error && (
        <EmptyState
          icon='ri-git-commit-line'
          title={t('changes.emptyTitle')}
          description={t('changes.emptyDescription')}
        />
      ) : (
        <ChangeJournal changes={changes} guestStatus={guestStatus} toolbar={toolbar} timeline />
      )}

      <Dialog open={purgeOpen && canManage} onClose={() => !purging && setPurgeOpen(false)} maxWidth='xs' fullWidth>
        <DialogTitle sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <i className='ri-delete-bin-line' style={{ color: 'var(--mui-palette-error-main)' }} />
          {t('changes.purgeTitle')}
        </DialogTitle>
        <DialogContent>
          <Typography variant='body2'>
            {tr('scope')}
          </Typography>
          <Typography sx={{ mt: 2, fontWeight: 600 }} color='error'>
            {tr('confirmCount', { count: totalRecords })}
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button disabled={purging} onClick={() => setPurgeOpen(false)}>{t('common.cancel')}</Button>
          <Button color='error' variant='contained' onClick={handlePurge} disabled={purging || !totalRecords || !!error}>
            {purging ? t('common.loading') : t('changes.purgeConfirm')}
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog open={settingsOpen} onClose={() => setSettingsOpen(false)} maxWidth='xs' fullWidth>
        <DialogTitle sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <i className='ri-settings-3-line' />
          {t('changes.settingsTitle')}
        </DialogTitle>
        <DialogContent>
          <Typography variant='body2' sx={{ mb: 3 }}>
            {t('changes.retentionDescription')}
          </Typography>
          <Typography variant='subtitle2' sx={{ mb: 1 }}>
            {t('changes.retentionDays')}: <strong>{retentionDays}</strong> {t('changes.days')}
          </Typography>
          <Slider
            aria-label={t('changes.retentionDays')}
            value={retentionDays}
            onChange={(_, v) => setRetentionDays(v as number)}
            min={1}
            max={365}
            step={1}
            marks={[7, 30, 90, 180, 365].map(value => ({ value, label: tr('dayCount', { days: value }) }))}
            valueLabelDisplay='auto'
            valueLabelFormat={v => tr('dayCount', { days: v })}
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setSettingsOpen(false)}>{t('common.cancel')}</Button>
          <Button variant='contained' onClick={handleSaveSettings} disabled={savingSettings}>
            {savingSettings ? t('common.loading') : t('common.save')}
          </Button>
        </DialogActions>
      </Dialog>
    </Overview>
  )
}
