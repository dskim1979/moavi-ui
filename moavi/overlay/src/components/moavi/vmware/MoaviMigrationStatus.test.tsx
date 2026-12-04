// MOAVI 이관·복제 현황 — 복구 시점 막대, 단계 칸, 해결된 실패, 화면
import { cleanup, fireEvent, waitFor } from '@testing-library/react'
import { SWRConfig } from 'swr'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { renderWithProviders, screen } from '@/__tests__/setup/renderWithProviders'

import MoaviMigrationStatus, { migrationStage, replicaState, resolvedFailures, rpoBar, schedulePeriodMs, type StatusJob } from './MoaviMigrationStatus'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const ago = (m: number) => new Date(Date.now() - m * 60_000).toISOString()
const rep = (over: Record<string, unknown> = {}) => ({
  id: 'r1', status: 'delta_sync', currentStep: 'replica_idle', error: null, progress: 90, targetConnectionId: 't', targetNode: 'pve01', targetStorage: 's', targetVmid: 109,
  syncIntervalSec: null, startedAt: ago(600), completedAt: null, firstCopyAt: ago(590), lastSyncAt: ago(2), lastSyncBytes: 0, passes: 1, lastError: null, lastErrorAt: null,
  hasCopy: true, diskBytes: 1, failover: null, running: true, retryScheduled: false, schedule: { kind: 'daily', times: ['02:00'], tz: 'Asia/Seoul' }, nextRunAt: new Date(Date.now() + 3_600_000).toISOString(),
  ...over,
}) as any

describe('helpers', () => {
  it('measures the recovery point against one schedule period', () => {
    expect(schedulePeriodMs({ kind: 'every', hours: 4 })).toBe(4 * 3_600_000)
    expect(schedulePeriodMs({ kind: 'daily', times: ['02:00', '14:00'], tz: 'UTC' })).toBe(12 * 3_600_000)
    expect(rpoBar(rep()).tone).toBe('ok')
    expect(rpoBar(rep({ lastSyncAt: ago(60 * 30) })).tone).toBe('warn')
    expect(rpoBar(rep({ lastError: 'x' })).tone).toBe('bad')
    expect(rpoBar(rep({ lastSyncAt: null })).tone).toBe('none')
  })

  it('tells an idle replica from one that is copying', () => {
    expect(replicaState(rep()).key).toBe('protect')
    expect(replicaState(rep({ currentStep: 'delta_7', bytesTransferred: 50, totalBytes: 100 }))).toMatchObject({ key: 'syncing', pct: 50 })
    expect(replicaState(rep({ hasCopy: false, status: 'full_copy', currentStep: 'full_copy', progress: 40 }))).toMatchObject({ key: 'first', pct: 40 })
  })

  it('maps a job to its stage box', () => {
    expect(migrationStage({ status: 'full_copy' })).toEqual({ warm: true, index: 1 })
    expect(migrationStage({ status: 'transferring' })).toEqual({ warm: false, index: 1 })
    expect(migrationStage({ status: 'configuring' })).toEqual({ warm: false, index: 2 })
  })

  it('drops a failure the same VM later got past', () => {
    const jobs: StatusJob[] = [
      { id: 'f', status: 'failed', sourceConnectionId: 'c', sourceVmId: 'v', startedAt: ago(100), completedAt: ago(99) },
      { id: 'ok', status: 'completed', sourceConnectionId: 'c', sourceVmId: 'v', startedAt: ago(50), completedAt: ago(10) },
      { id: 'f2', status: 'failed', sourceConnectionId: 'c', sourceVmId: 'other', startedAt: ago(100), completedAt: ago(99) },
    ]
    expect([...resolvedFailures(jobs, new Map())]).toEqual(['f'])
  })
})

describe('MoaviMigrationStatus', () => {
  it('shows the replica as protected, the running migration by stage, and filters the records', async () => {
    const jobs: StatusJob[] = [
      { id: 'r1', status: 'delta_sync', currentStep: 'replica_idle', sourceConnectionId: 'c1', sourceVmId: 'vm-1', sourceVmName: 'rocky', targetNode: 'pve01', targetVmid: 109, config: { replica: true }, startedAt: ago(600) },
      { id: 'm1', status: 'transferring', progress: 41, sourceConnectionId: 'c1', sourceVmId: 'vm-2', sourceVmName: 'sharepoint', targetNode: 'pve05', targetVmid: 3105, config: {}, startedAt: ago(20) },
      { id: 'm2', status: 'completed', sourceConnectionId: 'c1', sourceVmId: 'vm-3', sourceVmName: 'jenkins', targetNode: 'pve04', config: {}, startedAt: ago(200), completedAt: ago(160) },
      { id: 'm3', status: 'failed', error: 'disk full', sourceConnectionId: 'c1', sourceVmId: 'vm-4', sourceVmName: 'files', targetNode: 'pve02', config: {}, startedAt: ago(100), completedAt: ago(90) },
    ]
    renderWithProviders(
      <SWRConfig value={{ provider: () => new Map(), fallback: { '/api/v1/moavi/replicas': { data: [rep()] } } }}>
        <MoaviMigrationStatus jobs={jobs} hypervisors={[{ id: 'c1', name: 'ESXi', type: 'vmware', vms: [{}, {}] }]} />
      </SWRConfig>,
    )
    await waitFor(() => expect(screen.getByTestId('moavi-rep-row-r1')).toBeTruthy())
    expect(screen.getByTestId('moavi-rep-row-r1').textContent).toMatch(/보호 중|Protected/)
    expect(screen.getByTestId('moavi-mig-row-m1').textContent).toMatch(/41%/)
    expect(screen.getByTestId('moavi-rec-row-m3')).toBeTruthy()
    fireEvent.click(screen.getByTestId('moavi-rec-filter-fail'))
    expect(screen.queryByTestId('moavi-rec-row-m2')).toBeNull()
    expect(screen.getByTestId('moavi-rec-row-m3')).toBeTruthy()
  })
})
