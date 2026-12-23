// MOAVI 현황 구성도 — 작업을 누르면 작업 창에서 지금 동기화 · 재개 · 일시 중지
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/automation/site-recovery/ 로 복사합니다. 수정은 moavi/overlay 에서.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, waitFor, within } from '@testing-library/react'

import { renderWithProviders, screen } from '@/__tests__/setup/renderWithProviders'
import type { ReplicationHealthStatus, ReplicationJob } from '@/lib/orchestrator/site-recovery.types'

import { ToastProvider } from '@/contexts/ToastContext'

import DashboardTab from './DashboardTab'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const site = (id: string, role: string) => ({ cluster_id: id, name: id, role, status: 'online', node_count: 1, vm_count: 2 })
const health = { sites: [site('hq', 'primary'), site('dr', 'dr')], connectivity: 'connected', latency_ms: 2,
  kpis: { protected_vms: 1, unprotected_vms: 0, avg_rpo_seconds: 60, last_sync: '', replicated_bytes: 0, error_count: 0, total_jobs: 1, rpo_compliance: 100, concurrent_jobs: 0, max_concurrent_jobs: 2 },
  recent_activity: [], job_summary: { synced: 0, syncing: 0, pending: 0, error: 0, paused: 1, no_match: 0, partial: 0 } } as unknown as ReplicationHealthStatus
const job = (o: Partial<ReplicationJob>) => ({ id: 'j1', name: 'web', vm_ids: [101], vm_names: ['web01'], source_cluster: 'hq', target_cluster: 'dr', target_pool: 'tank',
  storage_engine: 'zfs', status: 'paused', last_sync: new Date().toISOString(), rpo_target: 900, throughput_bps: 0, ...o }) as unknown as ReplicationJob

function show(j: ReplicationJob) {
  const calls: string[] = []
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === 'POST') calls.push(String(url))
    return new Response(JSON.stringify({ data: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } })
  }))
  renderWithProviders(<ToastProvider><DashboardTab health={health} loading={false} jobs={[j]} connections={[]} vmNamesByConn={{}} onSyncJob={vi.fn()} /></ToastProvider>)
  return calls
}

describe('현황 구성도 작업 창', () => {
  it('멈춘 작업: 재개 · 지금 동기화', async () => {
    const calls = show(job({}))
    fireEvent.click(screen.getAllByTestId('drmap-group-j1')[0])
    expect(await screen.findByTestId('sr-map-job-dialog')).toBeInTheDocument()
    expect(screen.queryByTestId('sr-map-job-pause')).toBeNull()
    fireEvent.click(screen.getByTestId('sr-map-job-resume'))
    await waitFor(() => expect(calls).toContain('/api/v1/orchestrator/replication/jobs/j1/resume'))
  })

  it('오류 난 작업: 오류 문구와 지금 동기화', async () => {
    const calls = show(job({ status: 'error', error_message: 'ssh timeout' } as any))
    fireEvent.click(screen.getAllByTestId('drmap-group-j1')[0])
    expect(within(await screen.findByTestId('sr-map-job-dialog')).getByText('ssh timeout')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('sr-map-job-sync'))
    await waitFor(() => expect(calls).toContain('/api/v1/orchestrator/replication/jobs/j1/sync'))
  })
})
