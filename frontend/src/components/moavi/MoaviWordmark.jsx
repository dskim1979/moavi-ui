'use client'

// MOAVI 전체 로고 (심볼 + 글자) — 초기 설정 등 큰 로고가 필요한 화면용
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { createContext, useContext } from 'react'

import { useTheme } from '@mui/material/styles'

import { useBranding } from '@/contexts/BrandingContext'

// 항상 어두운 바탕인 화면(로그인·초기 설정 — MoaviAuthShell)은 화면 모드와 상관없이 흰색 로고
//  (라이트 모드면 theme.palette.mode 가 light 라 남색 글자 로고가 어두운 카드에 묻혔음)
export const MoaviOnDarkContext = createContext(false)

const MoaviWordmark = ({ height = 56 }) => {
  const theme = useTheme()
  const onDark = useContext(MoaviOnDarkContext)
  const { branding, loading } = useBranding()

  // 화이트라벨 로고가 등록돼 있으면 그것을 우선 사용
  const custom = branding.loginLogoUrl || branding.logoUrl
  const src = custom || ((onDark || theme.palette.mode === 'dark')
    ? '/images/proxcenter-logo-dark.svg'    // MOAVI 흰색 로고 (rebrand 가 교체)
    : '/images/proxcenter-logo-light.svg')  // MOAVI 기본 로고

  return (
    <img
      src={src}
      alt={branding.appName || 'MOAVI'}
      style={{ height, width: 'auto', objectFit: 'contain', opacity: loading ? 0 : 1, transition: 'opacity 0.2s ease-in' }}
    />
  )
}

export default MoaviWordmark
