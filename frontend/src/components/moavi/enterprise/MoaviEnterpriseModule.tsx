'use client'

// MOAVI 엔터프라이즈 모듈 셸 — 유료 기능 화면의 공통 틀 (Site Recovery 부터, 다른 엔터프라이즈 화면도 이 틀을 씀)
//  위: 업무 묶음(예: 보호·복구·검증) — 큰 버튼, 오른쪽 끝에 상태·MOAVI ENTERPRISE 배지
//  아래: 고른 묶음의 하위 탭 + 오른쪽 작업 버튼
//  탭 값은 화면이 원래 쓰던 숫자를 그대로 받음 — 화면 로직(어느 탭을 열지, 막을지)은 화면이 정함
//  페이지 제목은 다른 화면과 같이 위쪽 앱 바(setPageInfo) — 셸은 제목·부제를 다시 그리지 않음 (같은 이름이 두 번 보이지 않게)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/enterprise/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useEffect, useRef, type ReactNode } from 'react'

import { useLocale } from 'next-intl'

import { useLicense } from '@/contexts/LicenseContext'

import { Box, Tab, Tabs, Typography, alpha, useTheme } from '@mui/material'

/** MOAVI 제품 색 (로고 그라디언트의 양 끝) */
export const MOAVI_NAVY = '#0A2A66'
export const MOAVI_BLUE = '#1668E3'

export interface MoaviModuleTab {
  /** 화면이 쓰는 탭 값 */
  value: number
  label: ReactNode
  /** Remix 아이콘 클래스 (ri-…) */
  icon?: string
  disabled?: boolean
}

export interface MoaviModuleGroup {
  key: string
  label: string
  icon: string
  tabs: MoaviModuleTab[]
}

export type MoaviModuleTone = 'ok' | 'warn' | 'error' | 'idle'

export interface MoaviEnterpriseModuleProps {
  /** 화면 이름 — 묶음 줄의 접근성 이름으로만 씀 (보이는 제목은 앱 바) */
  title: string
  status?: { label: string; tone: MoaviModuleTone }
  groups: MoaviModuleGroup[]
  value: number
  onChange: (value: number) => void
  /** 하위 탭 줄 오른쪽 (만들기 버튼 등) */
  actions?: ReactNode
  compactSingle?: boolean
  subActions?: ReactNode
  children?: ReactNode
}

const TONE_DOT: Record<MoaviModuleTone, string> = {
  ok: '#1D9E75',
  warn: '#EF9F27',
  error: '#E24B4A',
  idle: '#888780',
}

const TEXT = {
  ko: { badge: 'MOAVI ENTERPRISE', groups: '업무 묶음' },
  en: { badge: 'MOAVI ENTERPRISE', groups: 'Sections' },
}

export function groupOf(groups: MoaviModuleGroup[], value: number): MoaviModuleGroup | undefined {
  return groups.find(g => g.tabs.some(tab => tab.value === value))
}

/** 묶음을 눌렀을 때 열 탭 — 그 묶음에서 마지막으로 보던 탭, 막혀 있으면 처음 열 수 있는 탭 */
export function tabForGroup(group: MoaviModuleGroup, lastByGroup: Record<string, number>): number | undefined {
  const open = group.tabs.filter(tab => !tab.disabled)
  const last = lastByGroup[group.key]
  if (last !== undefined && open.some(tab => tab.value === last)) return last
  return open[0]?.value
}

