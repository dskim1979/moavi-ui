'use client'

// MOAVI 인증 화면 공통 틀 (로그인·초기 설정) — "흩어진 가상화 서버를 하나로 모아"
// 왼쪽: 서버들이 MOAVI로 모여드는 히어로 / 오른쪽: children 을 담는 카드
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { Box, ThemeProvider, Typography, createTheme, useTheme } from '@mui/material'
import { useLocale } from 'next-intl'

import { useLocale as useLocaleSwitch } from '@/contexts/LocaleContext'

import { MoaviOnDarkContext } from './MoaviWordmark'

// 문구는 최대한 짧게 — 헤드라인 두 줄만
const COPY = {
  ko: { title1: '흩어진 가상화 서버를,', title2: '하나로 모아.' },
  en: { title1: 'Scattered virtualization,', title2: 'brought together.' },
}

const TEAL = '#2FD4C4'
const INK = '#e7eaf3'            // 카드 안 기본 글자
const INK_SOFT = 'rgba(231, 234, 243, 0.78)' // 입력창 이름·보조 글자

export default function MoaviAuthShell({ children, loading = false, cardMaxWidth = 460 }) {
  const parentTheme = useTheme()
  const locale = useLocale()
  const copy = COPY[String(locale).startsWith('ko') ? 'ko' : 'en']
  const isKo = String(locale).startsWith('ko')
  const { changeLocale, isPending } = useLocaleSwitch()

  const darkTheme = createTheme({
    ...parentTheme,
    palette: {
      ...parentTheme.palette,
      mode: 'dark',
      background: { ...parentTheme.palette.background, default: '#050E26', paper: '#0A1838' },
      text: { primary: '#e7eaf3', secondary: 'rgba(231, 234, 243, 0.7)' },
    },
  })

  return (
    <ThemeProvider theme={darkTheme}>
    <MoaviOnDarkContext.Provider value={true}>
      {/* data-dark: 입력창이 다크 CSS 변수를 쓰도록 — 이 앱의 MUI 색 범위 선택자는 [data-dark](colorSchemeSelector 'data')
          data-mui-color-scheme 만으로는 라이트 모드에서 입력창이 라이트 색(어두운 글자·옅은 테두리)으로 남아 안 보였음 */}
      <Box
        data-mui-color-scheme='dark'
        data-dark=''
        sx={{
          colorScheme: 'dark', // 브라우저 기본 요소(자동 완성 배경·스크롤바)도 다크
          // 브라우저 자동 완성(저장된 아이디) 입력창: 밝은 하늘색 바탕 대신 카드와 어울리는 남색 + 밝은 글자
          '& input:-webkit-autofill, & input:-webkit-autofill:hover, & input:-webkit-autofill:focus': {
            WebkitBoxShadow: '0 0 0 100px #12275C inset',
            WebkitTextFillColor: '#e7eaf3',
            caretColor: '#e7eaf3',
          },
          // 입력창: 화면 모드·전역 테마와 상관없이 어두운 카드에 맞는 색 (라이트 모드에서 흰 바탕 + 밝은 글자로 안 보이던 문제)
          '& .MuiOutlinedInput-root': {
            backgroundColor: 'rgba(255,255,255,0.05) !important',
            color: INK,
            '& .MuiOutlinedInput-notchedOutline': { borderColor: 'rgba(231,234,243,0.32) !important' },
            '&:hover .MuiOutlinedInput-notchedOutline': { borderColor: 'rgba(231,234,243,0.6) !important' },
            '&.Mui-focused .MuiOutlinedInput-notchedOutline': { borderColor: '#5B95F0 !important' },
          },
          '& .MuiInputBase-input': { color: `${INK} !important` },
          '& .MuiInputBase-input::placeholder': { color: INK_SOFT, opacity: 1 },
          '& .MuiInputLabel-root': { color: `${INK_SOFT} !important` },
          '& .MuiInputLabel-root.Mui-focused': { color: '#8DB8FF !important' },
          '& .MuiInputAdornment-root, & .MuiInputAdornment-root .MuiIconButton-root': { color: INK_SOFT },
          '& .MuiFormControlLabel-label': { color: INK },
          '& .MuiCheckbox-root:not(.Mui-checked)': { color: INK_SOFT },
          '& .MuiDivider-root::before, & .MuiDivider-root::after': { borderColor: 'rgba(231,234,243,0.2)' },
          position: 'relative',
          minHeight: '100vh',
          width: '100%',
          overflow: 'hidden',
          color: '#e7eaf3',
          backgroundColor: '#050E26',
          backgroundImage: [
            'radial-gradient(900px 600px at 12% 8%, rgba(22,104,227,.38), transparent 60%)',
            'radial-gradient(700px 500px at 95% 100%, rgba(47,212,196,.16), transparent 60%)',
            'linear-gradient(135deg, #0A2360 0%, #061640 45%, #030B22 100%)',
          ].join(', '),
          display: 'grid',
          gridTemplateColumns: { xs: '1fr', md: '1.15fr 1fr' },
          '--mui-palette-text-primary': '#e7eaf3',
          '--mui-palette-text-secondary': 'rgba(231, 234, 243, 0.7)',
          '--mui-palette-text-disabled': 'rgba(231, 234, 243, 0.4)',
          '--mui-palette-background-paper': '#0A1838',
          '&::before': {
            content: '""',
            position: 'absolute',
            inset: 0,
            pointerEvents: 'none',
            backgroundImage: 'radial-gradient(rgba(255,255,255,.07) 1px, transparent 1.2px)',
            backgroundSize: '28px 28px',
          },
        }}
      >
        {/* 화면 언어 전환 — 로그인 전에도 한국어·영어를 고를 수 있게 (쿠키 NEXT_LOCALE, 로그인 뒤 화면과 같은 방식) */}
        <Box
          role='group'
          aria-label={isKo ? '화면 언어' : 'Language'}
          sx={{ position: 'absolute', top: 16, right: 20, zIndex: 2, display: 'flex', alignItems: 'center', gap: 0.5 }}
        >
          {[['ko', '한국어'], ['en', 'English']].map(([code, name], i) => {
            const on = (code === 'ko') === isKo
            return (
              <Box key={code} sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                {i > 0 && <Box component='span' aria-hidden sx={{ color: 'rgba(231,234,243,.35)', fontSize: 13 }}>|</Box>}
                <Box
                  component='button'
                  type='button'
                  lang={code}
                  aria-pressed={on}
                  disabled={on || isPending}
                  onClick={() => changeLocale(code)}
                  sx={{
                    border: 0, background: 'none', cursor: on ? 'default' : 'pointer', px: 0.75, py: 0.5, borderRadius: 1,
                    fontSize: 13, fontWeight: on ? 700 : 500, fontFamily: 'inherit',
                    color: on ? '#fff' : 'rgba(231,234,243,.7)',
                    '&:hover:not(:disabled)': { color: '#fff', textDecoration: 'underline' },
                    '&:focus-visible': { outline: '2px solid #5B95F0', outlineOffset: 2 },
                  }}
                >
                  {name}
                </Box>
              </Box>
            )
          })}
        </Box>

        {/* 히어로 (태블릿 이하에서는 숨김) */}
        <Box
          component='section'
          sx={{
            position: 'relative',
            display: { xs: 'none', md: 'flex' },
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            px: { md: 6, lg: 9 },
            py: 6,
            minHeight: '100vh',
          }}
        >
          {/* 이미지와 문구를 한 덩어리로 가운데 정렬 */}
          <Box
            component='img'
            src='/images/moavi-login-hero.svg'
            alt=''
            sx={{ width: '100%', maxWidth: 600, height: 'auto', maxHeight: '56vh' }}
          />

          <Box sx={{ mt: { md: 1, lg: 2 }, textAlign: 'center' }}>
            <Typography sx={{ color: TEAL, fontWeight: 700, fontSize: 13, letterSpacing: 3 }}>
              MOAVI · 모아비
            </Typography>
            <Typography
              component='h1'
              sx={{ mt: 1, fontSize: { md: 30, lg: 36 }, lineHeight: 1.3, fontWeight: 800, letterSpacing: -0.8, color: '#fff' }}
            >
              {copy.title1}
              <br />
              <Box
                component='span'
                sx={{ background: 'linear-gradient(90deg, #2FD4C4, #6FA8FF)', WebkitBackgroundClip: 'text', backgroundClip: 'text', color: 'transparent' }}
              >
                {copy.title2}
              </Box>
            </Typography>
          </Box>
        </Box>

        {/* 카드 */}
        <Box
          component='section'
          sx={{
            position: 'relative',
            zIndex: 1,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            minHeight: '100vh',
            p: { xs: 2, sm: 4, md: 5 },
            opacity: loading ? 0 : 1,
            transition: 'opacity 0.2s ease-in',
          }}
        >
          <Box sx={{ width: '100%', maxWidth: cardMaxWidth }}>
            <Box
              sx={{
                px: { xs: 3, sm: 4.5 },
                pt: 5,
                pb: 3.5,
                borderRadius: '20px',
                backgroundColor: 'rgba(8,20,52,.62)',
                border: '1px solid rgba(111,168,255,.18)',
                boxShadow: '0 30px 80px rgba(0,0,0,.45), inset 0 1px 0 rgba(255,255,255,.04)',
                backdropFilter: 'blur(14px)',
              }}
            >
              {children}
            </Box>

            <Typography sx={{ display: { xs: 'block', md: 'none' }, textAlign: 'center', mt: 2.5, fontSize: 13, color: 'rgba(231, 234, 243, 0.75)' }}>
              {copy.title1} {copy.title2}
            </Typography>
            <Typography sx={{ textAlign: 'center', mt: 2.5, fontSize: 12, color: 'rgba(231, 234, 243, 0.6)' }}>
              © {new Date().getFullYear()} (주)매커스시스템즈 MAKUS SYSTEMS
            </Typography>
          </Box>
        </Box>
      </Box>
    </MoaviOnDarkContext.Provider>
    </ThemeProvider>
  )
}
