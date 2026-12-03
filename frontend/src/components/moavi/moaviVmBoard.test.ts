// MOAVI VM 관제판 계산 — 대수·정상률·정렬·묶기·보기·표시 VM 거르기, 자동 해제 '없음'
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { describe, expect, it } from 'vitest'

import { moaviBoardGroups, moaviBoardMode, moaviCounts, moaviCpuPct, moaviHealthPct, moaviPct, moaviSortVms } from './moaviVmBoard'
import { moaviIsOn, moaviMaintText, moaviNormalizeVmFilter, moaviVmFilterPass } from './moaviVmHealth'
import { moaviUntilOf } from './MoaviVmMaintDialog'

const vm = (o: any) => ({ connId: 'c1', cluster: 'FC-DC', node: 'n1', vmid: 100, name: 'vm', state: 'running', since: 1, ...o, _k: `${o.connId || 'c1'}:${o.vmid ?? 100}` })

const LIST = [
  vm({ vmid: 101 }),
  vm({ vmid: 102, state: 'unresponsive' }),
  vm({ vmid: 103, state: 'admin-stop' }),
  vm({ vmid: 104, state: 'running', restart: { at: 5 } }),
  vm({ vmid: 105, state: 'hang-suspect' }),
  vm({ vmid: 106, state: 'running', maintenance: { by: 'kim', at: 1 } }),
  vm({ vmid: 107, state: 'stopped' }),
  vm({ vmid: 108, state: 'unexpected-stop', connId: 'c2', cluster: 'GS-DC', node: 'g1' }),
]

describe('counts and health', () => {
  it('counts each state once and keeps maintenance apart', () => {
    const k = moaviCounts(LIST)
    expect(k).toMatchObject({ total: 8, ok: 2, bad: 2, stop: 1, hung: 1, warn: 2, suspect: 1, admin: 1, off: 1, maint: 1 })
  })

  it('health = running ÷ (running + abnormal + possibly hung), restarts not counted twice', () => {
    expect(moaviHealthPct(moaviCounts(LIST))).toBe(40)
    expect(moaviHealthPct(moaviCounts([vm({ state: 'admin-stop' })]))).toBeNull()
    expect(moaviHealthPct(moaviCounts([vm({}), vm({ vmid: 2, restart: { at: 1 } })]))).toBe(100)
  })
})

describe('ordering and grouping', () => {
  it('puts problems first (danger → warning), then maintenance, running, stopped', () => {
    expect(moaviSortVms(LIST.filter(v => v.connId === 'c1')).map(v => v.vmid)).toEqual([102, 105, 104, 106, 101, 103, 107])
  })

  it('groups cluster → node with node usage, clusters and nodes with problems first', () => {
    const groups = moaviBoardGroups([
      vm({ vmid: 1, node: 'a' }), vm({ vmid: 2, node: 'b', state: 'unresponsive' }),
      vm({ vmid: 3, connId: 'c0', cluster: 'AA-DC', node: 'x' }),
    ], { 'c1:b': { cpu: 0.5, mem: 1, maxmem: 4 } })
    expect(groups.map(g => [g.cluster, g.problems, g.vmCount])).toEqual([['FC-DC', 1, 2], ['AA-DC', 0, 1]])
    expect(groups[0].nodes.map(n => n.node)).toEqual(['b', 'a'])
    expect(groups[0].nodes[0].usage).toMatchObject({ cpu: 0.5 })
  })

  it('percent helpers', () => {
    expect(moaviCpuPct(0.123)).toBe(12)
    expect(moaviCpuPct(undefined)).toBeNull()
    expect(moaviPct(1, 4)).toBe(25)
    expect(moaviPct(1, 0)).toBeNull()
    expect(moaviIsOn({ state: 'hang-suspect' })).toBe(true)
    expect(moaviIsOn({ state: 'admin-stop' })).toBe(false)
  })
})

describe('view mode', () => {
  it('auto picks the board only when the widget is large enough', () => {
    expect(moaviBoardMode('auto', 800, 500)).toBe('board')
    expect(moaviBoardMode('auto', 600, 500)).toBe('tiles')
    expect(moaviBoardMode('auto', 800, 300)).toBe('tiles')
    expect(moaviBoardMode('board', 0, 0)).toBe('board')
    expect(moaviBoardMode('tiles', 2000, 2000)).toBe('tiles')
    expect(moaviBoardMode(undefined, 0, 0)).toBe('tiles')
  })
})

describe('VMs to show', () => {
  it('normalizes and filters by key', () => {
    expect(moaviNormalizeVmFilter(undefined)).toEqual({ mode: 'all', keys: [] })
    expect(moaviNormalizeVmFilter({ mode: 'only', keys: ['c1:1', 'c1:1', 'bad', 3] })).toEqual({ mode: 'only', keys: ['c1:1'] })
    const only = moaviVmFilterPass({ mode: 'only', keys: ['c1:1'] })
    const exclude = moaviVmFilterPass({ mode: 'exclude', keys: ['c1:1'] })
    expect([only('c1:1'), only('c1:2')]).toEqual([true, false])
    expect([exclude('c1:1'), exclude('c1:2')]).toEqual([false, true])
    expect(moaviVmFilterPass({ mode: 'weird', keys: ['c1:1'] })('c1:1')).toBe(true)
  })
})

describe('maintenance without auto-end', () => {
  it("'none' sends no end time and the text says it lasts until ended", () => {
    expect(moaviUntilOf('none', 1000)).toBeNull()
    expect(moaviUntilOf('2', 1000)).toBe(1000 + 2 * 3600_000)
    expect(moaviMaintText({ by: 'kim', at: 0 }, false)).toContain('점검 끝 전까지')
    expect(moaviMaintText({ by: 'kim', at: 0 }, true)).toContain('until ended manually')
  })
})
