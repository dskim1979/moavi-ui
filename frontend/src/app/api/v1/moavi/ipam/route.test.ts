import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

let licensed = false
let canEdit = true
let saved: any = null
const audit = vi.fn(async () => undefined)

vi.mock('next-auth', () => ({ getServerSession: vi.fn(async () => ({ user: { id: 'u1', email: 'admin@test' } })) }))
vi.mock('@/lib/auth/config', () => ({ authOptions: {} }))
vi.mock('@/lib/auth/requireEnterprise', () => ({ hasServerFeature: vi.fn(async () => licensed) }))
vi.mock('@/lib/audit', () => ({ audit: (...a: any[]) => (audit as any)(...a) }))
vi.mock('@/lib/audit/withAudit', () => ({ withAudit: (_o: unknown, h: any) => h }))
vi.mock('@/lib/tenant', () => ({ getCurrentTenantId: vi.fn(async () => 'default') }))
vi.mock('@/lib/rbac', () => ({
  PERMISSIONS: { CONNECTION_VIEW: 'connection.view', SDN_VNET_EDIT: 'sdn.vnet.edit' },
  checkPermission: vi.fn(async (p: string) => (p === 'sdn.vnet.edit' && !canEdit ? new Response('{"error":"Forbidden"}', { status: 403 }) : null)),
}))
vi.mock('@/lib/db/settings', () => ({
  getSetting: vi.fn(async () => saved),
  setSetting: vi.fn(async (_k: string, _t: string, v: any) => { saved = JSON.parse(JSON.stringify(v)) }),
}))

const route = () => import('./route')
const req = (method: string, qs: string, body?: unknown) =>
  new NextRequest(`http://x/api/v1/moavi/ipam${qs}`, { method, body: body === undefined ? undefined : JSON.stringify(body), headers: { 'content-type': 'application/json' } })

describe('IP 예약·할당 API', () => {
  beforeEach(() => { licensed = false; canEdit = true; saved = null; audit.mockClear() })

  it('Community: 목록은 비우고 licensed false, 고치기는 모두 403', async () => {
    const r = await route()
    const g = await (await r.GET(req('GET', ''))).json()
    expect(g).toMatchObject({ licensed: false, subnets: [], canManage: false })
    for (const [fn, m, qs] of [[r.POST, 'POST', '?type=subnet'], [r.PUT, 'PUT', '?type=ip&id=x'], [r.DELETE, 'DELETE', '?type=subnet&id=x']] as const) {
      const res = await (fn as any)(req(m, qs, { name: 'A', cidr: '10.0.0.0/24' }))
      expect(res.status).toBe(403)
    }
    expect(saved).toBeNull()
    expect(audit).not.toHaveBeenCalled()
  })

  it('Standard: 서브넷 등록 → IP 예약 → 해제, 매번 감사 기록', async () => {
    licensed = true
    const r = await route()
    const s = await r.POST(req('POST', '?type=subnet', { name: 'A', cidr: '10.0.0.0/24' }))
    expect(s.status).toBe(201)
    const sub = (await s.json()).subnet
    const e = await r.POST(req('POST', '?type=ip', { subnetId: sub.id, ip: '10.0.0.5', label: 'web' }))
    expect(e.status).toBe(201)
    const entry = (await e.json()).entry
    expect((await r.DELETE(req('DELETE', `?type=ip&id=${entry.id}`))).status).toBe(200)
    expect(audit.mock.calls.map((c: any[]) => c[0].resourceType)).toEqual(['moavi_ipam_subnet', 'moavi_ipam_ip', 'moavi_ipam_ip'])
    const g = await (await r.GET(req('GET', ''))).json()
    expect(g).toMatchObject({ licensed: true, canManage: true })
    expect(g.subnets).toHaveLength(1)
  })

  it('편집 권한이 없으면 보기만', async () => {
    licensed = true
    canEdit = false
    const r = await route()
    expect((await r.POST(req('POST', '?type=subnet', { name: 'A', cidr: '10.0.0.0/24' }))).status).toBe(403)
    expect((await (await r.GET(req('GET', ''))).json()).canManage).toBe(false)
  })
})
