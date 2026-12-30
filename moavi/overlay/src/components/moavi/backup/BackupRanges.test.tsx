import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, renderHook, waitFor } from '@testing-library/react'
import { SWRConfig } from 'swr'
import { renderWithProviders, screen } from '@/__tests__/setup/renderWithProviders'
import { replicaSummary } from '@/lib/moavi/dr/view'
import { useBackupConsoleData } from './useBackupConsoleData'
import BackupDashboard from './BackupDashboard'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it('marks PBS truncation per server before unsupported tasks are filtered', async () => {
  vi.stubGlobal('fetch', async (url: string) => {
    const size = url.includes('/small/') ? 199 : 241
    const limit = Number(new URL(url, 'http://test').searchParams.get('limit'))
    return Response.json({ data: url.includes('/tasks') ? Array.from({ length: size }, () => ({})).slice(0, limit) : {} })
  })
  const { result } = renderHook(() => useBackupConsoleData({
    pveConnections: [], pbsConnections: [{ id: 'large' }, { id: 'small' }], withJobs: true, enabled: true, refreshKey: 1, manualName: '',
  }), { wrapper: ({ children }) => <SWRConfig value={{ provider: () => new Map() }}>{children}</SWRConfig> })
  await waitFor(() => expect(result.current.data.limitedPbs).toEqual(['large']))
})

it('links from the five recent warnings to all runs and excludes older records', () => {
  const sessions = Array.from({ length: 10 }, (_, i) => ({
    key: String(i), name: 'job-' + i, start: Date.now() / 1000 - 3600 - i * 86400, status: i % 2 ? 'failed' : 'warning', durationSec: 8,
  }))
  const onGo = vi.fn()
  renderWithProviders(<BackupDashboard sessions={sessions} jobs={[]} counts={{ ok: 0, warning: 1, failed: 0, running: 0 }}
    pve={{}} overview={[]} jobsReady coverageReady isLoading={false} coverage={null} onGo={onGo}
    onOpenRun={vi.fn()} onOpenJob={vi.fn()} onOpenStore={vi.fn()} />)
  fireEvent.click(screen.getByText('+2 · View backup runs'))
  expect(onGo).toHaveBeenCalledWith('history')
})

it('preserves all retained history in the replica response', () => {
  const history = Array.from({ length: 74 }, (_, i) => ({ at: new Date(i * 60000).toISOString(), ok: true }))
  expect(replicaSummary({ config: { replicaState: { history } } }).recent).toHaveLength(history.length)
})
