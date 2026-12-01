'use client'

// MOAVI 사이드바 메뉴 숨김 — 화면에 버튼 없이 단축키로만 여는 관리 창
//   Ctrl+Alt+Shift+M → 관리 키 입력 → 메뉴별 표시/숨김 체크 → 저장 (모든 사용자의 사이드바에 적용)
//   관리 키 확인·저장은 서버(/api/v1/moavi/menu-visibility)에서 — 설정 관리 권한도 필요
//   숨긴 목록은 사이드바(VerticalMenu)가 useMoaviHiddenMenus + filterHiddenMenus 로 씀
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/ 로 복사하고, 상단 바(NavbarContent)에서 씁니다.

import { useEffect, useMemo, useState } from 'react'

import { useLocale, useTranslations } from 'next-intl'

import {
  Alert, Box, Button, Checkbox, Dialog, DialogActions, DialogContent, DialogTitle, Divider,
  FormControlLabel, TextField, Typography,
} from '@mui/material'

import { menuData } from '@menu/menuData'

const API = '/api/v1/moavi/menu-visibility'
const CACHE_KEY = 'moavi-hidden-menus' // 첫 화면에서 숨긴 메뉴가 잠깐 보이지 않게 (서버 값으로 곧 갱신)

const TEXT = {
  ko: {
    keyTitle: '메뉴 관리',
    keyLabel: '관리 키',
    keyHelp: '메뉴 표시 변경에 관리 키 필요',
    next: '확인',
    cancel: '취소',
    noPermission: '설정 관리 권한이 필요합니다',
    failed: '처리하지 못했습니다',
    editTitle: '사이드바 메뉴 표시',
    editHelp: '체크 해제 시 모든 사용자 사이드바에서 숨김. 메뉴만 숨기며 주소 직접 접근은 권한 설정을 따름.',
    showAll: '모두 표시',
    save: '저장',
    hiddenCount: n => `${n}개 숨김`,
  },
  en: {
    keyTitle: 'Menu management',
    keyLabel: 'Key',
    keyHelp: 'Enter the key to change which sidebar menus are shown.',
    next: 'Continue',
    cancel: 'Cancel',
    noPermission: 'Settings management permission is required',
    failed: 'Could not complete the request',
    editTitle: 'Sidebar menus',
    editHelp: 'Unchecked menus are hidden from every user\'s sidebar. Only the menu is hidden; direct access by URL still follows permissions.',
    showAll: 'Show all',
    save: 'Save',
    hiddenCount: n => `${n} hidden`,
  },
}

// ── 숨긴 메뉴 목록 (페이지 안에서 한 번만 받아 여러 곳이 같이 씀) ──────────────────
let current = null
let loading = null
const subscribers = new Set()

const readCache = () => {
  try {
    const v = JSON.parse(localStorage.getItem(CACHE_KEY) || '[]')
    return Array.isArray(v) ? v : []
  } catch {
    return []
  }
}

function publish(hidden) {
  current = hidden
  try { localStorage.setItem(CACHE_KEY, JSON.stringify(hidden)) } catch {}
  subscribers.forEach(fn => fn(hidden))
}

function load() {
  if (!loading) {
    loading = fetch(API)
      .then(r => (r.ok ? r.json() : null))
      .then(j => { if (Array.isArray(j?.hidden)) publish(j.hidden) })
      .catch(() => {})
  }
  return loading
}

export function useMoaviHiddenMenus() {
  const [hidden, setHidden] = useState(() => current ?? [])

  useEffect(() => {
    if (current === null) setHidden(readCache())
    subscribers.add(setHidden)
    load()
    return () => { subscribers.delete(setHidden) }
  }, [])

  return hidden
}

/** 메뉴 데이터에서 숨긴 주소를 뺌 (하위 메뉴가 모두 빠진 구역은 사이드바가 알아서 숨김) */
export function filterHiddenMenus(items, hidden) {
  if (!hidden?.length) return items
  const set = new Set(hidden)
  const walk = list => list
    .filter(item => !(item.href && set.has(item.href)))
    .map(item => (item.children ? { ...item, children: walk(item.children) } : item))
  return walk(items)
}

// 관리 창에 보여 줄 목록: [{ label, href } | { label, section: true, children: [{ label, href }] }]
function editableItems(items) {
  const out = []
  for (const item of items) {
    if (item.children) {
      const children = []
      const collect = list => list.forEach(c => (c.children ? collect(c.children) : c.href && children.push({ label: c.label, href: c.href })))
      collect(item.children)
      if (children.length) out.push({ label: item.label, section: true, children })
    } else if (item.href) {
      out.push({ label: item.label, href: item.href })
    }
  }
  return out
}

