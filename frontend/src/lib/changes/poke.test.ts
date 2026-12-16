import { describe, expect, it } from 'vitest'

import { changePokeFor } from './poke'

describe('changePokeFor', () => {
  it('VM 방화벽', () => {
    expect(changePokeFor('/api/v1/firewall/vms/c1/pve1/qemu/102/rules/0', { connectionId: 'c1', node: 'pve1', vmType: 'qemu', vmid: '102', pos: '0' }, 'firewall'))
      .toEqual({ connectionId: 'c1', vmid: '102', firewall: true })
  })
  it('노드 방화벽', () => {
    expect(changePokeFor('/api/v1/firewall/nodes/c1/pve1', { connectionId: 'c1', node: 'pve1' }, 'firewall')).toEqual({ connectionId: 'c1', firewall: true })
  })
  it('게스트 설정 (연결 id 는 id)', () => {
    expect(changePokeFor('/api/v1/connections/c1/guests/qemu/pve1/102/config', { id: 'c1', type: 'qemu', node: 'pve1', vmid: '102' }, 'vm')).toEqual({ connectionId: 'c1', vmid: '102' })
  })
  it('방화벽도 게스트도 아니면 없음', () => {
    expect(changePokeFor('/api/v1/connections/c1/nodes/pve1/network', { id: 'c1', node: 'pve1' }, 'network')).toBeNull()
    expect(changePokeFor('/api/v1/alerts/rules/9', { id: '9' }, 'alert')).toBeNull()
  })
})
