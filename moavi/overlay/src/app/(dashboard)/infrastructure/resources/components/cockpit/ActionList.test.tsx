import { describe, it, expect, afterEach, vi } from 'vitest'
import { cleanup } from '@testing-library/react'

import { renderWithProviders, screen, fireEvent } from '@/__tests__/setup/renderWithProviders'

import type { ActionItem } from '../../algorithms/capacityPlanning'
import ActionList from './ActionList'

afterEach(cleanup)

const items: ActionItem[] = [
  {
    id: 'n1:c1',
    severity: 'critical',
    kind: 'nPlusOne',
    params: { cluster: 'prod', node: 'pve1', ram: 97, cpu: 60 },
    tab: 'simulation',
    target: { section: 'simulator', key: 'c1' },
  },
  {
    id: 'runway:c1:ram',
    severity: 'warning',
    kind: 'runway',
    params: { cluster: 'prod', resource: 'ram', days: 21, threshold: 90 },
    tab: 'capacity',
    target: { section: 'clusters', key: 'c1' },
  },
  {
    id: 'dormant',
    severity: 'info',
    kind: 'dormant',
    params: { count: 4, ramGiB: 96, vcpu: 12 },
    tab: 'capacity',
    target: { section: 'savings' },
  },
]

const controls = { open: true, onToggle: vi.fn(), aiOpen: false, onToggleAi: vi.fn() }

describe('ActionList', () => {
  it('starts expanded with the item count and the critical count in the header', () => {
    renderWithProviders(<ActionList {...controls} items={items} onOpen={vi.fn()} />)

    expect(screen.getByText('To do now')).toBeInTheDocument()
    expect(screen.getByText('3')).toBeInTheDocument()
    expect(screen.getByText('1 critical')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Show AI recommendations' }))
    expect(controls.onToggleAi).toHaveBeenCalledTimes(1)
    expect(controls.onToggle).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Collapse' }))
    expect(controls.onToggle).toHaveBeenCalledTimes(1)
  })

  it('lists each item in words once opened, the runway resource translated', () => {
    renderWithProviders(<ActionList {...controls} items={items} onOpen={vi.fn()} />)

    expect(screen.getByText('prod: losing pve1 would push the other nodes to 97% RAM and 60% CPU')).toBeInTheDocument()
    expect(screen.getByText('prod: RAM reaches 90% in 21 days')).toBeInTheDocument()
    expect(screen.getByText('4 stopped guests hold 96 GB of RAM and 12 vCPU')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Collapse' })).toHaveAttribute('aria-expanded', 'true')
  })

  it('hands the clicked item to the page, its button naming the card it leads to', () => {
    const onOpen = vi.fn()

    renderWithProviders(<ActionList {...controls} items={items} onOpen={onOpen} />)

    expect(screen.getByRole('button', { name: 'Simulation' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'VM savings' })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Capacity per cluster' }))
    expect(onOpen).toHaveBeenCalledTimes(1)
    expect(onOpen).toHaveBeenCalledWith(items[1])
  })

  it('leaves a runway resource that is not a known key untranslated', () => {
    const odd: ActionItem = { ...items[1], id: 'runway:odd', params: { cluster: 'lab', resource: 7, days: 3, threshold: 80 } }

    renderWithProviders(<ActionList {...controls} items={[odd]} onOpen={vi.fn()} />)

    expect(screen.getByText('lab: 7 reaches 80% in 3 days')).toBeInTheDocument()
    expect(screen.getByText('0 critical')).toBeInTheDocument()
  })

  it('says there is nothing to handle, with zero items', () => {
    renderWithProviders(<ActionList {...controls} items={[]} onOpen={vi.fn()} />)

    expect(screen.getByText('0')).toBeInTheDocument()
    expect(screen.getByText('Nothing to handle: every cluster and pool is within its thresholds')).toBeInTheDocument()
  })
})
