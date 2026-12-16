import { describe, expect, it } from 'vitest'

import { mapping, moveBlockers, moveParams, readContainer } from './containerMove'

const CONFIG = {
  hostname: 'web', rootfs: 'local-zfs:subvol-101-disk-0,size=8G', mp0: 'ceph:vm-101-disk-1,mp=/data,size=50G', mp1: '/mnt/share,mp=/share',
  net0: 'name=eth0,bridge=vmbr0,hwaddr=BC:24:11:00:00:01,type=veth', net1: 'name=eth1,bridge=vmbr5', dev0: '/dev/dri/renderD128',
}

describe('container move', () => {
  it('separates copied volumes from folders and devices of the server', () => {
    expect(readContainer(CONFIG)).toEqual({ storages: ['ceph', 'local-zfs'], bridges: ['vmbr0', 'vmbr5'], hostBound: ['dev0', 'mp1'], lock: null })
  })

  it('names everything that has to be cleared first', () => {
    const shape = { ...readContainer(CONFIG), lock: 'backup' }
    expect(moveBlockers({ shape, running: true, haManaged: true, replicated: true, snapshots: ['a'], inVdc: true }).map(b => b.code))
      .toEqual(['locked', 'hostBound', 'ha', 'replication', 'snapshots', 'vdc'])
    expect(moveBlockers({ shape: { storages: ['a'], bridges: [], hostBound: [], lock: null }, running: true, haManaged: false, replicated: false, snapshots: [], inVdc: false })).toEqual([])
  })

  it('maps each source, and refuses a missing or unknown target', () => {
    expect(mapping(['a', 'b'], { a: 'x', b: 'y' }, ['x', 'y'])).toBe('a:x,b:y')
    expect(mapping(['a', 'b'], { a: 'x' }, ['x', 'y'])).toBeNull()
    expect(mapping(['a'], { a: 'x,b:z' }, ['x'])).toBeNull()
    expect(mapping(['toString'], {}, ['x'])).toBeNull()
  })

  it('asks for a restart only when the container runs, and keeps the source unless told otherwise', () => {
    const choice = { storageMap: {}, bridgeMap: {}, targetVmid: 200, deleteSource: false }
    expect(Object.fromEntries(moveParams('e', 'a:x', 'b:y', { ...choice, running: false }))).toEqual({ 'target-endpoint': 'e', 'target-storage': 'a:x', 'target-bridge': 'b:y', 'target-vmid': '200' })
    const p = moveParams('e', 'a:x', 'b:y', { ...choice, running: true, deleteSource: true, bwlimitKib: 1024 })
    expect([p.get('restart'), p.get('delete'), p.get('bwlimit')]).toEqual(['1', '1', '1024'])
  })
})
