'use client'

// MOAVI 복구 지점 정리: 한 VM 의 복구 지점을 모아 보고, 여러 개를 골라 지움 (PBS 스냅샷·vzdump 파일)
//  저장 위치마다 최신 N개만 남기기, 보호된 지점 제외, 마지막 복구 지점까지 지울 때는 VM 번호 입력
//  여는 곳: 인벤토리 VM > 백업 탭, 백업 콘솔 > 보호된 VM
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/backup/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useCallback, useEffect, useMemo, useState } from 'react'

import { useLocale } from 'next-intl'
import {
  Alert, Box, Button, Checkbox, Chip, Dialog, DialogActions, DialogContent, LinearProgress, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, TextField, Typography,
} from '@mui/material'

import AppDialogTitle from '@/components/ui/AppDialogTitle'
import { useRBAC } from '@/contexts/RBACContext'
import { formatDateTime } from '@/lib/i18n/date'
import {
  blockedReason, deleteUrl, nameDiffers, newestFirst, pickAllButNewest, placeLabel, remainingAfter, type CleanupRights, type RestorePoint,
} from '@/lib/moavi/backupCleanup'
import { formatBytes } from '@/utils/format'

const T = {
  ko: {
    open: '복구 지점 정리', title: '복구 지점 정리', keep: '저장 위치마다 최신', keepUnit: '개만 남기고 선택', clear: '선택 해제',
    when: '시각', place: '저장 위치', size: '크기', state: '상태', verified: '검증됨', protected: '보호됨', permission: '권한 없음',
    other: (name: string) => `다른 이름: ${name}`,
    otherHint: 'PBS는 VM 번호로 백업을 묶습니다. 이름이 다른 지점은 같은 번호를 쓰던 다른 VM의 백업일 수 있습니다.',
    none: '이 VM의 복구 지점이 없습니다.', loadError: '복구 지점을 읽지 못했습니다',
    summary: (n: number, left: number) => `${n}개 선택 · 삭제 후 이 VM의 복구 지점 ${left}개`,
    space: 'PBS의 공간은 다음 공간 정리(GC) 뒤에 늘어납니다.',
    last: '선택한 지점을 지우면 이 VM은 복구할 수 없게 됩니다.', typeId: (id: string) => `계속하려면 VM 번호 ${id} 입력`,
    irreversible: '삭제한 복구 지점은 되돌릴 수 없습니다.',
    remove: (n: number) => `${n}개 삭제`, running: (a: number, b: number) => `삭제 중 ${a} / ${b}`, close: '닫기',
    done: (n: number) => `${n}개를 삭제했습니다.`, failed: (n: number) => `${n}개를 삭제하지 못했습니다.`, partial: '일부 저장소를 읽지 못해 빠진 지점이 있을 수 있습니다',
  },
  en: {
    open: 'Clean up restore points', title: 'Clean up restore points', keep: 'Select all but the newest', keepUnit: 'in each location', clear: 'Clear selection',
    when: 'Time', place: 'Location', size: 'Size', state: 'State', verified: 'Verified', protected: 'Protected', permission: 'No permission',
    other: (name: string) => `Other name: ${name}`,
    otherHint: 'PBS groups backups by VM number. A point with another name may belong to a different VM that used the same number.',
    none: 'This VM has no restore point.', loadError: 'Restore points could not be read',
    summary: (n: number, left: number) => `${n} selected · ${left} left for this VM after deletion`,
    space: 'PBS frees the space at its next garbage collection.',
    last: 'Deleting the selected points leaves this VM with nothing to restore from.', typeId: (id: string) => `Type the VM number ${id} to continue`,
    irreversible: 'A deleted restore point cannot be brought back.',
    remove: (n: number) => `Delete ${n}`, running: (a: number, b: number) => `Deleting ${a} / ${b}`, close: 'Close',
    done: (n: number) => `${n} deleted.`, failed: (n: number) => `${n} could not be deleted.`, partial: 'Some storages could not be read; points may be missing',
  },
}

export interface CleanupGuest {
  connId: string
  node?: string
  type: string
  vmid: string
  name?: string
}

interface DialogProps {
  guest: CleanupGuest | null
  onClose: () => void
  /** 하나라도 지워졌을 때 (목록을 다시 읽게) */
  onDeleted?: () => void
}

