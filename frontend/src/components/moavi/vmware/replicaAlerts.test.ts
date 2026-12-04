// MOAVI: 복제 경보 — 같은 VM 을 새로 복제했으면 예전 실패는 띄우지 않음
import { describe, expect, it } from 'vitest'

import { replicaAlertRows } from './replicaAlerts'

const base = { sourceConnectionId: 'c1', sourceVmId: 'vm-1', targetNode: 'pve01', targetVmid: 109, targetConnectionId: 't1', lastError: 'boom', lastErrorAt: null, lastSyncAt: null, nextRunAt: null, hasCopy: false }

describe('replicaAlertRows', () => {
  it('drops an old failure once the same VM has a newer replica', () => {
    const rows = replicaAlertRows([
      { ...base, id: 'old', status: 'failed', startedAt: '2026-12-04T08:00:00Z' },
      { ...base, id: 'new', status: 'delta_sync', lastError: null, hasCopy: true, startedAt: '2026-12-04T10:00:00Z' },
    ])
    expect(rows).toEqual([])
  })

  it('keeps the failure when it is the latest replica of that VM', () => {
    const rows = replicaAlertRows([
      { ...base, id: 'old', status: 'failed', startedAt: '2026-12-04T08:00:00Z' },
      { ...base, id: 'other', sourceVmId: 'vm-2', status: 'delta_sync', lastError: null, startedAt: '2026-12-04T10:00:00Z' },
    ])
    expect(rows.map(r => r.id)).toEqual(['rep-old'])
  })
})
