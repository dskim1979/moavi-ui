import { describe, it, expect, vi, beforeEach } from 'vitest'

import { callRoute, readJson } from '@/__tests__/setup/route-test'

const m = vi.hoisted(() => ({
  remember: vi.fn(async () => {}),
  verifyCurrent: vi.fn(async () => true),
  throttle: vi.fn(async (_u: string, _c: string, verify: () => Promise<boolean>) => ((await verify()) ? 'ok' : 'invalid')),
}))

const {
  getServerSessionMock,
  checkPermissionMock,
  userFindUniqueMock,
  userTenantFindManyMock,
  rbacRoleFindUniqueMock,
  denyIfProtectedMock,
} = vi.hoisted(() => ({
  getServerSessionMock: vi.fn(),
  checkPermissionMock: vi.fn(),
  userFindUniqueMock: vi.fn(),
  userTenantFindManyMock: vi.fn(),
  rbacRoleFindUniqueMock: vi.fn(),
  denyIfProtectedMock: vi.fn(),
}))

// API token guard: pass-through, these tests drive the session path (token
// paths: routeGuard.test.ts, tenancyTokenScope.test.ts).
vi.mock("@/lib/api-tokens/routeGuard", () => ({ withPublicApiGuard: (_entryId: string, handler: any) => handler }))
vi.mock("@/lib/auth/actingUser", async () => (await import("@/__tests__/fixtures/actingUserFromNextAuth")).actingUserFromNextAuth())
vi.mock('next-auth', () => ({ getServerSession: getServerSessionMock }))
vi.mock('@/lib/auth/config', () => ({ authOptions: {} }))
vi.mock('@/lib/auth/password', () => ({ hashPassword: vi.fn(async () => 'hashed') }))
// MOAVI: 국가용 비밀번호 규칙은 lib/moavi/auth/national.test.ts 에서 시험 — 여기서는 9자 미만만 거절
vi.mock("@/lib/auth/totpThrottle", () => ({ withTotpThrottle: m.throttle }))
vi.mock("@/lib/moavi/auth/national", () => ({
  newPasswordError: async ({ password }: any) => (String(password).length < 9 ? "비밀번호 규칙: 9자 이상" : null),
  rememberCurrentPassword: m.remember,
  verifyCurrentPassword: m.verifyCurrent,
  applyNationalDefaults: async () => {},
}))
vi.mock('@/lib/audit', () => ({ audit: vi.fn() }))
vi.mock('@/lib/db/prisma', () => ({
  prisma: {
    user: { findUnique: userFindUniqueMock },
    userTenant: { findMany: userTenantFindManyMock },
    rbacRole: { findUnique: rbacRoleFindUniqueMock },
  },
}))
vi.mock('@/lib/rbac', () => ({
  checkPermission: checkPermissionMock,
  PERMISSIONS: { ADMIN_USERS: 'admin.users' },
  PROTECTED_ROLE_IDS: ['role_super_admin', 'role_provider_admin'],
  PROVIDER_ONLY_ROLE_IDS: ['role_operator'],
  isUserSuperAdmin: vi.fn(async () => false),
  isUserProtected: vi.fn(async () => false),
}))
vi.mock('@/lib/rbac/userTargetGuards', () => ({
  denyIfTargetIsProtectedAndCallerIsNot: denyIfProtectedMock,
  findUserInTenant: vi.fn(),
}))
vi.mock('@/lib/tenant', () => ({
  DEFAULT_TENANT_ID: 'default',
  getCurrentTenantId: async () => 'default',
  addUserToTenant: vi.fn(),
  removeUserFromTenant: vi.fn(),
  TenantMembershipError: class extends Error {},
}))

import { PATCH } from '../route'

const NOW = new Date('2026-10-01T00:00:00Z')
const SELF = {
  id: 'admin', email: 'admin@x', name: 'A', role: 'user', authProvider: 'credentials', enabled: true,
  lastLoginAt: null, createdAt: NOW, updatedAt: NOW, localLoginAllowed: false,
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  getServerSessionMock.mockResolvedValue({ user: { id: 'admin', email: 'admin@x' } })
  checkPermissionMock.mockResolvedValue(null)
  denyIfProtectedMock.mockResolvedValue(null)
  userFindUniqueMock.mockResolvedValue(SELF)
  userTenantFindManyMock.mockResolvedValue([{ tenantId: 'default' }])
})

const call = (body: Record<string, unknown>) => callRoute(PATCH as any, { method: 'PATCH', params: { id: 'admin' }, body })

describe('PATCH /users/[id] own password: current password check (MOAVI)', () => {
  it('runs the check under the 2FA re-auth throttle of the account', async () => {
    m.verifyCurrent.mockResolvedValueOnce(false)
    const res = await call({ password: 'longenoughpw1', currentPassword: 'wrong' })
    expect(res.status).toBe(400)
    expect((await readJson<any>(res)).code).toBe('E_CURRENT_PASSWORD')
    expect(m.throttle).toHaveBeenCalledWith('admin', 'reauth', expect.any(Function))
    expect(m.remember).not.toHaveBeenCalled()
  })

  it('while throttled, refuses with the same answer without checking the password', async () => {
    m.throttle.mockResolvedValueOnce('throttled' as any)
    const res = await call({ password: 'longenoughpw1', currentPassword: 'right' })
    expect(res.status).toBe(400)
    expect((await readJson<any>(res)).code).toBe('E_CURRENT_PASSWORD')
    expect(m.verifyCurrent).not.toHaveBeenCalled()
  })

  it('does not record the current password in the history when a later check refuses the request', async () => {
    const res = await call({ password: 'longenoughpw1', currentPassword: 'right', roleId: 'role_operator' })
    expect(res.status).toBeGreaterThanOrEqual(400)
    expect(m.remember).not.toHaveBeenCalled()
  })
})
