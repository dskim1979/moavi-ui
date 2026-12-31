// MOAVI Site Recovery 대시보드 카드 — 보호 상태 · 복제 대역폭(서버 기록) · 최근 활동 · 실패한 작업
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/enterprise/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup } from '@testing-library/react'
import { SWRConfig } from 'swr'

import { renderWithProviders, screen, userEvent, waitFor } from '@/__tests__/setup/renderWithProviders'
import type { ReplicationJob } from '@/lib/orchestrator/site-recovery.types'

import { MoaviSrActivity, MoaviSrBandwidth, MoaviSrFailedJobs, MoaviSrProtection } from './MoaviSrPanels'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const KPIS = { protected_vms: 1, unprotected_vms: 0, avg_rpo_seconds: 660, last_sync: '', replicated_bytes: 0, error_count: 0, total_jobs: 1, rpo_compliance: 100, concurrent_jobs: 0, max_concurrent_jobs: 2 }
const job = (o: Partial<ReplicationJob>) => ({ id: 'j1', name: 'db', source_cluster: 'c1', target_cluster: 'c2', status: 'synced', vm_ids: [102], tags: [], ...o }) as ReplicationJob
// renderWithProviders 는 SWR 의 처음 요청을 꺼 둠(revalidateOnMount: false) — 대역폭 카드는 처음에 서버 기록을 불러야 하므로 켬
const fresh = (ui: any) => <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0, revalidateOnMount: true }}>{ui}</SWRConfig>

describe('MoaviSrProtection', () => {
  it('shows the RPO ring, non-empty job states and VM coverage', () => {
    renderWithProviders(<MoaviSrProtection kpis={KPIS} summary={{ synced: 1, syncing: 0, pending: 0, error: 0, paused: 0, no_match: 0, partial: 0 }} />, { locale: 'ko' })
    expect(screen.getByRole('img', { name: 'RPO 준수 100%' })).toBeInTheDocument()
    expect(screen.getByText('보호 상태')).toBeInTheDocument()
    expect(screen.getByText(/^보호:/)).toHaveTextContent('보호: 1')
    expect(screen.getByText(/미보호:/)).toHaveTextContent('미보호: 0')
  })
})

describe('MoaviSrBandwidth', () => {
  it('draws past syncs from the server for every job and asks again when the period changes', async () => {
    const now = Date.now()
    const fetchMock = vi.fn(async (url: string) => new Response(JSON.stringify(
      url.includes('/jobs/j1/') ? [{ timestamp: new Date(now - 3600_000).toISOString(), bytes_per_sec: 5 * 1024 * 1024 }] : [],
    )))
    vi.stubGlobal('fetch', fetchMock)
    renderWithProviders(fresh(<MoaviSrBandwidth jobs={[job({}), job({ id: 'j2' })]} connections={[{ id: 'c1', name: 'Seoul' }, { id: 'c2', name: 'Busan' }]} />), { locale: 'ko' })
    await waitFor(() => expect(screen.getByText(/동기화 1회/)).toBeInTheDocument())
    expect(screen.getByText(/최고/)).toHaveTextContent('최고 5.0 MB/s')
    expect(fetchMock).toHaveBeenCalledWith('/api/v1/orchestrator/replication/jobs/j1/throughput?window=24h', expect.anything())
    expect(fetchMock).toHaveBeenCalledWith('/api/v1/orchestrator/replication/jobs/j2/throughput?window=24h', expect.anything())
    await userEvent.click(screen.getByRole('button', { name: '7일' }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/v1/orchestrator/replication/jobs/j1/throughput?window=7d', expect.anything()))
  })

  it('distinguishes missing records from a period without syncs', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 503 })))
    renderWithProviders(fresh(<MoaviSrBandwidth jobs={[job({})]} />), { locale: 'ko' })
    expect(await screen.findByText(/복제 대역폭 기록을 불러오지 못했습니다/)).toBeInTheDocument()
  })

  it('keeps available records and flags incomplete results', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => url.includes('/j1/')
      ? new Response(JSON.stringify([{ timestamp: new Date().toISOString(), bytes_per_sec: 800 }]))
      : new Response(null, { status: 503 })))
    renderWithProviders(fresh(<MoaviSrBandwidth jobs={[job({}), job({ id: 'j2' })]} />), { locale: 'ko' })
    expect(await screen.findByText(/작업 1개의 기록/)).toBeInTheDocument()
    expect(screen.getByText(/동기화 1회/)).toBeInTheDocument()
  })

  it('says when the period has no sync', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('[]')))
    renderWithProviders(fresh(<MoaviSrBandwidth jobs={[job({})]} />), { locale: 'ko' })
    expect(await screen.findByText('선택한 기간에 데이터를 보낸 동기화가 없습니다')).toBeInTheDocument()
  })
})

describe('MoaviSrActivity', () => {
  it('shows engine records in the screen language', () => {
    renderWithProviders(<MoaviSrActivity activity={[
      { timestamp: new Date().toISOString(), type: 'sync', message: 'Sync ended: 1 synced, 0 not', severity: 'success' },
      { timestamp: new Date().toISOString(), type: 'sync', message: 'VM 102 (a-prd-db01): synced 1 disk(s)', severity: 'success' },
    ] as any} />, { locale: 'ko' })
    expect(screen.getByText('동기화 완료 — VM 1대 성공, 실패 없음')).toBeInTheDocument()
    expect(screen.getByText('VM 102 a-prd-db01 — 디스크 1개 동기화')).toBeInTheDocument()
    expect(screen.getByText('2건')).toBeInTheDocument()
  })
})

describe('MoaviSrFailedJobs', () => {
  it('lists failed jobs with the error and a sync button, and nothing without errors', async () => {
    const onSync = vi.fn()
    const { container, rerender } = renderWithProviders(<MoaviSrFailedJobs jobs={[job({ status: 'error', error_message: 'ssh timeout' })]} onSyncJob={onSync} />, { locale: 'ko' })
    expect(screen.getByText('실패한 작업')).toBeInTheDocument()
    expect(screen.getByText('ssh timeout')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button'))
    expect(onSync).toHaveBeenCalledWith('j1')
    rerender(<MoaviSrFailedJobs jobs={[job({})]} />)
    expect(container).toBeEmptyDOMElement()
  })
})
