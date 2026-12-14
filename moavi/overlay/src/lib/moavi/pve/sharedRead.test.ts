import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { enableSharedReadCacheInTests, invalidateSharedPveRead, invalidatingNodeRead, resetSharedPveRead, sharedPveRead } from './sharedRead'

beforeEach(() => enableSharedReadCacheInTests(true))
afterEach(() => {
  resetSharedPveRead()
  enableSharedReadCacheInTests(false)
})

describe('sharedPveRead', () => {
  it('동시에 온 같은 읽기는 PVE 에 한 번만 보냄 (브라우저 두 곳)', async () => {
    let resolve!: (v: string) => void
    const read = vi.fn(() => new Promise<string>(r => { resolve = r }))
    const a = sharedPveRead('c1/nodes/n1/status', 3_000, read)
    const b = sharedPveRead('c1/nodes/n1/status', 3_000, read)

    resolve('ok')
    expect(await a).toBe('ok')
    expect(await b).toBe('ok')
    expect(read).toHaveBeenCalledTimes(1)
  })

  it('vitest 에서 켜지 않으면 끝난 답은 다시 쓰지 않음 (upstream 라우트 시험 보호)', async () => {
    enableSharedReadCacheInTests(false)
    const read = vi.fn(async () => 1)

    await sharedPveRead('k', 60_000, read)
    await sharedPveRead('k', 60_000, read)
    expect(read).toHaveBeenCalledTimes(2)
  })

  it('ttl 동안은 끝난 답을 다시 쓰고, 지나면 다시 읽음', async () => {
    let t = 1_000
    const now = () => t
    const read = vi.fn(async () => `v${read.mock.calls.length}`)

    expect(await sharedPveRead('k', 3_000, read, now)).toBe('v1')
    t += 2_999
    expect(await sharedPveRead('k', 3_000, read, now)).toBe('v1')
    t += 2
    expect(await sharedPveRead('k', 3_000, read, now)).toBe('v2')
    expect(read).toHaveBeenCalledTimes(2)
  })

  it('실패는 캐시하지 않음 — 기다리던 쪽은 같은 오류, 다음 호출은 다시 시도', async () => {
    const boom = new Error('PVE 595')
    const read = vi.fn().mockRejectedValueOnce(boom).mockResolvedValueOnce('ok')
    const a = sharedPveRead('k', 60_000, read)
    const b = sharedPveRead('k', 60_000, read)

    await expect(a).rejects.toBe(boom)
    await expect(b).rejects.toBe(boom)
    expect(await sharedPveRead('k', 60_000, read)).toBe('ok')
    expect(read).toHaveBeenCalledTimes(2)
  })

  it('키가 다르면 따로 읽음 (연결·노드별)', async () => {
    const read = vi.fn(async () => 1)

    await sharedPveRead('c1/nodes/n1/status', 3_000, read)
    await sharedPveRead('c1/nodes/n2/status', 3_000, read)
    await sharedPveRead('c2/nodes/n1/status', 3_000, read)
    expect(read).toHaveBeenCalledTimes(3)
  })

  it('지우면 다음 읽기는 PVE 로 감, 진행 중이던 읽기의 답은 저장하지 않음', async () => {
    let resolve!: (v: string) => void
    const slow = vi.fn(() => new Promise<string>(r => { resolve = r }))
    const p = sharedPveRead('c1/nodes/n1/apt/update', 60_000, slow)

    invalidateSharedPveRead('c1/nodes/n1/apt/')
    resolve('old')
    expect(await p).toBe('old')

    const fresh = vi.fn(async () => 'new')

    expect(await sharedPveRead('c1/nodes/n1/apt/update', 60_000, fresh)).toBe('new')
    expect(fresh).toHaveBeenCalledTimes(1)
  })

  it('invalidatingNodeRead: 쓰기 처리기가 끝나면(실패해도) 그 노드 항목을 지움', async () => {
    const read = vi.fn(async () => 'cached')

    await sharedPveRead('c1/nodes/n1/subscription', 300_000, read)
    await sharedPveRead('c1/nodes/n2/subscription', 300_000, read)
    const handler = invalidatingNodeRead('subscription', async () => { throw new Error('PVE 500') })

    await expect(handler(new Request('http://x'), { params: Promise.resolve({ id: 'c1', node: 'n1' }) })).rejects.toThrow('PVE 500')
    await sharedPveRead('c1/nodes/n1/subscription', 300_000, read)
    await sharedPveRead('c1/nodes/n2/subscription', 300_000, read)
    expect(read).toHaveBeenCalledTimes(3) // n1 만 다시 읽음
  })
})
