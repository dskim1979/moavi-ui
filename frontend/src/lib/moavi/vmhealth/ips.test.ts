// MOAVI 관제판 VM IP — 고르는 순서, 색인 읽기, 연결 오류
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/vmhealth/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { beforeEach, describe, expect, it, vi } from 'vitest'

const attach = vi.fn()
const getConn = vi.fn()

vi.mock('@/lib/inventory/guestIpIndex', () => ({ attachGuestIps: (...a: any[]) => attach(...a) }))
vi.mock('@/lib/connections/getConnection', () => ({ getConnectionById: (...a: any[]) => getConn(...a) }))

import { pickIp, resetVmHealthIpConnCache, vmHealthIps } from './ips'

beforeEach(() => {
  attach.mockReset()
  getConn.mockReset()
  resetVmHealthIpConnCache()
})

describe('pickIp', () => {
  it('prefers a fresh IPv4, then fresh IPv6, then the last known one marked stale', () => {
    expect(pickIp(['fe80::1', '10.0.0.5'], [])).toEqual({ ip: '10.0.0.5' })
    expect(pickIp(['2001:db8::5'], [])).toEqual({ ip: '2001:db8::5' })
    expect(pickIp(['10.0.0.9', '10.0.0.5'], ['10.0.0.9'])).toEqual({ ip: '10.0.0.5' })
    expect(pickIp(['10.0.0.9'], ['10.0.0.9'])).toEqual({ ip: '10.0.0.9', stale: true })
    expect(pickIp([], [])).toBeNull()
  })
})

describe('vmHealthIps', () => {
  const v = (o: any) => ({ connId: 'c1', vmid: 100, node: 'n1', type: 'qemu', state: 'running', agentOn: true, ...o })

  it('reads the shared index per connection with the whole guest list and running flags', async () => {
    getConn.mockResolvedValue({ id: 'c1' })
    attach.mockImplementation((_id: string, _conn: any, guests: any[]) => ({
      vms: guests.map(g => ({ ...g, ips: g.vmid === 100 ? ['10.1.1.10'] : [], staleIps: [] })),
      warming: false,
    }))
    const out = await vmHealthIps([v({}), v({ vmid: 101, state: 'admin-stop', agentOn: false })] as any, 'default')
    expect(out.get('c1:100')).toEqual({ ip: '10.1.1.10' })
    expect(out.has('c1:101')).toBe(false)
    const guests = attach.mock.calls[0][2]
    expect(guests.map((g: any) => [g.vmid, g.status, g.agentEnabled])).toEqual([[100, 'running', true], [101, 'stopped', false]])
  })

  it('keeps going when one connection fails', async () => {
    getConn.mockImplementation(async (id: string) => { if (id === 'bad') throw new Error('gone'); return { id } })
    attach.mockImplementation((_id: string, _c: any, guests: any[]) => ({ vms: guests.map(g => ({ ...g, ips: ['10.2.2.2'], staleIps: [] })), warming: false }))
    const out = await vmHealthIps([v({ connId: 'bad' }), v({ connId: 'ok', vmid: 7 })] as any)
    expect([...out.keys()]).toEqual(['ok:7'])
  })
})