export function MoaviBackupCleanupDialog({ guest, onClose, onDeleted }: DialogProps) {
  const locale = useLocale()
  const L = T[locale === 'en' ? 'en' : 'ko']
  const { hasPermission, hasPermissionOn } = useRBAC()
  const [points, setPoints] = useState<RestorePoint[]>([])
  const [warnings, setWarnings] = useState<string[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [keep, setKeep] = useState('3')
  const [typed, setTyped] = useState('')
  const [progress, setProgress] = useState<{ at: number; of: number } | null>(null)
  const [result, setResult] = useState<{ ok: number; failures: string[] } | null>(null)

  const connId = guest?.connId ?? ''
  const vmid = guest ? String(guest.vmid) : ''
  const rights: CleanupRights = useMemo(() => ({
    pbs: hasPermission('backup.delete'),
    storage: storage => hasPermissionOn('storage.delete', 'storage', `${connId}:${storage}`),
  }), [hasPermission, hasPermissionOn, connId])

  const load = useCallback(async (signal?: AbortSignal) => {
    if (!guest) return
    setLoading(true)
    setError('')
    try {
      const qs = new URLSearchParams({ connectionId: guest.connId, type: guest.type === 'lxc' ? 'ct' : 'vm', scanVzdump: '1' })
      if (guest.node) qs.set('node', guest.node)
      const res = await fetch(`/api/v1/guests/${encodeURIComponent(guest.vmid)}/backups?${qs}`, { cache: 'no-store', signal })
      const json = await res.json().catch(() => null)
      if (!res.ok || json?.error) throw new Error(json?.error || `HTTP ${res.status}`)
      setPoints(newestFirst(json?.data?.backups || []))
      setWarnings(json?.data?.warnings || [])
    } catch (e) {
      if (signal?.aborted) return
      setPoints([])
      setError(`${L.loadError}: ${(e as Error).message}`)
    } finally {
      if (!signal?.aborted) setLoading(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [guest?.connId, guest?.node, guest?.type, guest?.vmid])

  useEffect(() => {
    if (!guest) return
    const ctl = new AbortController()
    setPoints([])
    setWarnings([])
    setSelected(new Set())
    setTyped('')
    setResult(null)
    void load(ctl.signal)

    return () => ctl.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load])

  const left = remainingAfter(points, selected, guest?.name)
  const emptiesGuest = selected.size > 0 && left === 0
  const busy = !!progress
  const hasOther = points.some(p => nameDiffers(p, guest?.name))

  const toggle = (id: string) => setSelected(prev => {
    const next = new Set(prev)
    if (!next.delete(id)) next.add(id)

    return next
  })

  const remove = async () => {
    const targets = points.filter(p => selected.has(p.id) && !blockedReason(p, rights))
    const failures: string[] = []
    let ok = 0
    // 하나씩: PBS 는 같은 그룹을 동시에 지우면 잠금으로 실패함
    for (const [i, p] of targets.entries()) {
      setProgress({ at: i + 1, of: targets.length })
      const url = deleteUrl(p, connId)
      try {
        const res = url ? await fetch(url, { method: 'DELETE' }) : null
        if (res?.ok) ok++
        else failures.push(`${formatDateTime(p.backupTime * 1000, locale)}: ${(await res?.json().catch(() => null))?.error || `HTTP ${res?.status ?? '—'}`}`)
      } catch (e) {
        failures.push(`${formatDateTime(p.backupTime * 1000, locale)}: ${(e as Error).message}`)
      }
    }
    setProgress(null)
    setSelected(new Set())
    setTyped('')
    setResult({ ok, failures })
    if (ok) onDeleted?.()
    await load()
  }

  const stateOf = (p: RestorePoint) => {
    const blocked = blockedReason(p, rights)

    return (
      <Box sx={{ display: 'flex', gap: 0.5, flexWrap: 'wrap' }}>
        {blocked && <Chip size='small' color={blocked === 'protected' ? 'warning' : 'default'} variant='outlined' label={L[blocked]} />}
        {p.verified && <Chip size='small' color='success' variant='outlined' label={L.verified} />}
        {nameDiffers(p, guest?.name) && <Chip size='small' color='warning' label={L.other(p.vmName || '')} />}
      </Box>
    )
  }

  return (
    <Dialog open={!!guest} onClose={busy ? undefined : onClose} maxWidth='md' fullWidth>
      <AppDialogTitle onClose={busy ? undefined : onClose} icon={<i className='ri-delete-bin-5-line' />}>
        {L.title} — {vmid}{guest?.name ? ` · ${guest.name}` : ''}
      </AppDialogTitle>
      <DialogContent>
        <Box sx={{ height: 4, mb: 1 }}>{(loading || busy) && <LinearProgress />}</Box>
        {error && <Alert severity='error' sx={{ mb: 1.5 }}>{error}</Alert>}
        {warnings.length > 0 && <Alert severity='warning' sx={{ mb: 1.5 }}>{L.partial}: {warnings.join(', ')}</Alert>}
        {result && (
          <Alert severity={result.failures.length ? 'warning' : 'success'} sx={{ mb: 1.5 }}>
            {result.ok > 0 && L.done(result.ok)} {result.failures.length > 0 && L.failed(result.failures.length)}
            {result.failures.map(f => <Typography key={f} variant='caption' component='p'>{f}</Typography>)}
          </Alert>
        )}
        {hasOther && <Alert severity='info' variant='outlined' sx={{ mb: 1.5 }}>{L.otherHint}</Alert>}
        {!loading && !error && points.length === 0 && <Typography sx={{ color: 'text.secondary', py: 3, textAlign: 'center' }}>{L.none}</Typography>}
        {points.length > 0 && (
          <>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1, flexWrap: 'wrap' }}>
              <Typography variant='body2'>{L.keep}</Typography>
              <TextField
                size='small' type='number' value={keep} disabled={busy} onChange={e => setKeep(e.target.value)} sx={{ width: 80 }}
                slotProps={{ htmlInput: { min: 1, 'aria-label': L.keep } }}
              />
              <Button size='small' variant='outlined' disabled={busy} onClick={() => setSelected(new Set(pickAllButNewest(points, Number.parseInt(keep, 10) || 1, rights, guest?.name)))}>
                {L.keepUnit}
              </Button>
              <Button size='small' disabled={busy || selected.size === 0} onClick={() => setSelected(new Set())}>{L.clear}</Button>
            </Box>
            <TableContainer sx={{ maxHeight: 380, border: 1, borderColor: 'divider', borderRadius: 1 }}>
              <Table size='small' stickyHeader aria-label={L.title}>
                <TableHead>
                  <TableRow>
                    <TableCell padding='checkbox' />
                    <TableCell>{L.when}</TableCell>
                    <TableCell>{L.place}</TableCell>
                    <TableCell align='right'>{L.size}</TableCell>
                    <TableCell>{L.state}</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {points.map(p => (
                    <TableRow key={p.id} hover selected={selected.has(p.id)}>
                      <TableCell padding='checkbox'>
                        <Checkbox
                          size='small' checked={selected.has(p.id)} disabled={busy || !!blockedReason(p, rights)} onChange={() => toggle(p.id)}
                          slotProps={{ input: { 'aria-label': `${formatDateTime(p.backupTime * 1000, locale)} ${placeLabel(p)}` } }}
                        />
                      </TableCell>
                      <TableCell sx={{ whiteSpace: 'nowrap' }}>{formatDateTime(p.backupTime * 1000, locale)}</TableCell>
                      <TableCell>{placeLabel(p)}</TableCell>
                      <TableCell align='right' sx={{ whiteSpace: 'nowrap' }}>{formatBytes(p.size || 0)}</TableCell>
                      <TableCell>{stateOf(p)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          </>
        )}
        {selected.size > 0 && (
          <Box sx={{ mt: 1.5 }}>
            <Typography variant='body2' sx={{ fontWeight: 600 }}>{L.summary(selected.size, left)}</Typography>
            <Typography variant='caption' component='p' sx={{ color: 'text.secondary' }}>
              {L.irreversible} {points.some(p => p.source === 'pbs' && selected.has(p.id)) && L.space}
            </Typography>
            {emptiesGuest && (
              <Alert severity='error' sx={{ mt: 1 }}>
                {L.last}
                <TextField size='small' fullWidth sx={{ mt: 1 }} label={L.typeId(vmid)} value={typed} disabled={busy} onChange={e => setTyped(e.target.value)} />
              </Alert>
            )}
          </Box>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>{L.close}</Button>
        <Button
          color='error' variant='contained' onClick={remove}
          disabled={busy || loading || selected.size === 0 || (emptiesGuest && typed.trim() !== vmid)}
        >
          {progress ? L.running(progress.at, progress.of) : L.remove(selected.size)}
        </Button>
      </DialogActions>
    </Dialog>
  )
}

/** 버튼 + 창. 지울 권한이 하나도 없으면 버튼을 보이지 않음 */
export default function MoaviBackupCleanupButton({ guest, onDeleted }: { guest: CleanupGuest; onDeleted?: () => void }) {
  const L = T[useLocale() === 'en' ? 'en' : 'ko']
  const { hasPermission } = useRBAC()
  const [open, setOpen] = useState(false)
  if (!hasPermission('backup.delete') && !hasPermission('storage.delete')) return null

  return (
    <>
      <Button size='small' variant='outlined' startIcon={<i className='ri-delete-bin-5-line' />} onClick={() => setOpen(true)} sx={{ whiteSpace: 'nowrap' }}>
        {L.open}
      </Button>
      <MoaviBackupCleanupDialog guest={open ? guest : null} onClose={() => setOpen(false)} onDeleted={onDeleted} />
    </>
  )
}
