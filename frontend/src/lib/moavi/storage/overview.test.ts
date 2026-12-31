import { describe, expect, it } from 'vitest'
import { aggregateStorage } from '@/lib/proxmox/storage'
import { collectStorageInfo, type StorageOverviewInfo } from './observations'
import { overviewRows, summarize, visibleRows } from './overview'

const GiB = 2 ** 30
const nodes = ['fc-01', 'fc-02', 'fc-03']
const target = 'iqn.2020-01.example:san'
const filter = { connId: '*', query: '', scope: 'all' as const, type: 'all', tenantIds: null }

function storage(storage: string, type: string, size: number, used: number, config = {}, connId = 'fc') {
  const resources = nodes.map(node => ({ type: 'storage', storage, node, maxdisk: size * GiB, disk: used * GiB }))
  const info = new Map<string, StorageOverviewInfo>()
  collectStorageInfo(info, connId, [...nodes.map(node => ({ type: 'node', node })), ...resources],
    new Map([[storage, { type, ...config }]]))
  const [row] = aggregateStorage(resources.map(r => ({
    ...r, type, used: r.disk, total: r.maxdisk, connId, connName: connId, ...config,
  })))
  return { ...row, overview: info.get(row.id)! }
}

const unmarked = () => storage('pure-iscsi-100g', 'lvm', 100, 71, { vgname: 'vg-pure', base: 'iscsitest02:0.0.2.disk' })
const fixture = () => [
  storage('kjh-sv-test', 'lvm', 1024, 942, { shared: 1, base: 'iscsi:0.0.0.disk' }),
  storage('san01', 'lvm', 200, 134, { shared: 1, base: 'iscsi-test:0.0.1.scsi-360014055da67a6945b74cdb9c27d4503' }),
  storage('tta-lvm', 'lvm', 100, 68, { shared: 1 }),
  unmarked(),
  ...['iscsi', 'iscsi-test', 'iscsitest02'].map(id => storage(id, 'iscsi', 0, 0, { target })),
  storage('nfs-a', 'nfs', 2 ** 25, 10), storage('nfs-b', 'nfs', 2 ** 26, 11),
  storage('local', 'dir', 128, 30), storage('local-lvm', 'lvmthin', 512, 100, { vgname: 'pve' }),
]

