// MOAVI 'VM 상태 현황' 위젯 — 관제판·색 칸·표시 VM·VM 창(IP·자동 해제 없음)·관제 모드
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/dashboard/widgets/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup } from '@testing-library/react'

import { renderWithProviders, screen, userEvent, waitFor, within } from '@/__tests__/setup/renderWithProviders'

const swr = vi.hoisted(() => ({ value: {} as any }))
vi.mock('@/hooks/useSWRFetch', () => ({ useSWRFetch: () => swr.value }))
vi.mock('next/link', () => ({ default: ({ children, href }: any) => <a href={href}>{children}</a> }))

import MoaviVmHealthWidget from './MoaviVmHealthWidget'

const NOW = Date.now()
const DATA = {
  vms: {
    'c1:100': { connId: 'c1', vmid: 100, name: 'web-01', node: 'pve1', cluster: 'FC-DC', type: 'qemu', state: 'running', since: NOW - 1e6, cpu: 0.38, mem: 2, maxmem: 4, ip: '10.10.1.21', agentOn: true },
    'c1:102': { connId: 'c1', vmid: 102, name: 'MOAVI-makus', node: 'pve1', cluster: 'FC-DC', type: 'qemu', state: 'unresponsive', since: NOW - 26 * 3600_000, ip: '10.10.1.102', agentOn: true },
    'c2:200': { connId: 'c2', vmid: 200, name: 'gs-win', node: 'gs1', cluster: 'GS-DC', type: 'qemu', state: 'running', since: NOW - 1e6, cpu: 0.1, mem: 1, maxmem: 8, agentOn: false },
    'c2:201': { connId: 'c2', vmid: 201, name: 'build-tmp', node: 'gs1', cluster: 'GS-DC', type: 'qemu', state: 'admin-stop', since: NOW - 1e5, by: 'kim' },
  },
  nodes: { 'c1:pve1': { connId: 'c1', node: 'pve1', status: 'online', cpu: 0.41, mem: 63, maxmem: 100 } },
  events: [{ at: NOW - 60_000, key: 'c1:102', name: 'MOAVI-makus', vmid: 102, node: 'pve1', cluster: 'FC-DC', kind: 'unresponsive' }],
  lastRunAt: NOW, suspectMinutes: 5, agentMinutes: 3, canSettings: false, canEdit: true, errors: 0,
}

beforeEach(() => {
  swr.value = { data: DATA, error: null, isLoading: false, mutate: vi.fn() }
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const board = (settings: any = {}, onUpdateSettings = vi.fn()) =>
  renderWithProviders(<MoaviVmHealthWidget config={{ settings: { view: 'board', ...settings } }} onUpdateSettings={onUpdateSettings} />, { locale: 'ko' })

describe('board view', () => {
  it('shows every VM with IP, load, clusters, node usage and the problem card', () => {
    board()
    // 머리줄 띠 + 그 클러스터·노드 머리에 같은 글자
    expect(screen.getAllByText('이상 1대').length).toBeGreaterThanOrEqual(1)
    expect(screen.getByText('FC-DC')).toBeInTheDocument()
    expect(screen.getByText('GS-DC')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'web-01 (100)' })).toHaveTextContent('10.10.1.21')
    expect(screen.getByRole('button', { name: 'gs-win (200)' })).toHaveTextContent('에이전트 없음')
    expect(screen.getByRole('button', { name: 'build-tmp (201)' })).toHaveTextContent('관리자 종료 · kim')
    expect(screen.getByRole('button', { name: 'MOAVI-makus (102)' })).toHaveTextContent('응답 없음 · 1일째')
    expect(screen.getByText(/CPU/, { selector: 'p' })).toHaveTextContent('CPU 41% · 메모리 63%')
    // 이상 VM 카드 (좁은 폭: 위쪽)
    expect(screen.getAllByText('10.10.1.102').length).toBeGreaterThanOrEqual(2)
  })

  it('hides VMs left out by the widget filter and says how many are shown', () => {
    board({ vmFilter: { mode: 'exclude', keys: ['c2:201'] } })
    expect(screen.queryByRole('button', { name: 'build-tmp (201)' })).not.toBeInTheDocument()
    expect(screen.getByText('표시 3 / 4대')).toBeInTheDocument()
  })

  it('saves the filter and the view into the widget settings', async () => {
    const save = vi.fn()
    board({}, save)
    await userEvent.click(screen.getByRole('button', { name: '표시할 VM' }))
    const dlg = screen.getByRole('dialog')
    await userEvent.click(within(dlg).getByLabelText('선택한 VM 만 표시'))
    await userEvent.click(within(dlg).getByRole('checkbox', { name: /web-01/ }))
    await userEvent.click(within(dlg).getByRole('button', { name: '저장' }))
    expect(save).toHaveBeenCalledWith({ vmFilter: { mode: 'only', keys: ['c1:100'] } })
    expect(screen.getByText('표시 1 / 4대')).toBeInTheDocument()
    await userEvent.click(await screen.findByRole('button', { name: '색 칸으로 보기' }))   // 고르기 창이 닫힌 뒤
    expect(save).toHaveBeenCalledWith({ view: 'tiles' })
  })

  it('opens the watch mode full screen', async () => {
    board()
    await userEvent.click(screen.getByRole('button', { name: '관제 모드 (전체 화면)' }))
    const dlg = screen.getByRole('dialog')
    expect(within(dlg).getByText('VM 관제')).toBeInTheDocument()
    expect(within(dlg).getByRole('button', { name: 'web-01 (100)' })).toBeInTheDocument()
  })
})

