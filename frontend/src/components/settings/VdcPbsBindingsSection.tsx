'use client'

import { useCallback, useEffect, useState } from 'react'
import {
  Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle, FormControlLabel, IconButton, MenuItem, Stack, Switch, TextField, Typography,
} from '@mui/material'
import { useTranslations } from 'next-intl'

interface Binding {
  id: string
  pbsConnectionId: string
  datastore: string
  namespace: string
  mode: 'auto' | 'manual'
  pbsTokenId: string | null
  createdAt: string
}

interface PbsConnOption { id: string; name: string; fingerprint: string | null }

interface Props {
  vdcId: string
  tenantSlug: string
  vdcSlug: string
  pbsConnections: PbsConnOption[]
}

export default function VdcPbsBindingsSection({ vdcId, tenantSlug, vdcSlug, pbsConnections }: Props) {
  const t = useTranslations()
  const defaultNamespace = `tenant-${tenantSlug}/vdc-${vdcSlug}`
  const [bindings, setBindings] = useState<Binding[]>([])
  const [loading, setLoading] = useState(true)
  const [addOpen, setAddOpen] = useState(false)
  const [form, setForm] = useState({
    mode: 'auto' as 'auto' | 'manual',
    pbsConnectionId: '', datastore: '', namespace: defaultNamespace,
    pveStorageName: '',
  })

  useEffect(() => {
    if (addOpen) {
      setForm(f => ({ ...f, namespace: defaultNamespace }))
    }
  }, [addOpen, defaultNamespace])
  const [datastores, setDatastores] = useState<string[]>([])
  const [submitting, setSubmitting] = useState(false)
  const [stepReport, setStepReport] = useState<any | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)

  // 거절 사유를 한국어로 (모르는 서버 문구는 앞말 뒤에)
  const failureText = (status: number, j: any) => {
    if (status === 403) return t('vdc.pbsErrorForbidden')
    if (status === 400) return t('vdc.pbsErrorMissingFields')
    const detail = typeof j?.error === 'string' ? j.error : ''

    return detail ? t('vdc.pbsErrorFailed', { detail }) : t('common.error')
  }

  const reload = useCallback(async () => {
    setLoading(true)
    try {
      const r = await fetch(`/api/v1/admin/vdcs/${encodeURIComponent(vdcId)}/pbs-bindings`)
      const j = await r.json()
      setBindings(Array.isArray(j.data) ? j.data : [])
    } finally { setLoading(false) }
  }, [vdcId])

  useEffect(() => { void reload() }, [reload])

  useEffect(() => {
    if (!form.pbsConnectionId) { setDatastores([]); return }
    void (async () => {
      try {
        const r = await fetch(`/api/v1/admin/pbs-connections/${encodeURIComponent(form.pbsConnectionId)}/datastores`)
        const j = await r.json()
        setDatastores(Array.isArray(j.data) ? j.data : [])
      } catch { setDatastores([]) }
    })()
  }, [form.pbsConnectionId])

  const handleSubmit = async () => {
    setSubmitting(true); setError(null); setStepReport(null)
    try {
      const body: any = { mode: form.mode, pbsConnectionId: form.pbsConnectionId, datastore: form.datastore }
      if (!form.namespace) { setError(t('vdc.pbsNamespaceRequired')); setSubmitting(false); return }
      body.namespace = form.namespace
      if (form.mode === 'manual' && form.pveStorageName) body.pveStorageName = form.pveStorageName
      const r = await fetch(`/api/v1/admin/vdcs/${encodeURIComponent(vdcId)}/pbs-bindings`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) { setError(failureText(r.status, j)); return }
      setStepReport(j.steps)
      await reload()
    } catch {
      setError(t('errors.connectionError'))
    } finally { setSubmitting(false) }
  }

  // 실패하면 창을 열어 둔 채 창 안에 사유를 보여 줌
  const handleDelete = async (bindingId: string) => {
    setDeleting(true); setDeleteError(null)
    try {
      const r = await fetch(`/api/v1/admin/vdcs/${encodeURIComponent(vdcId)}/pbs-bindings/${encodeURIComponent(bindingId)}`, { method: 'DELETE' })
      if (!r.ok) {
        const j = await r.json().catch(() => ({}))
        setDeleteError(failureText(r.status, j))
        return
      }
      setDeleteTarget(null)
      void reload()
    } catch {
      setDeleteError(t('errors.connectionError'))
    } finally { setDeleting(false) }
  }
  const deleteBinding = bindings.find(b => b.id === deleteTarget)

  const eligibleAuto = pbsConnections.filter(c => c.fingerprint)
  const noFingerprint = form.mode === 'auto' && pbsConnections.length > 0 && eligibleAuto.length === 0
  const eligible = form.mode === 'auto' ? eligibleAuto : pbsConnections

  return (
    <Box>
      <Typography variant="subtitle2" sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1 }}>
        <i className="ri-save-3-line" />
        {t('vdc.pbsBindings')}
      </Typography>

      {noFingerprint && (
        <Alert severity="warning" sx={{ mb: 2 }}>
          {t('vdc.pbsFingerprintMissing')}
        </Alert>
      )}
      {loading ? <Typography variant="caption">…</Typography> : (
        <Stack spacing={1}>
          {bindings.length === 0 && <Typography variant="caption" color="text.secondary">{t('vdc.pbsNoBinding')}</Typography>}
          {bindings.map(b => (
            <Stack key={b.id} direction="row" alignItems="center" spacing={1} sx={{ border: '1px solid', borderColor: 'divider', p: 1, borderRadius: 1 }}>
              <Box sx={{ flex: 1 }}>
                <Typography variant="body2">
                  <b>{b.datastore}</b> / {b.namespace}
                  {' '}<Box component="span" sx={{ fontSize: 10, fontWeight: 600, px: 0.5, borderRadius: 0.5, bgcolor: b.mode === 'manual' ? 'warning.light' : 'success.light', color: 'text.primary' }}>{b.mode}</Box>
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  PBS: {pbsConnections.find(c => c.id === b.pbsConnectionId)?.name ?? b.pbsConnectionId}
                  {b.pbsTokenId ? ` — token ${b.pbsTokenId}` : ''}
                </Typography>
              </Box>
              <IconButton size="small" color="error" aria-label={t('common.delete')} onClick={() => { setDeleteError(null); setDeleteTarget(b.id) }}><i className="ri-delete-bin-line" /></IconButton>
            </Stack>
          ))}
        </Stack>
      )}
      <Button sx={{ mt: 1.5 }} size="small" startIcon={<i className="ri-add-line" />} onClick={() => setAddOpen(v => !v)} disabled={pbsConnections.length === 0}>
        {t('vdc.pbsAddBinding')}
      </Button>
      {addOpen && (
        <Box sx={{ mt: 2, p: 2, border: '1px dashed', borderColor: 'divider', borderRadius: 1 }}>
          <Stack spacing={2}>
            <FormControlLabel
              control={<Switch size="small" checked={form.mode === 'auto'} onChange={e => setForm(f => ({ ...f, mode: e.target.checked ? 'auto' : 'manual', pbsConnectionId: '', datastore: '' }))} />}
              label={t('vdc.pbsModeAuto')}
            />
            <TextField select size="small" label={t('vdc.pbsPbsConnection')} value={form.pbsConnectionId} onChange={e => setForm(f => ({ ...f, pbsConnectionId: e.target.value, datastore: '' }))}>
              {eligible.map(c => <MenuItem key={c.id} value={c.id}>{c.name}{!c.fingerprint ? ' (no fingerprint)' : ''}</MenuItem>)}
            </TextField>
            <TextField select size="small" label={t('vdc.pbsDatastore')} value={form.datastore} onChange={e => setForm(f => ({ ...f, datastore: e.target.value }))} disabled={!form.pbsConnectionId}>
              {datastores.map(d => <MenuItem key={d} value={d}>{d}</MenuItem>)}
            </TextField>
            <TextField
              size="small"
              required
              label={t('vdc.pbsNamespace')}
              helperText={form.mode === 'manual' ? t('vdc.pbsNamespaceManualHelper') : t('vdc.pbsNamespaceHelper')}
              value={form.namespace}
              onChange={e => setForm(f => ({ ...f, namespace: e.target.value }))}
            />
            {form.mode === 'manual' && (
              <TextField size="small" label={t('vdc.pbsPveStorageNameLabel')} helperText={t('vdc.pbsPveStorageNameHelper')} value={form.pveStorageName} onChange={e => setForm(f => ({ ...f, pveStorageName: e.target.value }))} />
            )}
            {error && <Alert severity="error">{error}</Alert>}
            {stepReport && stepReport.mode === 'manual' && (
              <Alert severity="success">
                {t('vdc.pbsManualSuccess', { status: stepReport.pveStorage })}
              </Alert>
            )}
            {stepReport && stepReport.mode !== 'manual' && (() => {
              const failed = stepReport.pveStorages?.find((s: any) => s.status === 'failed')
              return failed ? (
                <Alert severity="warning">
                  {t('vdc.pbsPveStorageCreationFailed', { error: failed.error || 'unknown' })}
                </Alert>
              ) : (
                <Alert severity="success">{t('vdc.pbsBindSuccess')}</Alert>
              )
            })()}
            <Stack direction="row" spacing={1} justifyContent="flex-end">
              <Button onClick={() => { setAddOpen(false); setStepReport(null); setError(null) }}>{t('vdc.pbsCancel')}</Button>
              <Button variant="contained" disabled={!form.pbsConnectionId || !form.datastore || submitting} onClick={handleSubmit}>
                {submitting ? '…' : t('vdc.pbsCreate')}
              </Button>
            </Stack>
          </Stack>
        </Box>
      )}

      <Dialog open={!!deleteTarget} onClose={() => { if (!deleting) setDeleteTarget(null) }}>
        <DialogTitle>{t('vdc.pbsRemoveTitle')}</DialogTitle>
        <DialogContent>
          {deleteBinding && <Typography variant="body2" sx={{ mb: 1, fontWeight: 600 }}>{deleteBinding.datastore} / {deleteBinding.namespace}</Typography>}
          <DialogContentText>{t('vdc.pbsRemoveConfirm')}</DialogContentText>
          {deleteError && <Alert severity="error" sx={{ mt: 2 }} data-testid="pbs-delete-error">{deleteError}</Alert>}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDeleteTarget(null)} disabled={deleting}>{t('common.cancel')}</Button>
          <Button color="error" variant="contained" disabled={deleting} onClick={() => deleteTarget && handleDelete(deleteTarget)}>{deleting ? t('common.deleting') : t('common.delete')}</Button>
        </DialogActions>
      </Dialog>
    </Box>
  )
}
