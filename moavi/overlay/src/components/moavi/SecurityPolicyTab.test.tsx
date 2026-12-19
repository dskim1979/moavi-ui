// MOAVI: 접속 허용 IP · 서버 인증서 · 잠긴 계정·IP 는 보안 정책 옆 메뉴 '접속 · 인증서' 의 탭
import { describe, expect, it, vi } from 'vitest'

import { fireEvent, renderWithProviders, screen } from '@/__tests__/setup/renderWithProviders'

vi.mock('@/hooks/useHardeningChecks', () => ({ useSecurityPolicies: () => ({ data: { data: { password_min_length: 9 } }, isLoading: false, mutate: vi.fn() }) }))
vi.mock('@/components/compliance/LoginLockoutsCard', () => ({ default: () => <div data-testid='lockouts-card' /> }))
vi.mock('@/components/moavi/PeerTlsCard', () => ({ default: () => <div data-testid='peer-tls-card' /> }))

import SecurityPolicyTab from './SecurityPolicyTab'
import AccessControlTab from './AccessControlTab'

describe('Access control (next to Security Policy)', () => {
  it('security policy no longer carries the access cards at its bottom', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ data: [] }), { status: 200 })))
    renderWithProviders(<SecurityPolicyTab />)
    expect((await screen.findAllByText(/저장|Save/)).length).toBeGreaterThan(0)
    expect(screen.queryByTestId('peer-tls-card')).toBeNull()
    expect(screen.queryByTestId('lockouts-card')).toBeNull()
  })

  it('shows allowed IPs, server certificates and locked accounts as tabs', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ data: [], yourIp: '192.168.0.8' }), { status: 200 })))
    renderWithProviders(<AccessControlTab />)
    expect(screen.queryByTestId('peer-tls-card')).toBeNull()
    fireEvent.click(screen.getByTestId('access-tab-certs'))
    expect(screen.getByTestId('peer-tls-card')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('access-tab-locks'))
    expect(screen.getByTestId('lockouts-card')).toBeInTheDocument()
  })
})
