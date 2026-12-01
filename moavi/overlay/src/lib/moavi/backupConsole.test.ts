import { describe, expect, it } from 'vitest'

import { addLatestBackups, buildBackupFlow, buildJobBody, combinedEfficiency, describeSchedule, mergeOverview, storeEfficiency, totalPoints, vmLatestBackup, buildRestoreBody, dailyResults, driveActivity, last24hCounts, parsePrune, pbsJobRow, pbsTaskSession, pbsTaskStatus, pveRunStatus, toCoverageJob, flowColumns, jobRetention, overallHealth, upcomingRuns } from './backupConsole'

const conn = { id: 'c1', name: 'pbs' }

describe('backup overview loaded in parts', () => {
  const conns = [{ id: 'a' }, { id: 'b' }]

  it('stays empty until datastores arrive, whatever came first', () => {
    expect(mergeOverview(conns, { points: { a: 3, b: 4 } })).toEqual([])
  })

  it('shows datastores before the slower parts, without inventing zero points', () => {
    const [a] = mergeOverview(conns, { stores: { a: [{ name: 'main' }], b: null } })

    expect(a.datastores).toEqual(['main'])
    expect(a.points).toBeNull()
    expect(a.media).toEqual([])
    expect(totalPoints(mergeOverview(conns, { stores: { a: [], b: [] } }))).toBeNull()
  })

  it('draws capacity first and lays the slower datastore detail over the same rows', () => {
    const stores = { a: [{ name: 'main', used: 5 }, { name: 'tape', used: 1 }], b: [] }
    const [before] = mergeOverview(conns, { stores })

    expect(before.datastoreRows).toEqual(stores.a)

    const [after] = mergeOverview(conns, { stores, details: { a: [{ name: 'main', used: 6, gcStatus: { 'disk-bytes': 10 } }], b: null } })

    expect(after.datastoreRows).toEqual([{ name: 'main', used: 6, gcStatus: { 'disk-bytes': 10 } }, { name: 'tape', used: 1 }])
    expect(after.datastores).toEqual(['main', 'tape'])
  })

  it('adds up the servers that answered and keeps a real zero', () => {
    const overview = mergeOverview(conns, {
      stores: { a: [], b: [] },
      points: { a: 0, b: null },
      devices: { a: { drives: [{ name: 'd1' }], media: null }, b: null },
    })

    expect(overview[0].points).toBe(0)
    expect(overview[0].drives).toEqual([{ name: 'd1' }])
    expect(overview[0].media).toEqual([])
    expect(overview[1].points).toBeNull()
    expect(totalPoints(overview)).toBe(0)
  })
})

describe('backup console status', () => {
  it('maps PVE run states', () => {
    expect(pveRunStatus('ok')).toBe('ok')
    expect(pveRunStatus('post_step_failed')).toBe('warning')
    expect(pveRunStatus('partial')).toBe('failed')
    expect(pveRunStatus('running')).toBe('running')
  })

  it('maps PBS task states', () => {
    expect(pbsTaskStatus('OK')).toBe('ok')
    expect(pbsTaskStatus('WARNINGS: 2')).toBe('warning')
    expect(pbsTaskStatus('connection error')).toBe('failed')
    expect(pbsTaskStatus(null)).toBeNull()
  })

  it('counts the last 24 hours, keeping running apart', () => {
    const now = 1000000
    const counts = last24hCounts([
      { status: 'ok', start: now - 100 },
      { status: 'failed', start: now - 200 },
      { status: 'warning', start: now - 90000 },
      { status: 'running', start: now - 90000 },
    ] as never, now)

    expect(counts).toEqual({ ok: 1, warning: 0, failed: 1, running: 1 })
  })
})

