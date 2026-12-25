import { describe, expect, it } from 'vitest'

import { claimMove, followMove, releaseMove, runningMove } from './hostMoveJobs'

describe('claimMove', () => {
  it('lets one move per VM at a time', () => {
    const a = claimMove('c1', 'vm-1', 'host-2')
    expect(a).not.toBeNull()
    expect(claimMove('c1', 'vm-1', 'host-3')).toBeNull()
    expect(claimMove('c1', 'vm-2', 'host-3')).not.toBeNull()
    expect(runningMove('c1', 'vm-1')?.host).toBe('host-2')
    releaseMove(a!)
    expect(runningMove('c1', 'vm-1')).toBeNull()
    expect(claimMove('c1', 'vm-1', 'host-3')).not.toBeNull()
  })
})

describe('followMove', () => {
  const clock = () => {
    let t = 0
    return { now: () => t, sleep: async (ms: number) => { t += ms } }
  }
  it('does not fail when MOAVI loses vCenter for a while', async () => {
    const c = clock()
    const answers: Array<() => Promise<any>> = [
      async () => ({ status: 'running' }),
      async () => { throw new Error('ECONNRESET') },
      async () => { throw new Error('ECONNRESET') },
      async () => ({ status: 'done' }),
    ]
    let i = 0
    expect(await followMove(() => answers[i++](), { ...c, pollMs: 10_000 })).toEqual({ status: 'done' })
  })
  it('reports a vSphere failure', async () => {
    const c = clock()
    expect(await followMove(async () => ({ status: 'error', error: 'boom' }), { ...c })).toEqual({ status: 'error', error: 'boom' })
  })
  it('gives up as unconfirmed (not failed) after a long outage', async () => {
    const c = clock()
    const out = await followMove(async () => { throw new Error('down') }, { ...c, pollMs: 60_000, giveUpMs: 300_000 })
    expect(out.status).toBe('unknown')
  })
})
