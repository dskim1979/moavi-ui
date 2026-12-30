'use client'

import { createContext, useState, type ReactNode } from 'react'
import { useFormatter, useNow, useTranslations } from 'next-intl'
import { Box, Button, Chip, IconButton, MenuItem, Select, Tab, Tabs, Typography } from '@mui/material'

import { useSWRConfig } from 'swr'
import { microsegBaseUrl } from '@/lib/microseg/api'
import { isRunAffectedKey } from '@/lib/microseg/runRefresh'
import { firewallCoverageUrl } from '@/hooks/useZeroTrust'
import { useMicrosegPolicy } from '@/lib/microseg/useMicroseg'
import type { IPSet } from '@/lib/api/firewall'
import { useMicrosegAccess } from '@/app/(dashboard)/automation/network/components/microseg/microsegAccess'
import MoaviPendingCount from './MoaviPendingCount'
import { TAB } from '@/app/(dashboard)/automation/network/networkLink'
import { MICROSEG_SUBTABS, type MicrosegSubTab } from '@/app/(dashboard)/automation/network/components/microseg/microsegTabTypes'
import { netCard, netRow } from './NetPanels'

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

export const TOOLS = 95
export type Command = 'create' | 'path' | 'plan' | null
export const AdminContext = createContext<{
  value: number
  ipsets: IPSet[]
  command: Command
  request: (command: Command) => void
  navigate: (value: number) => void
  flowsLicensed: boolean
} | null>(null)

