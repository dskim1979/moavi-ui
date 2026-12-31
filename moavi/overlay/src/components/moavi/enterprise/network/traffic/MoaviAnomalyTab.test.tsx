// MOAVI 이상 트래픽 화면 — 엔진 sFlow 기록(지금·7일)과 Proxmox 기록으로 그려지는지
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/enterprise/network/traffic/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, waitFor, within } from '@testing-library/react'
import { SWRConfig } from 'swr'

import { renderWithProviders, screen } from '@/__tests__/setup/renderWithProviders'

vi.mock('@/contexts/RBACContext', () => ({ useRBAC: () => ({ hasPermission: () => true }) }))

import MoaviAnomalyTab from './MoaviAnomalyTab'

const MB = 1024 * 1024
const talkers = (week: boolean) => [
  { vmid: 1, vm_name: 'db-01', node: 'pve2', connection_id: 'c', bytes_out: week ? 4000 * MB + 30 * MB * 167 : 4000 * MB, bytes_in: 0 },
  { vmid: 2, vm_name: 'web-01', node: 'pve1', connection_id: 'c', bytes_out: week ? 9 * MB * 168 : 9 * MB, bytes_in: 0 },
]
const pairs = [{ src_ip: '10.0.0.1', dst_ip: '198.51.100.23', src_vmid: 1, bytes: 4000 * MB, protocol: 'tcp', dst_port: 443 }]

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const u = new URL(url, 'http://x')
    const week = u.searchParams.get('window') === '604800'
    let body: unknown = []
    if (u.searchParams.get('endpoint') === 'top-talkers') body = talkers(week)
    else if (u.searchParams.get('endpoint') === 'ip-pairs') body = week ? pairs : pairs
    else if (u.pathname.includes('/rrd')) body = { data: [{ time: Math.floor(Date.now() / 1000) - 600, netout: 100, netin: 1 }] }
    return { ok: true, json: async () => body, text: async () => JSON.stringify(body) } as Response
  }))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('MoaviAnomalyTab', () => {
  it('opens the VM detail once when coming from the board', async () => {
    renderWithProviders(
      <SWRConfig value={{ provider: () => new Map(), revalidateOnMount: true }}>
        <MoaviAnomalyTab connectionId='c' initialTarget={{ id: 'exfil', vmid: 1 }} />
      </SWRConfig>,
    )
    expect(await screen.findByTestId('anomaly-detail')).toHaveTextContent('db-01')
    await waitFor(() => expect(screen.getByTestId('anomaly-detail')).toHaveFocus())
  })

  it('opens a VM or focuses the matching advice when a summary has no VM', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const u = new URL(url, 'http://x')
      const week = u.searchParams.get('window') === '604800'
      if (u.searchParams.get('endpoint') === 'top-talkers') return Response.json(talkers(week))
      if (u.searchParams.get('endpoint') === 'ip-pairs') return Response.json(week ? [] : pairs)
      return Response.json([])
    }))
    renderWithProviders(
      <SWRConfig value={{ provider: () => new Map(), revalidateOnMount: true }}>
        <MoaviAnomalyTab connectionId='c' />
      </SWRConfig>,
    )
    const advNew = await screen.findByTestId('advice-new:links')
    fireEvent.click(screen.getByTestId('anomaly-card-exfil'))
    expect(await screen.findByTestId('anomaly-detail')).toHaveFocus()
    fireEvent.click(screen.getByTestId('anomaly-card-new'))
    expect(advNew).toHaveFocus()
    expect(screen.queryByTestId('anomaly-detail')).toBeNull()
  })

  it('reports an unavailable baseline instead of reporting a clean interval', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => url.includes('604800') ? Response.error() : Response.json([])))
    renderWithProviders(
      <SWRConfig value={{ provider: () => new Map(), revalidateOnMount: true, shouldRetryOnError: false }}>
        <MoaviAnomalyTab connectionId='c' />
      </SWRConfig>,
    )
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load sFlow traffic')
    expect(screen.queryByTestId('anomaly-advice')).toBeNull()
  })

  it('flags the large send to a new outside address and shows the VM against its usual', async () => {
    const onOpenMap = vi.fn()
    renderWithProviders(
      <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0, revalidateOnMount: true }}>
        <MoaviAnomalyTab connectionId='c' onOpenMap={onOpenMap} onOpenFirewall={vi.fn()} />
      </SWRConfig>,
    )
    expect(await screen.findByTestId('anomaly-row-1')).toHaveAttribute('data-level', 'danger')
    expect(screen.getByTestId('anomaly-card-exfil')).toHaveTextContent('db-01 → 198.51.100.23')
    expect(screen.getByTestId('anomaly-row-1')).toHaveTextContent('×133')
    fireEvent.click(screen.getByTestId('anomaly-row-1'))
    expect(await screen.findByTestId('anomaly-detail')).toHaveTextContent('198.51.100.23')
    fireEvent.click(screen.getByRole('button', { name: 'Show on the flow map' }))
    expect(onOpenMap).toHaveBeenCalled()
  })

  it('shows which new links an advice is about, and marks only the picked links as normal', async () => {
    const two = [
      { src_ip: '10.0.0.9', dst_ip: '203.0.113.7', src_vmid: 9, bytes: 3 * MB, protocol: 'tcp', dst_port: 443 },
      { src_ip: '10.0.0.9', dst_ip: '203.0.113.8', src_vmid: 9, bytes: 1 * MB, protocol: 'tcp', dst_port: 443 },
    ]
    const calls: Array<{ url: string; init?: RequestInit }> = []
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url: String(url), init })
      const u = new URL(url, 'http://x')
      const week = u.searchParams.get('window') === '604800'
      if (u.searchParams.get('endpoint') === 'top-talkers') return Response.json([{ vmid: 9, vm_name: 'ad-09', node: 'pve2', bytes_out: (week ? 168 : 1) * 4 * MB, bytes_in: 0, packets_out: 1, packets_in: 0 }])
      if (u.searchParams.get('endpoint') === 'ip-pairs') return Response.json(week ? [] : two)
      return Response.json([])
    }))
    renderWithProviders(
      <SWRConfig value={{ provider: () => new Map(), revalidateOnMount: true }}>
        <MoaviAnomalyTab connectionId='c' />
      </SWRConfig>,
    )
    const rows = await screen.findByTestId('advice-rows-new:links')
    expect(rows).toHaveTextContent('ad-09 (10.0.0.9) → 203.0.113.7')
    expect(rows).toHaveTextContent('203.0.113.8')
    expect(screen.getByTestId('advice-new:links')).toHaveTextContent('ad-09 → 203.0.113.7 HTTPS +1 more')
    fireEvent.click(within(screen.getByTestId('advice-new:links')).getByRole('button', { name: 'Mark as normal' }))
    const ask = await screen.findByRole('dialog')
    fireEvent.click(within(ask).getByRole('checkbox', { name: 'ad-09 (10.0.0.9) → 203.0.113.8' }))
    expect(within(ask).getByText('1 of 2')).toBeInTheDocument()
    fireEvent.click(within(ask).getByTestId('ack-confirm'))
    await waitFor(() => expect(calls.some(c => c.url === '/api/v1/moavi/sflow-acks' && c.init?.method === 'PUT')).toBe(true))
    const puts = calls.filter(c => c.url === '/api/v1/moavi/sflow-acks' && c.init?.method === 'PUT').map(c => JSON.parse(String(c.init!.body)))
    expect(puts).toHaveLength(1)
    expect(puts[0].id).toMatch(/^new:[0-9a-f]{8}$/)
    expect(puts[0].note).toContain('203.0.113.7')
  })

  it('marks an anomaly as normal for the team, and blocks with a rule shown first', async () => {
    renderWithProviders(
      <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0, revalidateOnMount: true }}>
        <MoaviAnomalyTab connectionId='c' />
      </SWRConfig>,
    )
    fireEvent.click(await screen.findByTestId('anomaly-row-1'))
    const item = await screen.findByTestId('anomaly-item-exfil:1:198.51.100.23')
    fireEvent.click(within(item).getByRole('button', { name: 'Mark as normal' }))
    // 바로 저장하지 않고 무엇을 정상으로 두는지 먼저 보여 줌
    const ask = await screen.findByRole('dialog')
    expect(within(ask).getByTestId('ack-rows')).toHaveTextContent('198.51.100.23')
    expect(within(ask).getByText(/Firewall and micro-segmentation rules do not change/)).toBeInTheDocument()
    fireEvent.click(within(ask).getByTestId('ack-confirm'))
    await waitFor(() => expect(vi.mocked(fetch).mock.calls.some(([u, init]) => String(u) === '/api/v1/moavi/sflow-acks' && (init as RequestInit)?.method === 'PUT')).toBe(true))
    const put = vi.mocked(fetch).mock.calls.find(([u, init]) => String(u) === '/api/v1/moavi/sflow-acks' && (init as RequestInit)?.method === 'PUT')!
    expect(JSON.parse(String((put[1] as RequestInit).body))).toMatchObject({ id: 'exfil:1:198.51.100.23', connection_id: 'c', days: 7, note: expect.stringContaining('198.51.100.23') })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

    fireEvent.click(within(item).getByRole('button', { name: 'Block' }))
    expect(await screen.findByText('Add a firewall rule')).toBeInTheDocument()
    expect(within(screen.getByRole('dialog')).getByText('198.51.100.23')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Add rule' }))
    await waitFor(() => expect(vi.mocked(fetch).mock.calls.some(([u, init]) => String(u) === '/api/v1/firewall/vms/c/pve2/qemu/1' && (init as RequestInit)?.method === 'POST')).toBe(true))
    const post = vi.mocked(fetch).mock.calls.find(([u]) => String(u) === '/api/v1/firewall/vms/c/pve2/qemu/1')!
    expect(JSON.parse(String((post[1] as RequestInit).body))).toMatchObject({ type: 'out', action: 'DROP', dest: '198.51.100.23', proto: 'tcp', dport: '443' })
    expect(await screen.findByText('Block rule added')).toBeInTheDocument()
  })

  it('says why marking as normal failed, and does not retry the block as a container after another failure', async () => {
    const base = vi.mocked(fetch).getMockImplementation()!
    vi.mocked(fetch).mockImplementation(async (url: any, init?: any) => {
      if (String(url) === '/api/v1/moavi/sflow-acks' && init?.method === 'PUT') return { ok: false, status: 502, json: async () => ({ error: 'engine down' }) } as Response
      if (String(url).startsWith('/api/v1/firewall/vms/')) return { ok: false, status: 403, json: async () => ({ error: 'permission denied' }) } as Response
      return base(url, init)
    })
    renderWithProviders(
      <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0, revalidateOnMount: true }}>
        <MoaviAnomalyTab connectionId='c' />
      </SWRConfig>,
    )
    fireEvent.click(await screen.findByTestId('anomaly-row-1'))
    const item = await screen.findByTestId('anomaly-item-exfil:1:198.51.100.23')
    fireEvent.click(within(item).getByRole('button', { name: 'Mark as normal' }))
    fireEvent.click(await screen.findByTestId('ack-confirm'))
    expect(await screen.findByText('Could not mark as normal (engine down)')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

    fireEvent.click(within(item).getByRole('button', { name: 'Block' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Add rule' }))
    expect(await screen.findByText('Could not add the rule (permission denied)')).toBeInTheDocument()
    expect(vi.mocked(fetch).mock.calls.some(([u]) => String(u).includes('/lxc/'))).toBe(false)
  })

  it('advises to block the large send to a never-seen outside address, with the reasons', async () => {
    renderWithProviders(
      <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0, revalidateOnMount: true }}>
        <MoaviAnomalyTab connectionId='c' />
      </SWRConfig>,
    )
    const row = await screen.findByTestId('advice-exfil:1:198.51.100.23')
    expect(row).toHaveAttribute('data-verdict', 'block')
    expect(row).toHaveTextContent('Block recommended')
    expect(row).toHaveTextContent('never contacted in the last 7 days')
    expect(within(row).getByRole('button', { name: 'Block' })).toBeInTheDocument()
  })

  it('shows the criteria and saves new thresholds and alert settings', async () => {
    renderWithProviders(
      <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0, revalidateOnMount: true }}>
        <MoaviAnomalyTab connectionId='c' />
      </SWRConfig>,
    )
    fireEvent.click(await screen.findByTestId('anomaly-criteria'))
    const exfil = await screen.findByTestId('th-exfilMB')
    expect(exfil).toHaveValue(100)
    fireEvent.change(exfil, { target: { value: '250' } })
    fireEvent.click(screen.getByTestId('criteria-save'))
    await waitFor(() => expect(vi.mocked(fetch).mock.calls.some(([u, init]) => String(u) === '/api/v1/moavi/net-anomaly' && (init as RequestInit)?.method === 'PUT')).toBe(true))
    const put = vi.mocked(fetch).mock.calls.find(([u, init]) => String(u) === '/api/v1/moavi/net-anomaly' && (init as RequestInit)?.method === 'PUT')!
    expect(JSON.parse(String((put[1] as RequestInit).body))).toMatchObject({ thresholds: { exfilMB: 250, scanTargets: 10 }, alerts: { enabled: true, minLevel: 'warn' } })
  })

  it('edits the detection policy — kinds, risky ports, exceptions — and saves it', async () => {
    renderWithProviders(
      <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0, revalidateOnMount: true }}>
        <MoaviAnomalyTab connectionId='c' />
      </SWRConfig>,
    )
    fireEvent.click(await screen.findByTestId('anomaly-criteria'))
    fireEvent.click(within(await screen.findByTestId('kind-new')).getByRole('switch'))
    expect(screen.getByTestId('th-exfilMB')).not.toBeDisabled()
    fireEvent.change(screen.getByTestId('port-in'), { target: { value: '8443' } })
    fireEvent.click(screen.getByTestId('port-add'))
    expect(screen.getByTestId('risky-ports')).toHaveTextContent('8443')
    fireEvent.change(screen.getByTestId('ex-in'), { target: { value: 'backup-01' } })
    fireEvent.click(screen.getByTestId('ex-add'))
    expect(screen.getByTestId('exclude-list')).not.toHaveTextContent('backup-01')
    fireEvent.change(screen.getByTestId('ex-in'), { target: { value: '10.0.9.0/24' } })
    fireEvent.click(screen.getByTestId('ex-add'))
    expect(screen.getByTestId('exclude-list')).toHaveTextContent('10.0.9.0/24')
    fireEvent.click(screen.getByTestId('criteria-save'))
    await waitFor(() => expect(vi.mocked(fetch).mock.calls.some(([u, init]) => String(u) === '/api/v1/moavi/net-anomaly' && (init as RequestInit)?.method === 'PUT')).toBe(true))
    const put = vi.mocked(fetch).mock.calls.find(([u, init]) => String(u) === '/api/v1/moavi/net-anomaly' && (init as RequestInit)?.method === 'PUT')!
    const body = JSON.parse(String((put[1] as RequestInit).body))
    expect(body.rules.kinds).toMatchObject({ new: false, exfil: true })
    expect(body.rules.riskyPorts).toEqual(expect.arrayContaining([{ port: 8443, name: '8443' }, { port: 3389, name: 'RDP' }]))
    expect(body.rules.exclude).toEqual(['10.0.9.0/24'])
  })
})

it('labels both sFlow limits and expands the 12 VM rows to the full query', async () => {
  vi.stubGlobal('fetch', async (url: string) => {
    const q = new URL(url, 'http://test').searchParams
    const items = q.get('endpoint') === 'top-talkers'
      ? Array.from({ length: 110 }, (_, i) => ({ ...talkers(false)[1], vmid: i + 10, vm_name: 'vm-' + i, node: '' }))
      : Array.from({ length: 1010 }, () => pairs[0])
    return Response.json(items.slice(0, Number(q.get('n'))))
  })
  renderWithProviders(<SWRConfig value={{ provider: () => new Map(), revalidateOnMount: true }}>
    <MoaviAnomalyTab connectionId='c' />
  </SWRConfig>)
  expect(await screen.findByText('Top 12 · 100 total')).toBeInTheDocument()
  expect(screen.getByTestId('anomaly-tab')).toHaveTextContent('Limit of 1000 IP pairs · Top 100 VMs')
  expect(screen.getAllByTestId(/^anomaly-row-/)).toHaveLength(12)
  fireEvent.click(screen.getByText('View all'))
  expect(screen.getAllByTestId(/^anomaly-row-/)).toHaveLength(100)
})
