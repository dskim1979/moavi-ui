import { describe, expect, it } from 'vitest'

import { overviewRows } from '@/lib/moavi/storage/overview'
import { issuesFor, worstUsage } from './OverviewCards'

const row = (shared: boolean, used: number[]) =>
  overviewRows([
    {
      id: 'c:local', connId: 'c', connName: 'C', storage: 'local', type: shared ? 'rbd' : 'dir', shared,
      enabled: true, status: 'available', content: ['iso'],
      used: used.reduce((a, b) => a + b, 0), total: used.length * 100,
      nodeBreakdown: used.map((u, i) => ({ node: 'n' + (i + 1), used: u, total: 100 }))
    } as any
  ])

describe('storage usage warnings', () => {
  it('warns about the fullest node of a local storage even when the average is low', () => {
    const [issue, ...rest] = issuesFor(row(false, [20, 92, 10, 80]), '', [])
    expect(rest).toEqual([])
    expect(issue).toMatchObject({ kind: 'usage', critical: true, usage: { node: 'n2', rate: 92, free: 8, others: 1 } })
  })
  it('stays quiet when every node has room', () => {
    expect(issuesFor(row(false, [20, 74, 10]), '', [])).toEqual([])
  })
  it('judges a shared storage as one pool', () => {
    expect(worstUsage(row(true, [60])[0])).toEqual({ rate: 60, free: 40 })
    expect(issuesFor(row(true, [80]), '', [])[0].usage).toEqual({ rate: 80, free: 20 })
  })
})
