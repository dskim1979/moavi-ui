'use client'

import { Tabs, Tab, Box } from '@mui/material'
import { useTranslations } from 'next-intl'

interface LoginAuthTabsProps {
  value: string
  onChange: (value: string) => void
  disabled?: boolean
}

export default function LoginAuthTabs({ value, onChange, disabled }: LoginAuthTabsProps) {
  const t = useTranslations()
  return (
    <Box sx={{ borderBottom: 1, borderColor: 'divider', mb: 3 }}>
      <Tabs
        value={value}
        onChange={(_, v) => onChange(v)}
        variant='fullWidth'
        // MOAVI: 로그인 화면은 어두운 바탕 — '밝은 바탕' 전체 규칙(.MuiTabs-root 크림색 !important)이 탭 줄만 밝은 띠로 칠하던 것을 막음
        sx={{ '&&': { backgroundColor: 'transparent !important' } }}
      >
        <Tab
          value='local'
          disabled={disabled}
          icon={<i className='ri-user-line' />}
          iconPosition='start'
          label={t('auth.localAccount')}
          sx={{ minHeight: 48, gap: 1 }}
        />
        <Tab
          value='ldap'
          disabled={disabled}
          icon={<i className='ri-server-line' />}
          iconPosition='start'
          label={t('auth.ldapAd')}
          sx={{ minHeight: 48, gap: 1 }}
        />
      </Tabs>
    </Box>
  )
}
