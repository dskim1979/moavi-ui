// MOAVI 정책 왼쪽 영역 목록 — 상태 칩, VM · 흐름 수, 고르기
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import type { MicrosegFlow, MicrosegZone } from '@/lib/microseg/types'

import MoaviZoneRail, { ALL_ZONES, flowTouches } from './MoaviZoneRail'

vi.mock('next-intl', () => ({ useLocale: () => 'ko' }))

const zone = (id: string, o: Partial<MicrosegZone> = {}) => ({ id, name: id, state: 'enforce', egress_state: 'off', isolate_members: false, color: '#888', ...o } as MicrosegZone)
const flow = (id: string, src: string, dst: string) => ({ id, src_zone_id: src, dst_zone_id: dst, src_cidr: '', dst_cidr: '', proto: 'tcp', dport: '80' } as MicrosegFlow)

describe('MoaviZoneRail', () => {
  it('영역마다 VM · 흐름 수와 들어오기 · 나가기 상태, 누르면 고름', () => {
    const onSelect = vi.fn()
    render(<MoaviZoneRail zones={[zone('web'), zone('db', { state: 'observe', egress_state: 'enforce', isolate_members: true })]} flows={[flow('a', 'web', 'db'), flow('b', 'db', '')]} selected='web' membersOf={z => (z.id === 'web' ? 3 : null)} onSelect={onSelect} />)
    const web = screen.getByTestId('moavi-zone-rail-web')
    expect(web).toHaveAttribute('aria-current', 'true')
    expect(web).toHaveTextContent('VM 3 · 흐름 1')
    expect(web).toHaveTextContent('들어오기 적용')
    expect(web).toHaveTextContent('나가기 꺼짐')
    const db = screen.getByTestId('moavi-zone-rail-db')
    expect(db).toHaveTextContent('VM … · 흐름 2')
    expect(db).toHaveTextContent('들어오기 관찰')
    expect(db).toHaveTextContent('나가기 적용')
    expect(db).toHaveTextContent('구성원끼리 막기')
    fireEvent.click(db)
    expect(onSelect).toHaveBeenCalledWith('db')
    fireEvent.click(screen.getByTestId('moavi-zone-rail-all'))
    expect(onSelect).toHaveBeenCalledWith(ALL_ZONES)
  })
  it('flowTouches: 출발이나 목적이 그 영역', () => {
    expect(flowTouches(flow('a', 'web', 'db'), 'db')).toBe(true)
    expect(flowTouches(flow('a', 'web', 'db'), 'app')).toBe(false)
  })
})
