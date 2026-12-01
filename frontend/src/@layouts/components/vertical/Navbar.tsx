'use client'

// MUI Imports
import { useColorScheme, useTheme } from '@mui/material/styles'
import useScrollTrigger from '@mui/material/useScrollTrigger'

// Third-party Imports
import classnames from 'classnames'

// Config Imports
import themeConfig from '@configs/themeConfig'

// Hook Imports
import { useSettings } from '@core/hooks/useSettings'

// Util Imports
import { verticalLayoutClasses } from '@layouts/utils/layoutClasses'

// Styled Component Imports
import StyledHeader from '@layouts/styles/vertical/StyledHeader'

// Type Imports
import type { ReactNode } from 'react'

import type { CSSObject } from '@emotion/react'

const Navbar = (props: { children: ReactNode; overrideStyles?: CSSObject }) => {
  // Props
  const { children, overrideStyles } = props

  // Hooks
  const { settings } = useSettings()
  const theme = useTheme()
  // MOAVI: 라이트 모드 + 반쯤 어두운 메뉴면 상단 바도 사이드바와 같은 남색 (글자·아이콘은 다크 색)
  const { mode: moaviMode, systemMode: moaviSystemMode } = useColorScheme()
  const moaviDarkBar = !!settings.semiDark && (moaviMode === 'system' ? moaviSystemMode : moaviMode) === 'light'
  const moaviDarkMode = (moaviMode === 'system' ? moaviSystemMode : moaviMode) === 'dark' // MOAVI: 다크 모드 상단 바

  const trigger = useScrollTrigger({
    threshold: 0,
    disableHysteresis: true
  })

  // Vars
  const { navbarContentWidth } = settings
  const headerFixed = themeConfig.navbar.type === 'fixed'
  const headerStatic = themeConfig.navbar.type === 'static'
  const headerFloating = themeConfig.navbar.floating === true
  const headerDetached = themeConfig.navbar.detached === true
  const headerAttached = themeConfig.navbar.detached === false
  const headerBlur = themeConfig.navbar.blur === true
  const headerContentCompact = navbarContentWidth === 'compact'
  const headerContentWide = navbarContentWidth === 'wide'

  return (
    <StyledHeader
      theme={theme}
      overrideStyles={overrideStyles}
      {...(moaviDarkBar && { 'data-dark': '', style: { backgroundColor: 'var(--mui-palette-background-paper)', color: 'var(--mui-palette-text-primary)', borderBlockEnd: '1px solid var(--mui-palette-divider)' } })}
      {...(moaviDarkMode && { style: { '--mui-palette-background-paper': '#081530', '--mui-palette-background-paperChannel': '8 21 48', backgroundColor: '#081530', borderBlockEnd: '1px solid var(--mui-palette-divider)' } as any })}
      className={classnames(verticalLayoutClasses.header, {
        [verticalLayoutClasses.headerFixed]: headerFixed,
        [verticalLayoutClasses.headerStatic]: headerStatic,
        [verticalLayoutClasses.headerFloating]: headerFloating,
        [verticalLayoutClasses.headerDetached]: !headerFloating && headerDetached,
        [verticalLayoutClasses.headerAttached]: !headerFloating && headerAttached,
        [verticalLayoutClasses.headerBlur]: headerBlur,
        [verticalLayoutClasses.headerContentCompact]: headerContentCompact,
        [verticalLayoutClasses.headerContentWide]: headerContentWide,
        scrolled: trigger
      })}
    >
      <div className={classnames(verticalLayoutClasses.navbar, 'flex bs-full')}>{children}</div>
    </StyledHeader>
  )
}

export default Navbar
