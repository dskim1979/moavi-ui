import { describe, expect, it } from 'vitest'

import { groupBackupMachines, sortMachineGroups } from './machineGroups'

const point = (backupId: string, vmName: string, datastore = 'ds1', backupTime = 1) =>
  ({ datastore, namespace: '', backupType: 'vm', backupId, vmName, backupTime })

// The grouped table pages by machine on the server: the sort must order every
// machine before the page is cut, not only the rows of the current page.
describe('sortMachineGroups', () => {
  const groups = groupBackupMachines([point('101', 'web'), point('205', 'app'), point('300', 'db', 'ds2')])

  it('orders all machines by the asked field and direction', () => {
    expect(sortMachineGroups(groups, 'backupId', 'desc').map(g => g.latest.backupId)).toEqual(['300', '205', '101'])
    expect(sortMachineGroups(groups, 'vmName', 'asc').map(g => g.vmName)).toEqual(['app', 'db', 'web'])
  })

  it('sorts by vDC through the bindings', () => {
    const bindings = [{ datastore: 'ds2', namespace: '', vdcName: 'A' }, { datastore: 'ds1', namespace: '', vdcName: 'B' }]
    expect(sortMachineGroups(groups, 'vdc', 'asc', bindings)[0].latest.backupId).toBe('300')
  })

  it('keeps the default order for an unknown or missing field', () => {
    expect(sortMachineGroups(groups, 'files', 'asc')).toBe(groups)
    expect(sortMachineGroups(groups, null, null)).toBe(groups)
  })
})