export default function MoaviEnterpriseModule({
  title, status, groups, value, onChange, actions, children, compactSingle, subActions,
}: MoaviEnterpriseModuleProps) {
  const theme = useTheme()
  const dark = theme.palette.mode === 'dark'
  const L = TEXT[useLocale() === 'en' ? 'en' : 'ko']
  // 배지는 이 서버 라이선스의 판 (Standard 서버의 알림 화면에 ENTERPRISE 로 나오던 문제), 라이선스 없으면 숨김
  const edition = useLicense().status?.edition
  const badge = edition === 'standard' ? 'MOAVI STANDARD' : edition === 'enterprise' || edition === 'enterprise_plus' ? L.badge : null
  const current = groupOf(groups, value)
  const lastByGroup = useRef<Record<string, number>>({})

  useEffect(() => {
    if (current) lastByGroup.current[current.key] = value
  }, [current, value])

  const accentText = dark ? '#9FC0F0' : MOAVI_NAVY
  const line = dark ? 'divider' : '#DFE5EE'
  const headBg = dark ? alpha('#fff', 0.04) : '#F1F4F9'
  // 탭이 하나뿐인 묶음은 탭처럼 보이지 않게 — 밑줄 없이 그 화면 제목으로
  const single = (current?.tabs.length ?? 0) === 1
  // 모든 묶음에 탭이 하나뿐이면 (DRS) 아래 줄 없이 한 줄로 — 작업 버튼은 윗줄 오른쪽
  const flat = (compactSingle && single) || groups.every(g => g.tabs.length === 1)

  const lowerActions = compactSingle ? subActions : actions

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
      <Box sx={{ border: 1, borderColor: line, borderRadius: 1.5, overflow: 'hidden', bgcolor: 'background.paper' }}>
        {/* 업무 묶음 — 짙은 머리 띠 위 큰 탭 (고른 묶음은 흰 바탕 + 파란 밑줄 3px · 파란 글자), 리소스 화면 위쪽 탭과 같은 규칙 */}
        <Box sx={{ display: 'flex', alignItems: 'stretch', gap: 1.5, px: { xs: 1, sm: 1.5 }, minHeight: 50, bgcolor: headBg, borderBottom: flat ? 0 : 1, borderColor: line, flexWrap: { xs: 'wrap', md: 'nowrap' }, ...(compactSingle ? { flexWrap: 'wrap', bgcolor: 'background.paper', '& [role=tablist]': { minWidth: 'min(100%, 410px)', overflowX: 'auto' }, '& [role=tab]': { flex: '0 0 auto' } } : {}) }}>
        <Box role='tablist' aria-label={`${title} — ${L.groups}`} sx={{ display: 'flex', alignItems: 'stretch', gap: 0.5, flex: 1, minWidth: 0 }}>
          {groups.map(group => {
            const active = current?.key === group.key
            const disabled = !group.tabs.some(tab => !tab.disabled)
            return (
              <Box
                key={group.key}
                component='button'
                type='button'
                role='tab'
                aria-selected={active}
                disabled={disabled}
                onClick={() => {
                  if (disabled || active) return
                  const target = tabForGroup(group, lastByGroup.current)
                  if (target !== undefined) onChange(target)
                }}
                // 묶음 탭은 줄 전체를 나눠 가짐 (예전처럼 크게) — 고른 것은 흰 바탕 + 파란 밑줄
                sx={{
                  flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 0.9,
                  px: { xs: 1.5, md: 2.75 }, minHeight: 52, cursor: disabled ? 'default' : 'pointer',
                  font: 'inherit', fontSize: 15.5, fontWeight: 700,
                  color: active ? accentText : 'text.secondary',
                  bgcolor: active ? 'background.paper' : 'transparent',
                  border: 0, borderBottom: '3px solid', borderColor: active ? MOAVI_BLUE : 'transparent',
                  borderTop: '3px solid transparent',
                  '&:not(:last-of-type)': { borderRight: '1px solid', borderRightColor: line },
                  opacity: disabled ? 0.45 : 1,
                  transition: 'background-color .15s, color .15s, border-color .15s',
                  '&:hover': disabled || active ? {} : { color: 'text.primary', bgcolor: alpha(MOAVI_BLUE, 0.05), borderBottomColor: alpha(MOAVI_BLUE, 0.35) },
                  '&:focus-visible': { outline: `2px solid ${MOAVI_BLUE}`, outlineOffset: -2 },
                }}
              >
                <i className={group.icon} style={{ fontSize: 19, color: active ? MOAVI_BLUE : undefined }} aria-hidden='true' />
                {group.label}
              </Box>
            )
          })}
        </Box>
        {/* 상태 · MOAVI ENTERPRISE */}
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexShrink: 0, py: 1, ...(compactSingle ? { flexWrap: 'wrap', flexShrink: 1 } : {}) }}>
          {status && (
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, px: 1.25, py: 0.5, borderRadius: 5, bgcolor: alpha(TONE_DOT[status.tone], 0.12) }}>
              <Box sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: TONE_DOT[status.tone] }} />
              <Typography sx={{ fontSize: '0.76rem', fontWeight: 600, color: status.tone === 'idle' ? 'text.secondary' : TONE_DOT[status.tone] }}>{status.label}</Typography>
            </Box>
          )}
          {badge && !(compactSingle) && (
          <Box component='span' sx={{ fontSize: '0.62rem', fontWeight: 600, letterSpacing: '0.04em', color: '#fff', bgcolor: MOAVI_BLUE, px: 1, py: 0.35, borderRadius: 5 }} data-testid='moavi-edition-badge'>
            {badge}
          </Box>
          )}
          {(flat || compactSingle) && actions}
        </Box>
        </Box>

        {/* 하위 탭 + 작업 */}
        {!flat && <Box sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 1, px: { xs: 1, sm: 2 } }}>
          <Tabs
            value={current ? value : false}
            onChange={(_, v) => onChange(v)}
            variant='scrollable'
            scrollButtons='auto'
            // 하위 탭: 글자 15px 굵게, 고른 탭은 옅은 파랑 알약 바탕 + 파란 글자 · 아이콘 + 밑줄 3px
            sx={{
              flex: 1, minHeight: 50,
              '& .MuiTabs-flexContainer': { gap: 0.5 },
              '& .MuiTab-root': {
                minHeight: 50, textTransform: 'none', fontSize: 15, fontWeight: 600, color: 'text.secondary', px: 2, gap: 0.25,
                '&:hover': { color: 'text.primary', bgcolor: alpha(MOAVI_BLUE, 0.05) },
              },
              '& .MuiTabs-indicator': single ? { display: 'none' } : { bgcolor: MOAVI_BLUE, height: 3, borderRadius: '3px 3px 0 0' },
              '& .Mui-selected': { color: `${accentText} !important`, fontWeight: 700, bgcolor: alpha(MOAVI_BLUE, dark ? 0.18 : 0.08), '& i': { color: MOAVI_BLUE } },
              ...(single ? { '& .MuiTab-root': { minHeight: 44, textTransform: 'none', fontSize: '0.92rem', cursor: 'default', px: 0.5 } } : {}),
            }}
          >
            {(current?.tabs || []).map(tab => (
              <Tab
                key={tab.value}
                value={tab.value}
                disabled={tab.disabled}
                label={tab.label}
                icon={tab.icon ? <i className={tab.icon} style={{ fontSize: 19 }} /> : undefined}
                iconPosition='start'
              />
            ))}
          </Tabs>
          {lowerActions && <Box sx={{ display: 'flex', gap: 1, py: 1, pr: 0.5 }}>{lowerActions}</Box>}
        </Box>}
      </Box>

      {children}
    </Box>
  )
}
