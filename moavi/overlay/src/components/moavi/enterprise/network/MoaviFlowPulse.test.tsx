// MOAVI 흐름 한눈에 — 그려지는지, 차단은 ✕ 에서 멈추는지, 마우스를 올리면 그 흐름만 밝히는지, 움직임 줄이기면 멈춘 그림인지
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/enterprise/network/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { afterEach, describe, expect, it, vi } from 'vitest'
import { NextIntlClientProvider } from 'next-intl'
import { cleanup, fireEvent } from '@testing-library/react'

import { renderWithProviders, screen } from '@/__tests__/setup/renderWithProviders'
import type { MicrosegFlow, MicrosegSuggestion, MicrosegZone } from '@/lib/microseg/types'
import type { MapInput, MapMember } from '@/app/(dashboard)/automation/network/components/microseg/zoneGraph'

import MoaviFlowPulse, { linkLabel } from './MoaviFlowPulse'
import { PULSE_UNZONED, buildFlowPulse, type PulseLink } from './flowPulse'
import { pulseGrid } from './pulseGrid'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const zone = (id: string): MicrosegZone => ({ id, name: id, color: '#38bdf8' } as unknown as MicrosegZone)
const vm = (vmid: number, name: string, ip: string): MapMember => ({ key: `qemu/${vmid}`, name, vmid, node: 'n1', type: 'qemu', status: 'running', ips: [ip], pending: false })
const flow: MicrosegFlow = { id: 'f1', policy_id: 'p', src_zone_id: 'web', src_cidr: '', dst_zone_id: 'app', dst_cidr: '', proto: 'tcp', dport: '8443', comment: '', origin: 'manual', created_by: 'a' }
const blocked: MicrosegSuggestion = {
  id: 's1', policy_id: 'p', connection_id: 'c', kind: 'blocked', src_key: 'web', src_ip: '10.0.0.11', src_zone_id: 'web', dst_ip: '10.0.2.11', dst_zone_id: 'db',
  proto: 'tcp', dport: '22', hits: 9, first_seen: '', last_seen: '', status: 'pending',
}
const input = (webVms = 2): MapInput => ({
  zones: [zone('web'), zone('app'), zone('db')],
  members: new Map([
    ['app', [vm(201, 'app-01', '10.0.1.11')]],
    ['web', Array.from({ length: webVms }, (_, i) => vm(101 + i, `web-${i + 1}`, `10.0.0.${11 + i}`))],
    ['db', [vm(301, 'db-01', '10.0.2.11')]],
  ]),
  flows: [flow],
  suggestions: [blocked],
})

function reducedMotion(on: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: on && query.includes('prefers-reduced-motion'), media: query, onchange: null,
    addListener: () => {}, removeListener: () => {}, addEventListener: () => {}, removeEventListener: () => {}, dispatchEvent: () => false,
  }))
}

