// MOAVI 현황 관제판 — 칸들이 그려지고, 감시 줄에서 허용 · 무시, 누르면 그 화면으로
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, waitFor } from '@testing-library/react'

import { renderWithProviders, screen } from '@/__tests__/setup/renderWithProviders'
import type { MicrosegSuggestion, MicrosegZone } from '@/lib/microseg/types'

import MoaviNetBoard from './MoaviNetBoard'

const findings = vi.hoisted(() => ({ count: 1 }))
vi.mock('./traffic/MoaviAnomalyTab', () => ({
  useAnomalies: () => ({ data: { anomalies: Array.from({ length: findings.count }, (_, i) => ({ id: i ? String(i) : 'x', kind: 'scan', level: 'danger', who: '203.0.113.7', target: 'web', pairKeys: [] })) }, loading: false, error: null }),
}))

afterEach(() => { cleanup(); findings.count = 1 })

const zone = (id: string): MicrosegZone => ({ id, name: id, color: '#38bdf8', state: 'enforce', egress_state: 'off', isolate_members: false } as unknown as MicrosegZone)
const seen = (id: string, dport: string, hits: number): MicrosegSuggestion => ({
  id, policy_id: 'p', connection_id: 'c', kind: 'blocked', src_key: '10.0.0.1', src_ip: '10.0.0.1', src_zone_id: 'web', dst_ip: '10.0.2.11', dst_zone_id: 'db', proto: 'tcp', dport, hits,
  first_seen: '', last_seen: '2026-12-28T01:00:00Z', status: 'pending',
} as MicrosegSuggestion)

describe('MoaviNetBoard', () => {
  it('draws the panels, resolves from the live list and opens the screens', async () => {
    const onResolve = vi.fn().mockResolvedValue(true)
    const onOpenObservation = vi.fn(), onOpenAnomaly = vi.fn(), onOpenPolicy = vi.fn()
    renderWithProviders(<MoaviNetBoard connectionId='c' zones={[zone('web'), zone('db')]} flows={[]} suggestions={[seen('a', '22', 30), seen('b', '80', 5)]}
      coverage={{ enabled: 25, total: 73 }} pendingChanges={2} canWrite onResolve={onResolve}
      onOpenObservation={onOpenObservation} onOpenAnomaly={onOpenAnomaly} onOpenPolicy={onOpenPolicy} timeline={<div data-testid='the-timeline' />} />)
    expect(screen.getByTestId('board-time')).toContainElement(screen.getByTestId('the-timeline'))
    expect(Array.from(screen.getByTestId('board-summary').querySelectorAll('button'), el => el.dataset.testid))
      .toEqual(['board-sum-blocked', 'board-sum-pending', 'board-sum-zones', 'board-sum-vms', 'board-sum-anomaly'])
    // 한 줄 요약: 막힌 횟수 합 · VM 방화벽
    expect(screen.getByTestId('board-sum-blocked')).toHaveTextContent('35')
    expect(screen.getByTestId('board-vms')).toHaveTextContent('25')
    expect(screen.getByTestId('board-vms')).toHaveTextContent('48')
    // 순위: 출발 → 목적 표, 단추로 서비스 · 포트
    expect(screen.getByTestId('board-rank-pairs')).toHaveTextContent('web → db')
    expect(screen.getByTestId('board-rank-pairs')).toHaveTextContent('SSH 22')
    fireEvent.click(screen.getByRole('button', { name: 'Service · port' }))
    expect(screen.getByTestId('board-rank-services')).toHaveTextContent('HTTP 80')
    // 아래 탭: 실시간 막힌 통신에서 허용
    expect(screen.getAllByTestId('board-event')).toHaveLength(2)
    fireEvent.click(screen.getAllByRole('button', { name: 'Allow' })[0])
    await waitFor(() => expect(onResolve).toHaveBeenCalledWith(['a'], 'accept'))
    await screen.findByText('allowed · waiting to apply')
    fireEvent.keyDown(screen.getAllByTestId('board-event')[0], { key: 'Enter' })
    expect(onOpenObservation).toHaveBeenCalledWith({ zoneId: 'db' })
    onOpenObservation.mockClear()
    fireEvent.click(screen.getByTestId('board-zone-db'))
    expect(onOpenObservation).toHaveBeenCalledWith({ zoneId: 'db' })
    fireEvent.click(screen.getByTestId('board-tab-anomaly'))
    expect(screen.getByTestId('board-anomaly-row')).toHaveTextContent('203.0.113.7 → web')
    fireEvent.click(screen.getByTestId('board-anomaly-row'))
    expect(onOpenAnomaly).toHaveBeenCalledWith({ id: 'x', vmid: undefined })
    fireEvent.click(screen.getByTestId('board-sum-anomaly'))
    expect(onOpenAnomaly).toHaveBeenCalledTimes(2)
    expect(onOpenAnomaly).toHaveBeenLastCalledWith({ id: 'x', vmid: undefined })
    fireEvent.click(screen.getByTestId('board-tab-status'))
    expect(screen.getByTestId('board-status')).toHaveTextContent('Inbound')
  })

  it('distinguishes a failed read from an empty list', () => {
    renderWithProviders(<MoaviNetBoard zones={[]} flows={[]} suggestions={[]} coverage={null} pendingChanges={null}
      observationsError coverageError onOpenObservation={vi.fn()} onOpenPolicy={vi.fn()} />)
    expect(screen.getByTestId('board-sum-blocked')).toHaveTextContent('Could not load observations')
    expect(screen.getByTestId('board-sum-vms')).toHaveTextContent('VM firewall status unavailable')
    expect(screen.getByTestId('board-rank')).not.toHaveTextContent('Nothing blocked')
  })

  it('has no allow button without the write right', () => {
    renderWithProviders(<MoaviNetBoard zones={[zone('web'), zone('db')]} flows={[]} suggestions={[seen('a', '22', 30)]} coverage={null} pendingChanges={null}
      onResolve={vi.fn()} onOpenObservation={() => {}} onOpenPolicy={() => {}} />)
    expect(screen.queryByRole('button', { name: 'Allow' })).toBeNull()
    expect(screen.queryByTestId('board-time')).toBeNull()
  })
})

it('shows zone and anomaly overflow and labels the 30 recent events even without a live feed', () => {
  findings.count = 27
  renderWithProviders(<MoaviNetBoard connectionId='c' onOpenAnomaly={vi.fn()} zones={Array.from({ length: 11 }, (_, i) => zone(String(i)))} flows={[]}
    suggestions={Array.from({ length: 45 }, (_, i) => seen(String(i), '443', 2))} coverage={null} pendingChanges={null}
    onOpenObservation={vi.fn()} onOpenPolicy={vi.fn()} />)
  expect(screen.getByTestId('board-zones')).toHaveTextContent('+3')
  expect(screen.getAllByTestId(/^board-zone-/)).toHaveLength(8)
  expect(screen.getByTestId('board-tab-live')).toHaveTextContent('Latest 30')
  expect(screen.getAllByTestId('board-event')).toHaveLength(30)
  fireEvent.click(screen.getByTestId('board-tab-anomaly'))
  expect(screen.getByTestId('board-tab-anomaly')).toHaveTextContent('27')
  expect(screen.getByTestId('board-tabs')).toHaveTextContent('+7')
  expect(screen.getAllByTestId('board-anomaly-row')).toHaveLength(20)
})
