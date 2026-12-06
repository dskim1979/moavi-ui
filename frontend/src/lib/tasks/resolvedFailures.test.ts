// MOAVI: 작업 표시줄 — 해결된 실패를 오류로 세지 않음
import { describe, expect, it } from 'vitest'

import { resolvedFailureIds } from './resolvedFailures'

const t = (id: string, type: string, status: string, start: string, entity = 'qemu/109', connectionId = 'c1') => ({ id, type, status, startTime: start, endTime: start, entity, connectionId, node: 'pve1' })

describe('resolvedFailureIds', () => {
  it('a failed shutdown is resolved by a later successful shutdown or stop of the same VM', () => {
    const tasks = [
      t('a', 'qmshutdown', "can't lock file '/var/lock/qemu-server/lock-109.conf' - got timeout", '2026-12-06T01:00:00Z'),
      t('b', 'qmstop', 'OK', '2026-12-06T01:05:00Z'),
    ]
    expect([...resolvedFailureIds(tasks)]).toEqual(['a'])
  })
  it('stays open when the later success is another VM, another cluster, another kind, or earlier', () => {
    const fail = t('a', 'qmshutdown', 'got timeout', '2026-12-06T01:00:00Z')
    expect(resolvedFailureIds([fail, t('b', 'qmstop', 'OK', '2026-12-06T01:05:00Z', 'qemu/110')]).size).toBe(0)
    expect(resolvedFailureIds([fail, t('b', 'qmstop', 'OK', '2026-12-06T01:05:00Z', 'qemu/109', 'c2')]).size).toBe(0)
    expect(resolvedFailureIds([fail, t('b', 'qmstart', 'OK', '2026-12-06T01:05:00Z')]).size).toBe(0)
    expect(resolvedFailureIds([fail, t('b', 'qmshutdown', 'OK', '2026-12-06T00:55:00Z')]).size).toBe(0)
  })
  it('a warning counts as success, a running task does not', () => {
    const fail = t('a', 'vzdump', 'ERROR: backup failed', '2026-12-06T01:00:00Z')
    expect(resolvedFailureIds([fail, t('b', 'vzdump', 'WARNINGS: 1', '2026-12-06T02:00:00Z')]).has('a')).toBe(true)
    expect(resolvedFailureIds([fail, t('b', 'vzdump', 'running', '2026-12-06T02:00:00Z')]).has('a')).toBe(false)
  })
})
