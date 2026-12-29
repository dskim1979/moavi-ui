// MOAVI 입체 구역 지도 · 침해 확산 범위 — 그려지는지, 누르면 알리는지
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/enterprise/network/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent } from '@testing-library/react'

import { renderWithProviders, screen } from '@/__tests__/setup/renderWithProviders'

import MoaviZoneBlast from './MoaviZoneBlast'
import MoaviZoneIso, { isoLayout } from './MoaviZoneIso'

afterEach(() => cleanup())

const zone = (id: string, x: number, y: number, members = 2) => ({ id: `zone:${id}`, type: 'zone', position: { x, y }, data: { kind: 'zone', zone: { id, name: id, color: '#378ADD' }, members } })
const nodes = [{ id: 'external', type: 'boundary', position: { x: 0, y: 0 }, data: {} }, zone('web', 200, 0, 3), zone('db', 400, 0, 8)]
const edges = [{ id: 'e1', source: 'zone:web', target: 'zone:db', data: { kind: 'allowed', label: 'tcp/3306', hits: null } }, { id: 'e2', source: 'external', target: 'zone:web', data: { kind: 'blocked', label: 'tcp/22', hits: 15 } }]

describe('MoaviZoneIso', () => {
  it('lays the columns out on the slanted grid', () => {
    const at = isoLayout(nodes)
    expect(at.get('external')!.col).toBe(0)
    expect(at.get('zone:db')!.col).toBe(2)
  })

  it('draws a platform per zone and a bridge per edge, and tells what was clicked', () => {
    const onSelectZone = vi.fn(), onSelectEdge = vi.fn()
    renderWithProviders(<MoaviZoneIso nodes={nodes} edges={edges} onSelectZone={onSelectZone} onSelectEdge={onSelectEdge} />)
    expect(screen.getByTestId('iso-node-zone:web')).toBeInTheDocument()
    expect(screen.getByTestId('iso-edge-e2')).toHaveAttribute('data-kind', 'blocked')
    expect(screen.getByText('+2')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('iso-node-zone:db'))
    expect(onSelectZone).toHaveBeenCalledWith('db')
    fireEvent.click(screen.getByTestId('iso-edge-e1'))
    expect(onSelectEdge).toHaveBeenCalledWith('e1')
  })

  it('lights only the hovered line and its two zones, like the other maps', () => {
    renderWithProviders(<MoaviZoneIso nodes={nodes} edges={edges} />)
    fireEvent.mouseEnter(screen.getByTestId('iso-edge-e1'))
    expect(screen.getByTestId('iso-edge-e2')).toHaveStyle({ opacity: '0.12' })
    expect(screen.getByTestId('iso-node-external')).toHaveStyle({ opacity: '0.28' })
    expect(screen.getByTestId('iso-node-zone:db')).toHaveStyle({ opacity: '1' })
    fireEvent.mouseLeave(screen.getByTestId('iso-edge-e1'))
    expect(screen.getByTestId('iso-edge-e2')).toHaveStyle({ opacity: '1' })
  })
})

describe('MoaviZoneBlast', () => {
  const zones = [{ id: 'web', name: 'web', color: '#378ADD', members: 3 }, { id: 'app', name: 'app', color: '#EF9F27', members: 2 }, { id: 'db', name: 'db', color: '#D4537E', members: 2 }]
  const flows = [{ id: '1', src_zone_id: 'web', dst_zone_id: 'app', proto: 'tcp', dport: '8080' }, { id: '2', src_zone_id: 'app', dst_zone_id: 'db', proto: 'tcp', dport: '3306' }]

  it('starts on the widest zone, rings the reached zones and suggests a cut', () => {
    renderWithProviders(<MoaviZoneBlast zones={zones} flows={flows} />)
    expect(screen.getByTestId('blast-reached')).toHaveTextContent('6')
    expect(screen.getByTestId('blast-zone-app')).toHaveAttribute('data-level', '1')
    expect(screen.getByTestId('blast-zone-db')).toHaveAttribute('data-level', '2')
    expect(screen.getByTestId('blast-cut')).toHaveTextContent('web → app')
    fireEvent.click(screen.getByTestId('blast-zone-app'))
    expect(screen.getByTestId('blast-reached')).toHaveTextContent('3')
  })

  it('keeps distant zones selectable below the map and fits long names inside the start marker', () => {
    const extra = Array.from({ length: 9 }, (_, i) => ({ ...zones[0], id: String(i), name: '영역'.repeat(25) + i }))
    renderWithProviders(<MoaviZoneBlast zones={[...zones, ...extra]} flows={flows} />)
    fireEvent.keyDown(screen.getByRole('button', { name: 'app' }), { key: 'Enter' })
    expect(screen.getByTestId('blast-reached')).toHaveTextContent('3')
    fireEvent.click(screen.getByRole('button', { name: extra[8].name }))
    const start = screen.getByTestId('blast-start')
    expect(start.querySelector('title')).toHaveTextContent(extra[8].name)
    expect(start.querySelector('text')).toHaveTextContent('…')
  })

  it('lights the path to the hovered zone and dims the rest', () => {
    const more = [...zones, { id: 'dmz', name: 'dmz', color: '#888', members: 1 }]
    renderWithProviders(<MoaviZoneBlast zones={more} flows={[...flows, { id: '3', src_zone_id: 'web', dst_zone_id: 'dmz', proto: 'tcp', dport: '22' }]} />)
    fireEvent.mouseEnter(screen.getByTestId('blast-zone-db'))
    expect(screen.getByTestId('blast-zone-app')).toHaveStyle({ opacity: '1' })
    expect(screen.getByTestId('blast-zone-dmz')).toHaveStyle({ opacity: '0.3' })
    expect(screen.getByTestId('blast-line-dmz')).toHaveStyle({ opacity: '0.15' })
  })
})
