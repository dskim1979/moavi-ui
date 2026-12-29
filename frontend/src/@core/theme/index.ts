// Next Imports
// MOAVI: Google Fonts(next/font/google) 대신 이미지에 포함한 Pretendard (빌드 때 외부 글꼴을 받지 않음)

// Type Imports
import type { Direction } from '@mui/material/styles'

import type { Settings } from '@core/contexts/settingsContext'
import type { SystemMode } from './types'

// Theme Options Imports
import overrides from './overrides'
import colorSchemes from './colorSchemes'
import spacing from './spacing'
import shadows from './shadows'
import customShadows from './customShadows'
import typography from './typography'


const theme = (settings: Pick<Settings, 'skin'>, mode: SystemMode, direction: Direction) => {
  return {
    direction,
    components: overrides(settings.skin),
    colorSchemes: colorSchemes(settings.skin),
    ...spacing,
    // MOAVI: 둥근 상자가 가벼워 보여 업무 솔루션처럼 각지게 — 기준 6px → 2px
    //  (sx 의 borderRadius 1 · 2 · 3 이 2 · 4 · 6px 이 됨. 원 · 알약 모양은 50% · 큰 값이라 그대로)
    shape: {
      borderRadius: 2,
      customBorderRadius: {
        xs: 2,
        sm: 3,
        md: 4,
        lg: 4,
        xl: 6
      }
    },
    shadows: shadows(mode),
    typography: typography(`"Pretendard Variable", Pretendard, Inter, -apple-system, "Segoe UI", "Malgun Gothic", sans-serif`), // MOAVI: 한글 글꼴 Pretendard 우선
    customShadows: customShadows(mode),
    mainColorChannels: {
      light: '46 38 61',
      dark: '231 227 252',
      lightShadow: '46 38 61',
      darkShadow: '19 17 32'
    }
  }
}

export default theme
