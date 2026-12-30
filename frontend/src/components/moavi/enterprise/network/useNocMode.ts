import { useCallback, useEffect, useRef, useState } from 'react'

export const isNocLink = () => typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('view') === 'noc'

export function useNocMode(enabled: boolean, onExit?: () => void) {
  const [open, setOpen] = useState(() => enabled && (!!onExit || isNocLink()))
  const [fullscreen, setFullscreen] = useState(false)
  const [denied, setDenied] = useState(false)
  const owns = useRef(false)

  const close = useCallback(() => {
    setOpen(false)
    setFullscreen(false)
    setDenied(false)
    if (owns.current && document.fullscreenElement === document.documentElement) {
      document.exitFullscreen().catch(() => {})
    }
    owns.current = false
    if (isNocLink()) {
      const url = new URL(location.href)
      url.searchParams.delete('view')
      window.history.replaceState(window.history.state, '', url)
    }
    onExit?.()
  }, [onExit])

  const enter = useCallback(async () => {
    setOpen(true)
    setDenied(false)
    // 자동 진입 링크는 브라우저가 사용자 입력을 받을 때까지 창 안에서 보여 준다.
    if (owns.current || document.fullscreenElement) return
    owns.current = true
    try {
      await document.documentElement.requestFullscreen()
      if (!owns.current && document.fullscreenElement === document.documentElement) await document.exitFullscreen()
    } catch {
      owns.current = false
      setDenied(true)
    }
  }, [])

  useEffect(() => {
    if (!enabled) return
    const changed = () => {
      if (!owns.current) return
      if (document.fullscreenElement === document.documentElement) setFullscreen(true)
      else close()
    }
    document.addEventListener('fullscreenchange', changed)
    return () => {
      document.removeEventListener('fullscreenchange', changed)
      if (owns.current && document.fullscreenElement === document.documentElement) document.exitFullscreen().catch(() => {})
      owns.current = false
    }
  }, [close, enabled])

  useEffect(() => {
    if (!enabled) return
    const key = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.repeat || e.isComposing || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
      if (e.target instanceof HTMLElement && (e.target.isContentEditable || e.target.closest('input,textarea,select,[role=textbox]'))) return
      if (e.key === 'Escape' && open) { e.preventDefault(); close(); return }
      if (e.key.toLowerCase() !== 'f' && e.code !== 'KeyF') return
      if (!open && document.querySelector('[role=dialog], [role=menu], [role=listbox]')) return
      e.preventDefault()
      if (fullscreen) close()
      else void enter()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [close, enabled, enter, fullscreen, open])
  return { open, fullscreen, denied, enter, close }
}
