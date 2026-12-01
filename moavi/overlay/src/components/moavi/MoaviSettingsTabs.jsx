'use client'

// MOAVI 설정 화면 위쪽 탭 — 기반 v1.4.13 의 왼쪽 묶음 메뉴(SettingsNav) 대신
//  왼쪽 주 메뉴와 겹쳐 사이드바가 두 겹이 되고 작업 영역이 좁아지던 것 → 위쪽 두 줄 (2026-11-03 사용자 제안)
//   윗줄: 묶음(인프라·액세스 및 보안·모니터링·인사이트·개인 설정·시스템) / 아랫줄: 고른 묶음의 메뉴만 → 한 줄에 다 넣어 좌우로 넘기던 것 없앰
//  SettingsNav 와 같은 props(tabs·value·onChange)라 설정 화면은 import 만 바꿈 (rebrand-moavi.py)
//  묶음 순서·이름은 원래 화면과 같게 (groupSettingsTabs, settings.navGroups.* 번역)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useEffect, useState } from 'react'

import { useTranslations } from 'next-intl'
import { Box, Tab, Tabs } from '@mui/material'

import { groupSettingsTabs } from '@/components/settings/SettingsNav'

export default function MoaviSettingsTabs({ tabs, value, onChange }) {
  const t = useTranslations()
  const groups = groupSettingsTabs(tabs)
  const current = groups.find(g => g.items.some(it => it.index === value)) || groups[0]
  const [groupKey, setGroupKey] = useState(current?.key)

  // 주소(?tab=)로 다른 묶음의 메뉴가 열리면 윗줄도 따라감
  useEffect(() => {
    if (current?.key) setGroupKey(current.key)
  }, [current?.key])

  const group = groups.find(g => g.key === groupKey) || current
  if (!group) return null
  const inGroup = group.items.some(it => it.index === value)

  return (
    <Box sx={{ borderBottom: 1, borderColor: 'divider', flexShrink: 0 }}>
      <Tabs
        value={group.key}
        onChange={(_, key) => {
          setGroupKey(key)
          const g = groups.find(x => x.key === key)
          if (g?.items[0]) onChange(g.items[0].index) // 묶음을 고르면 그 묶음의 첫 메뉴
        }}
        variant='scrollable'
        scrollButtons='auto'
        sx={{ minHeight: 44, '& .MuiTab-root': { minHeight: 44, textTransform: 'none', fontSize: '0.95rem', fontWeight: 600 } }}
      >
        {groups.map(g => (
          <Tab key={g.key} value={g.key} label={t(`settings.navGroups.${g.key}`)} />
        ))}
      </Tabs>
      <Box sx={{ bgcolor: 'action.hover', borderTop: 1, borderColor: 'divider' }}>
        <Tabs
          value={inGroup ? value : false}
          onChange={(_, v) => onChange(v)}
          variant='scrollable'
          scrollButtons='auto'
          sx={{ minHeight: 42, '& .MuiTab-root': { minHeight: 42, textTransform: 'none', fontSize: '0.88rem' } }}
        >
          {group.items.map(({ tab, index }) => (
            <Tab
              key={tab.name || index}
              value={index}
              label={
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
                  <i className={tab.icon} style={{ fontSize: 16 }} />
                  <span>{tab.label}</span>
                </Box>
              }
            />
          ))}
        </Tabs>
      </Box>
    </Box>
  )
}
