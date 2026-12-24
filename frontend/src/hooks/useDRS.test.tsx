/**
 * TTA-26-03298 #4: the DRS recommendations as the screen reads them. The stale
 * ones are hidden, never rejected by the screen on its own: a reject is a
 * person's decision (audited), and the engine drops stale ones after a day.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, renderHook, waitFor } from '@testing-library/react'

vi.mock('./useRefreshInterval', () => ({ useRefreshInterval: () => 0 }))

import { useDRSRecommendations } from './useDRS'

const answer = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })

let fetchMock: ReturnType<typeof vi.fn>

beforeEach(() => {
  fetchMock = vi.fn(async () => answer([
    { id: 'a', status: 'pending', connection_id: 'c1', source_node: 'pve1' },
    { id: 'b', status: 'stale', connection_id: 'c1', source_node: 'pve1' },
    { id: 'c', status: 'approved', connection_id: 'c1', source_node: 'pve2' },
  ]))
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('useDRSRecommendations', () => {
  it('hides the stale recommendations and sends no reject of its own', async () => {
    const { result } = renderHook(() => useDRSRecommendations(true))

    await waitFor(() => expect(result.current.data).toBeDefined())
    expect(result.current.data.map((r: { id: string }) => r.id)).toEqual(['a', 'c'])
    await new Promise(r => setTimeout(r, 30))
    expect(fetchMock.mock.calls.map(c => String(c[0]))).toEqual(['/api/v1/orchestrator/drs/recommendations?validate=true'])
    expect(fetchMock.mock.calls.some(c => (c[1] as RequestInit | undefined)?.method === 'POST')).toBe(false)
  })
})
