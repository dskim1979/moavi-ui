import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { DASHBOARD_URL } from '@/hooks/useDashboard'
import { VMW_ALL_URL } from '@/components/moavi/vmware/vmwareModel'

import { HOME_FIRST, primedFetch, primeScript, takePrimed } from './primed'

const U = '/api/v1/dashboard?fast=1'
let f: ReturnType<typeof vi.fn>
beforeEach(() => { f = vi.fn(async () => ({ ok: true, n: f.mock.calls.length })); vi.stubGlobal('window', {}); vi.stubGlobal('location', { pathname: '/home' }); vi.stubGlobal('fetch', f) })
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers() })
const run = () => new Function(primeScript('/home', [U]))()

describe('primed', () => {
  it('미리 보낸 응답은 한 번만 쓰고, 다음부터는 새로 요청', async () => {
    run()
    expect(f).toHaveBeenCalledWith(U, { cache: 'no-store' })
    expect(await primedFetch(U)).toMatchObject({ n: 1 })
    expect(await primedFetch(U)).toMatchObject({ n: 2 })
    expect(f).toHaveBeenCalledTimes(2)
  })
  it('미리 보낸 것이 실패했으면 새로 요청', async () => {
    f.mockRejectedValueOnce(new Error('net'))
    run()
    expect(await primedFetch(U)).toMatchObject({ ok: true })
    expect(f).toHaveBeenCalledTimes(2)
  })
  it('다른 화면에서는 보내지 않음', () => {
    vi.stubGlobal('location', { pathname: '/settings' })
    run()
    expect(f).not.toHaveBeenCalled()
  })
  it('대시보드가 쓰는 주소와 같음', () => { expect(HOME_FIRST.slice(0, 2)).toEqual([DASHBOARD_URL, VMW_ALL_URL]) })
  it('오래된 것은 쓰지 않음', () => {
    vi.useFakeTimers()
    run()
    vi.advanceTimersByTime(16_000)
    expect(takePrimed(U)).toBeNull()
  })
  it('주소가 스크립트를 끊지 못함', () => { expect(primeScript('/home', ['</script>'])).not.toContain('</script>') })
})
