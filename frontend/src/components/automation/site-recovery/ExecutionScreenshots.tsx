'use client'

import { useState } from 'react'
import useSWR from 'swr'
import { useTranslations } from 'next-intl'

import { Box, ButtonBase, Tooltip } from '@mui/material'

import ImagePreviewDialog from '@/components/ui/ImagePreviewDialog'

export interface ScreenshotMeta {
  vm_id: number
  target_vmid: number
  captured_at: string
}

const fetcher = (url: string) => fetch(url).then(r => {
  if (!r.ok) throw new Error(String(r.status))
  return r.json()
})

/** Boot screenshot metadata of one execution; empty while loading or on error. */
export function useExecutionScreenshots(executionId: string | null): ScreenshotMeta[] {
  const { data } = useSWR<ScreenshotMeta[]>(
    executionId ? `/api/v1/orchestrator/replication/executions/${executionId}/screenshots` : null,
    fetcher
  )

  return Array.isArray(data) ? data : []
}

const screenshotUrl = (executionId: string, vmId: number) =>
  `/api/v1/orchestrator/replication/executions/${executionId}/screenshots/${vmId}`

export function ScreenshotPreviewDialog({ executionId, shot, label, onClose }: {
  executionId: string
  shot: ScreenshotMeta | null
  label: string
  onClose: () => void
}) {
  const t = useTranslations()

  return (
    <ImagePreviewDialog
      open={!!shot}
      src={shot ? screenshotUrl(executionId, shot.vm_id) : ''}
      label={label}
      capturedAt={shot ? `${t('siteRecovery.screenshots.capturedAt')} ${new Date(shot.captured_at).toLocaleString()}` : undefined}
      onClose={onClose}
    />
  )
}

/** Thumbnails row for one execution's boot screenshots (test failovers). */
export default function ExecutionScreenshots({ executionId, vmNameMap }: {
  executionId: string
  vmNameMap?: Record<number, string>
}) {
  const t = useTranslations()
  const shots = useExecutionScreenshots(executionId)
  const [preview, setPreview] = useState<ScreenshotMeta | null>(null)

  if (shots.length === 0) return null

  const label = (s: ScreenshotMeta) => vmNameMap?.[s.vm_id] || `VM ${s.vm_id}`

  return (
    <Box sx={{ display: 'flex', gap: 0.75, flexWrap: 'wrap', mt: 0.75 }}>
      {shots.map(s => (
        <Tooltip
          key={s.vm_id}
          title={`${label(s)} · ${t('siteRecovery.screenshots.capturedAt')} ${new Date(s.captured_at).toLocaleString()}`}
          arrow
        >
          <ButtonBase onClick={() => setPreview(s)} sx={{ borderRadius: '3px', '&:focus-visible': { outline: '2px solid var(--mui-palette-primary-main)' } }}>
          <Box
            component='img'
            src={screenshotUrl(executionId, s.vm_id)}
            alt={label(s)}
            sx={{
              // MOAVI: 부팅 화면 미리보기 — 조금 크게, 둥글게, 올리면 떠오름
              height: 54,
              borderRadius: '3px',
              border: '1px solid',
              borderColor: 'divider',
              bgcolor: '#000',
              cursor: 'pointer',
              display: 'block',
              transition: 'transform .15s, box-shadow .15s, border-color .15s',
              '&:hover': { borderColor: '#1668E3', transform: 'translateY(-2px)', boxShadow: '0 4px 12px rgba(22,104,227,0.25)' }
            }}
          />
          </ButtonBase>
        </Tooltip>
      ))}
      <ScreenshotPreviewDialog
        executionId={executionId}
        shot={preview}
        label={preview ? label(preview) : ''}
        onClose={() => setPreview(null)}
      />
    </Box>
  )
}
