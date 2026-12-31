import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent } from '@testing-library/react'

import { renderWithProviders, screen, waitFor } from '@/__tests__/setup/renderWithProviders'

vi.mock('@/contexts/PageTitleContext', () => ({ usePageTitle: () => ({ setPageInfo: () => {} }) }))
vi.mock('@/components/moavi/security/glance.css', () => ({}))

// @ts-ignore — JSX page
import AuditPage from './page'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const row = (i: number, status = 'failure') => ({
  id: `r${i}`,
  timestamp: '2026-12-24T01:00:00Z',
  action: 'login_failed',
  category: 'auth',
  status,
  user_email: 'a@x',
  ip_address: '10.0.0.1'
})

it('exports every matching record (paging through the API), records the export, then downloads a BOM CSV with shown words (MOAVI)', async () => {
  const total = 620
  const calls: string[] = []
  const fetchMock = vi.fn(async (url: string, init?: any) => {
    calls.push(`${init?.method || 'GET'} ${url}`)
    if (url.startsWith('/api/v1/audit/export')) return new Response('{"ok":true}', { status: 200 })
    if (url.startsWith('/api/v1/audit/retention')) return new Response('{}', { status: 200 })
    const q = new URL(url, 'http://x').searchParams
    const limit = Number(q.get('limit')),
      offset = Number(q.get('offset'))
    const n = Math.max(0, Math.min(limit, total - offset))
    return new Response(
      JSON.stringify({ data: Array.from({ length: n }, (_, i) => row(offset + i)), meta: { total, limit, offset } }),
      { status: 200 }
    )
  })
  vi.stubGlobal('fetch', fetchMock)
  const blobs: Blob[] = []
  vi.stubGlobal(
    'URL',
    Object.assign(URL, {
      createObjectURL: (b: Blob) => {
        blobs.push(b)
        return 'blob:x'
      },
      revokeObjectURL: () => {}
    })
  )
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})

  renderWithProviders(<AuditPage />)
  await waitFor(() => expect(screen.getAllByText('a@x')).toHaveLength(25))
  fireEvent.click(screen.getByRole('button', { name: /CSV/ }))
  fireEvent.click(await screen.findByRole('button', { name: 'Download CSV' }))
  await waitFor(() => expect(blobs).toHaveLength(1))

  const pages = calls.filter(c => c.startsWith('GET /api/v1/audit?') && c.includes('limit=500'))
  expect(pages).toHaveLength(2)
  const exportCall = fetchMock.mock.calls.find(c => String(c[0]) === '/api/v1/audit/export')!
  expect(JSON.parse(exportCall[1].body)).toMatchObject({ rows: 620, total: 620 })
  // the export is recorded after every page is read
  expect(calls.findIndex(c => c.startsWith('POST /api/v1/audit/export'))).toBeGreaterThan(calls.lastIndexOf(pages[1]))
  const bytes = new Uint8Array(await blobs[0].arrayBuffer())
  expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf])
  const text = (await blobs[0].text()).replace(/^\uFEFF/, '')
  const lines = text.split('\n')
  expect(lines).toHaveLength(621)
  expect(lines[1]).not.toContain('"failure"')
  expect(lines[1]).toContain('"Error"')
})

it('does not download when the export cannot be recorded (MOAVI)', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url.startsWith('/api/v1/audit/export')) return new Response('{}', { status: 500 })
      return new Response(JSON.stringify({ data: [row(1)], meta: { total: 1 } }), { status: 200 })
    })
  )
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
  renderWithProviders(<AuditPage />)
  await waitFor(() => expect(screen.getAllByText('a@x')).toHaveLength(1))
  fireEvent.click(screen.getByRole('button', { name: /CSV/ }))
  fireEvent.click(await screen.findByRole('button', { name: 'Download CSV' }))
  expect(await screen.findByText(/could not be recorded/)).toBeTruthy()
  expect(click).not.toHaveBeenCalled()
})

it('shows a period that is not a date in words (MOAVI)', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify({ error: 'Invalid date', code: 'E_AUDIT_DATE' }), { status: 400 }))
  )
  renderWithProviders(<AuditPage />)
  expect(await screen.findByText(/could not be read as a date/)).toBeTruthy()
})
it('shows a record and its nested change without losing the original action', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(
      async () =>
        new Response(
          JSON.stringify({ data: [{ ...row(1), details: '{"changes":{"before":1,"after":2}}' }], meta: { total: 1 } })
        )
    )
  )
  renderWithProviders(<AuditPage />)
  fireEvent.click(await screen.findByRole('button', { name: /changes:/ }))
  expect(screen.getByRole('dialog')).toHaveTextContent('login_failed')
  expect(screen.getByRole('dialog')).toHaveTextContent('"before": 1')
})

it('does not broaden an OR query to compute failure counts', async () => {
  const { auditSummary } = await import('./summary')
  const fetchMock = vi.fn(async () => new Response(JSON.stringify({ data: [], meta: { total: 5 } })))
  vi.stubGlobal('fetch', fetchMock)
  const stats = await auditSummary('match=any&user=a&ip=x', [row(1)], 50, new AbortController().signal)
  expect(stats?.failure).toBeNull()
  expect(stats?.today).toBe(5)
  expect(stats?.days).toHaveLength(7)
})

it('applies the final second of a local period and keeps invalid calendar dates out of the request', async () => {
  const calls: string[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      calls.push(url)
      return new Response(JSON.stringify({ data: [row(1)], meta: { total: 1 } }))
    })
  )
  renderWithProviders(<AuditPage />)
  await screen.findByText('a@x')
  fireEvent.click(screen.getByRole('button', { name: 'Advanced search' }))
  const to = screen.getByRole('textbox', { name: 'To' })
  fireEvent.change(to, { target: { value: '2026-02-31 13:15' } })
  expect(screen.getByRole('button', { name: 'Apply filters' })).toBeDisabled()
  fireEvent.change(to, { target: { value: '2026-12-30 13:15:14' } })
  fireEvent.click(screen.getByRole('button', { name: 'Apply filters' }))
  await waitFor(() =>
    expect(
      calls.some(
        url =>
          new URL(url, 'http://x').searchParams.get('endDate') === new Date('2026-12-30T13:15:14.999').toISOString()
      )
    ).toBe(true)
  )
})
