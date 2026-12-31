import { describe, expect, it } from 'vitest'

import { byCause, inventoryLink, kindOf, resourceCount, gaugeOf, groupByResource, hourlyBuckets, ruleWhen, type InboxAlert } from './alertsModel'

const a = (id: string, over: Partial<InboxAlert> = {}): InboxAlert => ({
  id, connection_id: 'c', severity: 'warning', status: 'active', resource: 'pve1', resource_type: 'node', message: id,
  current_value: 1, threshold: 0, unit: '', occurrences: 1, first_seen_at: '2026-12-03T00:00:00Z', last_seen_at: '2026-12-03T00:00:00Z', ...over,
})

describe('alertsModel', () => {
  it('groups by resource, worst group first, worst alert first in a group', () => {
    const g = groupByResource([a('w1'), a('i1', { resource: 'pve2', severity: 'info' }), a('c1', { severity: 'critical' })])
    expect(g.map(x => x.resource)).toEqual(['pve1', 'pve2'])
    expect(g[0].worst).toBe('critical')
    expect(g[0].alerts.map(x => x.id)).toEqual(['c1', 'w1'])
  })

  it('counts the last 24 hours by hour with the worst severity', () => {
    const now = Date.parse('2026-12-03T12:00:00Z')
    const b = hourlyBuckets([a('x', { last_seen_at: '2026-12-03T11:30:00Z', severity: 'critical' }), a('y', { last_seen_at: '2026-12-03T11:10:00Z' }), a('old', { last_seen_at: '2026-12-01T00:00:00Z' })], now)
    expect(b).toHaveLength(24)
    expect(b[23]).toMatchObject({ count: 2, worst: 'critical' })
    expect(b.reduce((s, x) => s + x.count, 0)).toBe(2)
  })

  it('draws a gauge only when there is a limit', () => {
    expect(gaugeOf({ current_value: 96, threshold: 90, unit: '%' })).toEqual({ valuePct: 96, thresholdPct: 90, over: true })
    expect(gaugeOf({ current_value: 3, threshold: 0, unit: '' })).toBeNull()
  })

  it('reads a rule as a sentence', () => {
    expect(ruleWhen({ id: 'r', category: 'task', level: 'error', task_types: 'vzdump', pattern: '' }, true)).toBe('vzdump 작업이 오류로 끝나면')
    expect(ruleWhen({ id: 'r', category: 'all', level: 'warning', task_types: '', pattern: 'disk' }, true)).toBe('작업이나 로그에 경고가 나오면 ("disk" 포함)')
  })
})

describe('cause groups', () => {
  it('counts each ID once and separates priority, age, last occurrence and resource count', () => {
    const older = a('old', { type: 'memory', first_seen_at: '2026-12-01', occurrences: 12467 })
    const newer = a('new', { type: 'memory', resource: 'pve2', last_seen_at: '2026-12-05', occurrences: 370 })
    const groups = byCause([newer, older, older, a('cpu', { type: 'cpu', first_seen_at: '2026-12-02' }), a('high', { severity: 'critical' })])
    // 심각도순, 같은 등급은 가장 최근에 생긴 경보가 있는 묶음부터 (memory 묶음의 'new' 12-03 > cpu 12-02)
    expect(groups.map(g => g.first.id)).toEqual(['high', 'old', 'cpu'])
    const fresh = byCause([older, a('cpu', { type: 'cpu', first_seen_at: '2026-12-31' })])
    expect(fresh.map(g => g.first.id)).toEqual(['cpu', 'old'])
    expect(groups[1]).toMatchObject({ count: 12837, latest: newer })
    expect(resourceCount([older, newer, a('cpu')])).toBe(2)
  })

  it('never merges by text or across access, source, metric, rule or status boundaries', () => {
    const base = a('a', { type: 'cpu', rule_id: 'r' })
    const variants = [{ source: 'b' }, { tenant_id: 'tenant' }, { connection_id: 'c2' },
      { resource_type: 'vm' }, { type: 'memory' }, { rule_id: 'r2' }, { event_code: 'b' },
      { severity: 'critical' }, { status: 'resolved' }, { metric: 'cpu_wait' }] as const
    const rows = [base, ...variants.map((v, i) => ({ ...base, ...v, id: String(i) })),
      a('x'), a('y', { message: 'x' }), { ...base, id: 'bmc-1' }]
    expect(byCause(rows)).toHaveLength(rows.length)
    expect(kindOf(a('x', { resource_type: 'unknown' }))).toBe('other')
    expect(kindOf(a('net-x', { type: 'network', resource_type: 'vm' }))).toBe('network')
  })

  it('links only supported addresses with a matching grant', () => {
    expect(inventoryLink(a('x'), () => false)).toBeUndefined()
    expect(inventoryLink(a('vmw-1'), () => true)).toBeUndefined()
    expect(inventoryLink(a('x', { resource_type: 'storage' }), () => true)).toBeUndefined()
    expect(inventoryLink(a('x', { resource_type: 'storage', storage_id: 'local' }), () => true))
      .toBe('/infrastructure/inventory?selectType=storage&selectId=c%3Alocal')
    expect(inventoryLink(a('x'), (p, k, id) => p === 'node.view' && k === 'node' && id === 'c:pve1'))
      .toBe('/infrastructure/inventory?selectType=node&selectId=c%3Apve1')
    expect(inventoryLink(a('x', { resource_type: 'vm', resource: '102' }), () => true))
      .toBe('/infrastructure/inventory?connId=c&vmid=102')
  })
})
