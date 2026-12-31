'use client'

import type { ReactNode } from 'react'
import { Box, Button, ButtonBase, Chip, Tab, Tabs, useTheme } from '@mui/material'
import { useTranslations } from 'next-intl'

import { useLicense } from '@/contexts/LicenseContext'
import { netBorder, netRow } from '@/components/moavi/enterprise/network/NetPanels'
import type { MoaviModuleTone } from '@/components/moavi/enterprise/MoaviEnterpriseModule'

export function ProductLogo({ vmware = false, size = 20 }: { vmware?: boolean; size?: number }) {
  const dark = useTheme().palette.mode === 'dark'
  return <img alt='' width={size} height={size} src={'/images/' + (vmware ? 'esxi-logo' : dark ? 'proxmox-logo-dark' : 'proxmox-logo') + '.svg'} />
}

// 탭 전환과 기존 런북의 이동 요청이 같은 화면 번호를 사용한다.
const sections = [
  ['overview', 'dashboard-line'], ['replicate', 'refresh-line'], ['recover', 'shield-check-line'], ['drill', 'flask-line']
] as const

export default function RecoveryNavigation({ tab, select, available, hasPlans, status, errors, createJob, createPlan, children }: {
  tab: number
  select: (id: number) => void
  available: boolean
  hasPlans: boolean
  status?: { label: string; tone: MoaviModuleTone }
  errors: number
  createJob: ReactNode
  createPlan: ReactNode
  children: ReactNode
}) {
  const t = useTranslations('siteRecovery.workspace')
  const edition = useLicense().status?.edition
  const badge = edition === 'standard' ? 'MOAVI STANDARD' : edition === 'enterprise' || edition === 'enterprise_plus' ? 'MOAVI ENTERPRISE' : null
  const hv = tab >= 6
  const base = hv ? 6 : 0
  const view = tab - base
  const current = view === 0 ? 0 : view <= 2 ? 1 : view <= 4 ? 2 : 3
  const enabled = hv || available
  const go = (vmware: boolean, section: number) => {
    if (!vmware && !available) return select(5)
    const target = [0, 1, vmware || hasPlans ? 3 : 4, 5][section]
    select((vmware ? 6 : 0) + target)
  }
  return <Box sx={{ display: 'grid', gap: '12px', gridTemplateColumns: 'minmax(0,1fr)', fontSize: 14,
    overflowWrap: 'anywhere', '& summary': { cursor: 'pointer', fontSize: 14, fontWeight: 650, padding: '12px 16px' },
    '& summary:focus-visible, & button:focus-visible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: -2 },
    '& .MuiButtonBase-root, & input, & select': { fontFamily: 'inherit' },
    '& .MuiButton-root': { textTransform: 'none', borderRadius: '6px' },
    '& .MuiChip-root': { height: 'auto', minHeight: 24, maxWidth: '100%' },
    '& .MuiChip-label': { whiteSpace: 'normal' },
    '& div:first-child:has(> i.MuiBox-root[aria-hidden=true]:first-child):has(+ div:last-child)': {
      minHeight: 48
    }
  }}>
    <Box sx={{ ...netRow, bgcolor: 'background.paper', borderBottom: netBorder, columnGap: 3, minHeight: 66, px: 1 }}>
      <Box role='group' aria-label={t('source')} sx={{ display: 'flex', maxWidth: '100%', flexWrap: { xs: 'wrap', sm: 'nowrap' }, p: '3px', border: netBorder, borderRadius: '8px', bgcolor: 'action.hover',
        '& button': { gap: 1, fontSize: 14, fontWeight: 700, border: '1px solid transparent', borderRadius: '6px', px: 1.5, py: 0.75, color: 'text.secondary' },
        '& button[aria-pressed=true]': { borderColor: 'primary.main', color: 'primary.main', bgcolor: 'background.paper', boxShadow: 1 }
      }}>
        {[false, true].map(vm => <ButtonBase key={String(vm)} aria-pressed={vm === hv} onClick={() => vm !== hv && go(vm, current)}>
          <ProductLogo vmware={vm} />{vm ? 'VMware → Proxmox' : t('cluster')}
        </ButtonBase>)}
      </Box>
      <Tabs value={current} onChange={(_, value) => go(hv, value)} aria-label={t('source')}
        sx={{ maxWidth: '100%', '& .MuiTabs-indicator': { height: 3 },
          '& .MuiTab-root': { minWidth: 0, flex: 1, minHeight: { xs: 46, md: 66 }, px: { xs: 1, sm: 2.5 }, fontSize: 15,
            fontWeight: 700, textTransform: 'none', whiteSpace: 'nowrap' },
          '& .MuiTab-icon': { display: { xs: 'none', sm: 'inline-block' }, fontSize: 17 }
        }}>
        {sections.map(([key, icon], i) => <Tab key={key} disabled={!enabled && i !== 3} iconPosition='start'
          icon={<i aria-hidden className={'ri-' + icon} />} label={t(key)} />)}
      </Tabs>
      <Box sx={{ ...netRow, ml: 'auto' }}>
        {!hv && status && status.tone !== 'ok' && <Chip size='small' color={errors || status.tone === 'error' ? 'error' : status.tone === 'warn' ? 'warning' : 'default'} label={status.label} />}
        {badge && <Box data-testid='moavi-edition-badge' sx={{ whiteSpace: 'nowrap', border: netBorder, borderRadius: '5px', px: 1, py: 0.4, fontSize: 11, fontWeight: 700, letterSpacing: '.05em', color: 'text.secondary' }}>{badge}</Box>}
      </Box>
    </Box>
    {enabled && current === 1 && <Box sx={{ ...netRow, minHeight: 52 }}>
      <Box component='h2' sx={{ fontSize: 22, mr: 'auto' }}>{view === 2 ? t('orphan') : t('jobs')}</Box>
      {!hv && <Button variant='outlined' startIcon={<i className={view === 2 ? 'ri-arrow-left-line' : 'ri-more-line'} />}
        onClick={() => select(view === 2 ? 1 : 2)}>{view === 2 ? t('back') : t('manage')}</Button>}
      {view === 1 && createJob}
    </Box>}
    {enabled && current === 2 && <>
      <Box sx={{ display: 'grid', gridTemplateColumns: { sm: 'repeat(2,minmax(0,1fr))' }, gap: 1.5 }}>
        {(['plan','one'] as const).map((key,i) => <ButtonBase key={key} aria-pressed={view === 3+i} aria-label={t(key)}
          onClick={() => select(base+3+i)} sx={{ justifyContent: 'flex-start', gap: 2, textAlign: 'left', p: 2,
            border: netBorder, borderRadius: '12px', bgcolor: 'background.paper',
            '&[aria-pressed=true]': { borderColor: 'primary.main', bgcolor: 'action.selected', color: 'primary.main' } }}>
          <i aria-hidden className={i ? 'ri-computer-line' : 'ri-shield-check-line'} />
          <Box><Box component='strong' sx={{ fontSize: 17 }}>{t(key)}</Box>
            <Box sx={{ fontSize: 13, mt: 0.5, color: 'text.secondary' }}>{t(i ? 'oneHint' : 'planHint')}</Box>
          </Box>
        </ButtonBase>)}
      </Box>
      {view === 3 && <Box sx={{ ...netRow, justifyContent: 'flex-end' }}>{createPlan}</Box>}
    </>}
    {children}
  </Box>
}
