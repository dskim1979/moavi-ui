import { beforeEach, describe, expect, it, vi } from 'vitest'

import { clearStoreDetailCache, FRESH_MS, KEEP_MS, moaviStoreDetail } from './pbsStoreDetailCache'

describe('moaviStoreDetail', () => {
  let t = 1_000_000
  const now = () => t

  beforeEach(() => {
    clearStoreDetailCache()
    t = 1_000_000
  })

  it('reads once for callers that ask at the same time', async () => {
    let release!: (v: string) => void
    const load = vi.fn(() => new Promise<string>(r => { release = r }))
    const a = moaviStoreDetail('p|main', load, now)
    const b = moaviStoreDetail('p|main', load, now)

    release('v1')

    expect(await a).toBe('v1')
    expect(await b).toBe('v1')
    expect(load).toHaveBeenCalledTimes(1)
  })

  it('serves a fresh value without reading again', async () => {
    const load = vi.fn(async () => 'v1')

    await moaviStoreDetail('p|main', load, now)
    t += FRESH_MS - 1

    expect(await moaviStoreDetail('p|main', load, now)).toBe('v1')
    expect(load).toHaveBeenCalledTimes(1)
  })

  it('serves an older value at once and refreshes it behind the scenes', async () => {
    await moaviStoreDetail('p|main', async () => 'v1', now)
    t += FRESH_MS + 1
    const load = vi.fn(async () => 'v2')

    expect(await moaviStoreDetail('p|main', load, now)).toBe('v1')
    await Promise.resolve()
    await Promise.resolve()
    expect(load).toHaveBeenCalledTimes(1)
    expect(await moaviStoreDetail('p|main', load, now)).toBe('v2')
  })

  it('waits for a new read once the value is too old', async () => {
    await moaviStoreDetail('p|main', async () => 'v1', now)
    t += KEEP_MS + 1

    expect(await moaviStoreDetail('p|main', async () => 'v2', now)).toBe('v2')
  })

  it('does not keep a failure and keeps serving the last good value', async () => {
    await expect(moaviStoreDetail('p|a', async () => { throw new Error('down') }, now)).rejects.toThrow('down')
    expect(await moaviStoreDetail('p|a', async () => 'ok', now)).toBe('ok')

    t += FRESH_MS + 1
    expect(await moaviStoreDetail('p|a', async () => { throw new Error('down') }, now)).toBe('ok')
    await new Promise(r => setTimeout(r, 0))
    expect(await moaviStoreDetail('p|a', async () => 'later', now)).toBe('ok')
  })

  it('keeps servers and datastores apart', async () => {
    await moaviStoreDetail('p1|main', async () => 'one', now)

    expect(await moaviStoreDetail('p2|main', async () => 'two', now)).toBe('two')
  })
})
