// MOAVI 현황 관제 — 작은 지도 · 스캔 의심, 누르면 그곳으로
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/enterprise/network/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent } from '@testing-library/react'

import { renderWithProviders, screen } from '@/__tests__/setup/renderWithProviders'
import type { MicrosegSuggestion, MicrosegZone } from '@/lib/microseg/types'

import MoaviNetWatch from './MoaviNetWatch'

afterEach(cleanup)

const zone = (id: string): MicrosegZone => ({ id, name: id, color: '#38bdf8' } as unknown as MicrosegZone)
const seen = (id: string, dport: string, src = '10.0.0.1'): MicrosegSuggestion => ({
  id, policy_id: 'p', connection_id: 'c', kind: 'blocked', src_key: src, src_ip: src, src_zone_id: 'web', dst_ip: '10.0.2.11', dst_zone_id: 'db', proto: 'tcp', dport, hits: 3,
  first_seen: '', last_seen: '2026-12-23T01:00:00Z', status: 'pending',
})

describe('MoaviNetWatch', () => {
  it('uses the board range for the cumulative count of a two-way line', async () => {
    renderWithProviders(<MoaviNetWatch mapOnly hours={6} zones={[zone('web'), zone('db')]} flows={[]}
      suggestions={[{ ...seen('a', '22'), hits: 4500 }, { ...seen('b', '443'), src_zone_id: 'db', dst_zone_id: 'web', hits: 1500 }]}
      onOpenMap={vi.fn()} onOpenObservation={vi.fn()} />)
    const line = screen.getByTestId('pulse-link-0')
    expect(line).toHaveAccessibleName(/1,000 observations\/hour · Total observations 6,000/)
    expect(line.querySelector('path[vector-effect]')).toHaveAttribute('stroke-width', '8')
    expect(line).toHaveAttribute('data-flows', '2')
    expect(screen.queryByTestId('pulse-label')).toBeNull()
    fireEvent.mouseOver(line)
    const tooltip = await screen.findByRole('tooltip')
    expect(tooltip).toHaveTextContent('SSH 22')
    expect(tooltip).toHaveTextContent('HTTPS 443')
  })

  it('draws the small map without VM columns or the old recent/ports panels, and opens the map', () => {
    const onOpenMap = vi.fn()
    renderWithProviders(<MoaviNetWatch zones={[zone('web'), zone('db')]} flows={[]} suggestions={[seen('a', '22')]} onOpenMap={onOpenMap} onOpenObservation={() => {}} />)
    expect(screen.getByTestId('flow-pulse')).toBeInTheDocument()
    expect(screen.queryByTestId('pulse-side')).toBeNull()
    expect(screen.queryByTestId('pulse-vm-qemu/1')).toBeNull()
    expect(screen.queryByTestId('net-watch-recent')).toBeNull()
    expect(screen.queryByTestId('net-watch-ports')).toBeNull()
    expect(screen.queryByTestId('net-watch-scan')).toBeNull()
    fireEvent.click(screen.getByTestId('net-watch-map'))
    expect(onOpenMap).toHaveBeenCalled()
  })

  it('warns of a scan and opens the blocked flows of its zone', () => {
    const onOpenObservation = vi.fn()
    const scan = Array.from({ length: 25 }, (_, i) => seen(`k${i}`, String(5000 + i), '10.9.9.9'))
    renderWithProviders(<MoaviNetWatch zones={[zone('web'), zone('db')]} flows={[]} suggestions={scan} onOpenMap={() => {}} onOpenObservation={onOpenObservation} />)
    expect(screen.getByTestId('net-watch-scan')).toHaveTextContent('10.9.9.9 → db, 25 ports')
    fireEvent.click(screen.getByTestId('net-watch-scan'))
    expect(onOpenObservation).toHaveBeenCalledWith({ zoneId: 'db', kind: 'blocked' })
  })

  it('says what to do without zones', () => {
    renderWithProviders(<MoaviNetWatch zones={[]} flows={[]} suggestions={[]} onOpenMap={() => {}} onOpenObservation={() => {}} />)
    expect(screen.getByTestId('net-watch')).toHaveTextContent('Create zones')
  })
})
