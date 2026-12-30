// MOAVI 정책 오른쪽 영역 한 장 — 상태 고르기, VM 빼기, 허용 흐름 방향, 새 흐름
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { MicrosegFlow, MicrosegZone } from '@/lib/microseg/types'

import MoaviZoneFocus from './MoaviZoneFocus'

vi.mock('next-intl', async () => {
  const { createTranslator } = await vi.importActual<typeof import('next-intl')>('next-intl')
  const messages = (await import('@/messages/ko.json')).default
  return { useLocale: () => 'ko', useTranslations: () => createTranslator({ locale: 'ko', messages, namespace: 'networkHints' }) }
})
vi.mock('@/lib/microseg/useMicrosegLists', () => ({
  useMicrosegSuggestions: () => ({ data: [
    { id: 's1', dst_zone_id: 'db', src_zone_id: 'web', src_ip: '', proto: 'tcp', dport: '5355', direction: 'in' },
    { id: 's2', dst_zone_id: 'web', src_zone_id: 'db', src_ip: '', proto: 'tcp', dport: '80', direction: 'in' },
  ] }),
}))

const zone = (id: string, o: Partial<MicrosegZone> = {}) => ({ id, name: id, state: 'enforce', egress_state: 'off', isolate_members: false, color: '#888', ...o } as MicrosegZone)
const flow = (id: string, src: string, dst: string, o: Partial<MicrosegFlow> = {}) => ({ id, src_zone_id: src, dst_zone_id: dst, src_cidr: '', dst_cidr: '', proto: 'tcp', dport: '3306', comment: '', ...o } as MicrosegFlow)

function setup() {
  const h = { onSetState: vi.fn(), onSetEgress: vi.fn(), onEdit: vi.fn(), onDelete: vi.fn(), onOpenDrifts: vi.fn(), onOpenBlocked: vi.fn(), onAssign: vi.fn(), onAddFlow: vi.fn(), onEditFlow: vi.fn(), onDeleteFlow: vi.fn() }
  const remove = vi.fn()
  render(<MoaviZoneFocus zone={zone('db')} zones={[zone('db'), zone('web')]} connectionId='c'
    flows={[flow('in1', 'web', 'db', { comment: '웹 → DB' }), flow('out1', 'db', '', { dst_cidr: '10.0.0.0/24', dport: '80' }), flow('x', 'web', 'app')]}
    flowDiff={new Map([['out1', 'added']])}
    members={[{ key: 'k1', name: 'db1', pending: false, leaving: false, onRemove: remove }, { key: 'k2', name: 'db3', pending: true, leaving: false }]}
    canWrite {...h} />)
  return { h, remove }
}

afterEach(cleanup)

describe('MoaviZoneFocus', () => {
  it('들어오기 칩에서 상태를 고르고, 지금 상태는 누를 수 없음', () => {
    const { h } = setup()
    expect(screen.getByTestId('moavi-zone-in')).toHaveTextContent('적용')
    fireEvent.click(screen.getByTestId('moavi-zone-in'))
    expect(screen.getByTestId('moavi-zone-state-enforce')).toHaveAttribute('aria-checked', 'true')
    fireEvent.click(screen.getByTestId('moavi-zone-state-observe'))
    expect(h.onSetState).toHaveBeenCalledWith(expect.objectContaining({ id: 'db' }), 'observe')
  })
  it('적용 안 된 흐름 · VM 이 있으면 변경 대기, 나가기 꺼짐은 고를 것 없음', () => {
    setup()
    expect(screen.getByTestId('moavi-zone-applied')).toHaveTextContent('변경 대기')
    expect(screen.getByTestId('moavi-zone-out').tagName).toBe('SPAN')
  })
  it('이 영역의 허용 흐름만, 들어옴 먼저 · 변경 대기 표시', () => {
    setup()
    const rows = screen.getByTestId('moavi-zone-flows').querySelectorAll('tbody tr')
    expect(rows).toHaveLength(2)
    expect(rows[0]).toHaveTextContent('들어옴')
    expect(rows[0]).toHaveTextContent('web')
    expect(rows[0]).toHaveTextContent('웹 → DB')
    expect(rows[1]).toHaveTextContent('나감')
    expect(rows[1]).toHaveTextContent('10.0.0.0/24')
    expect(rows[1]).toHaveTextContent('추가 대기')
  })
  it('VM 빼기 · 적용하면 들어올 VM 은 빼기 단추 없음 · 새 흐름 방향', () => {
    const { h, remove } = setup()
    fireEvent.click(screen.getByRole('button', { name: 'db1 빼기' }))
    expect(remove).toHaveBeenCalled()
    expect(screen.queryByRole('button', { name: 'db3 빼기' })).toBeNull()
    expect(screen.getAllByTestId('moavi-zone-vm')[1]).toHaveTextContent('적용하면 들어옴')
    fireEvent.click(screen.getByRole('button', { name: /허용 흐름 추가/ }))
    fireEvent.click(screen.getByRole('menuitem', { name: /들어오는 허용 흐름/ }))
    fireEvent.click(screen.getByRole('button', { name: /허용 흐름 추가/ }))
    fireEvent.click(screen.getByRole('menuitem', { name: /나가는 허용 흐름/ }))
    expect(h.onAddFlow.mock.calls).toEqual([[{ dst_zone_id: 'db' }], [{ src_zone_id: 'db' }]])
  })
  it('이 영역으로 막힌 통신 알림을 누르면 막힌 통신으로', () => {
    const { h } = setup()
    fireEvent.click(screen.getByText(/막힌\(또는 막힐\) 통신 1종류/))
    expect(h.onOpenBlocked).toHaveBeenCalled()
  })
})
