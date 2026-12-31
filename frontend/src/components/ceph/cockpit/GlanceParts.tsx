'use client'

import { useId, type ReactNode } from 'react'
import { Dialog, DialogTitle, DialogContent, IconButton, useTheme } from '@mui/material'
import { useTranslations } from 'next-intl'

export function Detail({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const id = useId()
  const t = useTranslations('cephCockpit.glance')
  const theme = useTheme()
  return (
    <Dialog
      open
      fullWidth
      maxWidth='sm'
      scroll='body'
      aria-labelledby={id}
      onClose={close}
      className='cephA ca-modal'
      data-ceph-dark={theme.palette.mode === 'dark'}
    >
      <DialogTitle
        id={id}
        sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', py: 1, fontSize: 18, fontWeight: 700 }}
      >
        {title}
        <IconButton onClick={close} aria-label={t('close')}>
          <i className='ri-close-line' />
        </IconButton>
      </DialogTitle>
      <DialogContent dividers>{children}</DialogContent>
    </Dialog>
  )
}

export function Head({
  icon,
  title,
  count,
  children
}: {
  icon: string
  title: string
  count?: number | string
  children?: ReactNode
}) {
  return (
    <div className='ca-head'>
      <i className={icon} />
      <h2>{title}</h2>
      {count != null && <span className='ca-chip'>{count}</span>}
      <div className='ca-end'>{children}</div>
    </div>
  )
}

export function Jump({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return (
    <button className='ca-link' onClick={onClick}>
      {children}
      <i className='ri-arrow-right-s-line' aria-hidden />
    </button>
  )
}
