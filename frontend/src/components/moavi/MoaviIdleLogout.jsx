'use client'

// MOAVI 자동 로그아웃 — 설정 > 보안 정책의 '세션 시간 제한(분)' 동안 화면을 쓰지 않으면 로그아웃
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/ 로 복사하고, 상단 바(NavbarContent)에서 씁니다.
//
// 열린 화면은 1분마다 세션을 확인하므로 서버 쪽 시간 제한(lib/moavi/auth/session.ts)은 화면을 닫아 둔 경우만 걸림
// → 화면을 열어 둔 채 쓰지 않는 경우는 여기서: 마우스·키보드·스크롤·터치가 없으면 1분 전에 알리고 로그아웃
// 마지막 사용 시각은 localStorage 로 탭끼리 공유 (다른 탭에서 쓰고 있으면 로그아웃하지 않음)
// 서버 쪽 무활동 판정(6.1.1)은 자동 새로 고침 요청을 활동으로 치지 않으므로, 입력이 있으면 1분에 한 번 POST /api/v1/moavi/session-policy 로 알림

import { useCallback, useEffect, useRef, useState } from 'react'

import { signOut } from 'next-auth/react'
import { useLocale } from 'next-intl'

import { Button, Dialog, DialogActions, DialogContent, DialogTitle, Typography } from '@mui/material'

const KEY = 'moavi-last-activity'
const WARN_MS = 60_000 // 로그아웃 1분 전 알림
const CHECK_MS = 1_000
const WRITE_THROTTLE_MS = 5_000
const POLICY_REFRESH_MS = 5 * 60_000
const PING_MS = 60_000 // 서버에 '사용 중' 알림 간격
const EVENTS = ['mousemove', 'mousedown', 'keydown', 'wheel', 'scroll', 'touchstart', 'pointerdown']

const TEXT = {
  ko: {
    title: '곧 자동 로그아웃됩니다',
    body: s => `${s}초 동안 사용하지 않으면 보안 정책에 따라 로그아웃됩니다.`,
    stay: '계속 사용',
    logout: '지금 로그아웃',
  },
  en: {
    title: 'You will be signed out soon',
    body: s => `For security, you will be signed out after ${s} seconds of inactivity.`,
    stay: 'Stay signed in',
    logout: 'Sign out now',
  },
}

const readLast = () => {
  try { return Number(localStorage.getItem(KEY)) || 0 } catch { return 0 }
}
const writeLast = t => {
  try { localStorage.setItem(KEY, String(t)) } catch {}
}

export default function MoaviIdleLogout() {
  const locale = useLocale()
  const L = TEXT[String(locale).startsWith('ko') ? 'ko' : 'en']

  const [timeoutMs, setTimeoutMs] = useState(0)
  const [remain, setRemain] = useState(null) // 알림 중이면 남은 초
  const lastRef = useRef(Date.now())
  const leavingRef = useRef(false)
  const pingRef = useRef(0)

  // 보안 정책의 세션 시간 제한 (관리자가 바꾸면 몇 분 안에 반영)
  useEffect(() => {
    let alive = true
    const load = () => fetch('/api/v1/moavi/session-policy')
      .then(r => (r.ok ? r.json() : null))
      .then(j => { if (alive) setTimeoutMs(Math.max(0, Number(j?.data?.timeoutMinutes) || 0) * 60_000) })
      .catch(() => {})
    load()
    const id = setInterval(load, POLICY_REFRESH_MS)
    return () => { alive = false; clearInterval(id) }
  }, [])

  const markActive = useCallback(() => {
    const now = Date.now()
    if (now - lastRef.current < WRITE_THROTTLE_MS) return
    lastRef.current = now
    writeLast(now)
    if (now - pingRef.current >= PING_MS) {
      pingRef.current = now
      fetch('/api/v1/moavi/session-policy', { method: 'POST' }).catch(() => {})
    }
  }, [])

  const stay = useCallback(() => {
    lastRef.current = 0
    markActive()
    setRemain(null)
  }, [markActive])

  const logout = useCallback(() => {
    if (leavingRef.current) return
    leavingRef.current = true
    signOut({ callbackUrl: '/login' })
  }, [])

  useEffect(() => {
    if (!timeoutMs) { setRemain(null); return }
    lastRef.current = 0
    markActive()
    EVENTS.forEach(e => window.addEventListener(e, markActive, { passive: true, capture: true }))

    const id = setInterval(() => {
      const idle = Date.now() - Math.max(readLast(), lastRef.current)
      if (idle >= timeoutMs) logout()
      else if (idle >= timeoutMs - WARN_MS) setRemain(Math.ceil((timeoutMs - idle) / 1000))
      else setRemain(null)
    }, CHECK_MS)

    return () => {
      clearInterval(id)
      EVENTS.forEach(e => window.removeEventListener(e, markActive, { capture: true }))
    }
  }, [timeoutMs, markActive, logout])

  if (remain === null) return null

  return (
    <Dialog open maxWidth='xs' fullWidth onClose={stay}>
      <DialogTitle>{L.title}</DialogTitle>
      <DialogContent>
        <Typography variant='body2' sx={{ color: 'text.secondary' }}>{L.body(remain)}</Typography>
      </DialogContent>
      <DialogActions>
        <Button color='secondary' onClick={logout}>{L.logout}</Button>
        <Button variant='contained' onClick={stay}>{L.stay}</Button>
      </DialogActions>
    </Dialog>
  )
}
