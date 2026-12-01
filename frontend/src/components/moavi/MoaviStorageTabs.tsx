'use client'

// MOAVI 스토리지 화면 탭 — 스토리지 현황(원래 화면) | SAN 상태 | 공유 스토리지 추가 | 멀티패스 설정
//  rebrand-moavi.py 가 storage/overview/page.jsx 의 기본 내보내기를 이 컴포넌트로 감쌈 (메뉴 항목은 늘리지 않음)
//  주소 ?tab=san · add · multipath 로 바로 열 수 있음 (예전 /storage/shared 는 ?tab=san 으로 이동)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { Suspense, type ReactNode } from 'react'

import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useLocale } from 'next-intl'
import { Box, Tab, Tabs } from '@mui/material'

import MoaviSharedStorage, { SHARED_TABS } from '@/components/moavi/MoaviSharedStorage'

const KEYS = ['', 'san', 'add', 'multipath'] as const
const ICONS = ['ri-database-2-line', 'ri-pulse-line', 'ri-add-circle-line', 'ri-git-merge-line']

function StorageTabs({ children }: { children: ReactNode }) {
  const en = useLocale() === 'en'
  const router = useRouter()
  const pathname = usePathname()
  const params = useSearchParams()
  const tab = Math.max(0, KEYS.indexOf((params.get('tab') || '') as any))
  const labels = [en ? 'Storage' : '스토리지 현황', ...SHARED_TABS[en ? 'en' : 'ko']]

  const go = (i: number) => {
    const q = new URLSearchParams(params.toString())
    if (KEYS[i]) q.set('tab', KEYS[i]); else q.delete('tab')
    router.replace(q.toString() ? `${pathname}?${q}` : pathname, { scroll: false })
  }

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, flex: 1, minHeight: 0 }}>
      <Tabs value={tab} onChange={(_, v) => go(v)} variant='scrollable' sx={{ flexShrink: 0, borderBottom: 1, borderColor: 'divider' }}>
        {labels.map((l, i) => <Tab key={l} label={l} icon={<i className={ICONS[i]} />} iconPosition='start' sx={{ minHeight: 44 }} />)}
      </Tabs>
      {tab === 0 ? children : <MoaviSharedStorage tab={(tab - 1) as 0 | 1 | 2} />}
    </Box>
  )
}

// useSearchParams 는 Suspense 안에서 (정적 빌드 경고 방지) — 읽기 전에는 원래 화면을 그대로 보여 줌
export default function MoaviStorageTabs({ children }: { children: ReactNode }) {
  return <Suspense fallback={children}><StorageTabs>{children}</StorageTabs></Suspense>
}
