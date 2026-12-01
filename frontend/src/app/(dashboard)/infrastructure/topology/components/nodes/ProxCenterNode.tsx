'use client'

import { memo } from 'react'

import { Handle, Position } from '@xyflow/react'
import type { NodeProps } from '@xyflow/react'
import { Box, Typography, useTheme } from '@mui/material'
import { useLocale } from 'next-intl' // MOAVI: 개수 표시 한/영

import type { ProxCenterNodeData } from '../../types'

// Inline LogoIcon SVG (from Logo.jsx) to avoid nav-dependent imports
function LogoIcon({ size = 28, accentColor = '#1668E3' }: { size?: number; accentColor?: string }) {
  const height = (size * 170) / 220

  return (
    <svg width={size} height={height} viewBox='0 0 220 170' fill='none' xmlns='http://www.w3.org/2000/svg'>
      <path
        d='M 20 160 L 20 12 L 48 12 L 110 92 L 172 12 L 200 12 L 200 160 L 172 160 L 172 58 L 110 138 L 48 58 L 48 160 Z'
        fill={accentColor}
      />
      <path
        d='M 0 0'
        fill='#FCFCFC'
      />
    </svg>
  )
}

function ProxCenterNodeComponent({ data }: NodeProps) {
  const d = data as unknown as ProxCenterNodeData
  const theme = useTheme()
  const primaryColor = theme.palette.primary.main
  const ko = String(useLocale()).startsWith('ko') // MOAVI

  return (
    <Box
      sx={{
        width: d.width,
        height: d.height,
        bgcolor: 'background.paper',
        border: '2px solid',
        borderColor: primaryColor,
        borderRadius: 2.5,
        px: 2,
        py: 1,
        display: 'flex',
        alignItems: 'center',
        gap: 1.5,
        boxShadow: `0 4px 16px rgba(22, 104, 227, 0.2)`,
        cursor: 'pointer',
        '&:hover': {
          boxShadow: `0 6px 24px rgba(22, 104, 227, 0.3)`,
        },
      }}
    >
      <img src='/images/proxcenter-logo.svg' alt='MOAVI' width={40} height={40} style={{ flexShrink: 0, borderRadius: 9 }} />

      <Box sx={{ flex: 1 }}>
        <Typography variant='body1' fontWeight={800} sx={{ fontSize: '1rem' }}>
          {d.label}
        </Typography>
        <Box sx={{ display: 'flex', gap: 2, mt: 0.5 }}>
          <Typography variant='caption' color='text.secondary' sx={{ fontSize: '0.7rem' }}>
            {ko ? `클러스터 ${d.clusterCount}` : `${d.clusterCount} clusters`}
          </Typography>
          <Typography variant='caption' color='text.secondary' sx={{ fontSize: '0.7rem' }}>
            {ko ? `노드 ${d.totalNodes}` : `${d.totalNodes} nodes`}
          </Typography>
          <Typography variant='caption' color='text.secondary' sx={{ fontSize: '0.7rem' }}>
            {ko ? `가상서버 ${d.totalVms}` : `${d.totalVms} VMs`}
          </Typography>
          {(d.pbsCount ?? 0) > 0 && (
            <Typography variant='caption' color='text.secondary' sx={{ fontSize: '0.7rem' }}>
              {d.pbsCount} PBS
            </Typography>
          )}
        </Box>
      </Box>

      <Handle type='source' position={Position.Bottom} style={{ background: primaryColor }} />
    </Box>
  )
}

export const ProxCenterNode = memo(ProxCenterNodeComponent)
