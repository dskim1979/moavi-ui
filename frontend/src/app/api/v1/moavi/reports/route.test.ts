/**
 * One audit row per report request: the engine writes it once its report
 * module answered; the route only records what ended before reaching it.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const m = vi.hoisted(() => ({ audit: vi.fn(), relay: vi.fn(), check: vi.fn() }))

vi.mock('@/lib/audit', () => ({ audit: m.audit }))
vi.mock('@/lib/changes/poke', () => ({ pokeChanges: vi.fn() }))
vi.mock('next-auth', () => ({ getServerSession: vi.fn(async () => ({ user: { id: 'u1', tenantId: 'default' } })) }))
vi.mock('@/lib/auth/config', () => ({ authOptions: {} }))
vi.mock('@/lib/rbac', () => ({
  checkPermission: m.check,
  filterNodesByPermission: vi.fn(async (_u: string, n: unknown[]) => n),
  filterVmsByPermission: vi.fn(async (_u: string, v: unknown[]) => v),
  PERMISSIONS: { REPORTS_VIEW: 'reports.view', NODE_VIEW: 'node.view', VM_VIEW: 'vm.view' },
}))
vi.mock('@/lib/moavi/scope', () => ({
  allowedConnections: vi.fn(async () => []),
  connMeta: (c: unknown) => c,
  reportHardware: vi.fn(async () => null),
}))
vi.mock('@/lib/moavi/engineProxy', () => ({ engineRelayBuffered: m.relay }))

import { POST } from './route'

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

function post() {
  return POST(new NextRequest('http://test.local/api/v1/moavi/reports', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ type: 'sizing', from: '2026-12-01', to: '2026-12-24', format: 'pdf' }),
  }))
}

beforeEach(() => {
  vi.clearAllMocks()
  m.check.mockResolvedValue(null)
})

describe('POST /api/v1/moavi/reports audit', () => {
  it('leaves the row to the engine when the report was made', async () => {
    m.relay.mockResolvedValueOnce(json({ type: 'sizing', nodes: [], vms: [] })).mockResolvedValueOnce(new Response('pdf', { status: 200 }))

    expect((await post()).status).toBe(200)
    expect(m.audit).not.toHaveBeenCalled()
  })

  it('leaves the row to the engine when its report module refused the period', async () => {
    m.relay.mockResolvedValueOnce(json({ error: 'bad period' }, 400))

    expect((await post()).status).toBe(400)
    expect(m.audit).not.toHaveBeenCalled()
  })

  it('records one failure when the engine refused before its report module (license)', async () => {
    m.relay.mockResolvedValueOnce(json({ error: 'license', code: 'LICENSE_REQUIRED' }, 403))

    expect((await post()).status).toBe(403)
    expect(m.audit).toHaveBeenCalledTimes(1)
    expect(m.audit.mock.calls[0][0]).toMatchObject({ category: 'system', resourceType: 'moavi_report', status: 'failure' })
  })

  it('records one failure when the permission check refused', async () => {
    m.check.mockResolvedValueOnce(json({ error: 'forbidden' }, 403))

    expect((await post()).status).toBe(403)
    expect(m.audit).toHaveBeenCalledTimes(1)
    expect(m.relay).not.toHaveBeenCalled()
  })
})
