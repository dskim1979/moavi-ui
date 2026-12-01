import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { findMany, loadRuns, getAll, getConn, getPbsConn } = vi.hoisted(() => ({
  findMany: vi.fn(),
  loadRuns: vi.fn(),
  getAll: vi.fn(),
  getConn: vi.fn(),
  getPbsConn: vi.fn(),
}))

vi.mock('@/lib/db/prisma', () => ({ prisma: { connection: { findMany } } }))
vi.mock('@/lib/backups/vzdumpRunsService', () => ({ DEFAULT_DAYS: 30, loadBackupRunsRaw: loadRuns }))
vi.mock('@/lib/backups/pbsSnapshots', () => ({ getAllBackups: getAll }))
vi.mock('@/lib/connections/getConnection', () => ({ getConnectionById: getConn, getPbsConnectionByIdUnscoped: getPbsConn }))
vi.mock('@/lib/i18n/date', () => ({ getDateLocale: (l: string) => (l === 'ko' ? 'ko-KR' : 'en-US') }))

import { FIRST_DELAY_MS, PBS_EVERY_MS, PVE_EVERY_MS, prewarmPbsBackups, prewarmPveRuns, startMoaviBackupPrewarm } from './backupPrewarm'

beforeEach(() => {
  vi.clearAllMocks()
  findMany.mockImplementation(async ({ where }: any) => (where.type === 'pve'
    ? [{ id: 'pve1', type: 'pve', tenantId: 't1' }, { id: 'pve2', type: 'pve', tenantId: null }]
    : [{ id: 'pbs1', type: 'pbs', tenantId: null }]))
  getConn.mockImplementation(async (id: string) => ({ id }))
  getPbsConn.mockImplementation(async (id: string) => ({ id }))
  loadRuns.mockResolvedValue({})
  getAll.mockResolvedValue({ data: [], warnings: [], fromCache: false })
})

afterEach(() => {
  vi.useRealTimers()
  delete (globalThis as any).__moaviBackupPrewarm
  delete process.env.MOAVI_BACKUP_PREWARM
  delete process.env.DEMO_MODE
})

describe('backup prewarm', () => {
  it('fills the run history cache the screen reads (30 days, each connection with its tenant)', async () => {
    expect(await prewarmPveRuns()).toEqual([['pve1', null], ['pve2', null]])
    expect(getConn).toHaveBeenCalledWith('pve1', 't1')
    expect(getConn).toHaveBeenCalledWith('pve2', undefined)
    expect(loadRuns).toHaveBeenCalledWith({ id: 'pve1' }, 'pve1', { days: 30 })
  })

  it('keeps going when one cluster cannot be read', async () => {
    loadRuns.mockRejectedValueOnce(new Error('node down'))

    expect(await prewarmPveRuns()).toEqual([['pve1', 'node down'], ['pve2', null]])
  })

  it('fills the snapshot list cache in both screen languages', async () => {
    expect(await prewarmPbsBackups()).toEqual([['pbs1', null]])
    expect(getAll.mock.calls).toEqual([
      ['pbs1', { id: 'pbs1' }, 'default', 'ko-KR'],
      ['pbs1', { id: 'pbs1' }, 'default', 'en-US'],
    ])
  })

  it('starts after the first delay, repeats, and never overlaps a slow run', async () => {
    vi.useFakeTimers()
    let release!: () => void

    loadRuns.mockImplementation(() => new Promise<void>(r => { release = r }))
    startMoaviBackupPrewarm()
    startMoaviBackupPrewarm() // 두 번 불러도 타이머는 한 벌

    await vi.advanceTimersByTimeAsync(FIRST_DELAY_MS)
    expect(loadRuns).toHaveBeenCalledTimes(1) // pve1 이 아직 끝나지 않음
    expect(getAll).toHaveBeenCalledTimes(2)

    await vi.advanceTimersByTimeAsync(PVE_EVERY_MS)
    expect(loadRuns).toHaveBeenCalledTimes(1) // 앞 회차가 도는 중이라 건너뜀

    release()
    await vi.advanceTimersByTimeAsync(0)
    release()
    await vi.advanceTimersByTimeAsync(PBS_EVERY_MS)
    expect(getAll.mock.calls.length).toBeGreaterThanOrEqual(4)
  })

  it('can be switched off and does not run on the demo', async () => {
    vi.useFakeTimers()
    process.env.MOAVI_BACKUP_PREWARM = '0'
    startMoaviBackupPrewarm()
    delete process.env.MOAVI_BACKUP_PREWARM
    process.env.DEMO_MODE = 'true'
    startMoaviBackupPrewarm()
    await vi.advanceTimersByTimeAsync(FIRST_DELAY_MS + PBS_EVERY_MS)

    expect(findMany).not.toHaveBeenCalled()
  })
})
