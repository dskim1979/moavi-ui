// MOAVI 현황 보호 그룹 카드 — DR 런북 열기를 누르면 작업 창에서 지금 동기화 · 재개 · 일시 중지, 오른쪽 작업 실행 카드
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/automation/site-recovery/ 로 복사합니다. 수정은 moavi/overlay 에서.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, waitFor, within } from '@testing-library/react'

import { renderWithProviders, screen } from '@/__tests__/setup/renderWithProviders'
import type { ReplicationHealthStatus, ReplicationJob } from '@/lib/orchestrator/site-recovery.types'

import { ToastProvider } from '@/contexts/ToastContext'

import { createTheme, ThemeProvider } from '@mui/material/styles'
import koMessages from '@/messages/ko.json'
import { SWRConfig } from 'swr'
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

describe('현황 보호 그룹 카드', () => {
  it('연결 키는 숨기고 정상 복제의 흐름과 행 바로 아래의 상세를 표시한다', () => {
    show(job({ source_cluster: 'missing-cluster-key', status: 'synced' }))
    const flow = screen.getByTestId('recovery-flow')
    expect(flow).not.toHaveTextContent('missing-cluster-key')
    expect(flow.querySelector('[data-moving]')).toHaveAttribute('data-moving', 'true')
    expect(screen.queryByTestId('drcards-panel')).toBeNull()
    fireEvent.click(screen.getByTestId('drcards-row-j1'))
    expect(screen.getByTestId('drcards-panel').closest('tr')?.previousElementSibling).toBe(screen.getByTestId('drcards-row-j1'))
    fireEvent.click(screen.getByTestId('drcards-row-j1'))
    expect(screen.queryByTestId('drcards-panel')).toBeNull()
  })

  it('멈춘 작업: 재개 · 지금 동기화', async () => {
    const calls = show(job({}))
    fireEvent.click(screen.getByTestId('flow-runbook-j1'))
    expect(await screen.findByTestId('sr-map-job-dialog')).toBeInTheDocument()
    expect(screen.queryByTestId('sr-map-job-pause')).toBeNull()
    fireEvent.click(screen.getByTestId('sr-map-job-resume'))
    await waitFor(() => expect(calls).toContain('/api/v1/orchestrator/replication/jobs/j1/resume'))
  })

  it('오류 난 작업: 오류 문구와 지금 동기화', async () => {
    const calls = show(job({ status: 'error', error_message: 'ssh timeout' } as any))
    fireEvent.click(screen.getByTestId('flow-runbook-j1'))
    expect(within(await screen.findByTestId('sr-map-job-dialog')).getByText('ssh timeout')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('sr-map-job-sync'))
    await waitFor(() => expect(calls).toContain('/api/v1/orchestrator/replication/jobs/j1/sync'))
  })

  it('카드: 노드 1대는 랙 · 2대 이상은 클러스터, 원본 왼쪽', async () => {
    show(job({ status: 'synced' }))
    fireEvent.click(screen.getByTestId('drcards-view-cards'))
    expect(screen.getByTestId('drcard-j1')).toBeInTheDocument()
    expect(within(screen.getByTestId('drcard-src-j1')).getByTestId('drcard-server')).toBeInTheDocument()
    expect(screen.getByTestId('drcard-arrow-fwd')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /검색 및 필터|Search and filters/ }))
    expect(screen.getByTestId('drcards-sum-total').textContent).toContain('1')
  })

  it('작업 실행: 지금 동기화는 바로 요청하고 결과를 카드에, 복구 계획이 없으면 전환 카드는 흐림', async () => {
    const calls = show(job({ status: 'synced' }))
    fireEvent.click(screen.getByTestId('drcards-row-j1'))
    expect(screen.getByTestId('drcards-act-test')).toBeDisabled()
    expect(screen.getByTestId('drcards-act-planned')).toBeDisabled()
    fireEvent.click(screen.getByTestId('drcards-act-sync'))
    await waitFor(() => expect(calls).toContain('/api/v1/orchestrator/replication/jobs/j1/sync'))
    expect((await screen.findByTestId('drcards-act-sync-note')).textContent).toMatch(/요청했습니다|Requested/)
  })

  it('지금 동기화가 거절되면 이유를 카드에', async () => {
    vi.stubGlobal('fetch', vi.fn(async (_u: string, init?: RequestInit) => init?.method === 'POST'
      ? new Response(JSON.stringify({ error: 'job is failed over' }), { status: 409 }) : new Response('[]', { status: 200 })))
    renderWithProviders(<ToastProvider><DashboardTab health={health} loading={false} jobs={[job({ status: 'synced' })]} connections={[]} vmNamesByConn={{}} onSyncJob={vi.fn()} /></ToastProvider>)
    fireEvent.click(screen.getByTestId('drcards-row-j1'))
    fireEvent.click(screen.getByTestId('drcards-act-sync'))
    expect((await screen.findByTestId('drcards-act-sync-note')).textContent).toContain('job is failed over')
  })

  it('복구 계획에 든 작업: 테스트 전환은 훈련 탭으로', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('[]', { status: 200 })))
    const onOpenTab = vi.fn()
    const plan = { id: 'p1', name: 'ERP 계획', vms: [{ vm_id: 101, tier: 1, boot_order: 1, replication_job_id: 'j1' }] }
    renderWithProviders(<ToastProvider><DashboardTab health={health} loading={false} jobs={[job({ status: 'synced' })]} connections={[]} vmNamesByConn={{}} onSyncJob={vi.fn()} plans={[plan as any]} onOpenTab={onOpenTab} /></ToastProvider>)
    fireEvent.click(screen.getByTestId('drcards-row-j1'))
    fireEvent.click(screen.getByTestId('drcards-act-test'))
    expect(onOpenTab).toHaveBeenCalledWith(5)
  })

  it('목록 보기로 바꾸면 표', async () => {
    show(job({ status: 'synced' }))
    expect(screen.getByTestId('drcards-row-j1')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('drcards-view-cards'))
    expect(screen.getByTestId('drcard-j1')).toBeInTheDocument()
    expect(screen.queryByTestId('drcards-row-j1')).toBeNull()
    fireEvent.click(screen.getByTestId('drcards-view-list'))
    expect(screen.getByTestId('drcards-row-j1')).toBeInTheDocument()
    expect(within(screen.getByRole('table')).queryByTestId('drcard-j1')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /검색 및 필터|Search and filters/ }))
    fireEvent.click(screen.getByTestId('drcards-sum-late'))
    expect(screen.queryByTestId('drcards-row-j1')).toBeNull()
    expect(screen.queryByTestId('drcards-act-sync')).toBeNull()
    fireEvent.click(screen.getByTestId('drcards-sum-total'))
    expect(screen.getByTestId('drcards-row-j1')).toBeInTheDocument()
  })

  it('페일오버된 작업: 화살표 반대, 되돌리기(페일백)는 긴급 복구 탭으로, 동기화는 숨김', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('[]', { status: 200 })))
    const onOpenTab = vi.fn()
    renderWithProviders(<ToastProvider><DashboardTab health={health} loading={false} jobs={[job({ status: 'failed_over' })]} connections={[]} vmNamesByConn={{}} onSyncJob={vi.fn()} onOpenTab={onOpenTab} /></ToastProvider>)
    fireEvent.click(screen.getByTestId('drcards-row-j1'))
    fireEvent.click(screen.getByTestId('drcards-view-cards'))
    expect(screen.getByTestId('drcard-arrow-back')).toBeInTheDocument()
    expect(screen.getByTestId('drcard-state-j1').textContent).toMatch(/장애 전환됨|Failed over/)
    expect(screen.queryByTestId('drcards-act-sync')).toBeNull()
    expect(screen.queryByTestId('flow-sync')).toBeNull()
    expect(screen.getByTestId('recovery-flow').querySelector('[data-moving]')).toHaveAttribute('data-moving', 'false')
    expect(screen.getByTestId('drcards-act-planned').textContent).toMatch(/되돌리기|Fail back/)
    fireEvent.click(screen.getByTestId('drcards-act-planned'))
    expect(onOpenTab).toHaveBeenCalledWith(4)
  })

  it('저장소 사용률: 대상 풀과 같은 저장소의 사용률', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => new Response(JSON.stringify(String(url).includes('/connections/dr/storage')
      ? { data: [{ storage: 'tank', type: 'zfspool', node: 'dr1', usedPct: 41, total: 100 }] } : { data: [] }), { status: 200 })))
    renderWithProviders(<SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0, revalidateOnMount: true }}><ToastProvider><DashboardTab health={health} loading={false} jobs={[job({ status: 'synced' })]} connections={[]} vmNamesByConn={{}} onSyncJob={vi.fn()} /></ToastProvider></SWRConfig>)
    fireEvent.click(screen.getByTestId('drcards-view-cards'))
    expect(await within(screen.getByTestId('drcard-dr-j1')).findByText('41%')).toBeInTheDocument()
  })
})