const isShortcut = e => e.ctrlKey && e.altKey && e.shiftKey && e.code === 'KeyM'

export default function MoaviMenuVisibility() {
  const locale = useLocale()
  const L = TEXT[String(locale).startsWith('ko') ? 'ko' : 'en']
  const t = useTranslations()

  const [step, setStep] = useState(null) // null | 'key' | 'edit'
  const [key, setKey] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [hidden, setHidden] = useState([])

  const items = useMemo(() => editableItems(menuData(t)), [t])

  useEffect(() => {
    const onKey = e => {
      if (!isShortcut(e)) return
      e.preventDefault()
      setKey('')
      setError('')
      setStep('key')
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const close = () => {
    setStep(null)
    setKey('')
    setError('')
  }

  const call = async (url, method, body) => {
    setBusy(true)
    setError('')
    try {
      const r = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) {
        // 관리 키 오류·권한 없음(403)은 서버 문구를 그대로
        setError(j?.error || (r.status === 401 || r.status === 403 ? L.noPermission : L.failed))
        return null
      }
      return j
    } catch {
      setError(L.failed)
      return null
    } finally {
      setBusy(false)
    }
  }

  const verify = async () => {
    const j = await call(`${API}?action=verify`, 'POST', { key })
    if (!j) return
    setHidden(Array.isArray(j.hidden) ? j.hidden : [])
    setStep('edit')
  }

  const save = async () => {
    const j = await call(API, 'PUT', { key, hidden })
    if (!j) return
    publish(Array.isArray(j.hidden) ? j.hidden : hidden)
    close()
  }

  const toggle = (hrefs, show) => setHidden(prev => {
    const set = new Set(prev)
    hrefs.forEach(h => (show ? set.delete(h) : set.add(h)))
    return [...set]
  })

  const shown = href => !hidden.includes(href)

  const row = (label, hrefs, indent = 0, bold = false) => {
    const on = hrefs.filter(shown).length
    return (
      <FormControlLabel
        key={hrefs.join('|') + label}
        sx={{ display: 'flex', ml: indent, mr: 0 }}
        control={
          <Checkbox
            size='small'
            checked={on === hrefs.length}
            indeterminate={on > 0 && on < hrefs.length}
            onChange={e => toggle(hrefs, e.target.checked)}
          />
        }
        label={<Typography variant='body2' sx={{ fontWeight: bold ? 600 : 400 }}>{label}</Typography>}
      />
    )
  }

  return (
    <>
      <Dialog open={step === 'key'} onClose={close} maxWidth='xs' fullWidth>
        <DialogTitle>{L.keyTitle}</DialogTitle>
        <DialogContent>
          <Typography variant='body2' sx={{ color: 'text.secondary', mb: 2 }}>{L.keyHelp}</Typography>
          <TextField
            autoFocus
            fullWidth
            type='password'
            label={L.keyLabel}
            value={key}
            onChange={e => setKey(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter' && key && !busy) verify() }}
            autoComplete='off'
          />
          {error && <Alert severity='error' sx={{ mt: 2 }}>{error}</Alert>}
        </DialogContent>
        <DialogActions>
          <Button onClick={close}>{L.cancel}</Button>
          <Button variant='contained' onClick={verify} disabled={!key || busy}>{L.next}</Button>
        </DialogActions>
      </Dialog>

      <Dialog open={step === 'edit'} onClose={close} maxWidth='sm' fullWidth scroll='paper'>
        <DialogTitle>{L.editTitle}</DialogTitle>
        <DialogContent dividers>
          <Typography variant='body2' sx={{ color: 'text.secondary', mb: 1.5 }}>{L.editHelp}</Typography>
          {items.map((item, i) => (
            <Box key={i}>
              {item.section ? (
                <>
                  {i > 0 && <Divider sx={{ my: 1 }} />}
                  {row(item.label, item.children.map(c => c.href), 0, true)}
                  {item.children.map(c => row(c.label, [c.href], 3.5))}
                </>
              ) : (
                row(item.label, [item.href], 0, true)
              )}
            </Box>
          ))}
          {error && <Alert severity='error' sx={{ mt: 2 }}>{error}</Alert>}
        </DialogContent>
        <DialogActions>
          <Typography variant='body2' sx={{ color: 'text.secondary', mr: 'auto', pl: 2 }}>
            {L.hiddenCount(hidden.length)}
          </Typography>
          <Button onClick={() => setHidden([])} disabled={!hidden.length}>{L.showAll}</Button>
          <Button onClick={close}>{L.cancel}</Button>
          <Button variant='contained' onClick={save} disabled={busy}>{L.save}</Button>
        </DialogActions>
      </Dialog>
    </>
  )
}
