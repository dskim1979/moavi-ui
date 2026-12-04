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
  })
})
