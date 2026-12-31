'use client'

import { useEffect, useState } from 'react'

import { Box, Button, ButtonBase, Chip, IconButton, Typography } from '@mui/material'
import { useTranslations } from 'next-intl'

import { ProductLogo, products } from './ConnectionProduct'

// undefined = loading, null = unreadable. Keep only the fields needed by the overview.
function useSummary(path, select, refresh) {
  const [value, setValue] = useState()
  useEffect(() => {
    if (!path) return
    const request = new AbortController()
    fetch('/api/v1/' + path, { signal: request.signal })
      .then(response => response.ok ? response.json() : Promise.reject())
      .then(body => { if (!request.signal.aborted) setValue(select(body) ?? null) })
      .catch(() => { if (!request.signal.aborted) setValue(null) })
    return () => request.abort()
  }, [path, select, refresh])
  return value
}

const names = body => body.data.map(({ id, name, type }) => ({ id, name, type, product: products[type] }))
const reviews = body => body.data.pins.filter(pin => ['pending', 'expired', 'auto'].includes(pin.state)).length
const delivery = ({ email }) => !email ? null : !email.enabled ? 'mailOff' : email.default_recipients?.length ? 'mailOn' : 'missing'
const overall = body => ['up', 'down', 'degraded', 'unknown'].includes(body.overall) ? body.overall : null
const energy = body => body.data?.pue

export function useConnectionNames(allowed, migration, overview) {
  const data = useSummary(allowed && 'connections', names, overview)
  return allowed && data ? data.filter(row => Object.hasOwn(products, row.type) && (migration || ['pve', 'pbs'].includes(row.type))) : data
}

function Summary({ group, connections, license }) {
  const h = useTranslations('settingsHub')
  const t = useTranslations()
  const available = name => group.items.some(item => item.members.some(tab => tab.name === name && !tab.lock))
  const review = useSummary(available('access-control') && 'moavi/peer-tls', reviews)
  const mail = useSummary(available('notifications') && 'orchestrator/notifications/settings', delivery)
  const status = useSummary(available('platform') && 'system/status', overall)
  const pue = useSummary(available('green') && 'settings/green', energy)
  const state = (value, format) => value == null ? h(value === null ? 'unknown' : 'checking') : format(value)
  const badges = {
    infra: ['connections', state(connections, list => h('count', { count: list.length }))],
    security: ['access-control', state(review, count => h('review', { count })), review > 0],
    alerts: ['notifications', state(mail, key => h(key)), mail === 'missing'],
    system: ['platform', state(status, key => t('platformStatus.overall.' + key)), status && status !== 'up'],
    analytics: ['green', state(pue, value => 'PUE · ' + value)],
    product: ['license', license.isLicensed ? h('valid') : license.error ? h('unknown') : license.edition]
  }
  const [source, label, warning] = badges[group.key]
  const types = group.key === 'infra' ? [...new Set(connections?.map(c => c.type === 'pbs' ? 'pve' : c.type))] : []
  const confirmed = group.key === 'system' && status === 'up' || group.key === 'product' && license.isLicensed ||
    group.key === 'alerts' && mail === 'mailOn' || group.key === 'security' && review === 0
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mt: 0.5, color: warning ? (theme => theme.palette.mode === 'dark' ? 'warning.light' : 'warning.dark') : confirmed ? 'success.main' : 'text.secondary' }}>
      <Typography variant='caption' noWrap>
        {available(source) ? <>{warning ? <i className='ri-error-warning-line' /> : confirmed && <i className='ri-checkbox-circle-fill' />} {label}</> :
          group.items.every(item => item.first.restricted) ? h('readonly') : group.items.find(item => !item.first.lock)?.detail || group.items[0].first.lock}
      </Typography>
      {types.map(type => <ProductLogo key={type} type={type} size={16} />)}
    </Box>
  )
}

export function Restriction({ tab }) {
  return tab?.lock ? <Chip size='small' icon={<i className={tab.restricted ? 'ri-eye-line' : 'ri-lock-line'} />} label={tab.lock} /> : null
}

const row = { display: 'flex', alignItems: 'center', gap: 1.5, textAlign: 'start',
  '&:hover, &:focus-visible': { bgcolor: 'action.hover', color: 'primary.main' } }

