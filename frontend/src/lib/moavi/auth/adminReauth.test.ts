// MOAVI: 관리 작업 재인증 (TTA-26-03298 3차 결함 6)
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.unmock('@/lib/moavi/auth/adminReauth')

const h = vi.hoisted(() => ({
  principal: null as any,
  user: null as any,
  passwordOk: true,
  totpOk: true,
  throttle: 'pass' as 'pass' | 'throttled',
  audit: vi.fn(async () => {}),
  verifyReauth: vi.fn(),
}))

vi.mock('@/lib/auth/principal', () => ({ getPrincipal: async () => h.principal }))
vi.mock('@/lib/db/prisma', () => ({ prisma: { user: { findUnique: async () => h.user } } }))
vi.mock('@/lib/auth/password', () => ({ verifyPassword: async (p: string) => h.passwordOk && p !== '' }))
vi.mock('@/lib/auth/totpThrottle', () => ({
  withTotpThrottle: async (_u: string, _c: string, verify: () => Promise<boolean>) => {
    if (h.throttle === 'throttled') return 'throttled'
    return (await verify()) ? 'ok' : 'invalid'
  },
}))
vi.mock('@/lib/auth/totp-admin', () => ({ verifyReauthCredentials: (...a: any[]) => h.verifyReauth(...a) }))
vi.mock('@/lib/audit', () => ({ audit: h.audit }))

import { issueReauthTicket, requireAdminReauth, withoutReauth } from './adminReauth'

const session = (userId = 'admin-1') => ({ ok: true, principal: { kind: 'session', userId } })

beforeEach(() => {
  h.principal = session()
  h.user = { password: 'hash', totpEnabled: false }
  h.passwordOk = true
  h.throttle = 'pass'
  h.audit.mockClear()
  h.verifyReauth.mockReset()
})

async function ticketFor(body: any, now = 1_000_000) {
  const res = await issueReauthTicket(body, 'user_update', now)
  return { res, data: await res.json() }
}

describe('issueReauthTicket', () => {
  it('비밀번호가 맞으면 확인표를 줌', async () => {
    const { res, data } = await ticketFor({ password: 'pw' })
    expect(res.status).toBe(200)
    expect(typeof data.ticket).toBe('string')
    expect(data.ticket.length).toBeGreaterThan(30)
    expect(data.expiresIn).toBe(60)
  })

  it('비밀번호가 없거나 틀리면 403 E_REAUTH, 틀린 것은 감사에 reauth_failed (비밀번호는 남기지 않음)', async () => {
    expect((await ticketFor({})).res.status).toBe(403)
    h.audit.mockClear()
    h.passwordOk = false
    const { res, data } = await ticketFor({ password: 'wrong' })
    expect(res.status).toBe(403)
    expect(data).toMatchObject({ code: 'E_REAUTH', totp: false })
    expect(h.audit).toHaveBeenCalledOnce()
    const entry = (h.audit.mock.calls[0] as any[])[0]
    expect(entry).toMatchObject({ action: 'reauth_failed', userId: 'admin-1', status: 'failure' })
    expect(JSON.stringify(entry)).not.toContain('wrong')
  })

  it('잠긴 동안은 맞는 비밀번호도 403, 감사는 throttle 쪽이 남김', async () => {
    h.throttle = 'throttled'
    expect((await ticketFor({ password: 'pw' })).res.status).toBe(403)
    expect(h.audit).not.toHaveBeenCalled()
  })

  it('2FA 계정은 verifyReauthCredentials 로 확인하고, 틀리면 totp: true', async () => {
    h.user = { password: 'hash', totpEnabled: true }
    h.verifyReauth.mockResolvedValueOnce(false)
    const { res, data } = await ticketFor({ password: 'pw' })
    expect(res.status).toBe(403)
    expect(data).toMatchObject({ code: 'E_REAUTH', totp: true })
    expect(h.verifyReauth).toHaveBeenCalledWith('admin-1', 'hash', { password: 'pw' }, 'user_update')
    h.verifyReauth.mockResolvedValueOnce(true)
    expect((await ticketFor({ password: 'pw', totpCode: '123456' })).res.status).toBe(200)
  })

  it('API 토큰 호출에는 주지 않음', async () => {
    h.principal = { ok: true, principal: { kind: 'token', userId: 'admin-1' } }
    expect((await ticketFor({ password: 'pw' })).res.status).toBe(400)
  })
})

describe('requireAdminReauth', () => {
  it('확인표 없이는 403 E_REAUTH', async () => {
    const res = await requireAdminReauth({}, 'user_update')
    expect(res?.status).toBe(403)
    expect(await res!.json()).toMatchObject({ code: 'E_REAUTH' })
    expect((await requireAdminReauth({ reauth: { ticket: 'made-up' } }, 'user_update'))?.status).toBe(403)
  })

  it('받은 확인표는 60초 동안 그 계정에만 맞음 (저장 한 번의 요청 여럿)', async () => {
    const { data } = await ticketFor({ password: 'pw' }, 1_000_000)
    const body = { reauth: { ticket: data.ticket } }
    expect(await requireAdminReauth(body, 'role_unassign', 1_000_000 + 1000)).toBeNull()
    expect(await requireAdminReauth(body, 'role_assign', 1_000_000 + 2000)).toBeNull()
    expect((await requireAdminReauth(body, 'role_assign', 1_000_000 + 60_000))?.status).toBe(403)
    h.principal = session('someone-else')
    expect((await requireAdminReauth(body, 'role_assign', 1_000_000 + 1000))?.status).toBe(403)
  })

  it('API 토큰 호출과 SSO 전용 계정은 묻지 않음', async () => {
    h.principal = { ok: true, principal: { kind: 'token', userId: 'admin-1' } }
    expect(await requireAdminReauth({}, 'user_update')).toBeNull()
    h.principal = session()
    h.user = { password: null, totpEnabled: false }
    expect(await requireAdminReauth({}, 'user_update')).toBeNull()
  })
})

describe('withoutReauth', () => {
  it('reauth 만 빼고 나머지는 그대로', () => {
    expect(withoutReauth({ name: 'a', enabled: false, reauth: { ticket: 'x' } })).toEqual({ name: 'a', enabled: false })
  })
})
