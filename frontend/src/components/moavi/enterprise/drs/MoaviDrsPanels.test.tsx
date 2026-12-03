// MOAVI DRS 부하 현황 조각 — 상태 줄 · 권고 목록(골라서 적용) · 호스트 지도(이동 표시)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/enterprise/drs/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent } from '@testing-library/react'

import { renderWithProviders, screen } from '@/__tests__/setup/renderWithProviders'

import MoaviDrsHostMap from './MoaviDrsHostMap'
import { MoaviDrsRecList, MoaviDrsStatus } from './MoaviDrsPanels'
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

describe('MoaviDrsStatus', () => {
  it('shows the projected score and switches the automation level', () => {
    const onModeChange = vi.fn()
    renderWithProviders(<MoaviDrsStatus scoreBefore={65} scoreAfter={95} applied={1} mode='manual' onModeChange={onModeChange} pending={1} running={0} memSpread={60} cpuSpread={40} />)
    expect(screen.getByTestId('drs-score')).toHaveTextContent('65')
    expect(screen.getByTestId('drs-score-after')).toHaveTextContent('95')
    fireEvent.click(screen.getByRole('radio', { name: 'Automatic' }))
    expect(onModeChange).toHaveBeenCalledWith('automatic')
  })
})

describe('MoaviDrsRecList', () => {
  it('applies the picked recommendations', () => {
    const onApply = vi.fn()
    renderWithProviders(<MoaviDrsRecList recs={[{ ...rec, effect: -60 }, { ...rec, id: 'r2', vmid: 2, vm_name: 'web', effect: -10 }]} onApply={onApply} />)
    fireEvent.click(screen.getByRole('checkbox', { name: 'web' }))
    fireEvent.click(screen.getByRole('button', { name: /Apply 1 selected/ }))
    expect(onApply).toHaveBeenCalledWith(['r1'])
    expect(screen.getByText('spread -60%p')).toBeInTheDocument()
  })

  it('says the cluster is balanced when there is nothing to move', () => {
    renderWithProviders(<MoaviDrsRecList recs={[]} onApply={vi.fn()} />)
    expect(screen.getByText(/Nothing to move/)).toBeInTheDocument()
  })
})

describe('MoaviDrsHostMap', () => {
  it('marks the guest that leaves and the one that arrives', () => {
    const onOpenRec = vi.fn()
    renderWithProviders(<MoaviDrsHostMap tiles={drsHostTiles(cluster, [rec], 'memory')} metric='memory' onMetric={vi.fn()} avg={50} onOpenRec={onOpenRec} />)
    expect(screen.getByTestId('drs-moving-1')).toBeInTheDocument()
    expect(screen.getByTestId('drs-incoming-1')).toHaveTextContent('+ db')
    fireEvent.click(screen.getByTestId('drs-incoming-1'))
    expect(onOpenRec).toHaveBeenCalledWith('r1')
    expect(screen.getByTestId('drs-host-pve-a')).toHaveTextContent('80% → 50%')
  })
})
