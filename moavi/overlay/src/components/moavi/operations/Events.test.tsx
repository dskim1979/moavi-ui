import { afterEach, expect, it, vi } from 'vitest'
import { cleanup } from '@testing-library/react'
import { renderWithProviders, screen, fireEvent, within } from '@/__tests__/setup/renderWithProviders'
import EventsPage from '@/app/(dashboard)/operations/events/page'
import { eventBuckets } from './EventTrend'

import * as navigation from 'next/navigation'

vi.mock('@/contexts/PageTitleContext', () => ({ usePageTitle: () => ({ setPageInfo: vi.fn() }) }))
vi.mock('@/contexts/LicenseContext', () => ({ useLicense: () => ({ isEnterprise: false }) }))
vi.mock('@/hooks/useRefreshInterval', () => ({ useRefreshInterval: () => 30000 }))
vi.mock('@/components/ChartContainer', () => ({ default: () => null }))
vi.mock('@/components/events/TaskArchive', () => ({ default: () => <div>Archive body</div> }))
vi.mock('@/components/TaskDetailDialog', () => ({
  default: ({ open }: { open: boolean }) => (open ? <div>Task opened</div> : null)
}))
const rows = [
  {
    id: 'a',
    node: 'pve1',
    type: 'backup',
    ts: new Date().toISOString(),
    category: 'task',
    level: 'error',
    message: 'Failed backup'
  },
  {
    id: 'b',
    node: 'pve2',
    type: 'log',
    ts: new Date().toISOString(),
    category: 'log',
    level: 'info',
    message: 'Log line'
  }
]
vi.mock('@/hooks/useSWRFetch', () => ({ useSWRFetch: () => ({ data: { data: rows }, mutate: vi.fn() }) }))

afterEach(cleanup)
it('counts only timestamps in the window and distinguishes errors and warnings', () => {
  const now = Date.now()
  const data = eventBuckets(
    [0, 1, 59, 60, 61].map(m => ({
      level: m === 1 ? 'error' : 'warning',
      ts: new Date(now - m * 60000).toISOString()
    })),
    1,
    now
  )
  expect(data).toHaveLength(12)
  expect(data[0]).toMatchObject({ total: 2, warning: 2 })
  expect(data[11]).toMatchObject({ total: 1, error: 1 })
})
it('keeps recent rows with an archive link and only opens task rows', () => {
  const replace = vi.fn()
  const router = navigation.useRouter()
  vi.spyOn(navigation, 'useRouter').mockReturnValue({ ...router, replace })
  vi.spyOn(navigation, 'usePathname').mockReturnValue('/operations/events')
  vi.spyOn(navigation, 'useSearchParams').mockReturnValue(
    new URLSearchParams('view=archive&from=tasks') as ReturnType<typeof navigation.useSearchParams>
  )
  renderWithProviders(<EventsPage />)
  expect(screen.getByText('Archive body')).toBeVisible()
  const grid = within(screen.getByRole('grid'))
  fireEvent.click(grid.getByText('Log line'))
  expect(screen.queryByText('Task opened')).toBeNull()
  fireEvent.click(grid.getByText('Failed backup'))
  expect(screen.getByText('Task opened')).toBeVisible()
  fireEvent.click(screen.getByRole('button', { expanded: true, name: 'Hide details' }))
  expect(replace).toHaveBeenCalledWith('/operations/events?from=tasks', { scroll: false })
})
