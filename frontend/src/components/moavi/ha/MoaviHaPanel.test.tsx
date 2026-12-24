// MOAVI 관리 서버 이중화 화면 — 구성 전 안내 · 구성 뒤 상태 · 전환 요청
import { cleanup, fireEvent, waitFor } from '@testing-library/react'
import { SWRConfig } from 'swr'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { renderWithProviders, screen } from '@/__tests__/setup/renderWithProviders'

vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn() }) }))

import MoaviHaPanel from './MoaviHaPanel'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const ago = (s: number) => new Date(Date.now() - s * 1000).toISOString()
const wrap = (data: unknown) => <SWRConfig value={{ provider: () => new Map(), fallback: { '/api/v1/moavi/ha': { data } } }}><MoaviHaPanel /></SWRConfig>

describe('MoaviHaPanel', () => {
  it('explains the setup when high availability is not configured', () => {
    renderWithProviders(wrap({ configured: false, licensed: true }))
    expect(screen.getByTestId('moavi-ha-setup').textContent).toMatch(/setup-primary/)
    expect(screen.getByTestId('moavi-ha-setup').textContent).toMatch(/setup-standby/)
  })

  it('shows the protected state and requests a switchover', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ data: { id: 1, state: 'pending' } }), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    renderWithProviders(wrap({
      configured: true, licensed: true,
      primary: { node: 'moavi-01', vip: '10.0.0.150', vipHeld: true, keepalived: 'MASTER', witness: '10.0.0.1', witnessOk: true, peer: '10.0.0.152', peerOk: true, localIp: '10.0.0.151', version: '1.1.0', updatedAt: ago(5) },
      standby: [{ client: '10.0.0.152', state: 'streaming', syncState: 'async', replayLagSec: 0.2, lagBytes: 0, since: ago(3600) }],
      events: [], requests: [],
    }))
    expect(screen.getByTestId('moavi-ha-state').textContent).toMatch(/보호 중|Protected/)
    // 복제 상태는 pg_stat_replication 의 값 그대로가 아니라 글로
    expect(screen.getByTestId('moavi-ha-panel').textContent).toMatch(/실시간 복제 중|streaming/)
    expect(screen.getByTestId('moavi-ha-resync')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('moavi-ha-switchover'))
    fireEvent.click(screen.getByTestId('moavi-ha-confirm'))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/v1/moavi/ha', expect.objectContaining({ method: 'POST', body: JSON.stringify({ action: 'switchover' }) })))
  })

  it('warns when no standby replicates and keeps switchover off', () => {
    renderWithProviders(wrap({
      configured: true, licensed: true,
      primary: { node: 'moavi-01', vip: '10.0.0.150', vipHeld: true, keepalived: 'MASTER', witness: '', witnessOk: false, peer: '10.0.0.152', peerOk: false, localIp: '10.0.0.151', version: '1.1.0', updatedAt: ago(5) },
      standby: [], events: [], requests: [],
    }))
    expect(screen.getByTestId('moavi-ha-state').textContent).toMatch(/대기 서버 없음|No standby/)
    expect((screen.getByTestId('moavi-ha-switchover') as HTMLButtonElement).disabled).toBe(true)
    // 요청이 대기 서버에 닿지 않으므로 '다시 맞추기' 버튼 대신 대기 서버에서 할 명령
    expect(screen.queryByTestId('moavi-ha-resync')).toBeNull()
    expect(screen.getByTestId('moavi-ha-no-standby').textContent).toContain('sudo moavi-ha rejoin')
  })

  const agent = { node: 'moavi-01', version: '1.1.0', role: 'single', seenAt: ago(5), alive: true }

  it('without the HA agent: shell commands only (older server tool)', () => {
    renderWithProviders(wrap({ configured: false, licensed: true, agent: null }))
    expect(screen.queryByTestId('moavi-ha-web-setup')).toBeNull()
    expect(screen.getByTestId('moavi-ha-setup').textContent).toMatch(/setup-primary/)
  })

  it('with the agent: sets up the primary from the web and keeps the shell way', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ data: { id: 3, state: 'pending' } }), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    renderWithProviders(wrap({ configured: false, licensed: true, agent }))
    expect(screen.getByTestId('moavi-ha-setup').textContent).toMatch(/setup-primary/)
    fireEvent.change(screen.getByTestId('moavi-ha-f-vip'), { target: { value: '192.168.0.192/24' } })
    fireEvent.change(screen.getByTestId('moavi-ha-f-peer'), { target: { value: '192.168.0.191' } })
    fireEvent.click(screen.getByTestId('moavi-ha-start-setup'))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/v1/moavi/ha', expect.objectContaining({ method: 'POST', body: JSON.stringify({ action: 'setup', vip: '192.168.0.192/24', peer: '192.168.0.191' }) })))
  })

  it('new standby: the step-by-step guide comes first (air-gapped), with the offline install command of this version, then the enrollment code', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ data: { id: 5, state: 'pending' } }), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    const { MOAVI_RELEASE_VERSION: v } = await import('@/lib/moavi/version')
    renderWithProviders(wrap({ configured: false, licensed: true, agent }))
    fireEvent.click(screen.getByTestId('moavi-ha-mode-vm'))
    expect(screen.getByTestId('moavi-ha-guide')).toBeInTheDocument()
    expect(screen.queryByTestId('moavi-ha-start-vm')).toBeNull()
    expect(screen.getByTestId('moavi-ha-guide-cmd').textContent).toBe(`sha256sum -c moavi-offline-${v}.tar.sha256\ntar -xf moavi-offline-${v}.tar\nsudo bash moavi-offline-${v}/install-moavi.sh --offline moavi-offline-${v}`)
    // 자동 생성 목록은 안내일 때 읽지 않음
    expect((fetchMock.mock.calls as any[]).some(c => String(c[0]).includes('provision-options'))).toBe(false)
    fireEvent.change(screen.getByTestId('moavi-ha-f-vip'), { target: { value: '192.168.0.192/24' } })
    fireEvent.change(screen.getByTestId('moavi-ha-f-peer'), { target: { value: '192.168.0.191' } })
    fireEvent.click(screen.getByTestId('moavi-ha-guide-setup'))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/v1/moavi/ha', expect.objectContaining({ method: 'POST', body: JSON.stringify({ action: 'setup', vip: '192.168.0.192/24', peer: '192.168.0.191' }) })))
  })

  it('new standby: automatic creation only when picked (internet needed)', () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ data: { connections: [], nodes: [], storages: [], importStorages: [], bridges: [] } }), { status: 200 })))
    renderWithProviders(wrap({ configured: false, licensed: true, agent }))
    fireEvent.click(screen.getByTestId('moavi-ha-mode-vm'))
    fireEvent.click(screen.getByTestId('moavi-ha-prep-auto'))
    expect(screen.queryByTestId('moavi-ha-guide')).toBeNull()
    expect(screen.getByTestId('moavi-ha-start-vm')).toBeInTheDocument()
    expect(screen.getByTestId('moavi-ha-web-setup').textContent).toMatch(/인터넷이 되는 환경에서만|Only with internet access/)
  })

  it('needs the license for web setup, but not for joining as the standby', () => {
    renderWithProviders(wrap({ configured: false, licensed: false, agent }))
    expect((screen.getByTestId('moavi-ha-start-setup') as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(screen.getByTestId('moavi-ha-mode-join'))
    fireEvent.change(screen.getByTestId('moavi-ha-f-code'), { target: { value: 'MHA1.' + 'a'.repeat(80) } })
    expect((screen.getByTestId('moavi-ha-start-join') as HTMLButtonElement).disabled).toBe(true)   // 동의 전
    fireEvent.click(screen.getByTestId('moavi-ha-join-agree').querySelector('input')!)
    expect((screen.getByTestId('moavi-ha-start-join') as HTMLButtonElement).disabled).toBe(false)
  })

  it('shows a running job instead of the form, and the code once', async () => {
    const done = { configured: false, licensed: true, agent,
      job: { id: 4, at: ago(30), kind: 'setup', by: 'admin@x', state: 'done', stage: '', log: '', hasCode: true, doneAt: ago(1), result: '주 서버 구성 완료', vm: null } }
    // POST(코드 받기)는 코드를, 화면의 상태 다시 읽기(GET)는 같은 상태를
    const fetchMock = vi.fn(async (_u: string, init?: RequestInit) => new Response(JSON.stringify(init?.method === 'POST' ? { data: { code: 'MHA1.xyz' } } : { data: done }), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    renderWithProviders(wrap({ configured: false, licensed: true, agent,
      job: { id: 4, at: ago(30), kind: 'setup', by: 'admin@x', state: 'running', stage: '2/5 keepalived', log: '…', hasCode: false, doneAt: null, result: null, vm: null } }))
    expect(screen.queryByTestId('moavi-ha-web-setup')).toBeNull()
    expect(screen.getByTestId('moavi-ha-job-stage').textContent).toMatch(/keepalived/)
    cleanup()
    renderWithProviders(wrap(done))
    fireEvent.click(screen.getByTestId('moavi-ha-take-code'))
    await waitFor(() => expect(screen.getByTestId('moavi-ha-code').textContent).toBe('MHA1.xyz'))
    expect(fetchMock).toHaveBeenCalledWith('/api/v1/moavi/ha', expect.objectContaining({ body: JSON.stringify({ action: 'take-code', jobId: 4 }) }))
  })

  it('hides the code once the standby has used it', () => {
    renderWithProviders(wrap({ configured: true, licensed: true, agent: { ...agent, role: 'ha' }, events: [], requests: [], standby: [],
      job: { id: 4, at: ago(90), kind: 'setup', by: 'admin@x', state: 'done', stage: '', log: '', hasCode: true, doneAt: ago(60), result: '주 서버 구성 완료', vm: null },
      enroll: { id: 1, peer: '192.168.0.191', expiresAt: new Date(Date.now() + 600_000).toISOString(), usedAt: ago(10), progress: '대기 서버 구성 완료', progressAt: ago(5), done: true, live: false } }))
    expect(screen.queryByTestId('moavi-ha-take-code')).toBeNull()
    expect(screen.getByTestId('moavi-ha-enroll').textContent).toMatch(/구성 완료/)
  })

  it('offers removal only while a standby replicates', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ data: { id: 5 } }), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    const base = { configured: true, licensed: true, agent: { ...agent, role: 'ha' }, events: [], requests: [],
      primary: { node: 'moavi-01', vip: '10.0.0.150', vipHeld: true, keepalived: 'MASTER', witness: '', witnessOk: false, peer: '10.0.0.152', peerOk: true, localIp: '10.0.0.151', version: '1.1.0', updatedAt: ago(5) } }
    renderWithProviders(wrap({ ...base, standby: [] }))
    expect((screen.getByTestId('moavi-ha-uninstall') as HTMLButtonElement).disabled).toBe(true)
    expect(screen.getByTestId('moavi-ha-reissue')).toBeTruthy()
    cleanup()
    renderWithProviders(wrap({ ...base, standby: [{ client: '10.0.0.152', state: 'streaming', syncState: 'async', replayLagSec: 0, lagBytes: 0, since: ago(60) }] }))
    expect(screen.queryByTestId('moavi-ha-reissue')).toBeNull()
    fireEvent.click(screen.getByTestId('moavi-ha-uninstall'))
    fireEvent.click(screen.getByTestId('moavi-ha-confirm'))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/v1/moavi/ha', expect.objectContaining({ body: JSON.stringify({ action: 'uninstall' }) })))
  })
})
