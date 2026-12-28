// MOAVI: 초대 수락 · 비밀번호 재설정 링크 (TTA-26-03298 3차 결함 2 · 11)
import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  link: null as any,
  user: null as any,
  consumed: true,
  pwError: null as string | null,
  updates: [] as any[],
  revoked: [] as string[],
  audits: [] as any[],
  remembered: [] as string[],
}))

vi.mock('@/lib/db/prisma', () => ({
  prisma: { user: { findUnique: vi.fn(async () => h.user), update: vi.fn(async (a: any) => { h.updates.push(a); return a }) } },
}))
vi.mock('@/lib/auth/password', () => ({ hashPassword: vi.fn(async (p: string) => `hashed:${p}`) }))
vi.mock('@/lib/auth/localLogin', () => ({ isExternalProvider: (p: string) => p === 'oidc' || p === 'ldap' }))
vi.mock('@/lib/moavi/auth/national', () => ({
  newPasswordError: vi.fn(async () => h.pwError),
  rememberCurrentPassword: vi.fn(async (id: string) => { h.remembered.push(id) }),
}))
vi.mock('@/lib/moavi/auth/emailLinks', () => ({
  lookupEmailLink: vi.fn(async () => h.link ?? { ok: false, reason: 'invalid' }),
  consumeEmailLink: vi.fn(async () => h.consumed),
  deleteEmailLinks: vi.fn(async () => {}),
}))
vi.mock('@/lib/auth/sessions', () => ({ revokeAllSessions: vi.fn(async (id: string) => { h.revoked.push(id); return 1 }) }))
vi.mock('@/lib/audit', () => ({ audit: vi.fn(async (e: any) => { h.audits.push(e); return 'a' }) }))

import { GET, POST } from './route'

const post = (body: any, ip = '10.0.0.1') => POST(new Request('http://x/api/v1/moavi/auth/email-link', { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': ip }, body: JSON.stringify(body) }))
const TOKEN = 'a'.repeat(43)

beforeEach(() => {
  h.link = { ok: true, kind: 'invite', userId: 'u1', email: 'kim@example.com', expiresAt: new Date(Date.now() + 3600_000), key: 'moavi_email_link:invite:u1' }
  h.user = { id: 'u1', email: 'kim@example.com', password: null, authProvider: 'credentials', enabled: true, serviceAccount: false }
  h.consumed = true
  h.pwError = null
  h.updates = []; h.revoked = []; h.audits = []; h.remembered = []
})

describe('GET /api/v1/moavi/auth/email-link', () => {
  it('says which link it is without using it', async () => {
    const res = await GET(new Request(`http://x/api/v1/moavi/auth/email-link?token=${TOKEN}`))
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ ok: true, kind: 'invite', email: 'kim@example.com' })
  })
  it('refuses an invitation once the password is already set', async () => {
    h.user.password = 'hash'
    const res = await GET(new Request(`http://x/api/v1/moavi/auth/email-link?token=${TOKEN}`))
    expect(res.status).toBe(400)
  })
})

describe('POST /api/v1/moavi/auth/email-link', () => {
  it('accepts an invitation: sets the password and name, audited, link used', async () => {
    const res = await post({ token: TOKEN, password: 'Str0ng!Pass', name: '김사용' })
    expect(res.status).toBe(200)
    expect(h.updates[0].data).toMatchObject({ password: 'hashed:Str0ng!Pass', name: '김사용' })
    expect(h.audits[0]).toMatchObject({ action: 'invite_accepted', status: 'success' })
    expect(JSON.stringify(h.audits)).not.toContain('Str0ng!Pass')
  })

  it('reset: keeps the old password in history, ends every session', async () => {
    h.link = { ...h.link, kind: 'reset', key: 'moavi_email_link:reset:u1' }
    h.user.password = 'old-hash'
    const res = await post({ token: TOKEN, password: 'N3w!Password' })
    expect(res.status).toBe(200)
    expect(h.remembered).toEqual(['u1'])
    expect(h.revoked).toEqual(['u1'])
    expect(h.updates[0].data.name).toBeUndefined()
    expect(h.audits[0]).toMatchObject({ action: 'password_reset_by_link', status: 'success' })
  })

  it('a password against the policy is refused and the link stays usable', async () => {
    h.pwError = '9자 이상'
    const res = await post({ token: TOKEN, password: 'short' })
    expect(res.status).toBe(400)
    expect((await res.json()).reason).toBe('password')
    expect(h.updates).toHaveLength(0)
  })

  it('a link used at the same time by another request saves nothing', async () => {
    h.consumed = false
    const res = await post({ token: TOKEN, password: 'Str0ng!Pass' })
    expect(res.status).toBe(400)
    expect(h.updates).toHaveLength(0)
  })

  it('throttles an address that keeps trying wrong links', async () => {
    h.link = null
    let last: Response | null = null
    for (let i = 0; i < 21; i++) last = await post({ token: TOKEN, password: 'x' }, '10.9.9.9')
    expect(last!.status).toBe(429)
  })

  it('refuses a disabled account', async () => {
    h.user.enabled = false
    const res = await post({ token: TOKEN, password: 'Str0ng!Pass' })
    expect(res.status).toBe(400)
    expect(h.updates).toHaveLength(0)
  })
})
