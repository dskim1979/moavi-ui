'use client'

// MOAVI AI 운영 도우미 — 화면 오른쪽 아래에 떠 있는 도우미 버튼 (누르면 오른쪽 AI 패널)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/ 로 복사하고, 상단 바(NavbarContent)에서 씁니다.
//
// 위치: 작업 표시줄 바로 위. 작업 표시줄을 숨기면(--taskbar-height 0px) 오른쪽 아래의 '작업 표시줄 보기' 버튼
//       왼쪽으로 비켜 섬 — right = max(16px, 68px - 높이×100) : 높이가 0 이면 68px, 표시 중이면 16px
// 패널이 열려 있으면 숨김. body 로 포털(상단 바의 흐림 효과 안에서는 fixed 위치가 어긋날 수 있음)

import { Box, Portal, Tooltip } from '@mui/material'

export default function MoaviAiFab({ open, onOpen, label }) {
  if (open) return null

  return (
    <Portal>
      <Tooltip title={label} placement='left'>
        <Box
          component='button'
          type='button'
          aria-label={label}
          onClick={onOpen}
          sx={{
            position: 'fixed',
            zIndex: 1199,
            bottom: 'calc(var(--taskbar-height, 0px) + 16px)',
            right: 'max(16px, calc(68px - var(--taskbar-height, 0px) * 100))',
            width: 48,
            height: 48,
            p: 0,
            border: 'none',
            borderRadius: '50%',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: '#fff',
            background: 'linear-gradient(135deg, #1668E3 0%, #0A2A66 100%)',
            boxShadow: '0 6px 18px rgba(22,104,227,0.35), 0 2px 6px rgba(0,0,0,0.25)',
            transition: 'transform 0.15s ease, box-shadow 0.15s ease, bottom 0.2s ease',
            '&:hover': { transform: 'translateY(-2px)', boxShadow: '0 10px 24px rgba(22,104,227,0.45), 0 3px 8px rgba(0,0,0,0.25)' },
            '&:focus-visible': { outline: '2px solid #5B95F0', outlineOffset: 2 }
          }}
        >
          <i className='ri-sparkling-2-fill' style={{ fontSize: 22 }} />
        </Box>
      </Tooltip>
    </Portal>
  )
}
