'use client'

// MOAVI 엔터프라이즈 모듈 셸 — 유료 기능 화면의 공통 틀 (Site Recovery 부터, 다른 엔터프라이즈 화면도 이 틀을 씀)
//  위: 제품 헤더(아이콘·제목·MOAVI ENTERPRISE 배지·부제·상태)
//  가운데: 업무 묶음(예: 보호·복구·검증) — 큰 버튼
//  아래: 고른 묶음의 하위 탭 + 오른쪽 작업 버튼
//  탭 값은 화면이 원래 쓰던 숫자를 그대로 받음 — 화면 로직(어느 탭을 열지, 막을지)은 화면이 정함
//  페이지 제목은 이 헤더 하나 — 셸이 떠 있는 동안 위쪽 앱 바의 제목(PageTitleContext)은 비움 (같은 이름이 두 번 보이지 않게)
//   → 셸을 쓰는 화면은 setPageInfo 로 제목을 넣지 않음
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/enterprise/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useEffect, useRef, type ReactNode } from 'react'

import { useLocale } from 'next-intl'

import { Box, Tab, Tabs, Typography, alpha, useTheme } from '@mui/material'

import { usePageTitle } from '@/contexts/PageTitleContext'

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
  icon: string
  title: string
  subtitle?: string
  status?: { label: string; tone: MoaviModuleTone }
  groups: MoaviModuleGroup[]
  value: number
  onChange: (value: number) => void
  /** 하위 탭 줄 오른쪽 (만들기 버튼 등) */
  actions?: ReactNode
  children?: ReactNode
}

const TONE_DOT: Record<MoaviModuleTone, string> = {
  ok: '#5DCAA5',
  warn: '#EF9F27',
  error: '#F09595',
  idle: '#B4B2A9',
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
  icon, title, subtitle, status, groups, value, onChange, actions, children,
}: MoaviEnterpriseModuleProps) {
  const theme = useTheme()
  const dark = theme.palette.mode === 'dark'
  const L = TEXT[useLocale() === 'en' ? 'en' : 'ko']
  const current = groupOf(groups, value)
  const lastByGroup = useRef<Record<string, number>>({})
  const { setPageInfo } = usePageTitle()

  // 앱 바 제목 비우기 — 이 헤더가 페이지 제목
  useEffect(() => {
    setPageInfo('', '', '')
  }, [setPageInfo])

  useEffect(() => {
    if (current) lastByGroup.current[current.key] = value
  }, [current, value])

  const accentText = dark ? '#9FC0F0' : MOAVI_NAVY

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2.5 }}>
      <Box sx={{ border: 1, borderColor: 'divider', borderRadius: 3, overflow: 'hidden', bgcolor: 'background.paper' }}>
        {/* 제품 헤더 */}
        <Box sx={{ bgcolor: MOAVI_NAVY, px: { xs: 2, sm: 2.5 }, py: 2, display: 'flex', alignItems: 'center', gap: 1.75 }}>
          <Box sx={{ width: 42, height: 42, borderRadius: 2.5, bgcolor: MOAVI_BLUE, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
            <i className={icon} style={{ fontSize: 23, color: '#fff' }} aria-hidden='true' />
          </Box>
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25, flexWrap: 'wrap' }}>
              <Typography component='h2' sx={{ color: '#fff', fontSize: '1.05rem', fontWeight: 600, lineHeight: 1.3 }}>{title}</Typography>
              <Box component='span' sx={{ fontSize: '0.62rem', fontWeight: 600, letterSpacing: '0.04em', color: '#fff', bgcolor: MOAVI_BLUE, px: 1, py: 0.25, borderRadius: 5 }}>
                {L.badge}
              </Box>
            </Box>
            {subtitle && (
              <Typography sx={{ color: '#9FC0F0', fontSize: '0.78rem', mt: 0.25, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{subtitle}</Typography>
            )}
          </Box>
          {status && (
            <Box sx={{ display: { xs: 'none', sm: 'flex' }, alignItems: 'center', gap: 0.875, bgcolor: alpha('#fff', 0.12), px: 1.5, py: 0.75, borderRadius: 5, flexShrink: 0 }}>
              <Box sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: TONE_DOT[status.tone] }} />
              <Typography sx={{ color: '#fff', fontSize: '0.78rem', fontWeight: 600 }}>{status.label}</Typography>
            </Box>
          )}
        </Box>

        {/* 업무 묶음 */}
        <Box role='tablist' aria-label={L.groups} sx={{ display: 'flex', gap: 1, px: { xs: 1.5, sm: 2.5 }, pt: 1.75 }}>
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
                sx={{
                  flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 0.75,
                  py: 1.15, px: 1, borderRadius: 2, cursor: disabled ? 'default' : 'pointer',
                  font: 'inherit', fontSize: '0.86rem', fontWeight: active ? 600 : 500,
                  color: active ? accentText : 'text.secondary',
                  bgcolor: active ? alpha(MOAVI_BLUE, dark ? 0.18 : 0.08) : 'transparent',
                  border: '1px solid', borderColor: active ? alpha(MOAVI_BLUE, 0.45) : 'divider',
                  opacity: disabled ? 0.45 : 1,
                  transition: 'background-color .15s, border-color .15s',
                  '&:hover': disabled || active ? {} : { bgcolor: 'action.hover', borderColor: alpha(MOAVI_BLUE, 0.3) },
                  '&:focus-visible': { outline: `2px solid ${MOAVI_BLUE}`, outlineOffset: 2 },
                }}
              >
                <i className={group.icon} style={{ fontSize: 17 }} aria-hidden='true' />
                {group.label}
              </Box>
            )
          })}
        </Box>

        {/* 하위 탭 + 작업 */}
        <Box sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 1, px: { xs: 1, sm: 2 }, mt: 0.5 }}>
          <Tabs
            value={current ? value : false}
            onChange={(_, v) => onChange(v)}
            variant='scrollable'
            scrollButtons='auto'
            sx={{
              flex: 1, minHeight: 44,
              '& .MuiTab-root': { minHeight: 44, textTransform: 'none', fontSize: '0.85rem' },
              '& .MuiTabs-indicator': { bgcolor: MOAVI_BLUE, height: 2.5, borderRadius: 2 },
              '& .Mui-selected': { color: `${accentText} !important`, fontWeight: 600 },
            }}
          >
            {(current?.tabs || []).map(tab => (
              <Tab
                key={tab.value}
                value={tab.value}
                disabled={tab.disabled}
                label={tab.label}
                icon={tab.icon ? <i className={tab.icon} style={{ fontSize: 17 }} /> : undefined}
                iconPosition='start'
              />
            ))}
          </Tabs>
          {actions && <Box sx={{ display: 'flex', gap: 1, py: 1, pr: 0.5 }}>{actions}</Box>}
        </Box>
      </Box>

      {children}
    </Box>
  )
}