describe('MoaviFlowPulse', () => {
  it('draws the zones, the VMs, the lines and the totals; a blocked line stops at a cross', () => {
    reducedMotion(false)
    renderWithProviders(<MoaviFlowPulse input={input()} />)
    expect(screen.getByTestId('pulse-zone-web')).toBeInTheDocument()
    expect(screen.getByTestId('pulse-vm-qemu/101')).toBeInTheDocument()
    expect(screen.getByTestId('pulse-link-0')).toHaveAttribute('data-kind', 'blocked')
    expect(screen.getByTestId('pulse-link-1')).toHaveAttribute('data-kind', 'allowed')
    expect(screen.getAllByTestId('pulse-cross')).toHaveLength(1)
    expect(screen.getAllByTestId('pulse-dot').length).toBeGreaterThan(0)
    expect(screen.getByTestId('pulse-total-allowed')).toHaveTextContent('1')
    expect(screen.getByTestId('pulse-total-blocked')).toHaveTextContent('1')
    expect(screen.getByTestId('pulse-total-unprotected')).toHaveTextContent('0')
    expect(screen.getByTestId('pulse-flows')).toHaveTextContent('web → db')
    fireEvent.click(screen.getByRole('tab', { name: 'Rules per VM' }))
    expect(screen.getByTestId('pulse-rules')).toHaveTextContent('db-01')
  })

  it('opens the panel of a VM clicked in its zone, and says so on the map', () => {
    reducedMotion(false)
    const onSelectVm = vi.fn()
    renderWithProviders(<MoaviFlowPulse input={input()} onSelectVm={onSelectVm} />)
    const row = screen.getByTestId('pulse-vm-qemu/101')
    expect(row).toHaveAttribute('role', 'button')
    fireEvent.click(row)
    expect(onSelectVm).toHaveBeenCalledWith('qemu/101')
  })

  it('leaves the VM rows as pictures when nothing opens their panel', () => {
    reducedMotion(false)
    renderWithProviders(<MoaviFlowPulse input={input()} />)
    expect(screen.getByTestId('pulse-vm-qemu/101')).toHaveAttribute('role', 'img')
  })

  it('shows one verdict only when its total is clicked, all again on a second click', () => {
    reducedMotion(false)
    renderWithProviders(<MoaviFlowPulse input={input()} />)
    fireEvent.click(screen.getByTestId('pulse-total-blocked'))
    expect(screen.getByTestId('pulse-total-blocked')).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByTestId('pulse-link-0')).toHaveAttribute('data-kind', 'blocked')
    expect(screen.queryByTestId('pulse-link-1')).toBeNull()
    // the totals stay those of the whole draft
    expect(screen.getByTestId('pulse-total-allowed')).toHaveTextContent('1')
    fireEvent.click(screen.getByTestId('pulse-total-blocked'))
    expect(screen.getByTestId('pulse-link-1')).toBeInTheDocument()
  })

  it('lights the line of a hovered row of the flow list', () => {
    reducedMotion(false)
    renderWithProviders(<MoaviFlowPulse input={input()} />)
    fireEvent.mouseEnter(screen.getByTestId('pulse-flow-row-1'))
    expect(screen.getByTestId('pulse-link-0')).toHaveStyle({ opacity: '0.1' })
    expect(screen.getByTestId('pulse-link-1')).toHaveStyle({ opacity: '1' })
  })

  it('lights only the hovered line and its VMs, and its row in the list', () => {
    reducedMotion(false)
    renderWithProviders(<MoaviFlowPulse input={input()} />)
    fireEvent.mouseEnter(screen.getByTestId('pulse-link-0'))
    expect(screen.getByTestId('pulse-link-1')).toHaveStyle({ opacity: '0.1' })
    expect(screen.getByTestId('pulse-vm-qemu/101')).toHaveStyle({ opacity: '1' })
    expect(screen.getByTestId('pulse-vm-qemu/102')).toHaveStyle({ opacity: '0.6' })
    expect(screen.getByTestId('pulse-flow-row-0')).toHaveStyle({ opacity: '1' })
    expect(screen.getByTestId('pulse-flow-row-1')).toHaveStyle({ opacity: '0.45' })
    fireEvent.mouseLeave(screen.getByTestId('pulse-link-0'))
    expect(screen.getByTestId('pulse-link-1')).toHaveStyle({ opacity: '1' })
  })

  it('lights the lines of a hovered VM', () => {
    reducedMotion(false)
    renderWithProviders(<MoaviFlowPulse input={input()} />)
    fireEvent.mouseEnter(screen.getByTestId('pulse-vm-qemu/101'))
    expect(screen.getByTestId('pulse-link-0')).toHaveStyle({ opacity: '1' })
    expect(screen.getByTestId('pulse-link-1')).toHaveStyle({ opacity: '0.1' })
  })

  it('shows a still picture when reduced motion is on', () => {
    reducedMotion(true)
    renderWithProviders(<MoaviFlowPulse input={input()} />)
    expect(screen.queryAllByTestId('pulse-dot')).toHaveLength(0)
    expect(screen.getAllByTestId('pulse-dot-still').length).toBeGreaterThan(0)
    expect(screen.getByTestId('pulse-still')).toBeInTheDocument()
    expect(document.querySelector('animateMotion')).toBeNull()
  })

  it('pauses and resumes the motion', () => {
    reducedMotion(false)
    renderWithProviders(<MoaviFlowPulse input={input()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Pause motion' }))
    expect(document.querySelector('animateMotion')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Resume motion' }))
    expect(document.querySelector('animateMotion')).not.toBeNull()
  })

  it('expands a zone with many VMs and folds it back', () => {
    reducedMotion(false)
    renderWithProviders(<MoaviFlowPulse input={input(10)} />)
    expect(screen.queryByTestId('pulse-vm-qemu/110')).toBeNull()
    fireEvent.click(screen.getByTestId('pulse-more-web'))
    expect(screen.getByTestId('pulse-vm-qemu/110')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('pulse-more-web'))
    expect(screen.queryByTestId('pulse-vm-qemu/110')).toBeNull()
  })

  it('tells which zone was clicked', () => {
    reducedMotion(false)
    const onSelectZone = vi.fn()
    renderWithProviders(<MoaviFlowPulse input={input()} onSelectZone={onSelectZone} />)
    fireEvent.click(screen.getAllByRole('button', { name: /^db — / })[0])
    expect(onSelectZone).toHaveBeenCalledWith('db')
  })

  it('pins a clicked line: its details on the side, and a way to decide on a blocked one', () => {
    reducedMotion(false)
    const onOpenObservation = vi.fn()
    renderWithProviders(<MoaviFlowPulse input={input()} onOpenObservation={onOpenObservation} />)
    fireEvent.click(screen.getByTestId('pulse-link-0'))
    expect(screen.getByTestId('pulse-link-0')).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByTestId('pulse-detail')).toHaveTextContent('SSH 22')
    // pinned: the other line stays dim without hovering
    expect(screen.getByTestId('pulse-link-1')).toHaveStyle({ opacity: '0.1' })
    fireEvent.click(screen.getByRole('button', { name: 'Decide in Blocked flows' }))
    expect(onOpenObservation).toHaveBeenCalledWith('db')
    fireEvent.click(screen.getByRole('button', { name: 'Clear selection' }))
    expect(screen.queryByTestId('pulse-detail')).toBeNull()
  })

  it('records the worst flow on a zone and shows its blocked inbound count', () => {
    reducedMotion(false)
    renderWithProviders(<MoaviFlowPulse input={input()} />)
    expect(screen.getByTestId('pulse-zone-box-db')).toHaveAttribute('data-state', 'blocked')
    expect(screen.getByTestId('pulse-blocked-in-db')).toHaveTextContent('1 blocked')
    expect(screen.queryByTestId('pulse-blocked-in-web')).toBeNull()
  })

  it('follows the flow checkboxes of the toolbar', () => {
    reducedMotion(false)
    renderWithProviders(<MoaviFlowPulse input={input()} filters={{ allowed: true, unprotected: true, blocked: false }} />)
    expect(screen.getByTestId('pulse-link-0')).toHaveAttribute('data-kind', 'allowed')
    expect(screen.queryByTestId('pulse-link-1')).toBeNull()
  })

  it('zooms in and out and fits back', () => {
    reducedMotion(false)
    renderWithProviders(<MoaviFlowPulse input={input()} />)
    const svg = screen.getByRole('group', { name: 'Traffic between zones' })
    expect(svg).toHaveAttribute('data-zoom', 'fit')
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }))
    expect(svg).toHaveAttribute('data-zoom', '1.25')
    fireEvent.click(screen.getByRole('button', { name: 'Fit to view' }))
    expect(svg).toHaveAttribute('data-zoom', 'fit')
  })

  it('zooms with the mouse wheel and moves by dragging, and a drag does not click a zone', () => {
    reducedMotion(false)
    const onSelectZone = vi.fn()
    renderWithProviders(<MoaviFlowPulse input={input()} onSelectZone={onSelectZone} />)
    const svg = screen.getByRole('group', { name: 'Traffic between zones' })
    fireEvent.wheel(svg, { deltaY: -100, clientX: 0, clientY: 0 })
    expect(svg).toHaveAttribute('data-zoom', '1.15')
    fireEvent.wheel(svg, { deltaY: 100, clientX: 0, clientY: 0 })
    expect(svg).toHaveAttribute('data-zoom', 'fit')
    fireEvent.pointerDown(svg, { button: 0, clientX: 10, clientY: 10, pointerId: 1 })
    fireEvent.pointerMove(svg, { clientX: 60, clientY: 40, pointerId: 1 })
    expect(screen.getByTestId('pulse-viewport').getAttribute('transform')).toBe('translate(50 30) scale(1)')
    fireEvent.click(svg)
    fireEvent.pointerUp(svg, { pointerId: 1 })
    expect(onSelectZone).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Fit to view' }))
    expect(screen.getByTestId('pulse-viewport').getAttribute('transform')).toBe('translate(0 0) scale(1)')
  })

  it('puts guests without a zone in the left column, under the outside addresses', () => {
    const toLone: MicrosegSuggestion = { ...blocked, id: 's2', kind: 'would_block', src_key: 'x', src_ip: '10.5.0.9', src_zone_id: '', dst_ip: '10.0.2.11', dst_zone_id: 'db' }
    const fromOut: MicrosegFlow = { ...flow, id: 'f2', src_zone_id: '', src_cidr: '0.0.0.0/0', dst_zone_id: 'web' }
    const lay = pulseGrid(buildFlowPulse({ ...input(), flows: [flow, fromOut], suggestions: [blocked, toLone], unzoned: [vm(900, 'lone-01', '10.5.0.9')] }), l => l.id)
    const lone = lay.tiles.get(PULSE_UNZONED)!
    expect(lone.x1).toBeLessThan(lay.tiles.get('web')!.x0)
    expect(lone.y0).toBeGreaterThan(lay.external!.y1)
  })

  it('routes every line along the gaps between the zones, square, never through a zone, and two ways apart', () => {
    const back: MicrosegSuggestion = { ...blocked, id: 's3', src_ip: '10.0.2.11', src_zone_id: 'db', dst_ip: '10.0.0.11', dst_zone_id: 'web' }
    const three: MapInput = { ...input(), zones: [zone('web'), zone('app'), zone('db')], members: new Map([...input().members!, ['app', [vm(201, 'app-01', '10.0.1.11')]]]) }
    const lay = pulseGrid(buildFlowPulse({ ...three, suggestions: [blocked, back] }), l => l.id)
    expect(lay.routes.length).toBe(2)
    const boxes = [...lay.tiles.values()]
    for (const r of lay.routes) {
      // square: every piece horizontal or vertical
      r.pts.slice(1).forEach((q, i) => expect(q.x === r.pts[i].x || q.y === r.pts[i].y).toBe(true))
      // never inside a zone (the ends sit on its edge)
      for (const q of r.pts.slice(1, -1)) for (const b of boxes) expect(q.x > b.x0 + 1 && q.x < b.x1 - 1 && q.y > b.y0 + 1 && q.y < b.y1 - 1).toBe(false)
    }
    // web → db and its way back are one line, blocked at both ends
    const pair = lay.routes.find(r => r.links.some(l => l.from.zone === 'web' && l.to.zone === 'db'))!
    expect(pair.links).toHaveLength(2)
    expect(pair.back).toHaveLength(1)
    const edges = (id: string) => [lay.tiles.get(id)!.x0, lay.tiles.get(id)!.x1]
    expect([pair.start.x, pair.end.x].sort()).toEqual([edges('web'), edges('db')].map(e => e.find(x => x === pair.start.x || x === pair.end.x)).sort())
  })

  it('names a line by its port, by kinds and a count, or as a likely scan', () => {
    const L = { cat: { remote: 'Remote', web: 'Web', db: 'DB', monitor: 'Monitoring', name: 'Naming', other: 'Other' }, ports: (n: number) => `${n} ports` } as const
    const svc = (text: string, cat: 'remote' | 'db' | 'monitor' | 'other') => ({ text, proto: 'tcp', port: 1, cat })
    const base = { id: 'x', kind: 'blocked', from: { kind: 'zone' }, to: { kind: 'zone' }, hits: 1, fromVms: [], toVms: [], scan: false, lastSeen: null } as unknown as PulseLink
    expect(linkLabel(L, { ...base, services: [svc('SSH 22', 'remote')] })).toBe('SSH 22')
    expect(linkLabel(L, { ...base, services: [svc('a', 'db'), svc('b', 'db'), svc('c', 'monitor')] })).toBe('DB·Monitoring 3')
    expect(linkLabel(L, { ...base, scan: true, services: Array.from({ length: 120 }, (_, i) => svc(`p${i}`, 'other')) })).toBe('120 ports')
  })

  it('marks a scan on its line and explains it in the details', () => {
    reducedMotion(false)
    const many = Array.from({ length: 25 }, (_, i): MicrosegSuggestion => ({ ...blocked, id: `k${i}`, dport: String(3000 + i) }))
    renderWithProviders(<MoaviFlowPulse input={{ ...input(), suggestions: many }} />)
    expect(screen.getByTestId('pulse-total-scan')).toHaveTextContent('1')
    expect(screen.getByTestId('pulse-scan-label')).toHaveTextContent('⚠ 25 ports')
    fireEvent.click(screen.getByTestId('pulse-total-scan'))
    fireEvent.change(screen.getByRole('combobox', { name: 'Verdict' }), { target: { value: 'blocked' } })
    expect(screen.getByRole('tab', { name: 'Likely scan' })).toHaveAttribute('aria-selected', 'true')
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: '10.0.2.11' } })
    expect(screen.getByTestId('pulse-flow-row-0')).toHaveTextContent('db-01')
    fireEvent.click(screen.getByTestId('pulse-link-0'))
    expect(screen.getByTestId('pulse-scan-note')).toHaveTextContent('25 ports were tried')
    expect(screen.getByTestId('pulse-detail')).toHaveTextContent('db-01 · 10.0.2.11')
  })

  it('shows one zone only from its ◎, and all again', () => {
    reducedMotion(false)
    const three: MapInput = { ...input(), zones: [zone('web'), zone('app'), zone('db')], flows: [flow, { ...flow, id: 'f9', src_zone_id: 'app', dst_zone_id: 'web' }] }
    renderWithProviders(<MoaviFlowPulse input={three} />)
    // web ↔ app and web → db are three separate curves
    expect(screen.getAllByTestId(/^pulse-link-/)).toHaveLength(3)
    fireEvent.click(screen.getByTestId('pulse-focus-db'))
    expect(screen.getAllByTestId(/^pulse-link-/)).toHaveLength(1)
    fireEvent.click(screen.getByTestId('pulse-zone-only'))
    expect(screen.getAllByTestId(/^pulse-link-/)).toHaveLength(3)
  })

  it('distinguishes matrix columns sharing a prefix and names their actions', () => {
    reducedMotion(false)
    const zones = input().zones.map(z => ({ ...z, name: 'production-' + z.id }))
    renderWithProviders(<MoaviFlowPulse input={{ ...input(), zones }} />)
    fireEvent.click(screen.getByRole('tab', { name: 'Matrix' }))
    expect(screen.getByRole('columnheader', { name: 'production-db' })).toBeVisible()
    expect(screen.getByTestId('pulse-cell-web-db')).toHaveAccessibleName(/production-web → production-db/)
    expect(screen.getByTestId('pulse-link-0')).toHaveAttribute('role', 'button')
  })

  it('puts the pairs of zones in a matrix, coloured by their worst flow', () => {
    reducedMotion(false)
    renderWithProviders(<MoaviFlowPulse input={input()} />)
    fireEvent.click(screen.getByRole('tab', { name: 'Matrix' }))
    expect(screen.getByTestId('pulse-cell-web-db')).toHaveTextContent('1')
    expect(screen.getByTestId('pulse-cell-web-app')).toHaveTextContent('1')
    expect(screen.getByTestId('pulse-cell-db-web')).toHaveTextContent('—')
    fireEvent.click(screen.getByTestId('pulse-cell-web-db'))
    expect(screen.getByTestId('pulse-detail')).toHaveTextContent('SSH 22')
  })

  it('draws a flow and its way back separately, and lists the other flows of the pair in the details', () => {
    reducedMotion(false)
    const back: MicrosegSuggestion = { ...blocked, id: 's9', src_ip: '10.0.2.11', src_zone_id: 'db', dst_ip: '10.0.0.11', dst_zone_id: 'web', dport: '3306' }
    renderWithProviders(<MoaviFlowPulse input={{ ...input(), suggestions: [blocked, back] }} />)
    const line = screen.getByTestId('pulse-link-0')
    expect(screen.getAllByTestId('pulse-cross')).toHaveLength(2)
    expect(line.querySelectorAll('[data-testid="pulse-cross"]')).toHaveLength(1)
    fireEvent.click(line)
    expect(screen.getByTestId('pulse-pair')).toHaveTextContent(/web → db|db → web/)
  })

  it('says there is nothing to draw without zones', () => {
    reducedMotion(false)
    renderWithProviders(<MoaviFlowPulse input={{ zones: [], flows: [], suggestions: [] }} />)
    expect(screen.queryByTestId('flow-pulse')).toBeNull()
  })
})

