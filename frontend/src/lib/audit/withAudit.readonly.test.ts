import { describe, expect, it, vi, beforeEach } from 'vitest'

const audit = vi.fn(async () => {})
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