export default function NetworkShell({
  title,
  status,
  flowsLicensed,
  value,
  onChange,
  actions,
  children,
  connectionId,
  ipsets,
  loading,
  refresh,
}: {
  title: string
  status?: Status
  flowsLicensed: boolean
  value: number
  onChange: (value: number) => void
  actions: ReactNode
  children: ReactNode
  connectionId: string
  ipsets: IPSet[]
  loading: boolean
  refresh: () => void
}) {
  const t = useTranslations('networkLayout')
  const a = useTranslations('networkAdmin')
  const [advanced, setAdvanced] = useState<boolean | null>(null)
  const [command, setCommand] = useState<Command>(null)
  const [clock, setClock] = useState<HTMLElement | null>(null)
  const now = useNow({ updateInterval: 60000 })
  const format = useFormatter()
  const { data, reload } = useMicrosegPolicy(connectionId)
  const { mutate } = useSWRConfig()
  const refreshAll = () => {
    refresh()
    void reload()
    const ids = [connectionId, ...(data?.clusters ?? []).map((c) => c.connection_id)]
    const affected = isRunAffectedKey(ids)
    const reads = new Set(
      ids.flatMap((id) => [firewallCoverageUrl(id), microsegBaseUrl(id) + '/suggestions', microsegBaseUrl(id) + '/events'])
    )
    void mutate((key) => affected(key) || reads.has(Array.isArray(key) ? key[0] : key))
  }
  const access = useMicrosegAccess(
    connectionId,
    (data?.clusters ?? []).map((c) => c.connection_id)
  )
  const policy = msValue('policy')
  const blocked = msValue('observation')
  const history = msValue('history')
  const more = [
    [TAB.groups, t('groups'), 'group'],
    [TAB.firewalling, t('rules'), 'shield-flash'],
    [msValue('drifts'), t('drifts'), 'error-warning'],
    [TOOLS, t('tools'), 'tools'],
  ] as const
  const isAdvanced = more.some(([id]) => id === value)
  const addresses = [TAB.ipsets, TAB.aliases].includes(value)
  const changes = [history, DECISIONS, EVENTS].includes(value)
  const records = changes || [blocked, TAB.logging, FLOW_BASE, FLOW_BASE + 1, FLOW_BASE + 2].includes(value)
  const rules = isAdvanced || addresses || [policy, ZONES_TAB].includes(value)
  const section = rules ? policy : records ? blocked : TAB.dashboard
  const options: [number, string][] = addresses
    ? [
        [TAB.ipsets, a('lists')],
        [TAB.aliases, a('names')],
      ]
    : changes
      ? [
          [history, t('history')],
          [DECISIONS, t('decisions')],
          [EVENTS, t('events')],
        ]
      : records
        ? [
            [blocked, t('blocked')],
            [TAB.logging, t('logs')],
          ]
        : []
  if (records && !changes && flowsLicensed)
    options.push([FLOW_BASE + 2, t('anomaly')], [FLOW_BASE, a('volume')], [FLOW_BASE + 1, t('vmMap')])
  const navigate = (id: number) => {
    setCommand(null)
    if (id !== value) {
      setAdvanced(null)
      onChange(id)
    }
  }
  const request = (next: Command) => {
    if (next && !(value >= MS_BASE && value < FLOW_BASE) && ![TAB.dashboard, ZONES_TAB, TOOLS].includes(value)) onChange(policy)
    setCommand(next)
  }
  const link = (id: number, label: string, icon: string, selected = id === value) => (
    <Button
      key={id}
      color={selected ? 'primary' : 'inherit'}
      aria-current={selected ? 'page' : undefined}
      onClick={() => navigate(id)}
      startIcon={<i className={'ri-' + icon + '-line'} />}
      sx={{
        justifyContent: 'flex-start',
        textAlign: 'left',
        minHeight: 43,
        fontWeight: 650,
        bgcolor: selected ? 'action.selected' : undefined,
      }}
    >
      {label}
    </Button>
  )
  const tabs = [
    [TAB.dashboard, t('summary'), 'dashboard'],
    [policy, a('rules'), 'shield-check'],
    [blocked, t('records'), 'file-list-3'],
  ] as const
  return (
    <NetworkView.Provider value={{ value, status, clock, navigate }}>
      <AdminContext.Provider value={{ value, ipsets, command, request, navigate, flowsLicensed }}>
        <Box
          sx={{
            minWidth: 0,
            '--network-heading': '56px',
            '--network-radius': '10px',
            '--network-head-bg': 'transparent',
            '& .MuiButton-root': { textTransform: 'none', borderRadius: '7px', lineHeight: 1.45 },
            '& .MuiButtonBase-root:focus-visible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: -2 },
            '& .MuiOutlinedInput-root': { borderRadius: '7px' },
          }}
        >
          <Box data-testid='network-header' sx={{ ...netRow, gap: '12px' }}>
            <Typography component='h1' sx={{ fontSize: 23, fontWeight: 750 }}>
              {title}
            </Typography>
            {actions}
            {status && (
              <Chip
                size='small'
                color={status.tone === 'ok' ? 'success' : 'warning'}
                variant='outlined'
                icon={<i className='ri-shield-check-line' />}
                label={status.label.split(' · ')[0]}
                title={status.label}
                onClick={() => navigate(TAB.firewalling)}
              />
            )}
            <Box sx={{ ...netRow, ml: 'auto', fontSize: 12, color: 'text.secondary' }}>
              <Box ref={setClock} sx={{ ...netRow, '&:empty': { display: 'none' } }} />
              {!clock?.childElementCount && (
                <Box sx={{ display: { xs: 'none', md: 'block' } }}>
                  {format.dateTime(now, { hour: '2-digit', minute: '2-digit', hour12: false })}
                </Box>
              )}
              <IconButton size='small' title={a('path')} aria-label={a('path')} disabled={!connectionId} onClick={() => request('path')}>
                <i className='ri-search-line' />
              </IconButton>
              <IconButton
                size='small'
                title={t('refresh')}
                aria-label={t('refresh')}
                disabled={loading || !connectionId}
                onClick={refreshAll}
              >
                <i className='ri-refresh-line' />
              </IconButton>
              <Button
                variant='contained'
                disabled={!connectionId || !access.canWrite || !data?.zones.length}
                onClick={() => request('create')}
                startIcon={<i className='ri-add-line' />}
              >
                {a('create')}
              </Button>
            </Box>
          </Box>
          <Box sx={{ ...netRow, borderBottom: 1, borderColor: 'divider', mb: '12px' }}>
            <Tabs
              aria-label={title}
              value={section}
              sx={{
                maxWidth: '100%',
                '& .MuiTabs-indicator': { height: 3 },
                '& .MuiTab-root': { minWidth: 76, minHeight: 48, fontWeight: 700, textTransform: 'none' },
              }}
            >
              {tabs.map(([id, label, icon]) => (
                <Tab
                  key={id}
                  value={id}
                  label={label}
                  iconPosition='start'
                  icon={<i className={'ri-' + icon + '-line'} />}
                  onClick={() => navigate(id)}
                />
              ))}
            </Tabs>
            {section !== TAB.dashboard && data?.pending_changes && (
              <MoaviPendingCount connectionId={connectionId} policy={data}>
                {(count) => (
                  <Button sx={{ ml: 'auto' }} onClick={() => request('plan')}>
                    {a('pending')} {count ?? '…'} ›
                  </Button>
                )}
              </MoaviPendingCount>
            )}
          </Box>
          <Box
            sx={{
              display: 'grid',
              gap: '14px',
              gridTemplateColumns: { xs: 'minmax(0,1fr)', lg: rules || records ? 'minmax(170px,18.8%) minmax(0,1fr)' : 'minmax(0,1fr)' },
            }}
          >
            {(rules || records) && (
              <Box
                component='nav'
                aria-label={rules ? a('rules') : t('records')}
                sx={{
                  ...netCard,
                  display: 'flex',
                  flexDirection: { xs: 'row', lg: 'column' },
                  flexWrap: { xs: 'wrap', lg: 'nowrap' },
                  p: '10px',
                  gap: '3px',
                  minHeight: { lg: 'calc(100dvh - 190px)' },
                }}
              >
                {rules ? (
                  <>
                    {link(policy, a('rules'), 'route')}
                    {link(ZONES_TAB, t('zones'), 'layout-grid')}
                    {link(TAB.ipsets, a('addresses'), 'database-2', addresses)}
                    <Button
                      color='inherit'
                      startIcon={<i className='ri-settings-3-line' />}
                      aria-expanded={advanced ?? isAdvanced}
                      sx={{
                        minHeight: 43,
                        justifyContent: 'flex-start',
                        borderTop: { lg: 1 },
                        borderColor: { lg: 'divider' },
                        mt: { lg: 1 },
                      }}
                      onClick={() => {
                        setAdvanced(!(advanced ?? isAdvanced))
                      }}
                    >
                      {a('advanced')}
                      <i
                        style={{ marginLeft: 'auto' }}
                        className={(advanced ?? isAdvanced) ? 'ri-arrow-up-s-line' : 'ri-arrow-down-s-line'}
                      />
                    </Button>
                    {(advanced ?? isAdvanced) && more.map(([id, label, icon]) => link(id, label, icon))}
                  </>
                ) : (
                  <>
                    {link(blocked, t('blocked'), 'shield-cross', !changes)}
                    {link(history, a('history'), 'history', changes)}
                  </>
                )}
              </Box>
            )}
            <Box sx={{ minWidth: 0, overflowX: { xs: records ? 'auto' : 'visible', lg: 'visible' } }}>
              {!!options.length && (
                <Box sx={{ ...netRow, mb: 1.5 }}>
                  {a('view')}
                  <Select
                    size='small'
                    inputProps={{ 'aria-label': a('view') }}
                    value={value}
                    onChange={(e) => navigate(Number(e.target.value))}
                    sx={{ bgcolor: 'background.paper' }}
                  >
                    {options.map(([id, label]) => (
                      <MenuItem key={id} value={id}>
                        {label}
                      </MenuItem>
                    ))}
                  </Select>
                  {changes && (
                    <Button href='/security/audit' startIcon={<i className='ri-file-search-line' />}>
                      {a('audit')}
                    </Button>
                  )}
                </Box>
              )}
              {children}
            </Box>
          </Box>
        </Box>
      </AdminContext.Provider>
    </NetworkView.Provider>
  )
}