describe('storage overview', () => {
  it('counts four shared LVMs once, hides paths, excludes only unlimited NFS and weights usage', () => {
    const data = fixture()
    const rows = overviewRows(data)
    expect(rows).toHaveLength(8)
    expect(summarize(rows)).toMatchObject({ shared: 6, local: 2, paths: 3, unlimited: 2,
      total: 3344 * GiB, used: 1605 * GiB, rate: 1605 / 3344 * 100 })
    expect(summarize(rows.filter(r => r.type === 'lvm')).total).toBe(1424 * GiB)
    expect(rows[3]).toMatchObject({ inferred: true, originalShared: false, total: 100 * GiB, used: 71 * GiB })
    expect(data[3]).toMatchObject({ shared: false, total: 300 * GiB })
    expect(rows[0].observations).toHaveLength(3)
    expect(data[0].nodeBreakdown).toHaveLength(1)
    expect(summarize(rows.filter(r => r.unlimited))).toMatchObject({ used: 0, total: 0, rate: null })
    expect(summarize(overviewRows([storage('big', 'rbd', 2 ** 25, 1)])).total).toBe(2 ** 55)
  })
  it('requires a complete, consistent node set and a nonempty VG', () => {
    for (const change of [
      (m: StorageOverviewInfo) => m.clusterNodes.pop(),
      (m: StorageOverviewInfo) => m.observations.pop(),
      (m: StorageOverviewInfo) => { m.observations[2].node = nodes[0] },
      (m: StorageOverviewInfo) => { m.observations[0].total++ },
      (m: StorageOverviewInfo) => { m.observations[0].vgname = 'different' },
      (m: StorageOverviewInfo) => { m.vgname = null },
      (m: StorageOverviewInfo) => { m.observations.forEach((o, i) => { o.wwid = 'device-' + i }) },
      (m: StorageOverviewInfo) => { m.observations.forEach((o, i) => { o.vgUuid = 'vg-' + i }) },
      (m: StorageOverviewInfo) => { m.clusterNodes = [] },
      (m: StorageOverviewInfo) => { m.observations.forEach(o => { o.total = 0 }) },
    ]) {
      const raw = unmarked()
      change(raw.overview)
      expect(overviewRows([raw])[0].shared).toBe(false)
    }
    expect(overviewRows([{ ...unmarked(), overview: undefined }])[0].shared).toBe(false)
  })
  it('matches exact base IDs within a connection, searchable even after hiding', () => {
    const rows = overviewRows([...fixture(), storage('iscsi2', 'iscsi', 0, 0),
      storage('iscsi', 'iscsi', 0, 0, {}, 'other'),
      storage('second', 'lvm', 1, 1, { shared: 1, base: 'iscsi:0.0.3.disk' })])
    expect(rows.filter(r => r.type === 'iscsi').map(r => r.id)).toEqual(['fc:iscsi2', 'other:iscsi'])
    expect(summarize(rows).paths).toBe(3)
    for (const query of ['iscsitest02', 'VG-PURE']) {
      expect(visibleRows(rows, { ...filter, query }).map(r => r.storage)).toEqual(['pure-iscsi-100g'])
    }
    expect(visibleRows(rows, { ...filter, query: 'fc-03' })).toHaveLength(rows.length)
    expect(visibleRows(rows, { ...filter, tenantIds: [] })).toHaveLength(0)
  })
  it('keeps each cluster row, chooses a stable WWID representative only in the filtered set', () => {
    const rows = overviewRows([...fixture(), storage('path', 'iscsi', 0, 0, {}, 'z'),
      storage('shelf', 'lvm', 200, 110, { shared: 1, base: 'path:0.0.9.dm-uuid-mpath-360014055DA67A6945B74CDB9C27D4503' }, 'z')])
    expect(summarize(rows).duplicates.get('z:shelf')?.id).toBe('fc:san01')
    expect(summarize(rows.reverse()).total).toBe(3344 * GiB)
    expect(summarize(visibleRows(rows, { ...filter, connId: 'z' }))).toMatchObject({ total: 200 * GiB, used: 110 * GiB })
  })
  it('does not join conflicting WWIDs through an ambiguous target and LUN', () => {
    const pair = (id: string, device: string) => [
      storage('san', 'iscsi', 0, 0, { target }, id),
      storage('volume', 'lvm', 100, 50, { shared: 1, base: 'san:0.0.0.' + device }, id),
    ]
    const first = [...pair('a', 'scsi-360014055da67a6945b74cdb9c27d4503'), ...pair('b', 'disk')]
    expect(summarize(overviewRows(first)).duplicates.size).toBe(1)
    const conflict = [...first, ...pair('c', 'scsi-360014055da67a6945b74cdb9c27d4504')]
    expect(summarize(overviewRows(conflict)).duplicates.size).toBe(0)
  })
  it('uses a confirmed IQN and LUN pair, never same name, portal or size alone', () => {
    const pair = (target: string, lun: number) => overviewRows([...fixture(),
      storage('path', 'iscsi', 0, 0, { target }, 'z'),
      storage('pure-iscsi-100g', 'lvm', 100, 71, { shared: 1, base: 'path:0.0.' + lun + '.disk' }, 'z')])
    expect(summarize(pair(target, 2)).duplicates.size).toBe(1)
    expect(summarize(pair('', 2)).duplicates.size).toBe(0)
    expect(summarize(pair(target, 3)).duplicates.size).toBe(0)
  })
  it('hides iSCSI connections that only carry LVM (content none) even without a base link', () => {
    // 153 FC-DC: LVM made on a multipath device has no `base`, the three iSCSI entries are content=none
    const rows = overviewRows([
      storage('tta-lvm', 'lvm', 100, 68, { shared: 1 }),
      ...['iscsi', 'iscsi-test', 'iscsitest02'].map(id => storage(id, 'iscsi', 0, 0, { target, content: 'none' })),
      storage('lun', 'iscsi', 0, 0, { target, content: 'images' }, 'other'),
    ].map(r => ({ ...r, content: r.type === 'iscsi' && r.connId === 'fc' ? ['none'] : r.type === 'iscsi' ? ['images'] : r.content })))
    expect(rows.map(r => r.id)).toEqual(['fc:tta-lvm', 'other:lun'])
    expect(summarize(rows).paths).toBe(3)
    expect(summarize(rows.filter(r => r.connId === 'other')).paths).toBe(0)
  })
})

