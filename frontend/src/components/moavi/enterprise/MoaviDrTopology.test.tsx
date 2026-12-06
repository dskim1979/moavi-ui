// MOAVI 재해 복구 토폴로지 — 쌍 묶기·연결선 상태 판정·표시(1쌍 / 여러 쌍 / 사이트만)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/enterprise/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup } from '@testing-library/react'

import { renderWithProviders, screen } from '@/__tests__/setup/renderWithProviders'
import type { ReplicationJob, SiteInfo } from '@/lib/orchestrator/site-recovery.types'

import MoaviDrTopology, { buildPairs, latestSyncMs, linkState, strictestRpo } from './MoaviDrTopology'

afterEach(() => { cleanup(); vi.useRealTimers() })

const site = (over: Partial<SiteInfo>): SiteInfo => ({ cluster_id: 'prod', name: 'prod', role: 'primary', status: 'online', node_count: 3, vm_count: 40, ...over })
const job = (over: Partial<ReplicationJob>): ReplicationJob => ({
  id: 'j1', name: 'job', vm_ids: [100], vm_names: ['web'], tags: [], source_cluster: 'prod', target_cluster: 'dr', target_pool: 'rbd',
  storage_engine: 'rbd', vmid_prefix: 0, status: 'synced', schedule: '', schedule_spec: null, timezone: '', rpo_target: 300,
  retry_count: 0, throughput_bps: 0, rate_limit_mbps: 0, bandwidth_windows: [], network_mapping: {}, progress_percent: 0,
  created_at: '', updated_at: '', ...over,
} as ReplicationJob)

const SITES = [site({}), site({ cluster_id: 'dr', name: 'dr-center', role: 'dr', vm_count: 0 })]

describe('buildPairs', () => {
  it('groups jobs by source → target', () => {
    const pairs = buildPairs([job({}), job({ id: 'j2' }), job({ id: 'j3', target_cluster: 'dr2' })], SITES)
    expect(pairs.map(p => [p.source, p.target, p.jobs.length])).toEqual([['prod', 'dr', 2], ['prod', 'dr2', 1]])
  })

  it('falls back to the primary → DR sites when there is no job', () => {
    expect(buildPairs([], SITES)).toEqual([{ source: 'prod', target: 'dr', jobs: [] }])
    expect(buildPairs([], [site({})])).toEqual([])
  })
})

describe('linkState', () => {
  it('ranks down > error > paused > syncing > degraded > ok', () => {
    expect(linkState([job({ status: 'syncing' })], 'disconnected')).toBe('down')
    expect(linkState([job({})], 'connected', [site({ status: 'offline' })])).toBe('down')
    expect(linkState([job({ status: 'error' }), job({ status: 'syncing' })], 'connected')).toBe('error')
    expect(linkState([job({ status: 'paused' }), job({ status: 'paused' })], 'connected')).toBe('paused')
    expect(linkState([job({ status: 'paused' }), job({ status: 'syncing' })], 'connected')).toBe('syncing')
    expect(linkState([job({})], 'degraded')).toBe('degraded')
    expect(linkState([job({ status: 'partial' })], 'connected')).toBe('degraded')
    expect(linkState([job({})], 'connected')).toBe('ok')
    expect(linkState([], 'connected')).toBe('ok')
  })
})

describe('sync facts', () => {
  it('takes the newest sync and the strictest RPO, ignoring schedule-mode jobs', () => {
    const jobs = [job({ last_sync: '2026-12-01T00:00:00Z', rpo_target: 900 }), job({ last_sync: '2026-12-02T00:00:00Z', rpo_target: 0 }), job({ last_sync: null, rpo_target: 300 })]
    expect(latestSyncMs(jobs)).toBe(Date.parse('2026-12-02T00:00:00Z'))
    expect(strictestRpo(jobs)).toBe(300)
    expect(strictestRpo([job({ rpo_target: 0 })])).toBeNull()
    expect(latestSyncMs([job({ last_sync: null })])).toBeNull()
  })
})

describe('MoaviDrTopology', () => {
  it('draws one pair as source card → link → DR card with real names and facts', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-02T00:04:00Z'))
    renderWithProviders(
      <MoaviDrTopology sites={SITES} connectivity='connected' latencyMs={1.24}
        jobs={[job({ status: 'syncing', throughput_bps: 5 * 1024 * 1024, progress_percent: 45, last_sync: '2026-12-02T00:00:00Z' })]} connections={[]} />,
      { locale: 'ko' },
    )
    expect(screen.getByText('prod')).toBeInTheDocument()
    expect(screen.getByText('dr-center')).toBeInTheDocument()
    expect(screen.getByText('주 사이트')).toBeInTheDocument()
    expect(screen.getByText('DR 사이트')).toBeInTheDocument()
    expect(screen.getByText(/복제 중 · 1대 · 45% · 마지막 동기화 4분 전/)).toBeInTheDocument()
    expect(screen.getByText(/RPO 목표 5분 · 작업 1개 · 5.0 MB\/s · 지연 1.2ms/)).toBeInTheDocument()
    expect(screen.getByText('사이트 간 연결 정상 · 1.2ms')).toBeInTheDocument()
  })

  it('lists every path when there are two or more, and pages after five', async () => {
    const jobs = Array.from({ length: 6 }, (_, i) => job({ id: `j${i}`, target_cluster: `dr${i}` }))
    renderWithProviders(<MoaviDrTopology sites={SITES} connectivity='connected' latencyMs={0} jobs={jobs} connections={[{ id: 'dr0', name: 'Busan DR' }]} />)
    expect(screen.getByText('6 replication paths')).toBeInTheDocument()
    expect(screen.getByText('Busan DR')).toBeInTheDocument()
    expect(screen.queryByText('dr5')).not.toBeInTheDocument()
    expect(screen.getByText('1 / 2')).toBeInTheDocument()
    screen.getByRole('button', { name: 'Next' }).click()
    expect(await screen.findByText('dr5')).toBeInTheDocument()
  })

  it('shows site cards when no path can be formed, and nothing without sites', () => {
    const { container, rerender } = renderWithProviders(<MoaviDrTopology sites={[site({ status: 'degraded' })]} connectivity='degraded' latencyMs={0} jobs={[]} />)
    expect(screen.getByText('Disaster recovery topology')).toBeInTheDocument()
    expect(screen.getByText('Degraded')).toBeInTheDocument()
    rerender(<MoaviDrTopology sites={[]} connectivity='connected' latencyMs={0} jobs={[]} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('marks a lost link and an offline site', () => {
    renderWithProviders(<MoaviDrTopology sites={[SITES[0], { ...SITES[1], status: 'offline' }]} connectivity='disconnected' latencyMs={0} jobs={[job({})]} />)
    expect(screen.getByText(/^Link down/)).toBeInTheDocument()
    expect(screen.getByText('Offline')).toBeInTheDocument()
    expect(screen.getByText('Sites disconnected')).toBeInTheDocument()
  })
})