it('applies service, time and verdict before inspecting a line or a matrix cell, keeping totals', () => {
  const recent = { ...blocked, last_seen: '2026-12-30T09:52:00Z' }
  const suggestions = [recent, { ...recent, dport: '443', hits: 65 }, { ...recent, last_seen: '2026-12-29T04:00:00Z', hits: 100 }]
  renderWithProviders(<MoaviFlowPulse input={{ ...input(), suggestions }} now={Date.parse('2026-12-30T10:00:00Z')} />)
  fireEvent.change(screen.getByRole('combobox', { name: 'Service' }), { target: { value: 'remote' } })
  fireEvent.change(screen.getByRole('combobox', { name: 'Last seen' }), { target: { value: '1h' } })
  fireEvent.click(screen.getByTestId('pulse-label'))
  expect(screen.getByTestId('pulse-detail')).toHaveTextContent('seen 9 times')
  expect(screen.getByTestId('pulse-total-blocked')).toHaveTextContent('3')
  fireEvent.click(screen.getByRole('tab', { name: 'Matrix' }))
  expect(screen.getByTestId('pulse-cell-web-db')).toHaveTextContent('1')
  fireEvent.click(screen.getByRole('checkbox', { name: 'Blocked' }))
  expect(screen.queryByTestId('pulse-detail')).toBeNull()
  expect(screen.getByTestId('pulse-cell-web-db')).toHaveTextContent('—')
})

