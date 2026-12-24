// 대기 서버 등록 — 토큰·IP 확인, 한 번만 내줌, 진행 알림
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({ rows: [] as any[], ip: '192.168.0.191' as string | null, exec: vi.fn(async (..._a: any[]) => 1), audit: vi.fn(async (..._a: any[]) => "a"), took: true }))
vi.mock('@/lib/db/prisma', () => ({
  prisma: {
    $queryRawUnsafe: async (q: string) => {
      if (q.includes('to_regclass')) return [{ ok: true }]
      if (q.includes('UPDATE moavi_ha_enroll e SET used_at')) return m.took ? [{ blob: 'mac.Y3Q=' }] : []
      if (q.includes('FROM moavi_ha_enroll WHERE token_hash')) return m.rows
      return []
    },
    $executeRawUnsafe: (...a: any[]) => m.exec(...a),
  },
}))
vi.mock('@/lib/audit', () => ({ audit: (...a: any[]) => m.audit(...a) }))
vi.mock('@/lib/moavi/auth/national', () => ({ clientIpOfHeaders: async () => m.ip }))

import { POST } from './route'

const T = 'a'.repeat(64)
const call = (body: any) => POST(new Request('http://x/api/v1/moavi/ha/enroll', { method: 'POST', body: JSON.stringify(body) }))
const row = (o: any = {}) => ({ id: 1, job_id: 9, peer: '192.168.0.191', blob: 'mac.Y3Q=', version: '1.1.0', expired: false, used_at: null, recent: false, fails: 0, ...o })

beforeEach(() => { m.rows = [row()]; m.ip = '192.168.0.191'; m.took = true })
afterEach(() => vi.clearAllMocks())

it('hands the encrypted bundle once to the registered standby IP', async () => {
  const r = await call({ token: T, op: 'fetch', version: '1.1.0' })
  expect(r.status).toBe(200)
  expect(await r.text()).toBe('MOAVI-HA-ENROLL 1\nversion 1.1.0\nblob mac.Y3Q=\n')
  expect(m.audit).toHaveBeenCalledWith(expect.objectContaining({ status: 'success', resourceName: '대기 서버가 등록 코드로 묶음을 받음' }))
})

it('refuses another IP, a used or expired code, a wrong token', async () => {
  m.ip = '192.168.0.50'
  expect((await call({ token: T, op: 'fetch' })).status).toBe(403)
  m.ip = '192.168.0.191'
  m.rows = [row({ used_at: new Date() })]
  expect((await call({ token: T, op: 'fetch' })).status).toBe(410)
  m.rows = [row({ expired: true })]
  expect((await call({ token: T, op: 'fetch' })).status).toBe(410)
  m.rows = [row({ fails: 5 })]
  expect((await call({ token: T, op: 'fetch' })).status).toBe(410)
  m.rows = []
  expect((await call({ token: T, op: 'fetch' })).status).toBe(403)
  expect(m.exec).toHaveBeenCalledWith(expect.stringContaining('fails = fails + 1'))
  expect((await call({ token: 'x', op: 'fetch' })).status).toBe(400)
})

it('refuses a standby of another version before using up the code', async () => {
  const r = await call({ token: T, op: 'fetch', version: '1.0.9' })
  expect(r.status).toBe(409)
  expect((await r.json()).error).toContain('코드는 아직 쓰지 않았습니다')
  expect(m.audit).toHaveBeenCalledWith(expect.objectContaining({ status: 'failure', details: expect.objectContaining({ reason: 'version' }) }))
  // 같은 코드로 같은 버전이면 그대로 받음 (쓴 표시를 하지 않았음)
  expect((await call({ token: T, op: 'fetch', version: '1.1.0' })).status).toBe(200)
})

it('a second fetch racing the first gets nothing', async () => {
  m.took = false
  expect((await call({ token: T, op: 'fetch' })).status).toBe(410)
})

it('records progress only after the bundle was taken', async () => {
  expect((await call({ token: T, op: 'progress', text: 'x' })).status).toBe(410)
  m.rows = [row({ used_at: new Date(), recent: true })]
  expect((await call({ token: T, op: 'done', text: '대기 서버 구성 완료' })).status).toBe(200)
  expect(m.exec).toHaveBeenCalledWith(expect.stringContaining('SET progress'), 1, '대기 서버 구성 완료', true)
})
