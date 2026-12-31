import { NextIntlClientProvider } from 'next-intl'
import { SWRConfig } from 'swr'
import { MoaviDrsTrend } from './MoaviDrsPanels'
// MOAVI DRS 지금 상태 — 결론 문장 · 서버 막대(지금/옮긴 뒤) · 골라서 옮기기 · 자동 전환 확인 · VM 배치 지도
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/enterprise/drs/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, within } from '@testing-library/react'

import { renderWithProviders, screen } from '@/__tests__/setup/renderWithProviders'

import en from '@/messages/en.json'
import MoaviDrsHostMap from './MoaviDrsHostMap'
import MoaviDrsOverview from './MoaviDrsOverview'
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
    expect(screen.getByTestId('drs-verdict')).toHaveTextContent('from 60 pp to 0 pp')
    expect(screen.getByTestId('drs-bar-pve-a')).toHaveTextContent('80%')
    fireEvent.click(screen.getByRole('button', { name: 'After' }))
    expect(screen.getByTestId('drs-bar-pve-a')).toHaveTextContent('80% → 50%')
    expect(screen.getByTestId('drs-verdict')).toHaveTextContent('The load is even after the moves')
  })

  it('moves only the picked VMs, and only after the confirmation', () => {
    const onApply = vi.fn()
    renderWithProviders(<MoaviDrsOverview {...base} rows={[rec, rec2]} onApply={onApply} />)
    fireEvent.click(screen.getByRole('checkbox', { name: 'web' }))
    fireEvent.click(screen.getByRole('button', { name: 'Move 1 guest' }))
    expect(onApply).not.toHaveBeenCalled()
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Move 1 VM' }))
    expect(onApply).toHaveBeenCalledWith(['r1'])
  })

  it('warns that a container restarts', () => {
    renderWithProviders(<MoaviDrsOverview {...base} rows={[{ ...rec, guest_type: 'lxc' }]} onApply={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Move 1 guest' }))
    expect(screen.getByRole('dialog')).toHaveTextContent('1 container will restart')
    expect(screen.getByRole('dialog')).not.toHaveTextContent('Running VMs stay on')
  })

  it('asks before letting DRS move by itself, not for the other levels', () => {
    const onModeChange = vi.fn()
    renderWithProviders(<MoaviDrsOverview {...base} onModeChange={onModeChange} />)
    fireEvent.click(screen.getByRole('button', { name: /Automation mode/ }))
    fireEvent.click(screen.getByRole('radio', { name: /Move by itself/ }))
    expect(onModeChange).not.toHaveBeenCalled()
    expect(screen.getByText(/1 pending recommendation will be moved right away/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Change' }))
    expect(onModeChange).toHaveBeenCalledWith('automatic')
  })

  it('switches to the approval level without asking', () => {
    const onModeChange = vi.fn()
    renderWithProviders(<MoaviDrsOverview {...base} onModeChange={onModeChange} />)
    fireEvent.click(screen.getByRole('button', { name: /Automation mode/ }))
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
    expect(screen.queryByRole('button', { name: 'Move 1 guest' })).not.toBeInTheDocument()
  })
})

describe('MoaviDrsHostMap', () => {
  it('marks the guest that leaves and the one that arrives', () => {
    const onOpenRec = vi.fn()
    renderWithProviders(<MoaviDrsHostMap tiles={drsHostTiles(cluster, [rec], 'memory')} metric='memory' onMetric={vi.fn()} cluster={cluster} name="A" mode="manual" domains={[]} recommendations={1} jump={vi.fn()} onOpenRec={onOpenRec} />)
    expect(screen.getByTestId('drs-moving-1')).toBeInTheDocument()
    expect(screen.getByTestId('drs-moving-1')).toHaveTextContent('1db')
    expect(screen.getByTestId('drs-incoming-1')).toHaveTextContent('1db30 GiB')
    expect(screen.getByTestId('drs-map-moves')).toHaveTextContent(/1db.*pve-a 50%.*pve-b 50%/)
    expect(screen.getByTestId('drs-map-flyer')).toHaveTextContent('db')
    fireEvent.click(screen.getByRole('button', { name: /움직임 멈추기|Pause moves/ }))
    expect(screen.getByTestId('drs-map-flyer')).toBeEmptyDOMElement()
    expect(screen.getByRole('button', { name: /움직임 보기|Play moves/ })).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('drs-incoming-1'))
    expect(onOpenRec).toHaveBeenCalledWith('r1')
    expect(screen.getByTestId('drs-host-pve-a')).toHaveTextContent('80%')
    expect(screen.getByTestId('drs-host-pve-b')).toHaveTextContent('VMs 0 · running 0')
    fireEvent.click(screen.getByTestId('drs-moving-1'))
    fireEvent.click(within(screen.getByTestId('drs-map-moves')).getByRole('button'))
    expect(onOpenRec).toHaveBeenCalledTimes(3)
  })

  it('keeps maintenance and exclusions together and opens a complete node list from the comparison', () => {
    renderWithProviders(<MoaviDrsHostMap tiles={drsHostTiles(cluster, [rec], 'memory', new Set(['pve-a']))}
      cluster={cluster} name="A" mode="manual" domains={[]} recommendations={1} jump={vi.fn()}
      metric="memory" onMetric={vi.fn()} excludedNodes={['pve-a']} onOpenRec={vi.fn()} />)
    const host = screen.getByTestId('drs-host-pve-a')
    expect(host).toHaveTextContent('Maintenance')
    expect(host).toHaveTextContent('Excluded from DRS')
    fireEvent.click(screen.getByText(en.drsOverview.servers))
    const table = within(screen.getByRole('dialog'))
    expect(table.getAllByRole('row')[1]).toHaveTextContent('2 / 2')
    expect(table.getAllByRole('row')[2]).toHaveTextContent('Possible target')
    fireEvent.click(table.getByRole('button', { name: 'pve-a' }))
    expect(screen.getByRole('dialog')).toHaveTextContent('web #2')
  })
})

describe('DRS overview and routes', () => {
  it('uses the complete selection for each route, including a shared source', () => {
    const onOpen = vi.fn()
    renderWithProviders(<MoaviDrsOverview {...base} rows={[rec, rec2]} onOpen={onOpen} onApply={vi.fn()} spreadLimit={10} />)
    expect(screen.queryByRole('tablist')).toBeNull()
    expect(screen.getByText('Target ±5 pp')).toBeInTheDocument()
    const preview = screen.getByRole('button', { name: /pve-a.*db.*pve-b/ })
    expect(preview).toHaveTextContent('80% → 40%')
    fireEvent.click(screen.getByRole('checkbox', { name: 'web' }))
    expect(preview).toHaveTextContent('80% → 50%')
    fireEvent.click(preview)
    expect(onOpen).toHaveBeenCalledWith('r1')
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select all' }))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select all' }))
    expect(screen.getByRole('button', { name: 'After' })).toBeDisabled()
  })

  it('does not report a partial estimate as the effect of all moves', () => {
    renderWithProviders(<MoaviDrsOverview {...base} rows={[rec, { ...rec2, vmid: 101 }]} onApply={vi.fn()} />)
    expect(screen.getByTestId('drs-verdict')).toHaveTextContent('cannot be estimated')
    expect(screen.getByRole('button', { name: 'After' })).toBeDisabled()
  })

  it('keeps a row action separate from bulk execution', () => {
    const onApply = vi.fn()
    const onExecute = vi.fn()
    renderWithProviders(<MoaviDrsOverview {...base} rows={[rec, rec2]} onApply={onApply} onExecute={onExecute} />)
    fireEvent.click(screen.getByRole('button', { name: 'web Run' }))
    expect(onExecute).not.toHaveBeenCalled()
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Move 1 VM' }))
    expect(onExecute).toHaveBeenCalledWith('r2')
    expect(onApply).not.toHaveBeenCalled()
  })

  it('keeps automatic moves read-only in the list and opens the map', () => {
    const jump = vi.fn()
    renderWithProviders(<MoaviDrsOverview {...base} mode="automatic" jump={jump} />)
    expect(screen.queryByRole('checkbox')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Host map' }))
    expect(jump).toHaveBeenCalledWith('map')
  })
})

