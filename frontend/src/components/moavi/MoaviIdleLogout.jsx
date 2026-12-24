'use client'

// MOAVI 자동 로그아웃 — 설정 > 보안 정책의 '세션 시간 제한(분)' 동안 화면을 쓰지 않으면 로그아웃
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/ 로 복사하고, 상단 바(NavbarContent)에서 씁니다.
//
// 열린 화면은 1분마다 세션을 확인하므로 서버 쪽 시간 제한(lib/moavi/auth/session.ts)은 화면을 닫아 둔 경우만 걸림
// → 화면을 열어 둔 채 쓰지 않는 경우는 여기서: 마우스·키보드·스크롤·터치가 없으면 1분 전에 알리고 로그아웃
// 마지막 사용 시각은 localStorage 로 탭끼리 공유 (다른 탭에서 쓰고 있으면 로그아웃하지 않음)
// 서버 쪽 무활동 판정(6.1.1)은 자동 새로 고침 요청을 활동으로 치지 않으므로, 입력이 있으면 POST /api/v1/moavi/session-policy 로 알림
//  알림 간격은 1분과 시간 제한의 1/3 중 짧은 쪽 — 서버는 마지막 알림부터 세므로, 화면보다 일찍 끊기는 차이를 그만큼으로 줄임
//  알림이 401 이면 서버 세션이 이미 끝난 것 → 로그인 화면으로
// 로그아웃 전 알림은 1분과 시간 제한의 절반 중 짧은 쪽 (1분 제한이면 30초 전에)

import { useCallback, useEffect, useRef, useState } from 'react'

import { signOut } from 'next-auth/react'
import { useLocale } from 'next-intl'

import { Button, Dialog, DialogActions, DialogContent, DialogTitle, Typography } from '@mui/material'

const KEY = 'moavi-last-activity'
const WARN_MS = 60_000 // 로그아웃 1분 전 알림 (시간 제한이 짧으면 절반)
const CHECK_MS = 1_000
const WRITE_THROTTLE_MS = 5_000
const POLICY_REFRESH_MS = 5 * 60_000
const PING_MS = 60_000 // 서버에 '사용 중' 알림 간격 (시간 제한이 짧으면 1/3)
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

/** 로그아웃 몇 ms 전에 알릴지 — 1분, 시간 제한이 2분보다 짧으면 그 절반 */
export const warnMsOf = timeoutMs => Math.min(WARN_MS, Math.floor(timeoutMs / 2))

/** 서버에 '사용 중'을 알리는 최소 간격 — 1분, 시간 제한이 3분보다 짧으면 그 1/3 */
export const pingMsOf = timeoutMs => (timeoutMs > 0 ? Math.min(PING_MS, Math.floor(timeoutMs / 3)) : PING_MS)

export default function MoaviIdleLogout() {
  const locale = useLocale()
  const L = TEXT[String(locale).startsWith('ko') ? 'ko' : 'en']

  const [timeoutMs, setTimeoutMs] = useState(0)
  const [remain, setRemain] = useState(null) // 알림 중이면 남은 초
  const lastRef = useRef(Date.now())
  const leavingRef = useRef(false)
  const pingRef = useRef(0)
  const timeoutRef = useRef(0)
  timeoutRef.current = timeoutMs

  const logout = useCallback(() => {
    if (leavingRef.current) return
    leavingRef.current = true
    signOut({ callbackUrl: '/login' })
  }, [])

  // 서버에 '사용 중' 알림 — 401 이면 서버 세션이 이미 끝났으므로 로그인 화면으로
  const ping = useCallback(() => {
    pingRef.current = Date.now()
    fetch('/api/v1/moavi/session-policy', { method: 'POST' })
      .then(r => { if (r.status === 401) logout() })
      .catch(() => {})
  }, [logout])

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
    if (now - pingRef.current >= pingMsOf(timeoutRef.current)) ping()
  }, [ping])

  // [계속 사용] — 간격과 상관없이 바로 서버에 알림 (세션이 이미 끝났으면 로그인 화면으로)
  const stay = useCallback(() => {
    lastRef.current = 0
    pingRef.current = 0
    markActive()
    setRemain(null)
  }, [markActive])

  useEffect(() => {
    if (!timeoutMs) { setRemain(null); return }
    lastRef.current = 0
    markActive()
    EVENTS.forEach(e => window.addEventListener(e, markActive, { passive: true, capture: true }))

    const id = setInterval(() => {
      const idle = Date.now() - Math.max(readLast(), lastRef.current)
      if (idle >= timeoutMs) logout()
      else if (idle >= timeoutMs - warnMsOf(timeoutMs)) setRemain(Math.ceil((timeoutMs - idle) / 1000))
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
