import { Box } from '@mui/material'

import { storageTypeColor, storageTypeIcon } from '@/components/storage/StorageTypeIcon'
import type { StorageEngine } from '@/lib/orchestrator/site-recovery.types'

// Same vocabulary as the inventory and the deploy wizard: Ceph carries its
// product logo, every other storage type its glyph and colour from
// StorageTypeIcon, so ZFS looks the same here as in the storage views.
// MOAVI: 다른 하이퍼바이저 보호(사이트 복구)의 대상 저장소는 LVM·LVM-thin 등도 됨 — Ceph 가 아니면 그 종류의 그림
export default function EngineGlyph({ engine = 'rbd', size = 18 }: { engine?: StorageEngine | string; size?: number }) {
  const kind = engine === 'zfs' ? 'zfspool' : String(engine)
  return engine !== 'rbd'
    ? <Box component='i' role='img' aria-label={engine === 'zfs' ? 'ZFS' : kind} className={storageTypeIcon(kind)} sx={{ fontSize: size, width: size, height: size, color: storageTypeColor(kind), flexShrink: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }} />
    : <Box component='img' src='/images/ceph-logo.svg' alt='Ceph RBD' sx={{ width: size, height: size, flexShrink: 0 }} />
}
