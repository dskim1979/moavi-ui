// MOAVI DRS 지금 상태 — 결론 문장 · 서버 막대(지금/옮긴 뒤) · 골라서 옮기기 · 자동 전환 확인 · VM 배치 지도
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/enterprise/drs/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, within } from '@testing-library/react'
import { SWRConfig } from 'swr'

import { renderWithProviders, screen } from '@/__tests__/setup/renderWithProviders'

import MoaviDrsHostMap from './MoaviDrsHostMap'
import MoaviDrsOverview from './MoaviDrsOverview'
import { MoaviDrsTrend } from './MoaviDrsPanels'
import { drsHostTiles } from './drsModel'

afterEach(() => cleanup())

const GB = 1024 ** 3
const cluster = {
  summary: { avg_memory_usage: 50, avg_cpu_usage: 20 },
  nodes: [
    { node: 'pve-a', status: 'online', cpu_usage: 40, cpu_cores: 10, memory_used: 80 * GB, memory_total: 100 * GB, memory_usage: 80 },
    { node: 'pve-b', status: 'online', cpu_usage: 0, cpu_cores: 10, memory_used: 20 * GB, memory_total: 100 * GB, memory_usage: 20 },
  ],
  vms: [
    { vmid: 1, name: 'db', node: 'pve-a', status: 'running', cpu_usage: 50, cpus: 4, memory_used: 30 * GB, memory_total: 32 * GB },
    { vmid: 2, name: 'web', node: 'pve-a', status: 'running', cpu_usage: 50, cpus: 4, memory_used: 10 * GB, memory_total: 16 * GB },
  ],
}
const rec = { id: 'r1', vmid: 1, vm_name: 'db', source_node: 'pve-a', target_node: 'pve-b', priority: 'high' }

const rec2 = { ...rec, id: 'r2', vmid: 2, vm_name: 'web' }
const base = { cluster, rows: [rec], metric: 'memory' as const, onMetric: vi.fn(), mode: 'manual' as const }

