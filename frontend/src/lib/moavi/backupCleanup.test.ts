import { describe, expect, it } from 'vitest'

import { blockedReason, deleteUrl, pickAllButNewest, remainingAfter, type CleanupRights, type RestorePoint } from './backupCleanup'

const pbs = (t: number, extra: Partial<RestorePoint> = {}): RestorePoint => ({
  id: `ds/vm/100/${t}`, source: 'pbs', backupTime: t, pbsId: 'p1', datastore: 'ds', namespace: '', vmName: 'web', ...extra,
})
const dump = (t: number, extra: Partial<RestorePoint> = {}): RestorePoint => ({
  id: `n1/local:backup/${t}`, source: 'vzdump', backupTime: t, node: 'n1', storage: 'local', volid: `local:backup/${t}.vma.zst`, vmName: 'web', ...extra,
})
const all: CleanupRights = { pbs: true, storage: () => true }

describe('restore point cleanup', () => {
  it('keeps the newest points of each place, not of the whole list', () => {
    const points = [pbs(1), pbs(2), pbs(3), dump(10), dump(11)]
    expect(pickAllButNewest(points, 1, all).sort()).toEqual([dump(10).id, pbs(1).id, pbs(2).id].sort())
  })

  it('never empties a place, whatever the count asked', () => {
    expect(pickAllButNewest([pbs(1), pbs(2)], 0, all)).toEqual([pbs(1).id])
  })

  it('leaves out protected points and those the user may not delete', () => {
    const points = [pbs(1, { protected: true }), pbs(2), pbs(3), dump(1), dump(2)]
    expect(pickAllButNewest(points, 1, { pbs: true, storage: () => false })).toEqual([pbs(2).id])
    expect(blockedReason(points[0], all)).toBe('protected')
    expect(blockedReason(points[3], { pbs: true, storage: () => false })).toBe('permission')
  })

  it('does not pick or count a point that belongs to another guest of the same number', () => {
    const points = [pbs(5), pbs(1, { vmName: 'db' })]
    expect(pickAllButNewest(points, 1, all, 'web')).toEqual([])
    expect(remainingAfter(points, new Set([pbs(5).id]), 'web')).toBe(0)
  })

  it('addresses the existing routes, every part escaped', () => {
    expect(deleteUrl(pbs(1, { id: 'ds/team a/vm/100/1', namespace: 'team a' }), 'c1')).toBe('/api/v1/pbs/p1/backups/ds%2Fteam%20a%2Fvm%2F100%2F1?ns=team%20a')
    expect(deleteUrl(dump(1), 'c1')).toBe('/api/v1/connections/c1/nodes/n1/storage/local/content/local%3Abackup%2F1.vma.zst')
    expect(deleteUrl(dump(1, { volid: undefined }), 'c1')).toBeNull()
  })
})
