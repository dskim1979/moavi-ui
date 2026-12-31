'use client'

import { ProductLogo } from '@/components/moavi/ConnectionProduct'
import { Box, DialogTitle, IconButton, Typography } from '@mui/material'

/**
 * Header shared by the per-connection dialogs of the connection grid
 * (diagnostics, connection check): icon, title, connection name, close.
 */
export default function ConnectionDialogTitle({
  icon,
  title,
  connectionName,
  productType,
  onClose,
}: {
  icon: string
  title: string
  connectionName?: string | null
  productType?: string
  onClose: () => void
}) {
  return (
    <DialogTitle sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1, pb: 1 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
        <i className={icon} style={{ fontSize: 20 }} />
        <Box>
          <Typography variant='subtitle1' sx={{ fontWeight: 700, lineHeight: 1.2 }}>
            {title}
          </Typography>
          {connectionName && (
            <Typography variant='caption' sx={{ color: 'text.secondary' }}>
              {productType && <ProductLogo type={productType} />} {connectionName}
            </Typography>
          )}
        </Box>
      </Box>
      <IconButton size='small' onClick={onClose} sx={{ opacity: 0.6 }}>
        <i className='ri-close-line' style={{ fontSize: 18 }} />
      </IconButton>
    </DialogTitle>
  )
}
