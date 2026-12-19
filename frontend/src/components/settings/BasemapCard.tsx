'use client'

import { useState } from 'react'

import { Alert, Button, MenuItem } from '@mui/material'
import { useTranslations } from 'next-intl'

import { SettingRow, SmallSelect, TextRow } from '@/components/moavi/SettingLayout'
import { useConnections } from '@/hooks/useConnections'
import { useBasemapSettings } from '@/hooks/useBasemapSettings'
import { isTileTemplate, isVworldKey, type BasemapProvider, type BasemapSettings } from '@/lib/map/basemap'

interface SaveResult {
  ok: boolean
  text: string
}

interface BasemapFormProps {
  initial: BasemapSettings
  canEdit: boolean
  onSaved: (result: SaveResult) => void
  refresh: () => Promise<unknown>
}

/**
 * The fields alone, seeded from the stored row. The parent remounts it (via
 * `key`) whenever that row changes, which keeps the initial state honest
 * without an effect that writes state back on every render.
 */
function BasemapForm({ initial, canEdit, onSaved, refresh }: BasemapFormProps) {
  const t = useTranslations()
  const [form, setForm] = useState<BasemapSettings>(initial)
  const [saving, setSaving] = useState(false)

  const { data: connections } = useConnections('pve')
  const sites: Array<{ id: string; name: string }> = Array.isArray(connections?.data) ? connections.data : []
  const lightUrlInvalid = form.provider === 'custom' && form.lightUrl.length > 0 && !isTileTemplate(form.lightUrl)
  const darkUrlInvalid = form.provider === 'custom' && form.darkUrl.length > 0 && !isTileTemplate(form.darkUrl)
  const keyInvalid = form.vworldKey.trim().length > 0 && !isVworldKey(form.vworldKey.trim())
  const incomplete = (form.provider === 'custom' && !isTileTemplate(form.lightUrl)) || (form.provider === 'vworld' && !isVworldKey(form.vworldKey.trim()))

  const handleSave = async () => {
    setSaving(true)

    try {
      const res = await fetch('/api/v1/settings/map', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        // A key half typed under another provider must not block the save.
        body: JSON.stringify(keyInvalid ? { ...form, vworldKey: initial.vworldKey } : form),
      })

      if (!res.ok) {
        const body = await res.json().catch(() => null)

        onSaved({ ok: false, text: body?.error || t('settings.basemap.saveFailed') })

        return
      }

      await refresh()
      onSaved({ ok: true, text: t('settings.basemap.saved') })
    } catch (e: any) {
      onSaved({ ok: false, text: e?.message || t('settings.basemap.saveFailed') })
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <SettingRow label={t('settings.basemap.title')} help={t('settings.basemap.desc')}>
        <SmallSelect label={t('settings.basemap.provider')} width={300} value={form.provider} disabled={!canEdit}
          onChange={v => setForm(f => ({ ...f, provider: v as BasemapProvider }))}>
          <MenuItem value='moavi'>{t('settings.basemap.providerMoavi')}</MenuItem>
          <MenuItem value='vworld'>{t('settings.basemap.providerVworld')}</MenuItem>
          <MenuItem value='osm'>{t('settings.basemap.providerOsm')}</MenuItem>
          <MenuItem value='custom'>{t('settings.basemap.providerCustom')}</MenuItem>
        </SmallSelect>
        <Button
          variant='outlined'
          size='small'
          disabled={!canEdit || saving || incomplete || lightUrlInvalid || darkUrlInvalid}
          startIcon={<i className='ri-save-line' />}
          onClick={handleSave}
        >
          {t('common.save')}
        </Button>
      </SettingRow>

      {form.provider === 'moavi' && (sites.length > 1 || form.hubId) && (
        <SettingRow label={t('settings.basemap.hub')} help={t('settings.basemap.hubHelp')}>
          <SmallSelect label={t('settings.basemap.hub')} width={300} value={sites.some(c => c.id === form.hubId) ? form.hubId : 'auto'} disabled={!canEdit}
            onChange={v => setForm(f => ({ ...f, hubId: v === 'auto' ? '' : String(v) }))}>
            <MenuItem value='auto'>{t('settings.basemap.hubAuto')}</MenuItem>
            {sites.map(c => <MenuItem key={c.id} value={c.id}>{c.name}</MenuItem>)}
          </SmallSelect>
        </SettingRow>
      )}

      {form.provider === 'vworld' && (
        <TextRow label={t('settings.basemap.vworldKey')} help={t('settings.basemap.vworldKeyHelp')}
          value={form.vworldKey} disabled={!canEdit} error={keyInvalid} errorText={keyInvalid ? t('settings.basemap.vworldKeyInvalid') : undefined}
          onChange={v => setForm(f => ({ ...f, vworldKey: v }))} />
      )}

      {form.provider === 'custom' && (
        <>
          <TextRow label={t('settings.basemap.lightUrl')} help={t('settings.basemap.lightUrlHelp')} placeholder='https://tiles.example.com/{z}/{x}/{y}.png'
            value={form.lightUrl} disabled={!canEdit} error={lightUrlInvalid} errorText={lightUrlInvalid ? t('settings.basemap.invalidTemplate') : undefined}
            onChange={v => setForm(f => ({ ...f, lightUrl: v }))} />
          <TextRow label={t('settings.basemap.darkUrl')} help={t('settings.basemap.darkUrlHelp')} placeholder='https://tiles.example.com/dark/{z}/{x}/{y}.png'
            value={form.darkUrl} disabled={!canEdit} error={darkUrlInvalid} errorText={darkUrlInvalid ? t('settings.basemap.invalidTemplate') : undefined}
            onChange={v => setForm(f => ({ ...f, darkUrl: v }))} />
          <TextRow label={t('settings.basemap.attribution')} help={t('settings.basemap.attributionHelp')}
            value={form.attribution} disabled={!canEdit} onChange={v => setForm(f => ({ ...f, attribution: v }))} />
        </>
      )}
    </>
  )
}

/**
 * Instance-wide basemap picker (issue #960).
 *
 * The default, MOAVI's own map, needs no internet. OpenStreetMap needs no account, 'vworld' the customer's key. 'custom' is what an operator
 * uses to plug a provider they hold a key for, or a tile server of their own
 * on a site with no route to the internet. Rows of the Appearance tab's data section.
 */
export default function BasemapCard() {
  const t = useTranslations()
  const { settings, canEdit, isLoading, mutate } = useBasemapSettings()
  const [result, setResult] = useState<SaveResult | null>(null)

  return (
    <>
      {!isLoading && !canEdit && (
        <Alert severity='info' sx={{ mx: 3, my: 1 }}>
          {t('settings.basemap.readOnly')}
        </Alert>
      )}

      {result && (
        <Alert severity={result.ok ? 'success' : 'error'} sx={{ mx: 3, my: 1 }} onClose={() => setResult(null)}>
          {result.text}
        </Alert>
      )}

      <BasemapForm
        key={`${settings.provider}|${settings.lightUrl}|${settings.darkUrl}|${settings.attribution}|${settings.vworldKey}|${settings.hubId}`}
        initial={settings}
        canEdit={canEdit && !isLoading}
        onSaved={setResult}
        refresh={mutate}
      />
    </>
  )
}
