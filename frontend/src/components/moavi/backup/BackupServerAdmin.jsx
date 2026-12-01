'use client'

// MOAVI 백업 콘솔 — 백업 서버(PBS) 관리: 인벤토리의 PBS 관리 탭을 백업 화면에서 그대로 씀 (새 API·새 로직 없음)
//  셸·메모·구독은 인벤토리에만 둠. 공급자 관리자 전용 (테넌트에는 메뉴가 나오지 않음), 권한은 각 API 가 검사
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/backup/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useState } from 'react'

import dynamic from 'next/dynamic'
import { useTranslations } from 'next-intl'
import { Box, CircularProgress, FormControl, InputLabel, MenuItem, Select, Tab, Tabs } from '@mui/material'

import { useBackupText } from './text'

const loading = () => <Box sx={{ display: 'flex', justifyContent: 'center', py: 6 }}><CircularProgress size={24} /></Box>
const tab = load => dynamic(load, { ssr: false, loading })

const TABS = [
  { key: 'pbsTabTasks', icon: 'ri-task-line', Component: tab(() => import('@/app/(dashboard)/infrastructure/inventory/tabs/pbs/PbsTasksTab')) },
  { key: 'pbsTabStorageDisks', icon: 'ri-hard-drive-2-line', Component: tab(() => import('@/app/(dashboard)/infrastructure/inventory/tabs/pbs/PbsDisksTab')) },
  { key: 'pbsTabRemotes', icon: 'ri-server-line', Component: tab(() => import('@/app/(dashboard)/infrastructure/inventory/tabs/pbs/PbsRemotesTab')) },
  { key: 'pbsTabS3Endpoints', icon: 'ri-cloud-line', Component: tab(() => import('@/app/(dashboard)/infrastructure/inventory/tabs/pbs/PbsS3EndpointsTab')) },
  { key: 'pbsTabTapeBackup', icon: 'ri-hard-drive-3-line', Component: tab(() => import('@/app/(dashboard)/infrastructure/inventory/tabs/pbs/PbsTapeBackupTab')) },
  { key: 'pbsTabTrafficControl', icon: 'ri-speed-up-line', Component: tab(() => import('@/app/(dashboard)/infrastructure/inventory/tabs/pbs/PbsTrafficControlTab')) },
  { key: 'pbsTabServices', icon: 'ri-settings-3-line', Component: tab(() => import('@/app/(dashboard)/infrastructure/inventory/tabs/pbs/PbsServicesTab')) },
  { key: 'pbsTabSyslog', icon: 'ri-file-list-3-line', Component: tab(() => import('@/app/(dashboard)/infrastructure/inventory/tabs/pbs/PbsSyslogTab')) },
  { key: 'pbsTabAccessControl', icon: 'ri-lock-password-line', Component: tab(() => import('@/app/(dashboard)/infrastructure/inventory/tabs/pbs/PbsAccessControlTab')) },
  { key: 'pbsTabNotifications', icon: 'ri-notification-3-line', Component: tab(() => import('@/app/(dashboard)/infrastructure/inventory/tabs/pbs/PbsNotificationsTab')) },
  { key: 'pbsTabCertificates', icon: 'ri-shield-keyhole-line', Component: tab(() => import('@/app/(dashboard)/infrastructure/inventory/tabs/pbs/PbsCertificatesTab')) },
  { key: 'pbsTabUpdates', icon: 'ri-download-cloud-line', Component: tab(() => import('@/app/(dashboard)/infrastructure/inventory/tabs/pbs/PbsUpdatesTab')) },
  { key: 'pbsTabRepositories', icon: 'ri-database-line', Component: tab(() => import('@/app/(dashboard)/infrastructure/inventory/tabs/pbs/PbsRepositoriesTab')) },
]

export default function BackupServerAdmin({ pbsConnections, selectedPbs, onSelectPbs }) {
  const t = useTranslations()
  const tx = useBackupText()
  const [index, setIndex] = useState(0)
  const pbsId = pbsConnections.some(c => c.id === selectedPbs) ? selectedPbs : pbsConnections[0]?.id
  const { Component, key } = TABS[index]

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
      {pbsConnections.length > 1 && (
        <FormControl size='small' sx={{ width: 280, mt: 1 }}>
          <InputLabel>{tx('pbsServer')}</InputLabel>
          <Select label={tx('pbsServer')} value={pbsId || ''} onChange={e => onSelectPbs(e.target.value)}>
            {pbsConnections.map(c => <MenuItem key={c.id} value={c.id}>{c.name || c.id}</MenuItem>)}
          </Select>
        </FormControl>
      )}
      <Box sx={{ border: 1, borderColor: 'divider', borderRadius: 1, minWidth: 0 }}>
        <Tabs
          value={index}
          onChange={(_e, v) => setIndex(v)}
          variant='scrollable'
          scrollButtons='auto'
          aria-label={tx('navPbsAdmin')}
          sx={{ borderBottom: 1, borderColor: 'divider', minHeight: 40, '& .MuiTab-root': { minHeight: 40, py: 0 } }}
        >
          {TABS.map(item => (
            <Tab
              key={item.key}
              label={<Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}><i className={item.icon} style={{ fontSize: 16 }} />{t(`inventory.${item.key}`)}</Box>}
            />
          ))}
        </Tabs>
        <Box sx={{ minHeight: 480, display: 'flex', flexDirection: 'column', minWidth: 0 }}>
          {pbsId && <Component key={`${pbsId}:${key}`} pbsId={pbsId} />}
        </Box>
      </Box>
    </Box>
  )
}
