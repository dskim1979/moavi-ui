import { describe, expect, it } from 'vitest'

import { applyHvAlarmAction, validHvAck } from './alarmAcks'

const now = new Date('2026-12-07T00:00:00Z')
const it1 = { id: 'vmw-c1-a1', since: '2026-12-01T00:00:00Z' }

describe('하이퍼바이저 경보 확인·삭제 기록', () => {
  it('확인 → 확인 취소', () => {
    const a = applyHvAlarmAction({}, [it1], 'ack', 'kim', now)
    expect(a.done).toEqual(['vmw-c1-a1'])
    expect(validHvAck(a.acks, it1.id, it1.since)?.by).toBe('kim')
    expect(applyHvAlarmAction(a.acks, [it1], 'ack', 'lee', now).done).toEqual([])
    const b = applyHvAlarmAction(a.acks, [it1], 'unack', 'kim', now)
    expect(b.done).toEqual(['vmw-c1-a1'])
    expect(b.acks[it1.id]).toBeUndefined()
  })
  it('삭제는 확인도 남기고, 되돌리면 확인만 남음', () => {
    const a = applyHvAlarmAction({}, [it1], 'delete', 'kim', now)
    expect(a.acks[it1.id].deletedAt).toBeTruthy()
    expect(a.acks[it1.id].at).toBeTruthy()
    const b = applyHvAlarmAction(a.acks, [it1], 'restore', 'kim', now)
    expect(b.acks[it1.id].deletedAt).toBeUndefined()
    expect(b.acks[it1.id].at).toBeTruthy()
  })
  it('다시 생긴 경보(발생 시각이 다름)에는 기록이 안 맞음', () => {
    const a = applyHvAlarmAction({}, [it1], 'delete', 'kim', now)
    expect(validHvAck(a.acks, it1.id, '2026-12-06T00:00:00Z')).toBeNull()
  })
  it('90일 지난 기록은 버림', () => {
    const old = { 'vmw-c1-old': { since: 'x', by: 'k', at: '2026-08-01T00:00:00Z' } }
    expect(applyHvAlarmAction(old, [it1], 'ack', 'kim', now).acks['vmw-c1-old']).toBeUndefined()
  })
})
