import { describe, expect, it } from 'vitest'

import { gaugeOf, groupByResource, hourlyBuckets, ruleWhen, type InboxAlert } from './alertsModel'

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