export function SettingsOverview({ groups, connections, license, open }) {
  const h = useTranslations('settingsHub')
  return (
    <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,320px),1fr))', gap: '16px',
      '@media(min-width:1280px)': { gridTemplateColumns: 'repeat(3,minmax(0,1fr))' } }}>
      {groups.map(group => (
        <Box component='section' key={group.key} sx={{ bgcolor: 'background.paper', border: 1, borderColor: 'divider',
          borderRadius: '12px', minWidth: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
          <Box sx={{ display: 'flex', alignItems: 'center', height: 86, px: '20px', gap: '14px', borderBottom: 1, borderColor: 'divider' }}>
            <Box sx={{ display: 'grid', placeItems: 'center', width: 44, height: 44, flexShrink: 0, borderRadius: '12px',
              bgcolor: group.color + '1a', color: theme => theme.palette.mode === 'dark' ? 'primary.light' : group.color }}>
              <i className={group.icon} style={{ fontSize: 22 }} />
            </Box>
            <Box sx={{ minWidth: 0 }}>
              <Typography component='h2' sx={{ fontSize: 17, lineHeight: 1.2, fontWeight: 700 }}>{h(group.key)}</Typography>
              <Summary group={group} connections={connections} license={license} />
            </Box>
          </Box>
          <Box sx={{ px: '20px', flex: 1, minHeight: 170, display: 'flex', flexDirection: 'column' }}>
            {group.items.map(({ id, title, detail, first, members }) => {
              const list = id === 'connections' && !first.lock && connections?.length
              const partial = members.find(tab => tab.lock)
              return (
                <Box key={id} sx={{ flex: list ? '0 0 auto' : 1, display: 'flex', flexDirection: 'column',
                  '& + &': { borderTop: 1, borderColor: 'divider' } }}>
                  <ButtonBase onClick={() => open(first)} sx={{ ...row, width: '100%', flex: 1, minHeight: 46, py: 1 }}>
                    <Typography component='span' sx={{ fontSize: 14, fontWeight: 600, flex: 1 }}>{title}</Typography>
                    {first.lock ? <Restriction tab={first} /> : (
                      <Typography component='span' variant='caption' color='text.secondary' sx={{ maxWidth: '45%', textAlign: 'end' }}>
                        {partial ? <><i className='ri-lock-line' /> {partial.title}</> : detail}
                      </Typography>
                    )}
                    <i className='ri-arrow-right-s-line' />
                  </ButtonBase>
                  {!!list && <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(2,minmax(0,1fr))', gap: '6px 10px', pb: '12px' }}>
                    {connections.slice(0, 8).map(c => (
                      <ButtonBase key={c.id} title={c.name} sx={{ ...row, justifyContent: 'flex-start', minWidth: 0 }}
                        onClick={() => open(first, 'select', c.id)}>
                        <ProductLogo type={c.type} /><Typography noWrap sx={{ fontSize: 13, color: 'text.secondary' }}>{c.name}</Typography>
                      </ButtonBase>
                    ))}
                  </Box>}
                </Box>
              )
            })}
          </Box>
        </Box>
      ))}
    </Box>
  )
}

export function SetupGuide({ storageKey, items, onboarding, connections, open }) {
  const h = useTranslations('settingsHub')
  const t = useTranslations()
  const [guide, setGuide] = useState(() => {
    try { return JSON.parse(localStorage.getItem(storageKey)) || {} } catch { return {} }
  })
  const [later, setLater] = useState(false)
  const active = onboarding || connections?.length === 0
  const connected = connections?.length > 0
  const save = next => {
    setGuide(next)
    try { localStorage.setItem(storageKey, JSON.stringify(next)) } catch { /* private browsing */ }
  }
  useEffect(() => {
    if (active && !guide.started) save({ ...guide, started: true })
  }, [active, guide])

  if (later || guide.closed || !(active || guide.started) || !items.some(item => item.id === 'connections' && !item.first.lock)) return null
  const steps = [
    ['connections', 'add', 'add'], ['login', 'login'], ['notifications', 'notifyStep', 'recipients'], ['access-control', 'certStep', 'certs']
  ].flatMap(([id, label, target], index) => {
    const tab = items.find(item => item.id === id)?.first
    if (!tab || tab.lock || guide[id] || (!index && (connected || !active))) return []
    return [{ id, label, target, tab, index }]
  })
  if (!steps.length) return null

  return (
    <Box component='section' sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 2, mb: '16px', px: 3,
      py: connected ? 1 : 3, bgcolor: 'background.paper', border: 1, borderColor: 'divider', borderRadius: '12px' }}>
      {!connected && <Box aria-hidden sx={{ borderRadius: '50%', p: 2, display: 'grid', placeItems: 'center', bgcolor: 'action.selected', color: 'primary.main' }}>
        <i className='ri-rocket-line' style={{ fontSize: 24 }} />
      </Box>}
      <Typography component='h2' sx={{ fontWeight: 700, fontSize: connected ? 14 : 17 }}>{h('start')}</Typography>
      {steps.map(({ id, label, target, tab, index }) => (
        <Box key={id} sx={{ flex: '1 1 auto', display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 1, borderInlineStart: 1, borderColor: 'divider', pl: 2 }}>
          <Button size='small' onClick={() => open(tab, target)} sx={{ gap: 1 }}>
            {index === 0 && <ProductLogo type='pve' />} {index + 1}. {h(label)} <Typography variant='caption' color={index ? 'text.secondary' : 'primary.main'}>{h(index ? 'recommended' : 'required')}</Typography>
          </Button>
          {index > 0 && <IconButton size='small' title={h('guideNote')} aria-label={h(label) + ' · ' + h('done')}
            onClick={() => save({ ...guide, [id]: true })}><i className='ri-checkbox-circle-line' /></IconButton>}
          <Button size='small' color='secondary' aria-label={h(label) + ' · ' + h('skip')}
            onClick={() => save({ ...guide, [id]: true })}>{h('skip')}</Button>
        </Box>
      ))}
      <Button size='small' onClick={() => setLater(true)}>{h('later')}</Button>
      <IconButton size='small' aria-label={t('common.close')} onClick={() => save({ ...guide, closed: true })}><i className='ri-close-line' /></IconButton>
    </Box>
  )
}
