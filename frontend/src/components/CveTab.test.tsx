import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { cleanup, fireEvent, within } from '@testing-library/react'

import { renderWithProviders, screen, waitFor } from '@/__tests__/setup/renderWithProviders'
import CveTab from './CveTab'

// MOAVI: 새로 검사하기는 node.manage (서버와 같은 기준)
const rbac = vi.hoisted(() => ({ canManage: false }))
vi.mock('@/contexts/RBACContext', () => ({
  useRBAC: () => ({ hasPermissionOn: (p: string, type: string, id: string) => rbac.canManage && p === 'node.manage' && type === 'connection' && id === 'conn1' }),
}))

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function mockScan(body: unknown, ok = true, status = 200) {
  const fetchMock = vi.fn().mockResolvedValue({
    ok,
    status,
    json: async () => body,
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

const entry = (over: Record<string, unknown> = {}) => ({
  cveId: 'CVE-2026-38076',
  package: 'jbig2dec',
  installedVersion: '0.20-1',
  fixedVersion: '0.20-1+deb13u1',
  fixAvailable: true,
  severity: 'medium',
  description: 'A heap overflow',
  node: 'pve1',
  publishedAt: '',
  ...over,
})

describe('CveTab', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  it('reports a failed scan instead of showing the clean-node message', async () => {
    // The ui#905 symptom: the tab swallowed every backend error and rendered
    // the green "No vulnerabilities detected" state, so a cluster with no
    // outbound access to the Debian tracker looked perfectly healthy.
    mockScan({ error: 'refresh CVE db: fetch debian tracker: no such host' }, false, 500)

    renderWithProviders(<CveTab connectionId="conn1" node="pve1" available />)

    await waitFor(() => expect(screen.getByText('Scan failed')).toBeTruthy())
    expect(screen.queryByText('No vulnerabilities detected')).toBeNull()
    expect(screen.getByText(/no such host/)).toBeTruthy()
  })

  it('calls an empty result partial when the node was only read through the API', async () => {
    mockScan({
      vulnerabilities: [],
      nodes: [{ node: 'pve1', release: 'trixie', source: 'api', packagesScanned: 62, packagesTracked: 12, fixable: 0, noFix: 0, warning: 'ssh-not-configured' }],
      lastScan: '2026-09-09T12:00:00Z',
    })

    renderWithProviders(<CveTab connectionId="conn1" node="pve1" available />)

    await waitFor(() => expect(screen.getByText('Partial scan')).toBeTruthy())
    expect(screen.getByText(/62 packages scanned, 12 known/)).toBeTruthy()
    expect(screen.getByText(/SSH is not configured/)).toBeTruthy()
  })

  it('keeps the clean-node message for a full inventory with nothing to patch', async () => {
    mockScan({
      vulnerabilities: [],
      nodes: [{ node: 'pve1', release: 'trixie', source: 'ssh', packagesScanned: 929, packagesTracked: 297, fixable: 0, noFix: 0 }],
      lastScan: '2026-09-09T12:00:00Z',
    })

    renderWithProviders(<CveTab connectionId="conn1" node="pve1" available />)

    await waitFor(() => expect(screen.getByText('No vulnerabilities detected')).toBeTruthy())
    expect(screen.getByText(/929 packages scanned, 297 known/)).toBeTruthy()
  })

  it('shows fixable findings first and keeps the unfixed ones behind their filter', async () => {
    mockScan({
      vulnerabilities: [
        entry(),
        entry({ cveId: 'CVE-2026-54369', package: 'acl', fixedVersion: '', fixAvailable: false, installedVersion: '2.3.2-2' }),
        entry({ cveId: 'CVE-2026-54370', package: 'attr', fixedVersion: '', fixAvailable: false, installedVersion: '1:2.5.2-3' }),
      ],
      nodes: [{ node: 'pve1', release: 'trixie', source: 'ssh', packagesScanned: 929, packagesTracked: 297, fixable: 1, noFix: 2 }],
      lastScan: '2026-09-09T12:00:00Z',
    })

    renderWithProviders(<CveTab connectionId="conn1" node="pve1" available />)

    await waitFor(() => expect(screen.getByText('CVE-2026-38076')).toBeTruthy())
    expect(screen.queryByText('CVE-2026-54369')).toBeNull()

    // The unfixed class is announced with its count and one click away.
    const filter = screen.getByText('No fix yet (2)')
    filter.click()

    await waitFor(() => expect(screen.getByText('CVE-2026-54369')).toBeTruthy())
    expect(screen.getByText('CVE-2026-54370')).toBeTruthy()
  })

  it('shows more rows per page once the page size is raised to 50', async () => {
    const vulns = Array.from({ length: 25 }, (_, i) => entry({ cveId: `CVE-2026-${String(10000 + i)}` }))
    mockScan({
      vulnerabilities: vulns,
      nodes: [{ node: 'pve1', release: 'trixie', source: 'ssh', packagesScanned: 929, packagesTracked: 297, fixable: 25, noFix: 0 }],
      lastScan: '2026-09-09T12:00:00Z',
    })

    renderWithProviders(<CveTab connectionId="conn1" node="pve1" available />)

    await waitFor(() => expect(screen.getByText('CVE-2026-10000')).toBeTruthy())
    expect(screen.queryByText('CVE-2026-10024')).toBeNull()

    fireEvent.mouseDown(screen.getByRole('combobox'))
    fireEvent.click(within(screen.getByRole('listbox')).getByText('50'))

    await waitFor(() => expect(screen.getByText('CVE-2026-10024')).toBeTruthy())
    expect(screen.getByText('CVE-2026-10000')).toBeTruthy()
  })

  it('exports every row the filters select as a CSV with a BOM (TTA-26-03298 #2)', async () => {
    const vulns = Array.from({ length: 25 }, (_, i) => entry({ cveId: `CVE-2026-${String(10000 + i)}`, description: i === 0 ? 'A "quoted", comma' : 'x' }))
    vulns.push(entry({ cveId: 'CVE-2026-54369', package: 'acl', fixedVersion: '', fixAvailable: false }))
    mockScan({
      vulnerabilities: vulns,
      nodes: [{ node: 'pve1', release: 'trixie', source: 'ssh', packagesScanned: 929, packagesTracked: 297, fixable: 25, noFix: 1 }],
      lastScan: '2026-09-09T12:00:00Z',
    })
    const blobs: Blob[] = []
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: (b: Blob) => { blobs.push(b); return 'blob:x' }, revokeObjectURL: () => {} }))
    let downloaded = ''
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { downloaded = this.download })

    renderWithProviders(<CveTab connectionId="conn1" node="pve1" available />)
    await waitFor(() => expect(screen.getByText('CVE-2026-10000')).toBeTruthy())
    fireEvent.click(screen.getByTestId('cve-export-csv'))

    expect(click).toHaveBeenCalledTimes(1)
    expect(downloaded).toMatch(/^cve-pve1-\d{4}-\d{2}-\d{2}\.csv$/)
    expect(blobs[0].type).toBe('text/csv;charset=utf-8')
    const text = await blobs[0].text()
    // Blob.text() drops a leading BOM when it decodes; the raw bytes keep it.
    const bytes = new Uint8Array(await blobs[0].arrayBuffer())
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf])
    const lines = text.replace(/^\uFEFF/, '').split('\r\n')
    expect(lines[0]).toBe('"CVE ID","Package","Installed","Fixed in","Severity","Node","Published","Description"')
    // All 25 fixable rows, beyond the 20 on the first page; the unfixed one stays out with its filter.
    expect(lines).toHaveLength(26)
    expect(text).not.toContain('CVE-2026-54369')
    expect(lines[1]).toContain('"A ""quoted"", comma"')
    click.mockRestore()
  })

  it('offers the scan only with node.manage on the connection, as the server checks (MOAVI)', async () => {
    const vulns = [entry()]
    const body = { vulnerabilities: vulns, nodes: [{ node: 'pve1', release: 'trixie', source: 'ssh', packagesScanned: 9, packagesTracked: 2, fixable: 1, noFix: 0 }], lastScan: '2026-09-09T12:00:00Z' }
    mockScan(body)
    rbac.canManage = false
    const { unmount } = renderWithProviders(<CveTab connectionId="conn1" node="pve1" available />)
    await waitFor(() => expect(screen.getByText('CVE-2026-38076')).toBeTruthy())
    expect((screen.getByRole('button', { name: /Scan now/i }) as HTMLButtonElement).disabled).toBe(true)
    unmount()

    const fetchMock = mockScan(body)
    rbac.canManage = true
    renderWithProviders(<CveTab connectionId="conn1" node="pve1" available />)
    await waitFor(() => expect(screen.getByText('CVE-2026-38076')).toBeTruthy())
    const btn = screen.getByRole('button', { name: /Scan now/i }) as HTMLButtonElement
    expect(btn.disabled).toBe(false)
    fireEvent.click(btn)
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/v1/cve/conn1?node=pve1', { method: 'POST' }))
    rbac.canManage = false
  })
})
