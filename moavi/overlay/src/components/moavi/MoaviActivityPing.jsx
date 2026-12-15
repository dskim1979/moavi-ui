'use client'

// MOAVI: 상단 바가 없는 전체 화면(VM 콘솔 창)에서도 키보드·마우스 입력이 있으면 1분에 한 번 서버에 '사용 중' 알림
//  서버 무활동 판정(국가용 6.1.1, lib/moavi/auth/national.ts ⑦)은 이 알림만 활동으로 셈 — 상단 바가 있는 화면은 MoaviIdleLogout 이 보냄
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/ 로 복사하고, (fullscreen)/layout.tsx 에서 씁니다.

import { useEffect } from 'react'

const PING_MS = 60_000
const EVENTS = ['mousemove', 'mousedown', 'keydown', 'wheel', 'touchstart', 'pointerdown']

export default function MoaviActivityPing() {
  useEffect(() => {
    let last = 0
    const onInput = () => {
      const now = Date.now()
      if (now - last < PING_MS) return
      last = now
      fetch('/api/v1/moavi/session-policy', { method: 'POST' }).catch(() => {})
    }
    EVENTS.forEach(e => window.addEventListener(e, onInput, { passive: true, capture: true }))
    return () => EVENTS.forEach(e => window.removeEventListener(e, onInput, { capture: true }))
  }, [])

  return null
}
