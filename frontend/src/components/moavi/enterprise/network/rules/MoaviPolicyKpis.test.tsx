// MOAVI 정책 위쪽 숫자 칸 — 영역에 든 VM · 막힌 통신 종류 · 적용 대기 · 마지막 적용
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import MoaviPolicyKpis from './MoaviPolicyKpis'

vi.mock('next-intl', async () => {
  const { createTranslator } = await vi.importActual<typeof import('next-intl')>('next-intl')
  const messages = (await import('@/messages/ko.json')).default
  return { useTranslations: (namespace: 'networkPolicyCards' | 'networkOne') => createTranslator({ locale: 'ko', messages, namespace }) }
})
vi.mock('@/lib/microseg/useMicrosegLists', () => ({
  useMicrosegSuggestions: () => ({ data: [
    { status: 'pending', id: 's1', dst_zone_id: 'db', src_zone_id: 'web', src_ip: '', proto: 'tcp', dport: '5355' },
    { status: 'pending', id: 's2', dst_zone_id: 'db', src_zone_id: 'web', src_ip: '', proto: 'tcp', dport: '5355' },
    { status: 'pending', id: 's3', dst_zone_id: '', dst_ip: '8.8.8.8', src_zone_id: 'web', src_ip: '', proto: 'udp', dport: '53' },
    { status: 'dismissed', id: 's4', dst_zone_id: 'app', src_zone_id: 'web', proto: 'tcp', dport: '80' },
    { status: 'pending', connection_id: 'hidden', id: 's5', dst_zone_id: 'app', src_zone_id: 'web', proto: 'tcp', dport: '443' },
  ] }),
}))

afterEach(cleanup)

describe('MoaviPolicyKpis', () => {
  it('값을 세고, 칸을 누르면 그 화면으로', () => {
    const h = { onOpenBlocked: vi.fn(), onOpenPending: vi.fn(), onOpenHistory: vi.fn() }
    const now = Date.parse('2026-12-28T12:00:00Z')
    render(<MoaviPolicyKpis connectionId='c' clusterIds={['c']} zones={8} inZones={25} guests={74} pendingCount={0} lastApplied='2026-12-23T11:00:00Z' now={now} {...h} />)
    expect(screen.getByTestId('policy-kpi-members')).toHaveTextContent('25 / 74')
    expect(screen.getByTestId('policy-kpi-members')).toHaveTextContent('영역 8개')
    expect(screen.getByTestId('policy-kpi-blocked')).toHaveTextContent('2종류')
    expect(screen.getByTestId('policy-kpi-blocked')).toHaveTextContent('적용 시 차단 · 관찰 시 기록')
    expect(screen.getByTestId('policy-kpi-pending')).toHaveTextContent('변경 요청 없음')
    expect(screen.getByTestId('policy-kpi-last')).toHaveTextContent('5일 전')
    fireEvent.click(screen.getByTestId('policy-kpi-blocked'))
    fireEvent.click(screen.getByTestId('policy-kpi-pending'))
    fireEvent.click(screen.getByTestId('policy-kpi-last'))
    expect(h.onOpenBlocked).toHaveBeenCalled()
    expect(h.onOpenPending).toHaveBeenCalled()
    expect(h.onOpenHistory).toHaveBeenCalled()
  })
  it('게스트를 읽기 전 · 적용한 적 없음', () => {
    render(<MoaviPolicyKpis connectionId='c' zones={1} inZones={null} guests={null} pendingCount={3} lastApplied={null} onOpenBlocked={vi.fn()} onOpenPending={vi.fn()} onOpenHistory={vi.fn()} />)
    expect(screen.getByTestId('policy-kpi-members')).toHaveTextContent('… / …')
    expect(screen.getByTestId('policy-kpi-pending')).toHaveTextContent('3')
    expect(screen.getByTestId('policy-kpi-last')).toHaveTextContent('아직 없음')
  })
})