it('다크 모드에서 여러 그룹의 대역폭 기록을 구분하고 조회 실패를 빈 스냅샷으로 표시하지 않는다', async () => {
  const now = new Date()
  now.setHours(5, 14, 0, 0)
  const start = new Date(now)
  start.setDate(now.getDate() - 1)
  start.setMinutes(26)
  const theme = createTheme({ palette: { mode: 'dark' } })
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url.endsWith('/snapshots')) return new Response(null, { status: 503 })
    if (url.includes('/throughput')) return new Response(JSON.stringify([
      { timestamp: now.toISOString(), bytes_per_sec: url.includes('/j1/') ? 106 * 1024 : 9 * 1024 },
      { timestamp: start.toISOString(), bytes_per_sec: 0 },
    ]))
    return new Response(JSON.stringify({ data: [] }))
  }))
  renderWithProviders(<ThemeProvider theme={theme}>
    <SWRConfig value={{ provider: () => new Map(), revalidateOnMount: true }}>
      <ToastProvider><DashboardTab health={health} loading={false} jobs={[job({}), job({ id: 'j2', name: 'db' })]} /></ToastProvider>
    </SWRConfig>
  </ThemeProvider>, { locale: 'ko', messages: koMessages })
  expect(screen.getByTestId('drcards-snaps')).toHaveTextContent('불러오는 중')
  expect(await screen.findByText('최근 스냅샷을 불러오지 못했습니다.')).toBeInTheDocument()
  expect(screen.queryByText('최근 스냅샷 없음')).toBeNull()
  expect(getComputedStyle(screen.getByTestId('drcards')).getPropertyValue('--dash-blue')).toBe(theme.palette.primary.light)
  fireEvent.click(screen.getByRole('button', { name: /검색 및 필터|Search and filters/ }))
  expect(screen.getByTestId('drcards-sum-total')).toHaveAttribute('aria-pressed', 'true')
  fireEvent.click(screen.getByTestId('drcards-row-j1'))
  await waitFor(() => expect(screen.getByTestId('drcards-bw')).toHaveTextContent('어제 05:26 → 오늘 05:14 106 KB/s'))
  fireEvent.click(screen.getByTestId('drcards-row-j2'))
  await waitFor(() => expect(screen.getByTestId('drcards-bw')).toHaveTextContent('9.0 KB/s'))
  expect(screen.getByTestId('drcards-bw')).not.toHaveTextContent('106 KB/s')
})
