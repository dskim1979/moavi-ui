'use client'

import { createContext, useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { Box, Button, Chip, Dialog, DialogContent, DialogTitle, IconButton, Tab, Tabs, Typography } from '@mui/material'

import { useLicense } from '@/contexts/LicenseContext'
import { TAB } from '@/app/(dashboard)/automation/network/networkLink'
import { MICROSEG_SUBTABS, type MicrosegSubTab } from '@/app/(dashboard)/automation/network/components/microseg/microsegTabTypes'
import { NetPanel, netDialog, netRow } from './NetPanels'

// 기존 링크와 하위 화면 번호를 유지한다. 현황의 상세 목록과 로그 대상만 별도 위치를 갖는다.
export const ZONES_TAB = 90
export const EVENTS = 91
export const STATS = 92
export const VMS = 93
export const DECISIONS = 94
export const MS_BASE = 100
export const FLOW_BASE = 200
export const msValue = (sub: MicrosegSubTab) => MS_BASE + MICROSEG_SUBTABS.indexOf(sub)

type Status = { label: string; tone: 'ok' | 'warn' }
export const NetworkView = createContext<{
  value: number
  status?: Status
  clock: HTMLElement | null
  navigate: (value: number) => void
} | null>(null)

type Page = { value: number; label: string; icon: string }

export default function NetworkShell({ title, status, flowsLicensed, value, onChange, actions, children }: {
  title: string
  status?: Status
  flowsLicensed: boolean
  value: number
  onChange: (value: number) => void
  actions: ReactNode
  children: ReactNode
}) {
  const t = useTranslations('networkLayout')
  const [open, setOpen] = useState(false)
  const [clock, setClock] = useState<HTMLElement | null>(null)
  const edition = useLicense().status?.edition
  const badge = edition === 'standard' ? 'MOAVI STANDARD'
    : edition === 'enterprise' || edition === 'enterprise_plus' ? 'MOAVI ENTERPRISE' : null
  const page = (value: number, label: string, icon: string): Page => ({ value, label, icon })
  const policy = page(msValue('policy'), t('allowed'), 'shield-check')
  const objects = [
    page(ZONES_TAB, t('zones'), 'layout-grid'), page(TAB.groups, t('groups'), 'group'),
    page(TAB.ipsets, t('ipsets'), 'database-2'), page(TAB.aliases, t('aliases'), 'links'),
    page(TAB.firewalling, t('rules'), 'shield-flash'),
  ]
  const records = [
    page(msValue('observation'), t('blocked'), 'shield-cross'),
    ...(flowsLicensed ? [page(FLOW_BASE + 2, t('anomaly'), 'radar'), page(FLOW_BASE, t('flows'), 'pulse')] : []),
    page(TAB.logging, t('logs'), 'terminal-box'), page(EVENTS, t('events'), 'file-list-3'),
    page(DECISIONS, t('decisions'), 'history'),
  ]
  const groups = [
    { label: t('summary'), icon: 'dashboard-3', pages: [
      page(TAB.dashboard, t('home'), 'dashboard'), page(msValue('overview'), t('map'), 'map-2'),
      ...(flowsLicensed ? [page(FLOW_BASE + 1, t('vmMap'), 'flow-chart')] : []),
      page(STATS, t('stats'), 'bar-chart-box'), page(VMS, t('vms'), 'computer'),
    ] },
    { label: t('policy'), icon: 'shield-check', pages: [
      policy, page(msValue('history'), t('history'), 'history'), page(msValue('drifts'), t('drifts'), 'error-warning'), ...objects,
    ] },
    { label: t('records'), icon: 'file-list-3', pages: records },
  ]
  const current = groups.find(group => group.pages.some(p => p.value === value)) ?? groups[0]
  const active = current.pages.find(p => p.value === value)
  const related = current.pages === records ? records : current.pages.includes(policy) ? [policy, ...objects] : []
  const link = (p: Page) => (
    <Button key={p.value} size='small' variant={value === p.value ? 'contained' : 'outlined'} disableElevation
      aria-current={value === p.value ? 'page' : undefined} startIcon={<i className={`ri-${p.icon}-line`} />}
      sx={{ textTransform: 'none', textAlign: 'left', borderRadius: '7px' }}
      onClick={() => { setOpen(false); if (p.value !== value) onChange(p.value) }}>
      {p.label}
    </Button>
  )

  return (
    <NetworkView.Provider value={{ value, status, clock, navigate: onChange }}>
      <Box sx={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr)', gap: '16px',
        '--network-heading': '50px', '--network-radius': '12px', '--network-head-bg': 'transparent',
        '& .MuiButton-root': { textTransform: 'none', borderRadius: '7px' },
        '& .MuiButton-root, & .MuiTab-root': { lineHeight: 1.4 },
        '& .MuiButtonBase-root:focus-visible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: -2 },
      }}>
        <Box>
          <Box data-testid='network-header' sx={{ ...netRow, gap: '10px' }}>
            <Typography component='h1' sx={{ fontSize: 24, fontWeight: 750 }}>{title}</Typography>
            {badge && <Chip data-testid='moavi-edition-badge' variant='outlined' color='primary' size='small'
              label={badge} sx={{ borderRadius: '5px', fontSize: 11, fontWeight: 700, letterSpacing: '.05em' }} />}
            {status && <Chip size='small' variant='outlined' color={status.tone === 'ok' ? 'success' : 'warning'} label={status.label} />}
            <Box sx={{ ...netRow, ml: 'auto', justifyContent: 'flex-end', gap: '9px' }}>
              <Box ref={setClock} sx={{ ...netRow, color: 'text.secondary', fontSize: 12, '&:empty': { display: 'none' } }} />
              {actions}
              <Button data-testid='network-picker' aria-haspopup='dialog' variant='outlined' color='inherit'
                startIcon={<i className='ri-arrow-down-s-line' />} onClick={() => setOpen(true)}
                sx={{ borderRadius: '8px', borderColor: 'divider', bgcolor: 'background.paper', minHeight: 37, textTransform: 'none' }}>
                {value === TAB.dashboard ? t('details') : active?.label}
              </Button>
            </Box>
          </Box>
          <Tabs aria-label={title} value={current.label} sx={{ mt: 1, borderBottom: 1, borderColor: 'divider',
            '& .MuiTabs-indicator': { height: 3 }, '& .MuiTab-root': { minWidth: 76, minHeight: 48, fontWeight: 700, textTransform: 'none' } }}>
            {groups.map(group => <Tab key={group.label} value={group.label} label={group.label} iconPosition='start'
              icon={<i className={`ri-${group.icon}-line`} />} onClick={() => onChange(group.pages[0].value)} />)}
          </Tabs>
        </Box>
        {children}
        {related.length > 0 && <NetPanel icon={related === records ? 'file-list-3-line' : 'stack-line'}
          title={related === records ? t('related') : t('objects')}>
          <Box sx={{ ...netRow, p: 2 }}>{related.filter(p => p.value !== value).map(link)}</Box>
        </NetPanel>}
      </Box>
      <Dialog open={open} onClose={() => setOpen(false)} maxWidth='md' fullWidth sx={netDialog} aria-labelledby='network-destinations'>
        <DialogTitle id='network-destinations'>
          <i className='ri-apps-line' />{t('navigate')}
          <IconButton aria-label={t('close')} sx={{ ml: 'auto' }} onClick={() => setOpen(false)}><i className='ri-close-line' /></IconButton>
        </DialogTitle>
        <DialogContent>
          {groups.map(group => <Box key={group.label} sx={{ mb: 2 }}>
            <Typography component='h3' sx={{ fontWeight: 700, mb: 1 }}>{group.label}</Typography>
            <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,185px),1fr))', gap: 1,
              '& button': { justifyContent: 'start', minHeight: 38, pl: 2 } }}>{group.pages.map(link)}</Box>
          </Box>)}
        </DialogContent>
      </Dialog>
    </NetworkView.Provider>
  )
}
