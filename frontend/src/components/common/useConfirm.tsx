'use client'

import { useCallback, useRef, useState, type ReactNode } from 'react'

import { useTranslations } from 'next-intl'
import { Button, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle } from '@mui/material'

/*
   MOAVI: one confirmation for the whole product (TTA-26-03298): a themed MUI
   dialog in place of the browser's window.confirm(), whose look, title and
   button labels the product does not control (no Korean title, the browser's
   own "OK"). `await confirm({...})` answers true only on the confirm button;
   the dialog element has to be rendered by the caller.
*/

export interface ConfirmOptions {
  /** Dialog title; a deletion's by default. */
  title?: string
  message: ReactNode
  /** Label of the button that goes ahead; 'Delete' by default. */
  confirmLabel?: string
  /** Colour of that button; 'error' (a deletion) by default. */
  color?: 'error' | 'primary' | 'warning'
}

export function useConfirm() {
  const t = useTranslations()
  const [options, setOptions] = useState<ConfirmOptions | null>(null)
  const resolver = useRef<((ok: boolean) => void) | null>(null)

  const confirm = useCallback((next: ConfirmOptions) => new Promise<boolean>(resolve => {
    resolver.current?.(false)
    resolver.current = resolve
    setOptions(next)
  }), [])

  const answer = (ok: boolean) => {
    resolver.current?.(ok)
    resolver.current = null
    setOptions(null)
  }

  const confirmDialog = (
    <Dialog open={options !== null} onClose={() => answer(false)} maxWidth='xs' fullWidth data-testid='confirm-dialog'>
      <DialogTitle>{options?.title ?? t('common.confirmDelete')}</DialogTitle>
      <DialogContent sx={{ pt: '20px !important' }}>
        <DialogContentText component='div'>{options?.message}</DialogContentText>
      </DialogContent>
      <DialogActions>
        <Button onClick={() => answer(false)}>{t('common.cancel')}</Button>
        <Button color={options?.color ?? 'error'} variant='contained' onClick={() => answer(true)}>
          {options?.confirmLabel ?? t('common.delete')}
        </Button>
      </DialogActions>
    </Dialog>
  )

  return { confirm, confirmDialog }
}
