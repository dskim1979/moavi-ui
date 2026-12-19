'use client'

// MOAVI: 설정 > 접속 · 인증서 — 보안 정책 옆 메뉴. 보안 정책 아래에 있으면 스크롤이 길어 찾기 어려워 따로 뺌
//  탭 세 개, 각자 바로 저장: 접속 허용 IP(관리용 단말기 지정) · 서버 인증서(국가용 ③, 지문 고정·승인·CA) · 잠긴 계정·IP
//  ?sub=ips|certs|locks 로 바로 열 수 있음 (알림 종의 보안 알림이 씀)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useState } from 'react'

import { useSearchParams } from 'next/navigation'
import { useLocale } from 'next-intl'
import { Box, Tab, Tabs, Typography } from '@mui/material'

import LoginLockoutsCard from '@/components/compliance/LoginLockoutsCard' // ProxCenter v1.4.12: 잠긴 계정·IP
import PeerTlsCard from '@/components/moavi/PeerTlsCard'
import { AccessIpsCard } from '@/components/moavi/SecurityPolicyTab'

const SUBS = ['ips', 'certs', 'locks'] as const

export default function AccessControlTab() {
  const en = useLocale() === 'en'
  const sub = useSearchParams()?.get('sub')
  const [tab, setTab] = useState(Math.max(0, SUBS.indexOf((sub ?? 'ips') as any)))
  const tabs = [
    { icon: 'ri-computer-line', label: en ? 'Allowed access IPs' : '접속 허용 IP' },
    { icon: 'ri-shield-check-line', label: en ? 'Server certificates' : '서버 인증서' },
    { icon: 'ri-lock-line', label: en ? 'Locked accounts · IPs' : '잠긴 계정 · IP' },
  ]
  return (
    <Box sx={{ p: 3, overflow: 'auto', height: '100%' }} data-testid='access-control'>
      <Typography variant='body2' color='text.secondary' sx={{ mb: 1.5 }}>
        {en
          ? 'Which terminals may open MOAVI, which server certificates MOAVI trusts, and sign-ins locked by the login policy. Each tab saves on its own.'
          : 'MOAVI 에 접속할 수 있는 단말기, MOAVI 가 믿는 외부 서버 인증서, 로그인 정책으로 잠긴 계정·IP 를 관리합니다. 탭마다 바로 저장됩니다.'}
      </Typography>
      <Tabs value={tab} onChange={(_, v) => setTab(v)} variant='scrollable' scrollButtons='auto'
        sx={{ mb: 2.5, borderBottom: 1, borderColor: 'divider', '& .MuiTab-root': { textTransform: 'none', minHeight: 44 } }}>
        {tabs.map((x, i) => <Tab key={i} value={i} iconPosition='start' icon={<i className={x.icon} style={{ fontSize: 18 }} />} label={x.label} data-testid={`access-tab-${SUBS[i]}`} />)}
      </Tabs>
      {tab === 0 && <AccessIpsCard en={en} />}
      {tab === 1 && <PeerTlsCard en={en} />}
      {tab === 2 && <LoginLockoutsCard />}
    </Box>
  )
}
