import { describe, expect, it } from 'vitest'

import { createParams, effective, isNetworkCidr, sdnItemSchema, updateParams } from './sdnEdit'

const parse = (v: object) => sdnItemSchema.safeParse(v)
const obj = (p: URLSearchParams) => Object.fromEntries(p)

describe('SDN edit', () => {
  it('asks for what each zone type needs', () => {
    expect(parse({ kind: 'zone', id: 'prod', type: 'vlan' }).success).toBe(false)
    expect(parse({ kind: 'zone', id: 'prod', type: 'vlan', bridge: 'vmbr0' }).success).toBe(true)
    expect(parse({ kind: 'zone', id: 'prod', type: 'vxlan', peers: ['10.0.0.1', 'x,y'] }).success).toBe(false)
    expect(parse({ kind: 'zone', id: 'toolongname', type: 'simple' }).success).toBe(false)
    expect(parse({ kind: 'zone', id: '../x', type: 'simple' }).success).toBe(false)
  })

  it('checks a subnet and that its addresses are inside', () => {
    expect([isNetworkCidr('10.0.10.0/24'), isNetworkCidr('10.0.10.5/24'), isNetworkCidr('10.0.10.0/33'), isNetworkCidr('fd00::/64'), isNetworkCidr('abc/24')]).toEqual([true, false, false, true, false])
    const s = { kind: 'subnet', vnet: 'web', cidr: '10.0.10.0/24' }
    expect(parse({ ...s, gateway: '10.0.10.1', dhcpStart: '10.0.10.50', dhcpEnd: '10.0.10.99' }).success).toBe(true)
    expect(parse({ ...s, gateway: '10.0.11.1' }).success).toBe(false)
    expect(parse({ ...s, dhcpStart: '10.0.10.99', dhcpEnd: '10.0.10.50' }).success).toBe(false)
    expect(parse({ ...s, dhcpStart: '10.0.10.50' }).success).toBe(false)
  })

  it('sends only the values of the chosen type', () => {
    expect(obj(createParams({ kind: 'zone', id: 'prod', type: 'vlan', bridge: 'vmbr0', peers: ['10.0.0.1'], mtu: 1450 }))).toEqual({ zone: 'prod', type: 'vlan', bridge: 'vmbr0', mtu: '1450' })
    expect(obj(createParams({ kind: 'subnet', vnet: 'web', cidr: '10.0.10.0/24', dhcpStart: '10.0.10.50', dhcpEnd: '10.0.10.99' })))
      .toEqual({ subnet: '10.0.10.0/24', type: 'subnet', 'dhcp-range': 'start-address=10.0.10.50,end-address=10.0.10.99' })
  })

  it('clears only what is set now', () => {
    expect(obj(updateParams({ kind: 'vnet', id: 'web', zone: 'prod', tag: 10 }, { vnet: 'web', alias: 'old', tag: 9 }))).toEqual({ zone: 'prod', tag: '10', delete: 'alias' })
  })

  it('shows the pending values, without the ones being removed', () => {
    expect(effective({ vnet: 'web', tag: 9, alias: 'old', state: 'changed', pending: { tag: 10, alias: 'deleted' } })).toEqual({ vnet: 'web', tag: 10, state: 'changed' })
  })
})