describe('DRS summary dialogs', () => {
  it('shows the real score breakdown before jumping to the trend', () => {
    const jump = vi.fn()
    renderWithProviders(<MoaviDrsOverview {...base} jump={jump} />)
    fireEvent.click(screen.getByRole('button', { name: /Cluster balance/ }))
    expect(screen.getByRole('dialog')).toHaveTextContent('60.0pp')
    fireEvent.click(screen.getByRole('button', { name: 'View 24-hour trend' }))
    expect(jump).toHaveBeenCalledWith('trend')
  })

  it('does not silently add a new recommendation to an open confirmation', () => {
    const onApply = vi.fn()
    const { rerender } = renderWithProviders(<MoaviDrsOverview {...base} onApply={onApply} />)
    fireEvent.click(screen.getByRole('button', { name: 'Move 1 guest' }))
    rerender(<MoaviDrsOverview {...base} rows={[rec, rec2]} onApply={onApply} />)
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Move 1 VM' }))
    expect(onApply).toHaveBeenCalledWith(['r1'])
  })
})

describe('MoaviDrsTrend', () => {
  const now = Date.parse('2026-12-30T06:00:00Z')
  const collected_at = '2026-12-30T05:30:00Z'
  const started_at = '2026-12-30T02:00:00Z'
  const onHistory = vi.fn()
  const show = (rows: unknown[], summary = true) => renderWithProviders(
    <NextIntlClientProvider timeZone="Asia/Seoul" locale="en" messages={en}>
      <SWRConfig value={{ fallbackData: rows }}>
        <MoaviDrsTrend cluster={{ ...cluster, summary: summary ? cluster.summary : null, collected_at }}
          now={now} connectionId="a" onHistory={onHistory}
          migrations={['failed', 'completed', 'running'].map(status => ({ connection_id: 'a', status, started_at }))} />
      </SWRConfig>
    </NextIntlClientProvider>,
  )

  it('separates metrics from the last sample, uses server time and opens history from an event', () => {
    show([{ ...cluster, collected_at: started_at }, { ...cluster, collected_at: '2026-12-30T05:00:00Z' }])
    const trend = screen.getByTestId('drs-trend')
    expect(trend).toHaveTextContent('55 / 100 points')
    expect(trend).toHaveTextContent(/Metrics .*14:30:00/)
    expect(trend).toHaveTextContent(/Last sample .*14:00:00/)
    expect(trend).toHaveTextContent('Completed 1Failed 1')
    const slider = screen.getByRole('slider')
    fireEvent.change(slider, { target: { value: '0' } })
    expect(slider.getAttribute('aria-valuetext')).toContain('11:00:00')
    fireEvent.keyDown(screen.getByRole('button', { name: /11:00:00.*Failed/ }), { key: 'Enter' })
    expect(onHistory).toHaveBeenCalledOnce()
  })

  it('does not turn missing metrics into a perfect score', () => {
    show([{ collected_at }, { ...cluster, collected_at: started_at }], false)
    expect(screen.getByText(en.drsTrend.empty)).toBeInTheDocument()
    expect(screen.getByText(en.drsDetail.missing)).toBeInTheDocument()
    expect(screen.queryByRole('slider')).toBeNull()
  })
})

