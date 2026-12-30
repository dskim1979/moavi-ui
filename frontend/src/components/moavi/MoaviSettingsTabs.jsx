'use client'

import { useEffect, useRef, useState } from 'react'

import { useRouter, useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Alert, Box, Button, ButtonBase, Chip, ClickAwayListener, Dialog, DialogActions, DialogContent,
  DialogTitle, IconButton, InputAdornment, Paper, Tab, Tabs, TextField, Typography } from '@mui/material'

import { useLicense, Features } from '@/contexts/LicenseContext'
import { ProductLogo } from './ConnectionProduct'
import { catalog, searchItems } from './settingsCatalog'
import { Restriction, SettingsOverview, SetupGuide, useConnectionNames } from './SettingsOverview'

const normalize = value => value.toLocaleLowerCase().replace(/[\s·-]/g, '')

function Search({ results, open }) {
  const h = useTranslations('settingsHub')
  const input = useRef(null)
  const [query, setQuery] = useState('')
  const [index, setIndex] = useState(0)
  const needle = normalize(query)
  const matches = !needle ? [] : results.filter(result =>
    [result.label, result.aliases, result.path].some(value => value && normalize(value).includes(needle)))
  // Prefer an exact field name over an incidental match in a path or card hint.
  matches.sort((a, b) => Number(normalize(b.label) === needle) - Number(normalize(a.label) === needle))
  const current = matches[index] || matches[0]
  const reset = () => { setQuery(''); setIndex(0) }
  const choose = result => { reset(); open(result.tab, result.target, result.id) }

  useEffect(() => {
    const shortcut = event => {
      if (event.defaultPrevented || event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey || document.querySelector('[role="dialog"]')) return
      if (event.target.closest?.('input, textarea, select, [contenteditable=true], [role=textbox]')) return
      event.preventDefault()
      input.current?.focus()
    }
    document.addEventListener('keydown', shortcut)
    return () => document.removeEventListener('keydown', shortcut)
  }, [])

  const navigate = event => {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Escape') { reset(); return }
    if (!current) return
    if (event.key === 'Enter') { event.preventDefault(); choose(current) }
    if (['ArrowDown', 'ArrowUp'].includes(event.key)) {
      event.preventDefault()
      const next = (index + (event.key === 'ArrowDown' ? 1 : -1) + matches.length) % matches.length
      setIndex(next)
      document.getElementById('settings-result-' + next)?.scrollIntoView?.({ block: 'nearest' })
    }
  }

  return (
    <ClickAwayListener onClickAway={reset}>
      <Box sx={{ position: 'relative', width: { xs: '100%', md: 'min(46%,460px)' } }}
        onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) reset() }}>
        <TextField fullWidth inputRef={input} size='small' value={query} placeholder={h('search')}
          onChange={e => { setQuery(e.target.value); setIndex(0) }} onKeyDown={navigate}
          slotProps={{
            htmlInput: { role: 'combobox', 'aria-label': h('search'), 'aria-expanded': !!needle, 'aria-controls': needle ? 'settings-results' : undefined,
              'aria-activedescendant': current ? 'settings-result-' + matches.indexOf(current) : undefined, autoComplete: 'off' },
            input: {
              startAdornment: <InputAdornment position='start'><i className='ri-search-line' /></InputAdornment>,
              endAdornment: <InputAdornment position='end'><kbd>/</kbd></InputAdornment>
            }
          }} sx={{ '& .MuiInputBase-root': { bgcolor: 'background.paper', borderRadius: '9px', minHeight: 42 } }} />
        {needle && (
          <Paper role='listbox' id='settings-results' elevation={8}
            sx={{ position: 'absolute', top: '110%', insetInlineEnd: 0, width: '100%', maxHeight: '55vh', overflow: 'auto', zIndex: 10 }}>
            {!current && <Typography sx={{ p: 3 }}>{h('empty')}</Typography>}
            {matches.map((result, i) => (
              <ButtonBase key={i} role='option' id={'settings-result-' + i} aria-selected={current === result} tabIndex={-1}
                onMouseDown={e => e.preventDefault()} onClick={() => choose(result)}
                sx={{ textAlign: 'start', width: '100%', p: 2.5, gap: 2, justifyContent: 'flex-start',
                  bgcolor: current === result ? 'action.selected' : undefined, '&:hover': { bgcolor: 'action.hover' } }}>
                <ProductLogo type={result.type} />
                <Box sx={{ flex: 1, overflowWrap: 'anywhere' }}>{result.label}
                  <Typography component='div' variant='caption' color='text.secondary'>{result.path}</Typography>
                </Box>
                <Restriction tab={result.tab} />
              </ButtonBase>
            ))}
          </Paper>
        )}
      </Box>
    </ClickAwayListener>
  )
}

