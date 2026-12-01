'use client'

// MOAVI 데모 — 상단 '데모 모드' 띠 (moavi/demo/apply-demo.py 가 데모 빌드에서만 원래 파일을 이 파일로 바꿈)
//  원래: 주황 바탕·검은 글씨·영문 → MOAVI 네이비·블루, 화면 언어(한국어/영문)
//  내보내기(isDemoMode, 기본 DemoBanner)와 높이(BANNER_ROW_MIN_HEIGHT)는 원래 파일과 같게 유지
//  오른쪽 판 전환(Enterprise | Standard | Community): 쿠키 moavi-demo-edition 을 쓰고 새로 고침 → 가짜 라이선스 응답이 바뀜
//   (lib/moavi/demo/moaviDemo.ts 의 editionResponse — 쿠키 이름을 같게. 이 파일은 화면용이라 그 모듈을 가져오지 않음)

import { useEffect, useState } from 'react'

import { Box, Typography } from '@mui/material'
import { useLocale } from 'next-intl'

import { BANNER_ROW_MIN_HEIGHT } from './broadcast/bannerHeight'

export function isDemoMode(): boolean {
  return process.env.NEXT_PUBLIC_DEMO_MODE === 'true'
}

const EDITION_COOKIE = 'moavi-demo-edition'
type DemoEdition = 'enterprise' | 'standard' | 'community'

/** 판을 바꾸고 새로 고침 — 엔터프라이즈는 쿠키를 지움(기본) */
function setEdition(edition: DemoEdition) {
  document.cookie = edition === 'enterprise'
    ? `${EDITION_COOKIE}=; path=/; max-age=0; samesite=lax`
    : `${EDITION_COOKIE}=${edition}; path=/; max-age=${60 * 60 * 24 * 30}; samesite=lax`
  window.location.reload()
}

function EditionSwitch({ en }: { en: boolean }) {
  const [edition, setCurrent] = useState<DemoEdition>('enterprise')
  useEffect(() => {
    const m = new RegExp(`(?:^|;\\s*)${EDITION_COOKIE}=(standard|community)(?:;|$)`).exec(document.cookie)
    setCurrent(m ? (m[1] as DemoEdition) : 'enterprise')
  }, [])
  const btn = (label: string, on: boolean, onClick: () => void) => (
    <Box
      component='button'
      type='button'
      onClick={on ? undefined : onClick}
      aria-pressed={on}
      sx={{
        border: 0,
        cursor: on ? 'default' : 'pointer',
        px: 1,
        py: 0.15,
        borderRadius: 0.75,
        fontSize: '0.7rem',
        fontWeight: 700,
        lineHeight: 1.5,
        color: on ? '#0B1F4D' : '#E0F2FE',
        bgcolor: on ? '#7DD3FC' : 'transparent',
      }}
    >
      {label}
    </Box>
  )

  return (
    <Box
      role='group'
      aria-label={en ? 'Demo edition' : '데모 판'}
      title={en ? 'Switch the demo between the Enterprise, Standard and Community editions' : '데모를 Enterprise / Standard / Community 판으로 전환'}
      sx={{ display: 'flex', gap: 0.25, p: 0.25, borderRadius: 1, border: '1px solid rgba(56, 189, 248, 0.6)', flexShrink: 0 }}
    >
      {btn('Enterprise', edition === 'enterprise', () => setEdition('enterprise'))}
      {btn('Standard', edition === 'standard', () => setEdition('standard'))}
      {btn('Community', edition === 'community', () => setEdition('community'))}
    </Box>
  )
}

export default function DemoBanner() {
  const en = useLocale() === 'en'
  if (!isDemoMode()) return null

  return (
    <Box
      sx={{
        minHeight: BANNER_ROW_MIN_HEIGHT,
        background: 'linear-gradient(90deg, #0B1F4D 0%, #12306E 55%, #1668E3 100%)',
        color: '#fff',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 1,
        px: 2,
        borderBottom: '1px solid rgba(56, 189, 248, 0.35)',
      }}
    >
      {/* 지도 배경: 브이월드 타일이 없는 바깥(국외)을 바다 색으로 — Leaflet 기본 회색 대신 */}
      <style>{'.leaflet-container{background:#aacde6}[data-dark] .leaflet-container{background:#070d1c}'}</style>
      <Box
        component='span'
        sx={{
          px: 0.9,
          py: 0.1,
          borderRadius: 1,
          bgcolor: 'rgba(56, 189, 248, 0.18)',
          border: '1px solid rgba(56, 189, 248, 0.6)',
          color: '#7DD3FC',
          fontSize: '0.68rem',
          fontWeight: 800,
          letterSpacing: '0.08em',
          lineHeight: 1.6,
        }}
      >
        DEMO
      </Box>
      <Typography variant='caption' noWrap sx={{ fontWeight: 600, fontSize: '0.8rem', color: 'inherit', opacity: 0.95 }}>
        {en
          ? 'Demo mode — the data is simulated and changes are disabled.'
          : '데모 모드 — 화면의 자료는 시연용 가상 자료이며, 변경 작업은 할 수 없습니다.'}
      </Typography>
      <EditionSwitch en={en} />
    </Box>
  )
}
