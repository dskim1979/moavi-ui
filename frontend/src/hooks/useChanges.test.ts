/** fetchAllChanges: pages through the engine's capped list with offset and `total`. */
import { describe, expect, it, vi } from 'vitest'

vi.mock('./useSWRFetch', () => ({ fetcher: vi.fn(), useSWRFetch: vi.fn() }))

import { fetchAllChanges } from './useChanges'

function engine(total: number, dropPerPage = 0) {
  return vi.fn(async (url: string) => {
    const q = new URL(url, 'http://x').searchParams
    const limit = Number(q.get('limit'))
    const offset = Number(q.get('offset'))
    const n = Math.max(0, Math.min(limit, total - offset) - dropPerPage)

    return { data: Array.from({ length: n }, (_, i) => ({ id: offset + i })), total }
  })
}

describe('fetchAllChanges', () => {
  it('loads every page up to the total', async () => {
    const get = engine(1203)
    const res = await fetchAllChanges(5000, get)

    expect(get).toHaveBeenCalledTimes(3)
    expect(res.data).toHaveLength(1203)
    expect(res).toMatchObject({ total: 1203, truncated: false })
  })

  it('stops at the maximum and says older records were left out', async () => {
    const get = engine(7321)
    const res = await fetchAllChanges(5000, get)

    expect(get).toHaveBeenCalledTimes(10)
    expect(res.data).toHaveLength(5000)
    expect(res).toMatchObject({ total: 7321, truncated: true })
  })

  it('keeps paging when the tenant filter shortened a page', async () => {
    const get = engine(900, 450)
    const res = await fetchAllChanges(5000, get)

    expect(get).toHaveBeenCalledTimes(2)
    expect(get).toHaveBeenLastCalledWith('/api/v1/changes?limit=500&offset=500')
    expect(res.data).toHaveLength(50)
  })

  it('makes one request when the response has no total', async () => {
    const get = vi.fn(async () => ({ data: [{ id: 1 }] }))
    const res = await fetchAllChanges(5000, get)

    expect(get).toHaveBeenCalledTimes(1)
    expect(res).toMatchObject({ total: 1, truncated: false })
  })
})