describe('MoaviDrsOverview', () => {
  it('says what is wrong, then shows the result after the moves', () => {
    renderWithProviders(<MoaviDrsOverview {...base} onApply={vi.fn()} />)
    expect(screen.getByTestId('drs-verdict')).toHaveTextContent('1 host is crowded on memory')
    expect(screen.getByTestId('drs-verdict')).toHaveTextContent('from 60% to 0%')
    expect(screen.getByTestId('drs-bar-pve-a')).toHaveTextContent('80%')
    fireEvent.click(screen.getByRole('button', { name: 'After' }))
    expect(screen.getByTestId('drs-bar-pve-a')).toHaveTextContent('80% → 50%')
    expect(screen.getByTestId('drs-verdict')).toHaveTextContent('The load is even after the moves')
  })

  it('moves only the picked VMs, and only after the confirmation', () => {
    const onApply = vi.fn()
    renderWithProviders(<MoaviDrsOverview {...base} rows={[rec, rec2]} onApply={onApply} />)
    fireEvent.click(screen.getByRole('checkbox', { name: 'web' }))
    fireEvent.click(screen.getByRole('button', { name: 'Move 1 VM' }))
    expect(onApply).not.toHaveBeenCalled()
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Move 1 VM' }))
    expect(onApply).toHaveBeenCalledWith(['r1'])
  })

  it('warns that a container restarts', () => {
    renderWithProviders(<MoaviDrsOverview {...base} rows={[{ ...rec, guest_type: 'lxc' }]} onApply={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Move 1 VM' }))
    expect(screen.getByRole('dialog')).toHaveTextContent('1 container will restart')
    expect(screen.getByRole('dialog')).not.toHaveTextContent('Running VMs stay on')
  })

  it('asks before letting DRS move by itself, not for the other levels', () => {
    const onModeChange = vi.fn()
    renderWithProviders(<MoaviDrsOverview {...base} onModeChange={onModeChange} />)
    fireEvent.click(screen.getByRole('radio', { name: /Move by itself/ }))
    expect(onModeChange).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog')).toHaveTextContent('1 pending recommendation will be moved right away')
    fireEvent.click(screen.getByRole('button', { name: 'Change' }))
    expect(onModeChange).toHaveBeenCalledWith('automatic')
  })

  it('switches to the approval level without asking', () => {
    const onModeChange = vi.fn()
    renderWithProviders(<MoaviDrsOverview {...base} onModeChange={onModeChange} />)
    fireEvent.click(screen.getByRole('radio', { name: /Move once approved/ }))
    expect(onModeChange).toHaveBeenCalledWith('partial')
  })

  it('does not claim balance when hosts are busy but nothing can move', () => {
    renderWithProviders(<MoaviDrsOverview {...base} rows={[]} pinned={2} onWhyPinned={vi.fn()} />)
    expect(screen.getByTestId('drs-verdict')).toHaveTextContent('busy, but there is nothing to move')
    expect(screen.getByTestId('drs-verdict')).toHaveTextContent('2 VMs have no other host')
  })

  it('says DRS is off and offers no move', () => {
    renderWithProviders(<MoaviDrsOverview {...base} disabled onApply={vi.fn()} />)
    expect(screen.getByTestId('drs-verdict')).toHaveTextContent('DRS is turned off')
    expect(screen.queryByRole('button', { name: 'Move 1 VM' })).not.toBeInTheDocument()
  })
})

describe('MoaviDrsHostMap', () => {
  it('marks the guest that leaves and the one that arrives', () => {
    const onOpenRec = vi.fn()
    renderWithProviders(<MoaviDrsHostMap tiles={drsHostTiles(cluster, [rec], 'memory')} metric='memory' onMetric={vi.fn()} avg={50} onOpenRec={onOpenRec} />)
    expect(screen.getByTestId('drs-moving-1')).toBeInTheDocument()
    expect(screen.getByTestId('drs-moving-1')).toHaveTextContent('1db')
    expect(screen.getByTestId('drs-incoming-1')).toHaveTextContent('1+ db')
    expect(screen.getByTestId('drs-map-moves')).toHaveTextContent('1dbpve-a → pve-b')
    expect(screen.getByTestId('drs-map-flyer')).toHaveTextContent('db')
    fireEvent.click(screen.getByRole('button', { name: /움직임 멈추기|Pause moves/ }))
    expect(screen.getByTestId('drs-map-flyer')).toBeEmptyDOMElement()
    expect(screen.getByRole('button', { name: /움직임 보기|Play moves/ })).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('drs-incoming-1'))
    expect(onOpenRec).toHaveBeenCalledWith('r1')
    expect(screen.getByTestId('drs-host-pve-a')).toHaveTextContent('80% → 50%')
  })
})

describe('MoaviDrsTrend', () => {
  it('넓은 칸에서도 그래프를 늘리지 않고 실제 폭으로 그림 (글자 크기 그대로)', async () => {
    const now = Date.parse('2026-12-20T09:00:00Z')
    const sample = (h: number) => ({
      collected_at: new Date(now - h * 3600_000).toISOString(), nodes: cluster.nodes, summary: cluster.summary,
    })
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify([sample(3), sample(2), sample(1)]))))
    vi.stubGlobal('ResizeObserver', class {
      constructor(private cb: (e: unknown[]) => void) {}
      observe() { this.cb([{ contentRect: { width: 1280 } }]) }
      unobserve() {}
      disconnect() {}
    })
    try {
      renderWithProviders(<SWRConfig value={{ revalidateOnMount: true }}><MoaviDrsTrend connectionId='c-trend' migrations={[]} now={now} /></SWRConfig>)
      const svg = await screen.findByRole('img', { name: 'Balance score, 24 h' })
      expect(svg.getAttribute('viewBox')).toBe(`0 0 1280 ${svg.getAttribute('height')}`)
      expect(Number(svg.getAttribute('height'))).toBeLessThanOrEqual(160)
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
