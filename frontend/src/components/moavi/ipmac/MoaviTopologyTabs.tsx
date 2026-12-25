'use client'

// MOAVI 네트워크 구성 화면(원래 '토폴로지') 위쪽 글자 탭 — 구성도 | 네트워크 | IP·MAC 관리
//  원래는 도구 줄 오른쪽의 글자 없는 아이콘 단추(인프라·네트워크·지리)였음 → 구분이 어려워 글자 탭으로
//  지리(지도) 보기는 뺌 — 지도는 관제 화면에 있음 (예전 ?view=geo 주소는 구성도로)
//  주소 ?view=network · ipam 으로 바로 열 수 있음. rebrand-moavi.py 가 topology/page.tsx 에 끼움
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/ipmac/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useEffect } from 'react'

import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useLocale } from 'next-intl'
import { Tab, Tabs } from '@mui/material'

export type MoaviTopoView = 'infra' | 'network' | 'ipam'

const KEYS: MoaviTopoView[] = ['infra', 'network', 'ipam']
const ICONS = ['ri-organization-chart', 'ri-router-line', 'ri-price-tag-3-line']
const LABELS = { ko: ['구성도', '네트워크', 'IP·MAC 관리'], en: ['Infrastructure', 'Network', 'IP & MAC'] }

/** 주소의 view 값 → 탭 (모르는 값·geo 는 구성도) */
export function viewOf(raw: string | null): MoaviTopoView {
  return KEYS.includes(raw as MoaviTopoView) ? (raw as MoaviTopoView) : 'infra'
}

export default function MoaviTopologyTabs({ view, onChange }: { view: MoaviTopoView; onChange: (v: MoaviTopoView) => void }) {
  const en = useLocale() === 'en'
  const router = useRouter()
  const pathname = usePathname()
  const params = useSearchParams()
  const fromUrl = viewOf(params.get('view'))

  // 주소 → 화면 (링크로 들어오거나 뒤로 가기)
  useEffect(() => {
    if (fromUrl !== view) onChange(fromUrl)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fromUrl])

  const go = (v: MoaviTopoView) => {
    const q = new URLSearchParams(params.toString())
    if (v === 'infra') q.delete('view'); else q.set('view', v)
    router.replace(q.toString() ? `${pathname}?${q}` : pathname, { scroll: false })
    onChange(v)
  }

  return (
    <Tabs value={KEYS.indexOf(view)} onChange={(_, i) => go(KEYS[i])} variant='scrollable' sx={{ flexShrink: 0, borderBottom: 1, borderColor: 'divider', minHeight: 44 }}>
      {LABELS[en ? 'en' : 'ko'].map((l, i) => (
        <Tab key={KEYS[i]} label={l} icon={<i className={ICONS[i]} />} iconPosition='start' sx={{ minHeight: 44 }} data-testid={`topo-tab-${KEYS[i]}`} />
      ))}
    </Tabs>
  )
}