describe('DRS node detail edge cases', () => {
  const props = { metric: 'memory' as const, onMetric: vi.fn(), name: 'A', mode: 'manual',
    domains: [], recommendations: 1, jump: vi.fn(), onOpenRec: vi.fn() }

  it('prioritizes a small recommended guest and lists every name behind the overflow count', () => {
    const vms = Array.from({ length: 15 }, (_, i) => ({
      ...cluster.vms[0], vmid: i + 1, memory_used: i + 1, name: 'long-guest-name-' + (i + 1),
    }))
    const many = { ...cluster, vms }
    renderWithProviders(<MoaviDrsHostMap {...props} cluster={many} tiles={drsHostTiles(many, [rec], 'memory')} />)
    expect(screen.getByTestId('drs-moving-1')).toHaveTextContent('long-guest-name-1')
    fireEvent.click(screen.getByRole('button', { name: '+8' }))
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getAllByRole('row')).toHaveLength(16)
    expect(dialog).toHaveTextContent('long-guest-name-2 #2')
  })

  it('avoids roles for offline or excluded hosts and does not project zero for missing capacity', () => {
    const partial = { ...cluster, nodes: [{ ...cluster.nodes[0], memory_total: 0 }, { ...cluster.nodes[1], status: 'offline' }] }
    renderWithProviders(<MoaviDrsHostMap {...props} cluster={partial} tiles={drsHostTiles(partial, [rec], 'memory')} excludedCluster />)
    expect(screen.getByTestId('drs-map-moves')).toHaveTextContent('pve-a —')
    expect(screen.getByTestId('drs-host-pve-b')).toHaveTextContent('Offline')
    fireEvent.click(screen.getByText(en.drsOverview.servers))
    const dialog = screen.getByRole('dialog')
    expect(dialog).toHaveTextContent(en.drsOverview.excluded)
    expect(dialog).not.toHaveTextContent(/Possible (source|target)/)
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
      renderWithProviders(<SWRConfig value={{ revalidateOnMount: true }}><MoaviDrsTrend connectionId='c-trend' cluster={{ nodes: [], summary: null } as any} onHistory={() => {}} migrations={[]} now={now} /></SWRConfig>)
      // 1.1 에서 옮겨 온 그래프는 role='group', 높이 161 — 늘리지 않고 실제 폭(1280)으로 그리는지만 본다
      const svg = await screen.findByRole('group', { name: (en as any).drsOverview.scoreTrend })
      expect(svg.getAttribute('viewBox')).toBe(`0 0 1280 ${svg.getAttribute('height')}`)
      expect(Number(svg.getAttribute('height'))).toBeLessThanOrEqual(170)
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