it('supports minimap panning, keyboard selection, top flows and Escape', () => {
  renderWithProviders(<MoaviFlowPulse input={input()} />)
  fireEvent.keyDown(screen.getByTestId('pulse-minimap'), { key: 'ArrowRight' })
  expect(screen.getByTestId('pulse-viewport').getAttribute('transform')).not.toBe('translate(0 0) scale(1)')
  fireEvent.keyDown(screen.getByTestId('pulse-link-0'), { key: 'Enter' })
  expect(screen.getByTestId('pulse-detail')).toHaveTextContent('SSH 22')
  fireEvent.keyDown(screen.getByTestId('pulse-link-0'), { key: 'Escape' })
  expect(screen.queryByTestId('pulse-detail')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Top flows' }))
  expect(screen.getByTestId('pulse-side')).toHaveTextContent('seen 9 times')
})

it('caps motion and switches from grouped to all 50 cards, including the targeted VM', () => {
  const zones = Array.from({ length: 50 }, (_, i) => zone('zone-' + i))
  const members = new Map(zones.map((z, i) => [z.id, Array.from({ length: 10 }, (_, j) => vm(i * 10 + j, 'vm-' + j, '10.0.' + i + '.' + j))]))
  const flows = zones.map((z, i) => ({ ...flow, src_zone_id: z.id, dst_zone_id: zones[(i + 1) % zones.length].id }))
  renderWithProviders(<MoaviFlowPulse input={{ zones, flows, members, suggestions: [] }} targetZone='zone-49' targetKey='qemu/499' />)
  expect(screen.getByTestId('pulse-vm-qemu/499')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Show all zones' }))
  expect(screen.getAllByTestId(/^pulse-zone-box-/)).toHaveLength(50)
  expect(screen.getAllByTestId(/^pulse-link-/)).toHaveLength(40)
  expect(document.querySelectorAll('animateMotion').length).toBeLessThanOrEqual(16)
})

it('shows absolute samples, observed totals, level and capped motion on the line', () => {
  reducedMotion(false)
  const data = input()
  data.suggestions[0] = { ...blocked, hits: 12345, first_seen: '2026-12-30T00:00Z', last_seen: '2026-12-30T10:00Z' }
  renderWithProviders(<MoaviFlowPulse input={data} />)
  const line = screen.getByTestId('pulse-link-0')
  expect(screen.getByTestId('pulse-scale').querySelectorAll('svg')).toHaveLength(4)
  expect(screen.getByTestId('pulse-scale')).toHaveTextContent('≥ 1,000')
  expect(line.getAttribute('aria-label')).toContain('Level 4 · 1,234.5 observations/hour · Total observations 12,345')
  expect(line.querySelectorAll('animateMotion')).toHaveLength(4)
  fireEvent.mouseEnter(line)
  expect(line.querySelector('path[vector-effect]')).toHaveAttribute('stroke-width', '8')
})

it('shows the last observation in Korean date order and 24-hour server time in both views', () => {
  const data = { ...input(), suggestions: [{ ...blocked, last_seen: '2026-12-30T01:26:48Z' }] }
  renderWithProviders(
    <NextIntlClientProvider locale='ko' timeZone='America/New_York'><MoaviFlowPulse input={data} /></NextIntlClientProvider>,
    { locale: 'ko' },
  )
  expect(screen.getByTestId('pulse-flows')).toHaveTextContent('2026. 12. 29. 20:26:48')
  fireEvent.click(screen.getByTestId('pulse-link-0'))
  expect(screen.getByTestId('pulse-detail')).toHaveTextContent('2026. 12. 29. 20:26:48')
})
