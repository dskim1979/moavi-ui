// MOAVI: 보안 정책 — 아래쪽 접속 허용 IP · 서버 인증서 · 잠긴 계정·IP 를 탭으로
import { describe, expect, it, vi } from 'vitest'

import { fireEvent, renderWithProviders, screen } from '@/__tests__/setup/renderWithProviders'

vi.mock('@/hooks/useHardeningChecks', () => ({ useSecurityPolicies: () => ({ data: { data: { password_min_length: 9 } }, isLoading: false, mutate: vi.fn() }) }))
vi.mock('@/components/compliance/LoginLockoutsCard', () => ({ default: () => <div data-testid='lockouts-card' /> }))
vi.mock('@/components/moavi/PeerTlsCard', () => ({ default: () => <div data-testid='peer-tls-card' /> }))

import SecurityPolicyTab from './SecurityPolicyTab'

describe('SecurityPolicyTab', () => {
  it('shows allowed IPs, server certificates and locked accounts as tabs under the policies', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ data: [], yourIp: '192.168.0.8' }), { status: 200 })))
    renderWithProviders(<SecurityPolicyTab />)
    await screen.findByTestId('security-access-tabs')
    expect(screen.queryByTestId('peer-tls-card')).toBeNull()
    fireEvent.click(screen.getByTestId('security-tab-1'))
    expect(screen.getByTestId('peer-tls-card')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('security-tab-2'))
    expect(screen.getByTestId('lockouts-card')).toBeInTheDocument()
    expect(screen.queryByTestId('peer-tls-card')).toBeNull()
  })
})
