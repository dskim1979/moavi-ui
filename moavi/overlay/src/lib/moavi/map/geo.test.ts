import { describe, expect, it } from 'vitest'

import { MAX_K, REGIONS, TILT, clampView, fitBounds, fitSites, groupNear, minK, placeLabels, project, toScreen, worldView, zoomAt } from './geo'
import { networkLinks, replicationLinks } from './links'
import east from './land/east.json'
import world from './land/world.json'

const S = { w: 900, h: 560 }
const SEOUL = { lat: 37.56, lng: 126.98 }, BUSAN = { lat: 35.18, lng: 129.07 }, PARIS = { lat: 48.86, lng: 2.35 }
const inside = (p: { x: number; y: number }, s = S) => p.x >= 0 && p.x <= s.w && p.y >= 0 && p.y <= s.h

describe('MOAVI 지도 위치 계산', () => {
  it('지도 자료와 같은 좌표를 씀: 서울은 한국 안, 한국 자료는 두 벌 다 있음', () => {
    for (const set of [world, east]) {
      const kr = set.countries.find(c => c.id === 'kr')!
      const p = project(SEOUL.lat, SEOUL.lng)
      expect(p.x * set.s).toBeGreaterThan(kr.b[0])
      expect(p.x * set.s).toBeLessThan(kr.b[2])
      expect(p.y * set.s).toBeGreaterThan(kr.b[1])
      expect(p.y * set.s).toBeLessThan(kr.b[3])
    }
  })

  it('처음 모습: 모두 국내면 한국 전체, 해외가 있으면 모두 보이게', () => {
    expect(fitSites([SEOUL, BUSAN], S)).toEqual(fitBounds(REGIONS.korea, S))
    expect(fitSites([], S)).toEqual(worldView(S))
    for (const s of [S, { w: 360, h: 320 }, { w: 1600, h: 700 }]) {
      const v = fitSites([SEOUL, PARIS, { lat: -33.9, lng: 151.2 }], s)
      for (const p of [SEOUL, PARIS, { lat: -33.9, lng: 151.2 }]) expect(inside(toScreen(project(p.lat, p.lng), v, s), s)).toBe(true)
    }
  })

  it('확대해도 마우스 아래 지점은 그대로, 배율은 범위 안', () => {
    const v = fitBounds(REGIONS.korea, S)
    const at = { x: 200, y: 400 }
    const z = zoomAt(v, S, at, 2)
    const ground = (w: typeof v) => ({ x: w.cx + (at.x - S.w / 2) / w.k, y: w.cy + (at.y - S.h / 2) / TILT / w.k })
    expect(ground(z).x).toBeCloseTo(ground(v).x, 8)
    expect(ground(z).y).toBeCloseTo(ground(v).y, 8)
    expect(zoomAt(v, S, at, 1e9).k).toBe(MAX_K)
    expect(zoomAt(v, S, at, 1e-9).k).toBe(minK(S))
  })

  it('끝까지 끌어도 지도 바깥이 안 보임', () => {
    const v = clampView({ cx: 99, cy: -99, k: 400 }, S)
    expect(v.cx + S.w / 2 / v.k).toBeLessThanOrEqual(Math.PI + 1e-9)
  })

  it('가까운 센터는 묶였다가 확대하면 나뉨', () => {
    const items = [SEOUL, BUSAN, PARIS].map((s, i) => ({ item: i, p: project(s.lat, s.lng) }))
    expect(groupNear(items, 150, 30).map(g => g.items)).toEqual([[0, 1], [2]])
    expect(groupNear(items, 4000, 30)).toHaveLength(3)
  })

  it('이름표는 서로도, 기둥과도, 단추와도 겹치지 않음. 자리가 없으면 작은 모양이나 생략', () => {
    const reqs = Array.from({ length: 24 }, (_, i) => ({ id: String(i), x: 250 + (i % 6) * 70, y: 150 + Math.floor(i / 6) * 70, tower: 40, sizes: [{ w: 168, h: 66 }, { w: 80, h: 22 }] }))
    const reserved = [{ x: 0, y: 0, w: 300, h: 44 }]
    const out = placeLabels(reqs, S, reserved)
    expect(out.length).toBeGreaterThan(5)
    const hit = (a: any, b: any) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
    out.forEach((a, i) => {
      expect(a.rect.x >= 0 && a.rect.y >= 0 && a.rect.x + a.rect.w <= S.w && a.rect.y + a.rect.h <= S.h).toBe(true)
      expect(hit(a.rect, reserved[0])).toBe(false)
      out.slice(i + 1).forEach(b => expect(hit(a.rect, b.rect)).toBe(false))
      reqs.forEach(r => expect(hit(a.rect, { x: r.x - 11, y: r.y - r.tower, w: 22, h: r.tower })).toBe(false))
    })
  })
})

describe('DR 복제 선', () => {
  it('같은 방향 작업은 한 선으로 모으고, 실패가 하나라도 있으면 실패로', () => {
    const job = (a: string | null, b: string | null, status: string) => ({ source_cluster: a, target_cluster: b, status })
    expect(replicationLinks([
      job('a', 'b', 'synced'), job('a', 'b', 'error'), job('b', 'a', 'syncing'), job('a', 'c', 'paused'), job('a', 'a', 'synced'), job(null, 'b', 'synced'),
    ])).toEqual([
      { from: 'a', to: 'b', kind: 'dr', jobs: 2, state: 'error' },
      { from: 'b', to: 'a', kind: 'dr', jobs: 1, state: 'ok' },
      { from: 'a', to: 'c', kind: 'dr', jobs: 1, state: 'paused' },
    ])
    expect(replicationLinks({ error: 'x' })).toEqual([])
    expect(replicationLinks(undefined)).toEqual([])
  })

  it('DR 선이 없는 센터는 가운데 센터와 이음. 끊긴 센터는 가운데가 되지 않고 off', () => {
    const sites = [{ id: 'a', vms: 5, off: false }, { id: 'b', vms: 9, off: false }, { id: 'c', vms: 99, off: true }, { id: 'd', vms: 1, off: false }]
    expect(networkLinks(sites, []).map(l => [l.from, l.to, l.state])).toEqual([['b', 'a', 'ok'], ['b', 'c', 'off'], ['b', 'd', 'ok']])
    const dr = replicationLinks([{ source_cluster: 'a', target_cluster: 'd', status: 'synced' }, { source_cluster: 'b', target_cluster: 'zz', status: 'synced' }])
    expect(networkLinks(sites, dr).map(l => [l.from, l.to])).toEqual([['a', 'b'], ['a', 'c']])
    expect(networkLinks([sites[0]], [])).toEqual([])
    expect(networkLinks([sites[2]], [])).toEqual([])
  })
})

describe('networkLinks with a head office', () => {
  const s = (id: string, vms = 1, off = false) => ({ id, vms, off })

  it('links every site to the chosen head office, not to the biggest one', () => {
    expect(networkLinks([s('a', 99), s('b'), s('hq')], [], 'hq').map(l => [l.from, l.to])).toEqual([['hq', 'a'], ['hq', 'b']])
  })
  it('keeps the DR line instead of drawing a second one', () => {
    expect(networkLinks([s('a'), s('hq'), s('b')], [{ from: 'a', to: 'hq', kind: 'dr', jobs: 1, state: 'ok' }], 'hq').map(l => l.to)).toEqual(['b'])
  })
  it('chooses by itself when the head office is gone', () => {
    expect(networkLinks([s('a', 9), s('b')], [], 'gone').map(l => [l.from, l.to])).toEqual([['a', 'b']])
  })
})