describe('tile view', () => {
  it('shows the big counters and node tiles', () => {
    renderWithProviders(<MoaviVmHealthWidget config={{ settings: { view: 'tiles' } }} onUpdateSettings={vi.fn()} />, { locale: 'ko' })
    expect(screen.getByText('정상 운영')).toBeInTheDocument()
    expect(screen.getAllByText('pve1').length).toBeGreaterThanOrEqual(1)   // 노드 카드 + 이상 VM 표의 노드 칸
    expect(screen.getByRole('button', { name: 'gs-win (200)' })).toBeInTheDocument()
  })
})

describe('VM window', () => {
  it('shows the IP from the inventory API and offers no auto-end', async () => {
    const fetchMock = vi.fn(async (url: string, _init?: RequestInit) => {
      if (url === '/api/v1/vms/ips') return new Response(JSON.stringify({ data: { 'c1:qemu:pve1:100': { ip: '10.10.1.21' } } }))
      return new Response('{}')
    })
    vi.stubGlobal('fetch', fetchMock)
    board()
    await userEvent.click(screen.getByRole('button', { name: 'web-01 (100)' }))
    const dlg = screen.getByRole('dialog')
    await waitFor(() => expect(within(dlg).getByText('10.10.1.21')).toBeInTheDocument())
    const call = fetchMock.mock.calls.find(c => c[0] === '/api/v1/vms/ips')!
    const body = JSON.parse(String(call[1]!.body))
    expect(body.vms).toEqual([{ connId: 'c1', type: 'qemu', node: 'pve1', vmid: '100', status: 'running' }])
    await userEvent.click(within(dlg).getByRole('combobox'))
    await userEvent.click(screen.getByRole('option', { name: '없음 (점검 끝을 누를 때까지)' }))
    expect(within(dlg).getByText(/점검 끝을 누르기 전까지/)).toBeInTheDocument()
  })

  it('does not ask for the IP of a stopped VM', async () => {
    const fetchMock = vi.fn(async () => new Response('{}'))
    vi.stubGlobal('fetch', fetchMock)
    board()
    await userEvent.click(screen.getByRole('button', { name: 'build-tmp (201)' }))
    expect(within(screen.getByRole('dialog')).getByText('꺼져 있어 확인할 수 없음')).toBeInTheDocument()
    expect(fetchMock).not.toHaveBeenCalledWith('/api/v1/vms/ips', expect.anything())
  })
})
