import { describe, expect, it } from 'vitest'

import { dayBand, destinationsOf, detectAnomalies, levelOf, newPairKeys, pairKey, restWindows, rrdSeries, splitDays, vmRows, WEEK_S } from './anomalyModel'

const MB = 1024 * 1024
const H = 3600
const svc = (port: number, proto: string) => `${proto}/${port}`
const t = (vmid: number, out: number, inn = 0, name = `vm${vmid}`) => ({ vmid, vm_name: name, node: 'pve1', bytes_out: out, bytes_in: inn, connection_id: 'c' })
const p = (src: string, dst: string, bytes: number, port = 443, sv?: number, dv?: number) => ({ src_ip: src, dst_ip: dst, src_vmid: sv, dst_vmid: dv, bytes, protocol: 'tcp', dst_port: port })

describe('anomalyModel', () => {
  it('the usual amount is the rest of the week spread over windows of the same length', () => {
    expect(restWindows(H)).toBe(167)
    // 7일 합 168 MB, 지금 1 시간 1 MB → 평소 1 MB, 배수 1
    const [r] = vmRows([t(1, 1 * MB)], [t(1, 168 * MB)], H, 'out')
    expect(r.base).toBeCloseTo(1 * MB)
    expect(r.ratio).toBeCloseTo(1)
    expect(r.level).toBe('normal')
  })

  it('levels: big jumps, small noise, sudden drops', () => {
    expect(levelOf(4000 * MB, 30 * MB)).toBe('danger')
    expect(levelOf(20 * MB, 5 * MB)).toBe('warn')
    expect(levelOf(5 * MB, 0)).toBe('normal')
    expect(levelOf(10 * MB, 1400 * MB)).toBe('drop')
  })

  it('sorts by change, the jumps first', () => {
    const rows = vmRows([t(1, 9000 * MB), t(2, 4000 * MB)], [t(1, 9000 * MB * 168), t(2, 4000 * MB + 30 * MB * 167)], H, 'out')
    expect(rows.map(r => r.vmid)).toEqual([2, 1])
  })

  it('a connection never seen in the week is new', () => {
    const now = [p('10.0.0.1', '198.51.100.23', 10), p('10.0.0.1', '10.0.0.2', 10)]
    const week = [p('10.0.0.1', '198.51.100.23', 10), p('10.0.0.1', '10.0.0.2', 500)]
    expect([...newPairKeys(now, week)]).toEqual([pairKey(now[0])])
  })

  it('destinations of a VM, now against the week', () => {
    const now = [p('10.0.0.1', '198.51.100.23', 4000 * MB, 443, 1), p('10.0.0.1', '10.0.0.5', 180 * MB, 3306, 1, 5)]
    const week = [...now, p('10.0.0.1', '10.0.0.5', 1000 * MB, 3306, 1, 5)]
    const d = destinationsOf(1, now, week, new Map([[5, 'app-01']]), svc)
    expect(d[0]).toMatchObject({ ip: '198.51.100.23', isNew: true })
    expect(d[1]).toMatchObject({ label: 'app-01', isNew: false, week: 1180 * MB })
  })

  it('finds a large send to a new outside address, a scan, a risky port and new links', () => {
    const pairsNow = [
      p('10.0.0.1', '198.51.100.23', 4000 * MB, 443, 1),
      ...Array.from({ length: 12 }, (_, i) => p('10.0.0.2', `10.0.1.${i}`, 1000, 22, 2, 100 + i)),
      p('203.0.113.8', '10.0.0.3', 600 * MB, 3389, undefined, 3),
    ]
    const found = detectAnomalies({
      talkersNow: [t(1, 4000 * MB, 0, 'db-01'), t(2, 1 * MB, 0, 'web-02'), t(3, 0, 600 * MB, 'app-03')],
      talkersWeek: [t(1, 4000 * MB + 30 * MB * 167, 0, 'db-01'), t(2, 168 * MB), t(3, 0, 600 * MB)],
      pairsNow, pairsWeek: pairsNow, windowS: H, service: svc,
    })
    expect(found[0]).toMatchObject({ kind: 'exfil', who: 'db-01', target: '198.51.100.23', level: 'danger' })
    expect(found.find(a => a.kind === 'scan')).toMatchObject({ who: 'web-02', count: 12, service: 'tcp/22' })
    expect(found.find(a => a.kind === 'risky')).toMatchObject({ who: 'app-03', service: 'tcp/3389' })
    expect(found.find(a => a.kind === 'new')!.count).toBeGreaterThan(0)
    expect(found.some(a => a.kind === 'spike' && a.vmid === 1)).toBe(false)
  })

  it('RRD: series by direction, split into days, and the usual band', () => {
    const now = new Date('2026-12-03T15:00:00').getTime()
    const pts = [0, 1, 2].map(d => ({ time: (now - d * 86_400_000) / 1000, netout: 100 + d, netin: 5 }))
    const s = rrdSeries(pts, 'out')
    expect(s[0].v).toBe(100)
    const days = splitDays(s, now)
    expect(days[0]).toHaveLength(1)
    expect(days[2][0].v).toBe(102)
    const band = dayBand(days, 24)
    expect(band[15]).toEqual({ lo: 101, hi: 102 })
    expect(WEEK_S).toBe(604800)
  })

  it('RRD: a day with no records is an empty day, not a hole (band must not crash)', () => {
    const now = new Date('2026-12-03T15:00:00').getTime()
    const pts = [0, 3].map(d => ({ time: (now - d * 86_400_000) / 1000, netout: 10, netin: 0 }))
    const days = splitDays(rrdSeries(pts, 'out'), now)
    expect(days).toHaveLength(4)
    expect(days[1]).toEqual([])
    expect(() => dayBand(days, 24)).not.toThrow()
  })
})