describe('PBS rows', () => {
  it('links a task to its job by the last part of the worker id', () => {
    const job = pbsJobRow(conn, { id: 's-nightly', type: 'sync', store: 'b', lastRunState: 'OK', nextRun: '2026-01-01T00:00:00Z' }, new Set())
    const s = pbsTaskSession(conn, { upid: 'u', worker_type: 'syncjob', worker_id: 'r:b:c:s-nightly', starttime: 10, endtime: 20, status: 'WARNINGS: 1' }, [job])

    expect(job.nextRun).toBe(1767225600)
    expect(s).toMatchObject({ jobKey: job.key, name: 's-nightly', status: 'warning', durationSec: 10 })
  })

  it('links a GC task to its gc-<store> job', () => {
    const gc = pbsJobRow(conn, { id: 'gc-main', type: 'gc', datastore: 'main', comment: 'GC', schedule: 'daily' }, new Set())
    const s = pbsTaskSession(conn, { upid: 'u', worker_type: 'garbage_collection', worker_id: 'main', starttime: 10, endtime: 20, status: 'OK' }, [gc])

    expect(s?.jobKey).toBe(gc.key)
  })

  it('skips tasks that are not jobs and marks open tasks as running', () => {
    expect(pbsTaskSession(conn, { upid: 'u', worker_type: 'backup', worker_id: 'x', starttime: 1 }, [])).toBeNull()
    expect(pbsTaskSession(conn, { upid: 'u', worker_type: 'verify', worker_id: 'b:vm/1', starttime: 1 }, [])?.status).toBe('running')
  })
})

describe('data reduction', () => {
  it('is original size over disk use, unknown before a GC', () => {
    expect(storeEfficiency({ 'index-data-bytes': 1000, 'disk-bytes': 80 })?.factor).toBe(12.5)
    expect(storeEfficiency({ 'index-data-bytes': 0, 'disk-bytes': 0 })).toBeNull()
    expect(storeEfficiency(null)).toBeNull()
  })

  it('combines stores by bytes and skips the unknown ones', () => {
    const rows = [{ gcStatus: { 'index-data-bytes': 1000, 'disk-bytes': 100 } }, { gcStatus: { 'index-data-bytes': 100, 'disk-bytes': 100 } }, { gcStatus: null }]

    expect(combinedEfficiency(rows)?.factor).toBe(5.5)
    expect(combinedEfficiency([{ gcStatus: null }])).toBeNull()
  })
})

describe('latest backup of a protected VM', () => {
  const jobs = new Map([['pve:c1:j1', { target: 'pbs-a' }]])
  const storages = { c1: [{ id: 'pbs-a', datastore: 'main', namespace: 'ns1' }] }
  const gcStatus = { 'index-data-bytes': 100, 'disk-bytes': 10 }
  const overview = [{ conn: { id: 'p1' }, datastoreRows: [{ name: 'main', gcStatus }] }]
  const point = (over: any) => ({ datastore: 'main', namespace: 'ns1', backupType: 'vm', backupId: '101', backupTime: 10, size: 5, ...over })
  const vm = { connId: 'c1', vmid: 101, type: 'qemu', jobIds: ['j1'] }

  it('finds the newest point through the storage of the job', () => {
    const index = addLatestBackups(new Map(), 'p1', [point({}), point({ backupTime: 20, size: 7 })])

    expect(vmLatestBackup(vm, jobs, storages, overview, index)).toMatchObject({ size: 7, time: 20, efficiency: { factor: 10 } })
  })

  it('does not take the same VMID of another namespace, type or server', () => {
    const index = addLatestBackups(new Map(), 'p1', [point({ namespace: 'other' }), point({ backupType: 'ct' })])

    addLatestBackups(index, 'p2', [point({})])
    expect(vmLatestBackup(vm, jobs, storages, overview, index)).toBeNull()
  })

  it('gives up when two servers have a datastore of that name', () => {
    const index = addLatestBackups(new Map(), 'p1', [point({})])
    const both = [...overview, { conn: { id: 'p2' }, datastoreRows: [{ name: 'main' }] }]

    expect(vmLatestBackup(vm, jobs, storages, both, index)).toBeNull()
  })
})

