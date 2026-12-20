import { expect, it } from 'vitest'

import { hvKindName } from './kindName'

it('names each hypervisor kind; the XAPI kind is always Citrix XenServer', () => {
  expect(['vmware', 'hyperv', 'nutanix', 'xcpng'].map(type => hvKindName({ type }))).toEqual(['VMware', 'Hyper-V', 'Nutanix', 'Citrix XenServer'])
  expect(hvKindName({})).toBe('VMware')
})
