import { beforeEach, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({ tenant: 'default', saved: null as any, audit: vi.fn(async () => {}) }))
vi.mock('@/lib/audit/withAudit', () => ({ withAudit: (_o: unknown, h: unknown) => h }))
vi.mock('next-auth', () => ({ getServerSession: async () => ({ user: { id: 'u1' } }) }))
vi.mock('@/lib/auth/config', () => ({ authOptions: {} }))
vi.mock('@/lib/rbac', () => ({ checkPermission: async () => null, PERMISSIONS: { ADMIN_SETTINGS: 'admin.settings' } }))
vi.mock('@/lib/db/settings', () => ({ getSetting: async () => ({ hidden: [] }), setSetting: async (_k: string, _t: string, v: any) => { m.saved = v } }))
vi.mock('@/lib/tenant', () => ({ DEFAULT_TENANT_ID: 'default', getCurrentTenantId: async () => m.tenant }))
vi.mock('@/lib/audit', () => ({ audit: m.audit }))

import { NextRequest } from 'next/server'

import { POST, PUT } from './route'

const verify = (key: string) => POST(new NextRequest('http://x/api/v1/moavi/menu-visibility?action=verify', { method: 'POST', body: JSON.stringify({ key }) }))
const save = (key: string, hidden: string[]) => PUT(new NextRequest('http://x/api/v1/moavi/menu-visibility', { method: 'PUT', body: JSON.stringify({ key, hidden }) }))

beforeEach(() => {
  m.tenant = 'default'
  m.saved = null
  delete process.env.MOAVI_MENU_KEY
  ;(globalThis as any).__moaviMenuKeyFailures?.clear()
})

it('a tenant administrator cannot change the menus of every tenant', async () => {
  m.tenant = 'tenant-a'
  process.env.MOAVI_MENU_KEY = 'k1'
  const res = await save('k1', ['/x'])
  expect(res.status).toBe(403)
  expect((await res.json()).code).toBe('PROVIDER_TENANT_ONLY')
  expect(m.saved).toBeNull()
  expect((await verify('k1')).status).toBe(403)
})

it('the provider tenant saves with the right key', async () => {
  process.env.MOAVI_MENU_KEY = 'k1'
  expect((await save('k1', ['/x'])).status).toBe(200)
  expect(m.saved).toEqual({ hidden: ['/x'] })
})

it('stops checking the key after 5 wrong tries, even when the right one comes next', async () => {
  process.env.MOAVI_MENU_KEY = 'k1'
  for (let i = 0; i < 5; i++) expect((await verify('nope')).status).toBe(403)
  const res = await verify('k1')
  expect(res.status).toBe(429)
  expect((await res.json()).error).toContain('15분')
})

it('a right key clears the count of earlier wrong ones', async () => {
  process.env.MOAVI_MENU_KEY = 'k1'
  for (let i = 0; i < 4; i++) await verify('nope')
  expect((await verify('k1')).status).toBe(200)
  for (let i = 0; i < 4; i++) await verify('nope')
  expect((await verify('k1')).status).toBe(200)
})
