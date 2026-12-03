'use client'

import { Button, Dialog, DialogActions, DialogContent, Typography } from '@mui/material'
import { useTranslations } from 'next-intl'

import { MoaviDialogHead } from '@/components/moavi/enterprise/MoaviDialogParts'

/**
 * Why a DRS recommendation action did not go through: the guest moved, the
 * recommendation expired, or the orchestrator refused it (a rolling update in
 * progress on the cluster, a node being drained...). It used to be a native
 * alert(), out of the application theme.
 */
export default function DrsActionNoticeDialog({
  message,
  onClose,
}: Readonly<{
  message: string | null
  onClose: () => void
}>) {
  const t = useTranslations()

  return (
    <Dialog open={!!message} onClose={onClose} maxWidth="xs" fullWidth PaperProps={{ sx: { borderRadius: 3 } }}>
      {/* MOAVI: 색 아이콘 머리 */}
      <MoaviDialogHead icon="ri-error-warning-line" accent="#EF9F27" title={t('drsPage.actionNoticeTitle')} />
      <DialogContent>
        <Typography sx={{ mt: 2 }}>{message}</Typography>
      </DialogContent>
      <DialogActions sx={{ px: 3, py: 1.5, borderTop: 1, borderColor: 'divider' }}>
        <Button variant="contained" disableElevation onClick={onClose}>
          {t('common.close')}
        </Button>
      </DialogActions>
    </Dialog>
  )
}
