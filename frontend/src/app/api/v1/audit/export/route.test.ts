import { beforeEach, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({ check: vi.fn(async () => null as any), audit: vi.fn(async () => 'id') }))
vi.mock('@/lib/audit/withAudit', () => ({ withAudit: (_o: unknown, h: unknown) => h }))
vi.mock('@/lib/rbac', () => ({ checkPermission: m.check, PERMISSIONS: { ADMIN_AUDIT: 'admin.audit' } }))
vi.mock('@/lib/audit', () => ({ audit: m.audit }))

import { POST } from './route'

const post = (body: unknown) => (POST as any)(new Request('http://x/api/v1/audit/export', { method: 'POST', body: JSON.stringify(body) }))
beforeEach(() => vi.clearAllMocks())

it('records the export with its row count and the known filters only', async () => {
  const res = await post({ rows: 1200, total: 1200, filters: { status: 'failure', endDate: '2026-12-24T05:30:59.999Z', evil: 'x' } })
  expect(res.status).toBe(200)
  expect(m.check).toHaveBeenCalledWith('admin.audit')
  expect(m.audit).toHaveBeenCalledWith(expect.objectContaining({
    action: 'export', category: 'security', resourceType: 'audit_log',
    details: { format: 'csv', rows: 1200, matched: 1200, filters: { status: 'failure', endDate: '2026-12-24T05:30:59.999Z' } },
  }))
})

it('needs the audit permission', async () => {
  m.check.mockResolvedValueOnce(new Response('{}', { status: 403 }))
  expect((await post({ rows: 1 })).status).toBe(403)
  expect(m.audit).not.toHaveBeenCalled()
})