describe('schedule text', () => {
  it('reads the schedule forms of PVE and PBS', () => {
    expect(describeSchedule('daily')).toEqual({ key: 'sch_daily', vars: { time: '00:00' } })
    expect(describeSchedule('2:30')).toEqual({ key: 'sch_daily', vars: { time: '02:30' } })
    expect(describeSchedule('daily 21:00')).toEqual({ key: 'sch_daily', vars: { time: '21:00' } })
    expect(describeSchedule('sat 03:00')).toEqual({ key: 'sch_days', vars: { time: '03:00' }, days: ['sat'] })
    expect(describeSchedule('SUN')).toEqual({ key: 'sch_days', vars: { time: '00:00' }, days: ['sun'] })
    expect(describeSchedule('mon,wed,fri 02:00')?.days).toEqual(['mon', 'wed', 'fri'])
    expect(describeSchedule('mon..fri 02:00')).toEqual({ key: 'sch_weekdays', vars: { time: '02:00' } })
    expect(describeSchedule('sat,sun 02:00')?.key).toBe('sch_weekend')
    expect(describeSchedule('mon..sun 02:00')?.key).toBe('sch_daily')
    expect(describeSchedule('*-*-15 01:00')).toEqual({ key: 'sch_monthly', vars: { day: 15, time: '01:00' } })
    expect(describeSchedule('monthly')?.key).toBe('sch_monthly')
    expect(describeSchedule('hourly')?.key).toBe('sch_hourly')
    expect(describeSchedule('*:15')).toEqual({ key: 'sch_hourlyAt', vars: { minute: '15' } })
    expect(describeSchedule('*/15')).toEqual({ key: 'sch_everyMin', vars: { n: 15 } })
    expect(describeSchedule('*/2:00')).toEqual({ key: 'sch_everyHour', vars: { n: 2 } })
  })

  it('leaves what it cannot read to the raw value', () => {
    for (const raw of ['', null, '*/15 * * * *', '0 */2 * * *', '25:00', 'fri..mon 02:00', 'mon 02:00 extra', '2026-01-01 02:00', '*-*-32 01:00', '02,14:00']) {
      expect(describeSchedule(raw)).toBeNull()
    }
  })
})

describe('retention', () => {
  it('parses string and object forms', () => {
    expect(parsePrune('keep-last=3,keep-weekly=4')).toMatchObject({ keepLast: '3', keepWeekly: '4', keepDaily: '' })
    expect(parsePrune({ 'keep-daily': 7 })).toMatchObject({ keepDaily: '7' })
  })

  it('falls back to maxfiles only when no rule exists', () => {
    expect(parsePrune(null, 5).keepLast).toBe('5')
    expect(parsePrune('keep-daily=7', 5).keepLast).toBe('')
  })
})

describe('coverage job', () => {
  it('rebuilds the PVE selection', () => {
    expect(toCoverageJob({ id: 'a', enabled: true, selectionMode: 'all', excludedVmids: ['1', '2'] })).toMatchObject({ all: 1, exclude: '1,2', enabled: 1 })
    expect(toCoverageJob({ id: 'b', enabled: false, selectionMode: 'include', vmids: ['3'] })).toMatchObject({ all: 0, vmid: '3', enabled: 0 })
  })
})

describe('job request', () => {
  const form = { enabled: true, storage: 's', schedule: '02:00', node: '', mode: 'snapshot', compress: 'zstd', pool: 'p', vmids: ['1'], excludedVmids: ['2'], comment: ' daily ', mailto: '', mailnotification: 'always', keepLast: '7', keepDaily: '', keepWeekly: '0' }

  it('sends exclusions as all + excludedVmids, which is what the routes read', () => {
    expect(buildJobBody({ ...form, selectionMode: 'exclude' })).toMatchObject({ selectionMode: 'all', excludedVmids: ['2'], vmids: [], pool: '' })
  })

  it('drops the lists of the other modes', () => {
    expect(buildJobBody({ ...form, selectionMode: 'include' })).toMatchObject({ selectionMode: 'include', vmids: ['1'], excludedVmids: [], pool: '' })
    expect(buildJobBody({ ...form, selectionMode: 'pool' })).toMatchObject({ selectionMode: 'pool', pool: 'p', vmids: [], excludedVmids: [] })
  })

  it('sends only positive retention rules and never maxfiles', () => {
    const body = buildJobBody({ ...form, selectionMode: 'all' })

    expect(body.keepLast).toBe(7)
    expect(body).not.toHaveProperty('keepDaily')
    expect(body).not.toHaveProperty('keepWeekly')
    expect(body).not.toHaveProperty('maxfiles')
    expect(body.comment).toBe('daily')
  })
})

