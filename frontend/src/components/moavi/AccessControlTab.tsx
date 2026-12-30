'use client'

import { useEffect, useState } from 'react'

import { useRouter, useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Alert, Box, Tab, Tabs } from '@mui/material'

import LoginLockoutsCard from '@/components/compliance/LoginLockoutsCard'
import PeerTlsCard from '@/components/moavi/PeerTlsCard'
import { AccessIpsCard } from '@/components/moavi/SecurityPolicyTab'

const SUBS = ['ips', 'certs', 'locks']

export default function AccessControlTab({ connectionNames, jump }: {
  connectionNames?: { id: string; type: string }[] | null
  jump?: { target?: string }
}) {
  const t = useTranslations()
  const router = useRouter()
  const params = useSearchParams()
  const sub = params?.get('sub') || 'ips'
  const requested = SUBS.includes(sub) ? sub : 'ips'
  const [tab, setTab] = useState(requested)
  useEffect(() => setTab(requested), [requested, jump])

  return (
    <Box data-testid='access-control'>
      <Tabs value={tab} onChange={(_, value) => {
        setTab(value)
        const search = new URLSearchParams(params.toString())
        search.set('sub', value)
        router.replace('?' + search.toString(), { scroll: false })
      }} variant='scrollable' scrollButtons='auto'
        sx={{ mb: '16px', borderBottom: 1, borderColor: 'divider', '& .MuiTab-root': { textTransform: 'none', minHeight: 44 } }}>
        {SUBS.map(key => <Tab key={key} value={key} label={t('settingsHub.' + key)} data-testid={'access-tab-' + key} />)}
      </Tabs>
      {tab === 'ips' && <AccessIpsCard />}
      {tab === 'certs' && <PeerTlsCard connectionNames={connectionNames} />}
      {tab === 'locks' && <LoginLockoutsCard />}
      <Alert severity='info' sx={{ mt: '16px' }}>{t('settingsDetail.accessNote')}</Alert>
    </Box>
  )
}
