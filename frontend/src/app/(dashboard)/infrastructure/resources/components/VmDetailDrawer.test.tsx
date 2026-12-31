import { describe, it, expect, vi, afterEach } from 'vitest'
import { cleanup } from '@testing-library/react'
import { ResponsiveContainer } from 'recharts'
import { renderWithProviders, screen, waitFor, fireEvent } from '@/__tests__/setup/renderWithProviders'

const { fetchRrd, buildSeriesFromRrd } = vi.hoisted(() => ({
  fetchRrd: vi.fn(),
  buildSeriesFromRrd: vi.fn(),
}))

vi.mock('../../inventory/helpers', () => ({
  fetchRrd, buildSeriesFromRrd, formatBps: String, formatRrdTick: String, formatRrdTooltipTs: String,
}))
vi.mock('@/components/ChartContainer', () => ({
  default: ({ children }: { children: React.ReactElement }) => <div data-testid="vm-series"><ResponsiveContainer width={360} height={180}>{children}</ResponsiveContainer></div>,
}))

import VmDetailDrawer from './VmDetailDrawer'

const vm = { id: 'c1:pve1:100', name: 'web-01', node: 'pve1', connId: 'c1', type: 'qemu', vmid: 100 }

describe('VmDetailDrawer', () => {
  afterEach(() => {
    cleanup()
    fetchRrd.mockReset()
    buildSeriesFromRrd.mockReset()
  })

  it('loads the VM RRD for the hour timeframe when a VM is given', async () => {
    const raw = [{ time: 1, cpu: 0.2 }]
    fetchRrd.mockResolvedValue(raw)
    buildSeriesFromRrd.mockReturnValue([{ t: 1, cpuPct: 20 }])

    renderWithProviders(<VmDetailDrawer vm={vm} onClose={vi.fn()} />)

    expect(screen.getByText('web-01')).toBeInTheDocument()
    await waitFor(() => expect(fetchRrd).toHaveBeenCalledWith('c1', '/nodes/pve1/qemu/100', 'hour'))
    await waitFor(() => expect(buildSeriesFromRrd).toHaveBeenCalledWith(raw))
    expect(await screen.findAllByTestId('vm-series')).toHaveLength(4)
    const periods = screen.getAllByRole('button', { pressed: false })
    expect(periods).toHaveLength(4)
    fireEvent.click(periods[2])
    await waitFor(() => expect(fetchRrd).toHaveBeenLastCalledWith('c1', '/nodes/pve1/qemu/100', 'month'))
  })

  it('does not fetch anything without a VM', () => {
    renderWithProviders(<VmDetailDrawer vm={null} onClose={vi.fn()} />)
    expect(fetchRrd).not.toHaveBeenCalled()
  })
})