describe('restore request', () => {
  const point = { datastore: 'd', namespace: '', backupType: 'vm', backupId: '100', backupTimeIso: '2026-01-01T00:00:00Z' }

  it('uses PBS coordinates and adds force only over an existing guest', () => {
    const plain = buildRestoreBody({ pbsId: 'p', point, vmid: 200, guestType: 'qemu', targetExists: false })

    expect(plain).toEqual({ vmid: 200, type: 'qemu', pbsBackup: { pbsId: 'p', datastore: 'd', namespace: '', backupPath: 'backup/vm/100/2026-01-01T00:00:00Z' } })
    expect(buildRestoreBody({ pbsId: 'p', point, vmid: 100, guestType: 'qemu', targetExists: true }).force).toBe(true)
  })

  it('keeps live restore to VMs', () => {
    expect(buildRestoreBody({ pbsId: 'p', point, vmid: 200, guestType: 'qemu', targetExists: false, live: true }).live).toBe(true)
    expect(buildRestoreBody({ pbsId: 'p', point, vmid: 200, guestType: 'lxc', targetExists: false, live: true })).not.toHaveProperty('live')
  })

  it('passes the options through', () => {
    expect(buildRestoreBody({ pbsId: 'p', point, vmid: 200, guestType: 'qemu', targetExists: false, storage: 'x', bwlimit: '500', unique: true, start: true, name: 'n', restoreTags: false }))
      .toMatchObject({ storage: 'x', bwlimit: 500, unique: true, start: true, name: 'n', restoreTags: false })
  })
})

describe('backup flow', () => {
  const job = (over: any) => ({ key: over.id, source: 'pbs', connId: 'p2', connName: 'c', id: 'j', name: 'n', type: 'backup', enabled: true, schedule: '', target: 's', running: false, lastStatus: 'ok', lastAt: null, lastReason: '', nextRun: null, raw: {}, ...over })
  const pbs = [
    { conn: { id: 'p1', name: 'main', baseUrl: 'https://10.0.0.1:8007' }, datastores: ['a'], remotes: [] },
    { conn: { id: 'p2', name: 'replica' }, datastores: ['b'], remotes: [{ name: 'r', host: '10.0.0.1' }] },
  ]

  it('has no edges without jobs', () => {
    expect(buildBackupFlow({ jobs: [], pbs, pveStorages: {} })).toEqual({ nodes: [], edges: [] })
  })

  it('links a cluster to the datastore behind its storage', () => {
    const flow = buildBackupFlow({ jobs: [job({ id: 'x', connId: 'c1', connName: 'prod', target: 'st1' })] as never, pbs, pveStorages: { c1: [{ id: 'st1', datastore: 'a' }] } })

    expect(flow.edges[0]).toMatchObject({ from: 'pve:c1', to: 'ds:p1:a', kind: 'backup', state: 'ok' })
  })

  it('draws a pull sync from the remote store to the local one, in a later column', () => {
    const flow = buildBackupFlow({ jobs: [job({ id: 's', type: 'sync', target: 'b', running: true, raw: { remote: 'r', remoteStore: 'a' } })] as never, pbs, pveStorages: {} })

    expect(flow.edges[0]).toMatchObject({ from: 'ds:p1:a', to: 'ds:p2:b', kind: 'replication', state: 'running' })
    expect(flow.nodes.find(n => n.id === 'ds:p2:b')?.col).toBe(2)
  })

  it('reverses a push sync', () => {
    const flow = buildBackupFlow({ jobs: [job({ id: 's', type: 'sync', target: 'b', raw: { remote: 'r', remoteStore: 'a', _raw: { 'sync-direction': 'push' } } })] as never, pbs, pveStorages: {} })

    expect(flow.edges[0]).toMatchObject({ from: 'ds:p2:b', to: 'ds:p1:a' })
  })

  it('keeps an unknown remote as an external node, and the worst state on a shared edge', () => {
    const flow = buildBackupFlow({
      jobs: [
        job({ id: 'a', type: 'sync', target: 'b', raw: { remote: 'far', remoteStore: 'z' } }),
        job({ id: 'b', type: 'sync', target: 'b', lastStatus: 'failed', raw: { remote: 'far', remoteStore: 'z' } }),
      ] as never,
      pbs,
      pveStorages: {},
    })

    expect(flow.nodes.find(n => n.kind === 'external')?.sub).toBe('far')
    expect(flow.edges).toHaveLength(1)
    expect(flow.edges[0].state).toBe('failed')
  })
})

