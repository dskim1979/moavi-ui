'use client'

// MOAVI 보기 전환 — 그림(카드·받은 편지함) / 표(원래 화면). 고른 것은 이 브라우저가 기억
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/enterprise/network/rules/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useCallback, useState } from 'react'

import { useLocale } from 'next-intl'

import { Box, ButtonBase, alpha } from '@mui/material'

import { MOAVI_BLUE } from '../../MoaviEnterpriseModule'

export type MoaviView = 'cards' | 'table'

export function useMoaviView(key: string, initial: MoaviView = 'cards'): [MoaviView, (v: MoaviView) => void] {
  const [view, setView] = useState<MoaviView>(() => {
    try { const v = window.localStorage.getItem(key); return v === 'table' || v === 'cards' ? v : initial } catch { return initial }
  })
  const change = useCallback((v: MoaviView) => {
    setView(v)
    try { window.localStorage.setItem(key, v) } catch { /* 저장 못 해도 이번엔 바뀜 */ }
  }, [key])
  return [view, change]
}

/** inline: 다른 줄(범례 · 쪽 넘김 줄 등)에 끼워 넣을 때 — 따로 줄을 차지하지 않음 */
export function MoaviViewSwitch({ value, onChange, inline = false }: { value: MoaviView; onChange: (v: MoaviView) => void; inline?: boolean }) {
  const ko = useLocale() !== 'en'
  const items: Array<[MoaviView, string, string]> = [['cards', ko ? '그림으로' : 'Cards', 'ri-layout-grid-line'], ['table', ko ? '표로' : 'Table', 'ri-table-line']]
  return (
    <Box sx={inline ? { display: 'inline-flex', flexShrink: 0 } : { display: 'flex', justifyContent: 'flex-end', mb: 1.25 }}>
      <Box role='radiogroup' aria-label={ko ? '보기' : 'View'} sx={{ display: 'inline-flex', p: 0.4, borderRadius: 5, bgcolor: 'action.hover' }}>
        {items.map(([v, label, icon]) => {
          const on = value === v
          return (
            <ButtonBase key={v} role='radio' aria-checked={on} onClick={() => onChange(v)} data-testid={`moavi-view-${v}`}
              sx={{ display: 'flex', alignItems: 'center', gap: 0.6, px: 1.4, py: 0.5, borderRadius: 5, fontSize: '0.74rem', fontWeight: on ? 700 : 500, bgcolor: on ? 'background.paper' : 'transparent', color: on ? MOAVI_BLUE : 'text.secondary', boxShadow: on ? `0 1px 3px ${alpha('#000', 0.12)}` : 'none' }}>
              <i className={icon} />{label}
            </ButtonBase>
          )
        })}
      </Box>
    </Box>
  )
}
