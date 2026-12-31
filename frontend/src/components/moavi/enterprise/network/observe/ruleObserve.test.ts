import { describe, expect, it } from 'vitest'

import type { MicrosegRun, MicrosegZone, RuleObservation } from '@/lib/microseg/types'

import { closesTraffic, dayOf, needsRuleAck, observedZones, ruleChangesOf, rulePath, rulesActions, stageOf } from './ruleObserve'

const NOW = Date.parse('2026-12-30T07:40:00Z')
const zone = (id: string, over: Partial<MicrosegZone> = {}) => ({ id, name: id, state: 'disabled', observe_since: null, ...over }) as MicrosegZone
const rule = (over: Partial<RuleObservation>): RuleObservation => ({
  id: 'f1', rule_id: 'f1', policy_id: 'p', src_zone_id: 'web', src_cidr: '', dst_zone_id: 'db', dst_cidr: '', proto: 'tcp', dport: '3306',
  comment: '', origin: 'manual', created_by: 'a', state: 'observe', day: 3, target_passed: false, would_block: 0, ...over,
})

describe('관찰 날짜', () => {
  it('시작일을 1일째로 센다(엔진과 같음) — 7일 지나면 8일째, 모르면 null', () => {
    expect(dayOf('2026-12-30T07:00:00Z', NOW)).toBe(1)
    expect(dayOf('2026-12-23T07:40:00Z', NOW)).toBe(8)
    expect(dayOf(null, NOW)).toBeNull()
    expect(dayOf('nonsense', NOW)).toBeNull()
  })
})

describe('관찰 중인 영역', () => {
  it('들어오기·나가기 어느 쪽이든 관찰 중이면 넣고, 오래된 것부터', () => {
    const zones = observedZones({ zones: [
      zone('a', { state: 'observe', observe_since: '2026-12-28T00:00:00Z' }),
      zone('b', { state: 'enforce', egress_state: 'observe', egress_observe_since: '2026-12-20T00:00:00Z' }),
      zone('c', { state: 'enforce' }),
      zone('d'),
    ] }, NOW)
    expect(zones.map(z => z.id)).toEqual(['b', 'a'])
    expect(zones[0]).toMatchObject({ inSince: null, outDay: 11 })
    expect(zones[1]).toMatchObject({ inDay: 3, outSince: null })
  })
})

describe('단계와 다음 할 일', () => {
  it('영역이 없으면 영역 만들기', () => {
    expect(stageOf({ zones: [], pending_changes: false }, [], 0, NOW).next).toEqual({ kind: 'createZone' })
  })
  it('목표가 지난 규칙이 있으면 검토가 먼저 — 자동 적용은 없다', () => {
    const s = stageOf({ zones: [zone('a', { state: 'observe', observe_since: '2026-12-01T00:00:00Z' })], pending_changes: true }, [rule({ target_passed: true }), rule({ rule_id: 'f2', state: 'ended' })], 0, NOW)
    expect(s.next).toEqual({ kind: 'reviewRules', n: 1 })
    expect(s.counts).toMatchObject({ zones: 1, observe: 2, review: 1, enforce: 0 })
    expect(s.current).toBe('review')
  })
  it('적용 대기 → 관찰 기록 검토 → 관찰 시작 → 운영', () => {
    expect(stageOf({ zones: [zone('a', { state: 'enforce' })], pending_changes: true }, null, 0, NOW).next.kind).toBe('applyPending')
    expect(stageOf({ zones: [zone('a', { state: 'observe', observe_since: '2026-12-29T00:00:00Z' })], pending_changes: false }, null, 0, NOW).next.kind).toBe('reviewRecords')
    expect(stageOf({ zones: [zone('a')], pending_changes: false }, null, 0, NOW).next.kind).toBe('startObserve')
    const ops = stageOf({ zones: [zone('a', { state: 'enforce' })], pending_changes: false }, [rule({ state: 'enforce', observe_action: 'block' })], 2, NOW)
    expect(ops.next.kind).toBe('operate')
    expect(ops.counts.enforce).toBe(2)
    expect(ops.current).toBe('operate')
  })
})

describe('적용 창의 규칙 변경', () => {
  const run = (changes: unknown[]) => ({ result: { rule_changes: changes } }) as unknown as MicrosegRun
  const after = (o: object) => ({ id: 'f1', observe_action: 'block', ...o })
  it('여러 연결의 같은 변경은 한 번만, 실제로 막는 변경이 있으면 확인을 요구한다', () => {
    const a = { rule_id: 'f1', action: 'enforce', before: after({}), after: after({ mode: 'enforce' }) }
    const b = { rule_id: 'f2', action: 'pause', before: after({}), after: after({ observe_paused: true }) }
    expect(ruleChangesOf([run([a, b]), run([a]), null])).toHaveLength(2)
    expect(needsRuleAck([run([b])])).toBe(false)
    expect(needsRuleAck([run([a, b])])).toBe(true)
  })
  it('허용 관찰의 적용 전환은 막지 않고, 임시 허용을 끝내면 막는다', () => {
    expect(closesTraffic({ rule_id: 'x', action: 'enforce', before: null, after: { observe_action: 'allow' } as never })).toBe(false)
    expect(closesTraffic({ rule_id: 'x', action: 'end', before: { observe_temporary: true } as never, after: null })).toBe(true)
    expect(closesTraffic({ rule_id: 'x', action: 'end', before: { observe_action: 'block' } as never, after: { observe_action: 'block' } as never })).toBe(false)
  })
})

describe('규칙 표의 글과 동작', () => {
  it('영역 이름, 없으면 주소 범위, 서비스', () => {
    expect(rulePath(rule({ src_zone_id: '', src_cidr: '10.0.0.0/24' }), id => ({ db: 'DB' })[id], '모두')).toEqual({ from: '10.0.0.0/24', to: 'DB', service: 'TCP 3306' })
    expect(rulePath(rule({ proto: 'any', dport: '' }), () => undefined, '모두').service).toBe('모두')
  })
  it('상태마다 짝이 되는 동작', () => {
    expect(rulesActions({ state: 'observe', observe_ended_at: null })).toEqual(['enforce', 'pause', 'end'])
    expect(rulesActions({ state: 'paused', observe_ended_at: null })).toEqual(['resume', 'enforce', 'end'])
    expect(rulesActions({ state: 'ended', observe_ended_at: 'x' })).toEqual(['start'])
    expect(rulesActions({ state: 'enforce', observe_ended_at: 'x' })).toEqual(['revert'])
    expect(rulesActions({ state: 'enforce', observe_ended_at: null })).toEqual([])
  })
})