describe('dashboard helpers', () => {
  it('reports a drive as busy from PBS activity or a running tape job', () => {
    expect(driveActivity({ name: 'd', activity: 'writing' }, [], 'p')).toBe('writing')
    expect(driveActivity({ name: 'd', activity: 'no-activity' }, [], 'p')).toBeNull()
    expect(driveActivity({ name: 'd' }, [{ type: 'tape', connId: 'p', running: true, raw: { drive: 'd' } }] as never, 'p')).toBe('writing')
  })

  it('counts runs per local day and skips running ones', () => {
    const now = new Date(2026, 10, 5, 12)
    const at = (d: number) => Math.floor(new Date(2026, 10, d, 3).getTime() / 1000)
    const days = dailyResults([{ start: at(5), status: 'ok' }, { start: at(5), status: 'failed' }, { start: at(4), status: 'running' }, { start: at(1), status: 'ok' }] as never, 3, now)

    expect(days.map(d => [d.ok, d.failed])).toEqual([[0, 0], [0, 0], [1, 1]])
  })
})

describe('dashboard summary', () => {
  it('rates overall health from failures, warnings, coverage and storage', () => {
    const none = { failed: 0, warning: 0 }

    expect(overallHealth({ counts: none, uncovered: 0, usages: [40] }).level).toBe('ok')
    expect(overallHealth({ counts: none, uncovered: 2, usages: [40] }).level).toBe('warning')
    expect(overallHealth({ counts: none, uncovered: 0, usages: [85] }).level).toBe('warning')
    expect(overallHealth({ counts: none, uncovered: 0, usages: [95] }).level).toBe('critical')
    expect(overallHealth({ counts: { failed: 1, warning: 3 }, uncovered: 0, usages: [] }).level).toBe('critical')
  })

  it('lists enabled scheduled jobs nearest first', () => {
    const jobs = [{ name: 'c', enabled: true, nextRun: 30 }, { name: 'off', enabled: false, nextRun: 1 }, { name: 'a', enabled: true, nextRun: 10 }, { name: 'none', enabled: true, nextRun: null }] as any

    expect(upcomingRuns(jobs, 5).map(j => j.name)).toEqual(['a', 'c'])
    expect(upcomingRuns(jobs, 1).map(j => j.name)).toEqual(['a'])
  })

  it('keeps nodes inside the width and only spends space on used columns', () => {
    const wide = flowColumns([0, 1, 1, 3], 1000, 172)

    expect(wide.get(0)).toBe(8)
    expect(wide.get(3)).toBe(1000 - 8 - 172)
    expect(wide.get(2)).toBeUndefined()
    expect(flowColumns([0], 1000, 172).get(0)).toBe(8)
  })
})

describe('jobRetention', () => {
  it('reads keep rules per job type', () => {
    expect(jobRetention({ type: 'backup', raw: { pruneBackups: 'keep-last=3,keep-weekly=2' } } as any)).toEqual([['last', 3], ['weekly', 2]])
    expect(jobRetention({ type: 'backup', raw: {} } as any)).toBeNull()
    expect(jobRetention({ type: 'prune', raw: { keepDaily: 7, keepYearly: 0 } } as any)).toEqual([['daily', 7]])
    expect(jobRetention({ type: 'verify', raw: { outdatedAfter: 30 } } as any)).toEqual([['outdated', 30]])
    expect(jobRetention({ type: 'sync', raw: {} } as any)).toBeNull()
  })
})
