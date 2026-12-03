'use client'

// MOAVI 엔터프라이즈 대화창 공통 조각 — 제목 머리(색 아이콘 상자 + 부제) · 번호 붙은 구역 제목
//  Site Recovery 작업 만들기·편집 창이 씀. 다른 엔터프라이즈 창도 같은 모양으로 맞출 때 이걸 씀
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/enterprise/ 로 복사합니다. 수정은 moavi/overlay 에서.

import type { ReactNode } from 'react'

import { Box, DialogTitle, Typography, alpha } from '@mui/material'

import { MOAVI_BLUE } from './MoaviEnterpriseModule'

export function MoaviDialogHead({ icon, title, subtitle, accent = MOAVI_BLUE, right }: {
  icon: string
  title: ReactNode
  subtitle?: ReactNode
  accent?: string
  right?: ReactNode
}) {
  return (
    <DialogTitle sx={{ display: 'flex', alignItems: 'center', gap: 1.5, pb: 1.5, borderBottom: 1, borderColor: 'divider', bgcolor: alpha(accent, 0.04) }}>
      <Box sx={{ width: 38, height: 38, borderRadius: 2, bgcolor: accent, color: '#fff', display: 'grid', placeItems: 'center', flexShrink: 0 }}>
        <i className={icon} style={{ fontSize: 20 }} aria-hidden='true' />
      </Box>
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Box component='span' sx={{ display: 'block', fontWeight: 700, fontSize: '1.05rem', lineHeight: 1.3 }}>{title}</Box>
        {subtitle && <Box component='span' sx={{ display: 'block', fontSize: '0.76rem', fontWeight: 400, color: 'text.secondary' }}>{subtitle}</Box>}
      </Box>
      {right}
    </DialogTitle>
  )
}

/** 구역 제목 — 번호 동그라미 + 제목 + (선택) 한 줄 설명, 아래 가는 줄 */
export function MoaviSection({ n, title, hint, accent = MOAVI_BLUE }: { n: number; title: string; hint?: string; accent?: string }) {
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, pb: 0.75, borderBottom: 1, borderColor: 'divider' }} data-moavi-section={n}>
      <Box sx={{ width: 22, height: 22, borderRadius: '50%', bgcolor: alpha(accent, 0.14), color: accent, fontSize: '0.74rem', fontWeight: 700, display: 'grid', placeItems: 'center', flexShrink: 0 }}>{n}</Box>
      <Typography component='span' sx={{ fontSize: '0.86rem', fontWeight: 700 }}>{title}</Typography>
      {hint && <Typography component='span' sx={{ fontSize: '0.72rem', color: 'text.secondary' }} noWrap>{hint}</Typography>}
    </Box>
  )
}
