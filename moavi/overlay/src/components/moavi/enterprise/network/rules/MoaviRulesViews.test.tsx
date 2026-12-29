// MOAVI 영역과 규칙(규칙 카드·추천 규칙) · 막힌 흐름 받은 편지함 — 그려지는지, 버튼이 지금 기능을 부르는지
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/enterprise/network/rules/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, waitFor } from '@testing-library/react'

import { renderWithProviders, screen } from '@/__tests__/setup/renderWithProviders'

const resolve = vi.fn(async () => ({ resolved: true, fresh: undefined }))
const lists = vi.hoisted(() => ({ data: [] as any[] }))
vi.mock('@/lib/microseg/useMicrosegLists', () => ({
  useMicrosegSuggestions: (_c: string, params: { kind?: string }) => ({ data: lists.data.filter(s => !params.kind || s.kind === params.kind), loading: false, reload: vi.fn() }),
}))
vi.mock('@/app/(dashboard)/automation/network/components/microseg/observationParts', () => ({
  useResolveSuggestions: () => ({ resolve, busy: false }),
}))

import MoaviFlowAssist from './MoaviFlowAssist'
import MoaviObservationInbox from './MoaviObservationInbox'
import MoaviPolicyCards, { serviceOf } from './MoaviPolicyCards'

afterEach(() => { cleanup(); resolve.mockClear() })

const zone = (id: string, name: string, state = 'enforce') => ({ id, name, color: '#378ADD', state, label: '' }) as any
const flow = (id: string, src: string, dst: string, dport: string) => ({ id, src_zone_id: src, src_cidr: '', dst_zone_id: dst, dst_cidr: '', proto: 'tcp', dport, comment: '' }) as any
const sug = (id: string, kind: string, src: string, dst: string, hits: number, ip = '10.0.0.9') => ({ id, kind, src_zone_id: src, src_ip: ip, dst_zone_id: dst, dst_ip: '10.0.1.1', proto: 'tcp', dport: '3306', hits, last_seen: new Date().toISOString(), status: 'pending' }) as any
const policy = (over: any = {}) => ({ version: 3, zones: [zone('db', 'sdn-db'), zone('web', 'sdn-web', 'observe')], flows: [flow('f1', 'web', 'db', '3306')], pending_changes: true, ...over }) as any

describe('MoaviFlowAssist', () => {
  it('shows the most recent observation per service and fills the selected port', () => {
    const latest = '2026-12-27T15:30:00Z'
    lists.data = [
      { ...sug('s1', 'blocked', 'web', 'db', 2), last_seen: latest },
      { ...sug('s2', 'blocked', 'web', 'db', 3), last_seen: '2026-12-26T12:00:00Z' },
    ]
    const onPick = vi.fn()
    renderWithProviders(<MoaviFlowAssist connectionId="c" flows={[]} zones={policy().zones} values={flow('f1', 'web', 'db', '')} onPick={onPick} />)
    const row = screen.getByTestId('moavi-observed-tcp-3306')
    expect(row).toHaveTextContent('5 hits')
    expect(row.querySelector('time')).toHaveAttribute('datetime', latest)
    fireEvent.click(row)
    expect(onPick).toHaveBeenCalledWith('tcp', '3306')
  })
})

describe('MoaviPolicyCards', () => {
  it('shows the rules of a zone as cards, the suggested ones, and opens the existing editors', async () => {
    lists.data = [sug('s1', 'blocked', 'web', 'db', 1240)]
    const onAddFlow = vi.fn(), onSetState = vi.fn(), onOpenPlan = vi.fn()
    renderWithProviders(
      <MoaviPolicyCards connectionId='c' policy={policy()} reloadPolicy={vi.fn()} diff={{ zones: new Map(), flows: new Map([['f1', 'added']]) } as any} pendingCount={1}
        membersOf={() => 3} onAddZone={vi.fn()} onEditZone={vi.fn()} onSetState={onSetState} onAssign={vi.fn()} onAddFlow={onAddFlow} onEditFlow={vi.fn()} onDeleteFlow={vi.fn()} onOpenPlan={onOpenPlan} />,
    )
    expect(screen.getByTestId('moavi-rule-f1')).toHaveTextContent('MySQL')
    expect(screen.getByTestId('moavi-rule-f1')).toHaveTextContent('added · not applied')
    expect(screen.getByTestId('moavi-suggestion-s1')).toHaveTextContent('1,240')
    fireEvent.click(screen.getByRole('button', { name: 'Add rule' }))
    await waitFor(() => expect(resolve).toHaveBeenCalledWith(['s1'], 'accept'))
    fireEvent.click(screen.getByTestId('moavi-add-in'))
    expect(onAddFlow).toHaveBeenCalledWith({ dst_zone_id: 'db' })
    fireEvent.click(screen.getByRole('radio', { name: /Watch/ }))
    expect(onSetState).toHaveBeenCalledWith(expect.objectContaining({ id: 'db' }), 'observe')
    fireEvent.click(screen.getByRole('button', { name: 'Review and apply' }))
    expect(onOpenPlan).toHaveBeenCalled()
  })

  it('names services by port', () => {
    expect(serviceOf('tcp', '9100').name).toBe('node-exporter')
    expect(serviceOf('icmp', '').name).toBe('ICMP (ping)')
    expect(serviceOf('tcp', '12345').name).toBe('tcp/12345')
  })
})

describe('MoaviObservationInbox', () => {
  it('distinguishes an empty filter from an empty inbox', () => {
    lists.data = [sug('b1', 'blocked', 'web', 'db', 42)]
    renderWithProviders(<MoaviObservationInbox connectionId='c' policy={policy()} reloadPolicy={vi.fn()} />)
    const filter = screen.getByTestId('moavi-inbox-filter-urgent')
    fireEvent.click(filter)
    expect(filter).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('status')).toHaveTextContent('No traffic matches this filter')
    fireEvent.click(filter)
    expect(screen.getByTestId('moavi-inbox-b1')).toBeInTheDocument()
  })

  it('lists the urgent first and resolves with the existing actions', async () => {
    lists.data = [sug('b1', 'blocked', 'web', 'db', 18500), sug('w1', 'would_block', 'web', 'db', 1200), sug('u1', 'blocked', '', 'web', 15, '203.0.113.8')]
    renderWithProviders(<MoaviObservationInbox connectionId='c' policy={policy()} reloadPolicy={vi.fn()} />)
    const rows = screen.getAllByTestId(/^moavi-inbox-[bwu]1$/)
    expect(rows.map(r => r.dataset.group)).toEqual(['urgent', 'blocked', 'unknown'])
    fireEvent.click(screen.getByRole('button', { name: 'Allow this address' }))
    await waitFor(() => expect(resolve).toHaveBeenCalledWith(['u1'], 'accept_cidr'))
    await waitFor(() => expect(screen.queryByTestId('moavi-inbox-u1')).toBeNull())
    fireEvent.click(screen.getByRole('button', { name: 'Keep blocking' }))
    await waitFor(() => expect(resolve).toHaveBeenCalledWith(['b1'], 'dismiss'))
  })
})
