import { describe, expect, it } from 'vitest'

import { hvKindName } from './kindName'

const c = (type: string, product: string) => ({ type, monitor: { hosts: [{ product }] } })

describe('hvKindName', () => {
  it('tells Citrix XenServer from XCP-ng by what the host reports', () => {
    expect(hvKindName(c('xcpng', 'XenServer 7.1.0 build-137272c'))).toBe('Citrix XenServer')
    expect(hvKindName(c('xcpng', 'Citrix Hypervisor 8.2.1'))).toBe('Citrix XenServer')
    expect(hvKindName(c('xcpng', 'XCP-ng 8.3.0 build-cloud'))).toBe('XCP-ng')
  })
  it('names the others by type, also when the host cannot be read', () => {
    expect(hvKindName(c('vmware', 'VMware ESXi 7.0.3'))).toBe('VMware')
    expect(hvKindName({ type: 'hyperv' })).toBe('Hyper-V')
    expect(hvKindName({ type: 'xcpng', monitor: null })).toBe('XCP-ng')
  })
})
