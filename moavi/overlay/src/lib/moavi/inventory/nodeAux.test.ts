import { afterEach, describe, expect, it, vi } from 'vitest'

import type { DetailsPayload } from '@/app/(dashboard)/infrastructure/inventory/types'

import { applyNodeAux, fetchNodeAux, moaviAwaitLate, moaviNodeLate, moaviSignal, withinGrace, type NodeAux } from './nodeAux'

const json = (body: unknown, ok = true) => ({ ok, json: async () => body }) as unknown as Response

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('moaviSignal', () => {
  it('시간이 지나면 끊김, 부르는 쪽 취소도 전달', async () => {
    const s = moaviSignal(undefined, 30)

    expect(s.aborted).toBe(false)
    await new Promise(r => setTimeout(r, 80))
    expect(s.aborted).toBe(true)

    const c = new AbortController()
    const s2 = moaviSignal(c.signal, 60_000)

    c.abort()
    expect(s2.aborted).toBe(true)
  })
})

describe('withinGrace', () => {
  it('늦으면 null, 제때 오면 값', async () => {
    vi.useFakeTimers()
    const slow = new Promise<string>(r => setTimeout(() => r('late'), 5_000))
    const g = withinGrace(slow, 1_500)

    await vi.advanceTimersByTimeAsync(1_600)
    expect(await g).toBeNull()
    expect(await withinGrace(Promise.resolve('now'), 1_500)).toBe('now')
  })
})

describe('fetchNodeAux', () => {
  it('하나가 실패·지연돼도 나머지는 채우고 던지지 않음', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.endsWith('/version')) return json({ data: { version: '9.1.2' } })
      if (url.endsWith('/subscription')) return json({ data: { status: 'notfound' } })
      if (url.endsWith('/apt')) throw new DOMException('timed out', 'TimeoutError')
      if (url.endsWith('/maintenance')) return json({ data: { maintenance: 'maintenance' } })
      if (url.endsWith('/cluster')) return json({ error: 'busy' }, false)
      throw new Error(url)
    }))

    const aux = await fetchNodeAux('c1', 'mkspve01', undefined, true)

    expect(aux).toEqual({
      versionData: { version: '9.1.2' },
      subscriptionData: { status: 'notfound' },
      updatesData: [],
      maintenanceValue: 'maintenance',
      clusterName: 'Cluster',
    })
  })

  it('단독 노드는 /cluster 를 부르지 않음', async () => {
    const f = vi.fn(async (_url: string) => json({ data: [] }))

    vi.stubGlobal('fetch', f)
    const aux = await fetchNodeAux('c1', 'n1', undefined, false)

    expect(aux.clusterName).toBeNull()
    expect(f.mock.calls.map(c => String(c[0])).some(u => u.endsWith('/cluster'))).toBe(false)
  })
})

describe('늦은 부가 정보 채우기', () => {
  const base = { kindLabel: 'HOST', title: 'mkspve01', hostInfo: { uptime: 1, pveVersion: null, updates: [] }, clusterName: null } as unknown as DetailsPayload
  const aux: NodeAux = { versionData: { version: 'pve-manager/9.1.2/abc' }, subscriptionData: { status: 'active' }, updatesData: [{ Package: 'x' }], maintenanceValue: undefined, clusterName: 'GS-DC' }

  it('applyNodeAux: 구독·업데이트·클러스터 이름·버전(없을 때만)을 채움', () => {
    const next = applyNodeAux(base, aux) as any

    expect(next.clusterName).toBe('GS-DC')
    expect(next.hostInfo.updates).toEqual([{ Package: 'x' }])
    expect(next.hostInfo.subscription).toEqual({ status: 'active' })
    expect(next.hostInfo.pveVersion).toBe('9.1.2')
    expect((applyNodeAux({ ...base, hostInfo: { pveVersion: '9.0.0' } } as any, aux) as any).hostInfo.pveVersion).toBe('9.0.0')
  })

  it('아직 같은 선택이면 채우고, 다른 것을 골랐으면 그대로 둠', async () => {
    let resolve!: (a: NodeAux) => void
    const pending = new Promise<NodeAux>(r => { resolve = r })
    const payload = moaviNodeLate(pending, base)
    let state: DetailsPayload | null = payload
    let current = true
    const setData = (u: (p: DetailsPayload | null) => DetailsPayload | null) => { state = u(state) }

    moaviAwaitLate(payload, () => current, setData)
    resolve(aux)
    await pending
    await Promise.resolve()
    expect((state as any).clusterName).toBe('GS-DC')

    let resolve2!: (a: NodeAux) => void
    const pending2 = new Promise<NodeAux>(r => { resolve2 = r })
    const payload2 = moaviNodeLate(pending2, base)

    state = payload2
    current = false
    moaviAwaitLate(payload2, () => current, setData)
    resolve2(aux)
    await pending2
    await Promise.resolve()
    expect((state as any).clusterName).toBeNull()
  })

  it('부가 정보가 제때 왔으면(null) 붙이지 않음', () => {
    const setData = vi.fn()

    moaviAwaitLate(moaviNodeLate(null, base), () => true, setData)
    expect(setData).not.toHaveBeenCalled()
  })
})
