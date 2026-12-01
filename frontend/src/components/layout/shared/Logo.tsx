'use client'

// React Imports
import { useEffect, useRef } from 'react'

// Third-party Imports
import styled from '@emotion/styled'
import { useTheme } from '@mui/material/styles'

// Config Imports
import themeConfig from '@configs/themeConfig'

// Hook Imports
import useVerticalNav from '@menu/hooks/useVerticalNav'
import { useSettings } from '@core/hooks/useSettings'
import { useBranding } from '@/contexts/BrandingContext'

interface LogoTextProps {
  color?: string
  isHovered?: boolean
  isCollapsed?: boolean
  isBreakpointReached?: boolean
  transitionDuration?: number
}

const LogoText = styled.span<LogoTextProps>`
  color: ${({ color }) => color ?? 'var(--mui-palette-text-primary)'};
  font-size: 0.875rem;
  line-height: 1.2;
  font-weight: 700;
  letter-spacing: 0.02em;
  text-transform: uppercase;
  transition: ${({ transitionDuration }) =>
    `margin-inline-start ${transitionDuration}ms ease-in-out, opacity ${transitionDuration}ms ease-in-out`};

  ${({ isHovered, isCollapsed, isBreakpointReached }) =>
    !isBreakpointReached && isCollapsed && !isHovered
      ? 'opacity: 0; margin-inline-start: 0;'
      : 'opacity: 1; margin-inline-start: 10px;'}
`

// MOAVI: accentColor 는 원래 호출과 맞추려고 받기만 함 (MOAVI 로고는 고정 색)
export const LogoIcon = ({ size = 24, accentColor = '' }) => (
  // MOAVI symbol (MAKUS SYSTEMS)
  <svg width={size} height={size} viewBox='0 0 64 64' fill='none' xmlns='http://www.w3.org/2000/svg'>
    <defs>
      <linearGradient id='moaviLogoGrad' x1='0' y1='0' x2='1' y2='1'>
        <stop offset='0' stopColor='#0A2A66' />
        <stop offset='1' stopColor='#1668E3' />
      </linearGradient>
    </defs>
    <rect width='64' height='64' rx='15' fill='url(#moaviLogoGrad)' />
    <path d='M16 46 V20 L32 37 L48 20 V46' fill='none' stroke='#FFFFFF' strokeWidth='7' strokeLinecap='round' strokeLinejoin='round' />
    <circle cx='16' cy='20' r='3.8' fill='#2FD4C4' />
    <circle cx='48' cy='20' r='3.8' fill='#2FD4C4' />
    <circle cx='32' cy='37' r='7.4' fill='#FFFFFF' />
    <circle cx='32' cy='37' r='5.6' fill='#2FD4C4' />
  </svg>
)

const Logo = ({ color }: { color?: string }) => {
  // Refs
  const logoTextRef = useRef<HTMLSpanElement>(null)

  // Hooks
  const theme = useTheme()
  const { isHovered, transitionDuration, isBreakpointReached } = useVerticalNav()
  const { settings } = useSettings()
  const { branding, loading: brandingLoading } = useBranding()

  // Vars
  const { layout } = settings

  // Utiliser la couleur primaire du thème pour l'accent du logo
  const accentColor = theme.palette.primary.main

  useEffect(() => {
    if (layout !== 'collapsed') {
      return
    }

    if (logoTextRef && logoTextRef.current) {
      if (!isBreakpointReached && layout === 'collapsed' && !isHovered) {
        logoTextRef.current?.classList.add('hidden')
      } else {
        logoTextRef.current.classList.remove('hidden')
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isHovered, layout, isBreakpointReached])

  // MOAVI: 사이드바 로고는 이미지 — 화이트라벨 로고를 올리면 그 이미지, 없으면 MOAVI 통합 로고(심볼+글자)
  //        앱 이름(글자)은 로고로 쓰지 않음. 접힌 메뉴에서는 파비콘(없으면 로고 축소) 또는 MOAVI 심볼
  //        로고 색은 사이드바 배경 기준: 다크 모드 또는 반쯤 어두운 메뉴(semiDark)면 흰 글자 로고
  const moaviCollapsed = layout === 'collapsed' && !isHovered && !isBreakpointReached
  const moaviAlt = branding.appName || themeConfig.templateName
  const moaviDarkBg = theme.palette.mode === 'dark' || !!settings.semiDark

  if (!brandingLoading) {
    return (
      <div className='flex items-center min-bs-[24px]'>
        {branding.logoUrl ? (
          moaviCollapsed ? (
            <img src={branding.faviconUrl || branding.logoUrl} alt={moaviAlt} style={{ height: 28, width: 28, objectFit: 'contain', display: 'block' }} />
          ) : (
            <img src={branding.logoUrl} alt={moaviAlt} style={{ height: 30, width: 'auto', maxWidth: 200, objectFit: 'contain', display: 'block' }} />
          )
        ) : moaviCollapsed ? (
          <LogoIcon size={28} accentColor={accentColor} />
        ) : (
          <img
            src={moaviDarkBg ? '/images/proxcenter-logo-dark.svg' : '/images/proxcenter-logo-light.svg'}
            alt={moaviAlt}
            style={{ height: 30, width: 'auto', display: 'block' }}
          />
        )}
      </div>
    )
  }

  return (
    <div className='flex items-center min-bs-[24px]' style={{ opacity: brandingLoading ? 0 : 1, transition: 'opacity 0.2s ease-in' }}>
      {branding.logoUrl ? (
        <img src={branding.logoUrl} alt={branding.appName || themeConfig.templateName} style={{ height: 24, width: 'auto', objectFit: 'contain' }} />
      ) : (
        <LogoIcon size={24} accentColor={accentColor} />
      )}
      <LogoText
        color={color}
        ref={logoTextRef}
        isHovered={isHovered}
        isCollapsed={layout === 'collapsed'}
        transitionDuration={transitionDuration}
        isBreakpointReached={isBreakpointReached}
      >
        {branding.appName || themeConfig.templateName}
      </LogoText>
    </div>
  )
}

export default Logo