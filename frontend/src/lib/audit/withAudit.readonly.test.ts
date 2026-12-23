import { describe, expect, it, vi, beforeEach } from 'vitest'

const audit = vi.fn(async (..._a: any[]) => {})
const poke = vi.fn(async () => {})

vi.mock('./index', () => ({ audit: (...a: any[]) => (audit as any)(...a) }))
vi.mock('@/lib/changes/poke', () => ({ pokeChanges: (...a: any[]) => (poke as any)(...a) }))

describe('withAudit readOnlyActions', () => {
  beforeEach(() => { audit.mockClear(); poke.mockClear() })

  const call = async (action: string) => {
    const { withAudit } = await import('./withAudit')
    const route = withAudit({ category: 'storage', resourceType: 'moavi_san', readOnlyActions: ['multipath-current'] }, async (_req: Request, _ctx?: any) => new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } }))
    const body = JSON.stringify({ action })
    await route(new Request('http://x/api/v1/moavi/storage/san', { method: 'POST', body, headers: { 'content-type': 'application/json', 'content-length': String(body.length) } }), {})
  }

  it('a read dressed as a POST leaves no "create" row and no change poke', async () => {
    await call('multipath-current')
    expect(audit).not.toHaveBeenCalled()
    expect(poke).not.toHaveBeenCalled()
  })

  it('a real change is still logged', async () => {
    await call('multipath-apply')
    expect(audit).toHaveBeenCalledTimes(1)
  })
})

// MOAVI: 보안기능 확인서 7.1.1 — 파일을 받는 읽기 전용 경로(백업 파일 열어 보기)는 기록은 남기고 변경 알림은 없음
describe('withAudit readOnly', () => {
  beforeEach(() => { audit.mockClear(); poke.mockClear() })

  const call = async (status: number) => {
    const { withAudit } = await import('./withAudit')
    const route = withAudit({ category: 'settings', action: 'read', resourceType: 'configuration', readOnly: true }, async (_req: Request, _ctx?: any) => new Response(JSON.stringify(status >= 400 ? { error: 'wrong-passphrase' } : {}), { status, headers: { 'content-type': 'application/json' } }))
    await route(new Request('http://x/api/v1/admin/config-backup/inspect', { method: 'POST', body: 'x', headers: { 'content-type': 'multipart/form-data; boundary=b' } }), {})
  }

  it('logs who opened the file, refused or not, and pokes no change', async () => {
    await call(200)
    await call(400)
    expect(audit).toHaveBeenCalledTimes(2)
    expect(audit.mock.calls.map((c: any[]) => c[0]?.status)).toEqual(['success', 'failure'])
    expect(poke).not.toHaveBeenCalled()
  })
})
