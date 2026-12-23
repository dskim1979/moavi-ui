// MOAVI 흐름 한눈에 — 그려지는지, 차단은 ✕ 에서 멈추는지, 마우스를 올리면 그 흐름만 밝히는지, 움직임 줄이기면 멈춘 그림인지
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/enterprise/network/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent } from '@testing-library/react'

import { renderWithProviders, screen } from '@/__tests__/setup/renderWithProviders'
import type { MicrosegFlow, MicrosegSuggestion, MicrosegZone } from '@/lib/microseg/types'
import type { MapInput, MapMember } from '@/app/(dashboard)/automation/network/components/microseg/zoneGraph'

import MoaviFlowPulse, { pulseLayout } from './MoaviFlowPulse'
import { PULSE_UNZONED, buildFlowPulse } from './flowPulse'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const zone = (id: string): MicrosegZone => ({ id, name: id, color: '#38bdf8' } as unknown as MicrosegZone)
const vm = (vmid: number, name: string, ip: string): MapMember => ({ key: `qemu/${vmid}`, name, vmid, node: 'n1', type: 'qemu', status: 'running', ips: [ip], pending: false })
const flow: MicrosegFlow = { id: 'f1', policy_id: 'p', src_zone_id: 'web', src_cidr: '', dst_zone_id: 'db', dst_cidr: '', proto: 'tcp', dport: '5432', comment: '', origin: 'manual', created_by: 'a' }
const blocked: MicrosegSuggestion = {
  id: 's1', policy_id: 'p', connection_id: 'c', kind: 'blocked', src_key: 'web', src_ip: '10.0.0.11', src_zone_id: 'web', dst_ip: '10.0.2.11', dst_zone_id: 'db',
  proto: 'tcp', dport: '22', hits: 9, first_seen: '', last_seen: '', status: 'pending',
}
const input = (webVms = 2): MapInput => ({
  zones: [zone('web'), zone('db')],
  members: new Map([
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
    expect(screen.queryByTestId('pulse-total-unprotected')).toBeNull()
    expect(screen.getByTestId('pulse-flows')).toHaveTextContent('web-1 → db-01')
    fireEvent.click(screen.getByRole('tab', { name: 'Rules per VM' }))
    expect(screen.getByTestId('pulse-rules')).toHaveTextContent('db-01')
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
    expect(screen.getByTestId('pulse-link-0')).toHaveStyle({ opacity: '0.12' })
    expect(screen.getByTestId('pulse-link-1')).toHaveStyle({ opacity: '1' })
  })

  it('lights only the hovered line and its VMs, and its row in the list', () => {
    reducedMotion(false)
    renderWithProviders(<MoaviFlowPulse input={input()} />)
    fireEvent.mouseEnter(screen.getByTestId('pulse-link-0'))
    expect(screen.getByTestId('pulse-link-1')).toHaveStyle({ opacity: '0.12' })
    expect(screen.getByTestId('pulse-vm-qemu/101')).toHaveStyle({ opacity: '1' })
    expect(screen.getByTestId('pulse-vm-qemu/102')).toHaveStyle({ opacity: '0.35' })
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
    expect(screen.getByTestId('pulse-link-1')).toHaveStyle({ opacity: '0.12' })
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
    expect(screen.getByTestId('pulse-link-1')).toHaveStyle({ opacity: '0.12' })
    fireEvent.click(screen.getByRole('button', { name: 'Decide in Blocked flows' }))
    expect(onOpenObservation).toHaveBeenCalledWith('db')
    fireEvent.click(screen.getByRole('button', { name: 'Clear selection' }))
    expect(screen.queryByTestId('pulse-detail')).toBeNull()
  })

  it('outlines a zone by its worst flow and shows its blocked inbound count', () => {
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
    const svg = screen.getByRole('img', { name: 'Traffic between zones' })
    expect(svg).toHaveAttribute('data-zoom', 'fit')
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }))
    expect(svg).toHaveAttribute('data-zoom', '1.25')
    fireEvent.click(screen.getByRole('button', { name: 'Fit to view' }))
    expect(svg).toHaveAttribute('data-zoom', 'fit')
  })

  it('puts guests without a zone in the left column, under the outside addresses', () => {
    const toLone: MicrosegSuggestion = { ...blocked, id: 's2', kind: 'would_block', src_key: 'x', src_ip: '10.5.0.9', src_zone_id: '', dst_ip: '10.0.2.11', dst_zone_id: 'db' }
    const fromOut: MicrosegFlow = { ...flow, id: 'f2', src_zone_id: '', src_cidr: '0.0.0.0/0', dst_zone_id: 'web' }
    const lay = pulseLayout(buildFlowPulse({ ...input(), flows: [flow, fromOut], suggestions: [blocked, toLone], unzoned: [vm(900, 'lone-01', '10.5.0.9')] }))
    const web = lay.zoneX.get('web')!
    expect(lay.zoneX.get(PULSE_UNZONED)).toBeLessThan(web)
    expect(lay.zoneTop.get(PULSE_UNZONED)).toBeGreaterThan(lay.midY)
    expect(lay.zoneTop.get('web')).toBeLessThan(lay.zoneTop.get(PULSE_UNZONED)!)
  })

  it('draws a flow and its way back on the same side, apart, not around the zones', () => {
    const back: MicrosegSuggestion = { ...blocked, id: 's3', src_ip: '10.0.2.11', src_zone_id: 'db', dst_ip: '10.0.0.11', dst_zone_id: 'web' }
    const lay = pulseLayout(buildFlowPulse({ ...input(), suggestions: [blocked, back] }))
    const there = lay.segs.find(s => s.link.from.zone === 'web' && s.link.kind === 'blocked')!
    const home = lay.segs.find(s => s.link.from.zone === 'db' && s.link.kind === 'blocked')!
    // 같은 쪽(옆)으로 가되 겹치지 않음
    expect(Math.abs(home.mid.y - there.mid.y)).toBeGreaterThanOrEqual(8)
    expect(Math.abs(home.mid.y - there.mid.y)).toBeLessThan(30)
    expect(home.seg.p0.x).toBeGreaterThan(home.seg.p3.x)
  })

  it('says there is nothing to draw without zones', () => {
    reducedMotion(false)
    renderWithProviders(<MoaviFlowPulse input={{ zones: [], flows: [], suggestions: [] }} />)
    expect(screen.queryByTestId('flow-pulse')).toBeNull()
  })
})
