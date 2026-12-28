// MOAVI 정책 및 경로 검색 계산
import { describe, expect, it } from 'vitest'

import type { MicrosegFlow, MicrosegZone } from '@/lib/microseg/types'

import { ipIn, parseService, pathCheck, portIn } from './pathCheck'

const zone = (id: string, o: Partial<MicrosegZone> = {}) => ({ id, name: id, state: 'enforce', egress_state: 'off', isolate_members: false, color: '#888', ...o } as MicrosegZone)
const flow = (src: string, dst: string, dport: string, o: Partial<MicrosegFlow> = {}) => ({ id: `${src}-${dst}-${dport}`, src_zone_id: src, dst_zone_id: dst, src_cidr: '', dst_cidr: '', proto: 'tcp', dport, comment: '', ...o } as MicrosegFlow)

describe('pathCheck', () => {
  it('reads services, addresses and port lists', () => {
    expect(parseService('tcp/5355')).toEqual({ proto: 'tcp', port: 5355 })
    expect(parseService('udp 53')).toEqual({ proto: 'udp', port: 53 })
    expect(parseService('443')).toEqual({ proto: 'tcp', port: 443 })
    expect(parseService('icmp')).toEqual({ proto: 'icmp', port: null })
    expect(parseService('tcp/99999')).toBeNull()
    expect(parseService('웹')).toBeNull()
    expect(ipIn('10.0.0.5', '10.0.0.0/24')).toBe(true)
    expect(ipIn('10.0.1.5', '10.0.0.0/24')).toBe(false)
    expect(ipIn('172.16.30.1', '172.16.30.1/32')).toBe(true)
    expect(portIn(8050, '8000:8100')).toBe(true)
    expect(portIn(443, '80,443')).toBe(true)
    expect(portIn(22, '80,443')).toBe(false)
    expect(portIn(22, '')).toBe(true)
  })

  it('allows by a matching flow, blocks an enforced zone, logs an observed one', () => {
    const zones = [zone('web'), zone('db'), zone('obs', { state: 'observe' }), zone('off', { state: 'disabled' })]
    const flows = [flow('web', 'db', '3306')]
    const svc = (port: number) => ({ proto: 'tcp', port })
    const ok = pathCheck({ zones, flows, src: { zoneId: 'web' }, dst: { zoneId: 'db' }, service: svc(3306) })
    expect(ok.verdict).toBe('pass')
    expect(ok.hops.map(h => [h.where, h.verdict])).toEqual([['out', 'pass'], ['in', 'allow']])
    expect(ok.hops[1].flow?.dport).toBe('3306')
    expect(pathCheck({ zones, flows, src: { zoneId: 'web' }, dst: { zoneId: 'db' }, service: svc(22) }).verdict).toBe('block')
    expect(pathCheck({ zones, flows, src: { zoneId: 'web' }, dst: { zoneId: 'obs' }, service: svc(22) }).verdict).toBe('would_block')
    expect(pathCheck({ zones, flows, src: { zoneId: 'web' }, dst: { zoneId: 'off' }, service: svc(22) }).verdict).toBe('pass')
  })

  it('checks the outbound of the source zone and an address source', () => {
    const zones = [zone('web', { egress_state: 'enforce' }), zone('db')]
    const flows = [flow('', 'db', '5432', { src_cidr: '10.9.0.0/16' })]
    const out = pathCheck({ zones, flows, src: { zoneId: 'web' }, dst: { zoneId: 'db' }, service: { proto: 'tcp', port: 5432 } })
    expect(out.hops[0]).toMatchObject({ where: 'out', state: 'enforce', verdict: 'block' })
    const addr = pathCheck({ zones, flows, src: { ip: '10.9.1.2' }, dst: { zoneId: 'db' }, service: { proto: 'tcp', port: 5432 } })
    expect(addr.verdict).toBe('pass')
    expect(pathCheck({ zones, flows, src: { ip: '10.8.1.2' }, dst: { zoneId: 'db' }, service: { proto: 'tcp', port: 5432 } }).verdict).toBe('block')
  })

  it('inside one zone, members isolation decides', () => {
    const zones = [zone('a', { isolate_members: true }), zone('b')]
    expect(pathCheck({ zones, flows: [], src: { zoneId: 'a' }, dst: { zoneId: 'a' }, service: { proto: 'tcp', port: 22 } }).hops).toEqual([{ where: 'members', zoneId: 'a', state: 'enforce', verdict: 'block' }])
    expect(pathCheck({ zones, flows: [], src: { zoneId: 'b' }, dst: { zoneId: 'b' }, service: { proto: 'tcp', port: 22 } }).verdict).toBe('pass')
  })
})