export default function MoaviSettingsTabs({ tabs, scope }) {
  const t = useTranslations()
  const h = useTranslations('settingsHub')
  const router = useRouter()
  const params = useSearchParams()
  const { status, error, isLicensed, hasFeature } = useLicense()
  const edition = status?.edition?.replaceAll('_', ' ').replace(/\b\w/g, c => c.toUpperCase()) || h('unknown')
  const [notice, setNotice] = useState(null)
  const [jump, setJump] = useState(null)
  useEffect(() => {
    const clear = () => { setJump(null); setNotice(null) }
    window.addEventListener('popstate', clear)
    return () => window.removeEventListener('popstate', clear)
  }, [])
  const groups = catalog(tabs, h)
  const items = groups.flatMap(group => group.items)
  const name = params.get('tab') || (params.get('connection') ? 'connections' : '')
  const item = items.find(x => x.members.some(tab => tab.name === name))
  const tab = item?.members.find(x => x.name === name)
  const canList = tabs.some(x => x.name === 'connections' && !x.restricted && !x.locked)
  const connections = useConnectionNames(canList, hasFeature(Features.VMWARE_MIGRATION), !item)
  const results = searchItems(items, connections || [], h, t, {
    migration: hasFeature(Features.VMWARE_MIGRATION), logs: hasFeature(Features.MICROSEGMENTATION), actions: hasFeature(Features.AI_ACTIONS)
  })
  const onboarding = params.get('onboarding') === 'true'
  const open = (next, target, id) => {
    if (next?.lock) { setNotice(next); return }
    const search = new URLSearchParams(params.toString())
    for (const key of ['tab', 'sub', 'connection', 'connectionTab']) search.delete(key)
    if (next) search.set('tab', next.name)
    if (target && ['access-control', 'ai'].includes(next?.name)) search.set('sub', target)
    setJump(next && { name: next.name, target, id })
    if (search.toString() !== params.toString()) {
      router.push('/settings' + (search.size ? '?' + search : ''), { scroll: false })
    }
    if (body.current) body.current.scrollTop = 0
  }
  const reason = entry => entry.restricted ? h('denied') : h('locked', { edition: entry.lock })
  const Component = tab?.component
  const body = useRef(null)
  useEffect(() => {
    if (body.current) body.current.scrollTop = 0
  }, [name])

  return (
    <Box sx={{ height: 'calc(100dvh - 136px)', minHeight: 340, display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <Box sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 2 }}>
        {item && <IconButton aria-label={t('settings.title')} onClick={() => open()}><i className='ri-arrow-left-line' /></IconButton>}
        <Typography variant='h5' component='h1' fontWeight={700}>{item?.title || t('settings.title')}</Typography>
        <Chip variant='outlined' size='small' label={edition} />
        <Box sx={{ flex: 1 }} />
        <Search results={results} open={open} />
      </Box>
      <Box ref={body} sx={{ flex: 1, minHeight: 0, overflow: 'auto', pb: 3 }}>
        {!item ? <>
          <SetupGuide storageKey={'moavi.setup.v1.' + scope} items={items} connections={connections} onboarding={onboarding} open={open} />
          <SettingsOverview groups={groups} connections={connections} license={{ edition, isLicensed, error }} open={open} />
        </> : <>
          {item.members.length > 1 && (
            <Tabs value={name} onChange={(_, value) => open(item.members.find(x => x.name === value))}
              variant='scrollable' scrollButtons='auto' sx={{ borderBottom: 1, borderColor: 'divider', mb: 2 }}>
              {item.members.map(member => <Tab key={member.name} value={member.name}
                label={<Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>{member.title}<Restriction tab={member} /></Box>} />)}
            </Tabs>
          )}
          {tab.lock ? <Alert severity='info'>{reason(tab)}</Alert> : (
            <Box className='moavi-settings-body' key={name}>
              <Component jump={jump?.name === name ? jump : undefined} connectionNames={connections} />
            </Box>
          )}
        </>}
      </Box>
      <Dialog open={!!notice} onClose={() => setNotice(null)}>
        {notice && <><DialogTitle>{notice.title}</DialogTitle><DialogContent>{reason(notice)}</DialogContent></>}
        <DialogActions><Button onClick={() => setNotice(null)}>{t('common.close')}</Button></DialogActions>
      </Dialog>
    </Box>
  )
}
