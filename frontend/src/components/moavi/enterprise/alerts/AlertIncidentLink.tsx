'use client'

import { useState } from 'react'
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, Pagination } from '@mui/material'
import { useTranslations } from 'next-intl'

import { INCIDENT_PAGE_SIZE, useIncidentList } from '@/app/(dashboard)/operations/alerts/useIncidentList'
import { incidentErrorKey, incidentRequest } from '@/components/incidents/useIncident'

export default function AlertIncidentLink({ alertId, onOpen, refresh }: {
  alertId: string
  onOpen: (id: string | null, seed?: string) => void
  refresh: () => void
}) {
  const t = useTranslations()
  const [open, setOpen] = useState(false)
  const [page, setPage] = useState(1)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState('')
  const { data, error, isLoading } = useIncidentList('open', page, open)
  const attach = async (id: string) => {
    setBusy(true)
    try {
      await incidentRequest('/api/v1/incidents/' + encodeURIComponent(id) + '/alerts', 'POST', { alert_id: alertId })
      setOpen(false)
      refresh()
      onOpen(id)
    } catch (e) {
      setFailure(t('incidents.errors.' + incidentErrorKey(e)))
    } finally {
      setBusy(false)
    }
  }
  return <>
    <button className="ma-btn ma-link" onClick={() => { setFailure(''); setOpen(true) }}>
      <i className="ri-link" />{t('alerts.inboxA.attach')}
    </button>
    <Dialog open={open} onClose={() => !busy && setOpen(false)} fullWidth maxWidth="xs">
      <DialogTitle>{t('alerts.inboxA.attach')}</DialogTitle>
      <DialogContent>
        <Button disabled={busy} variant="outlined" onClick={() => { setOpen(false); onOpen(null, alertId) }}>{t('alerts.inboxA.newIncident')}</Button>
        <h4>{t('alerts.inboxA.existing')}</h4>
        {(error || failure) && <Alert severity="warning">{failure || t('incidents.errors.generic')}</Alert>}
        {isLoading && t('common.loading')}
        {data?.incidents?.length === 0 && t('incidents.list.empty')}
        {data?.incidents?.map(i => <Button key={i.id} disabled={busy} fullWidth onClick={() => void attach(i.id)}>{i.title}</Button>)}
        {data && data.total > INCIDENT_PAGE_SIZE && <Pagination page={page} count={Math.ceil(data.total / INCIDENT_PAGE_SIZE)} onChange={(_, n) => setPage(n)} />}
      </DialogContent>
      <DialogActions><Button disabled={busy} onClick={() => setOpen(false)}>{t('common.cancel')}</Button></DialogActions>
    </Dialog>
  </>
}
