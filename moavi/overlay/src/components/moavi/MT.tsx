'use client'

// MOAVI: 원 제품 화면에 영어로 박혀 있는 문구의 한국어 표시 (인벤토리 스토리지·네트워크·백업·이전·요약 등)
//  <MT>Storage Overview</MT>  — 글자(JSX) 자리. 화면 언어(next-intl)를 따름
//  mt('RAM usage')            — 문자열 속성 자리(label="…" 등). 화면을 그리는 중에 부름
//  화면 언어: 앱의 LocaleContext(서버가 쿠키로 정한 언어 — 서버 렌더·언어 바꾼 뒤 새로 고침 모두 맞음, 바뀌면 다시 그려짐)
//            → 못 읽으면 NEXT_LOCALE 쿠키(언어를 바꾸면 새로 고침 전에 바뀜) → <html lang> → 한국어
//  English 면 원문 그대로. 사전은 lib/moavi/uiKo.ts, 감싸기는 rebrand-moavi.py
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { use } from 'react'

import { useLocale } from 'next-intl'

import { LocaleContext } from '@/contexts/LocaleContext'
import { UI_KO } from '@/lib/moavi/uiKo'

export function MT({ children }: { children: string }) {
  const locale = useLocale()
  return <>{locale === 'en' ? children : UI_KO[children] ?? children}</>
}

function currentLocale(): string {
  try {
    // React 19 use(): 렌더 중이면 컨텍스트를 읽고 언어가 바뀌면 이 화면을 다시 그림 (조건·일반 함수 안에서도 사용 가능)
    // eslint-disable-next-line react-hooks/rules-of-hooks
    const v = use(LocaleContext) as { locale?: string } | null
    if (v?.locale) return v.locale
  } catch {
    // 렌더 밖에서 부른 경우
  }
  if (typeof document !== 'undefined') {
    const c = /(?:^|;\s*)NEXT_LOCALE=([^;]+)/.exec(document.cookie)
    return (c && decodeURIComponent(c[1])) || document.documentElement.lang || 'ko'
  }
  return 'ko'
}

export function mt(text: string): string {
  return currentLocale() === 'en' ? text : UI_KO[text] ?? text
}
