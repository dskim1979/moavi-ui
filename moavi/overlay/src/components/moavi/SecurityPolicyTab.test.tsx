// MOAVI: 접속 허용 IP · 서버 인증서 · 잠긴 계정·IP 는 보안 정책 옆 메뉴 '접속 · 인증서' 의 탭
import { cleanup } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { fireEvent, renderWithProviders, screen, waitFor } from '@/__tests__/setup/renderWithProviders'

const POLICIES = {
  password_min_length: 9, login_max_failed_attempts: 5, login_lockout_duration_minutes: 15, session_timeout_minutes: 10,
  session_max_concurrent: 1, require_2fa_for_super_admin: false, login_ip_max_failed_attempts: 0, login_trusted_proxies: 1,
  audit_retention_days: 90, audit_auto_cleanup: false, untouched_field: 'keep',
}
vi.mock('@/hooks/useHardeningChecks', () => {
  const mutate = vi.fn()
  return { useSecurityPolicies: () => ({ data: { data: POLICIES }, isLoading: false, mutate }) }
})
vi.mock('@/components/compliance/LoginLockoutsCard', () => ({ default: () => <div data-testid='lockouts-card' /> }))
vi.mock('@/components/moavi/PeerTlsCard', () => ({ default: () => <div data-testid='peer-tls-card' /> }))
vi.mock('@/components/moavi/NationalModeCard', () => ({ default: () => null })) // 따로 시험함 (NationalModeCard.test.tsx)
const tenant = vi.hoisted(() => ({ id: 'default' }))
vi.mock('@/contexts/TenantContext', () => ({ useTenant: () => ({ currentTenant: { id: tenant.id } }) }))

import SecurityPolicyTab from './SecurityPolicyTab'
import AccessControlTab from './AccessControlTab'

afterEach(cleanup)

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

describe('Security policy form', () => {
  const setup = (res = () => new Response(JSON.stringify({ data: { ...POLICIES, login_max_failed_attempts: 3 } }), { status: 200 })) => {
    const f = vi.fn(async (..._a: any[]) => res())
    vi.stubGlobal('fetch', f)
    renderWithProviders(<SecurityPolicyTab />)
    return f
  }
  const type = (id: string, v: string) => fireEvent.change(screen.getByTestId(id), { target: { value: v } })

  it('counts changed items and puts them back', () => {
    const f = setup()
    expect(screen.queryByTestId('policy-changed')).toBeNull()
    type('policy-login_max_failed_attempts', '3')
    type('policy-audit_retention_days', '120')
    expect(screen.getByTestId('policy-changed').textContent).toMatch(/2/)
    fireEvent.click(screen.getByTestId('policy-revert'))
    expect(screen.queryByTestId('policy-changed')).toBeNull()
    expect(screen.getByTestId('policy-login_max_failed_attempts')).toHaveValue(5)
    expect(f).not.toHaveBeenCalled()
  })

  it('saves the whole policy as before and clears the changed count', async () => {
    const f = setup()
    type('policy-login_max_failed_attempts', '3')
    fireEvent.click(screen.getByTestId('policy-save'))
    await waitFor(() => expect(screen.queryByTestId('policy-changed')).toBeNull())
    const [url, init] = f.mock.calls[0]
    expect(url).toBe('/api/v1/compliance/policies')
    expect(init.method).toBe('PUT')
    expect(JSON.parse(init.body)).toEqual({ ...POLICIES, login_max_failed_attempts: 3 })
  })

  it('keeps the edit when the server refuses it', async () => {
    setup(() => new Response(JSON.stringify({ error: 'refused' }), { status: 400 }))
    type('policy-session_max_concurrent', '2')
    fireEvent.click(screen.getByTestId('policy-save'))
    expect(await screen.findByText(/refused/)).toBeInTheDocument()
    expect(screen.getByTestId('policy-changed')).toBeInTheDocument()
  })

  it('shows a known refusal in words, not the server code (MOAVI)', async () => {
    setup(() => new Response(JSON.stringify({ error: 'x', code: 'E_AUDIT_RETENTION_TOO_SHORT' }), { status: 400 }))
    type('policy-session_max_concurrent', '2')
    fireEvent.click(screen.getByTestId('policy-save'))
    expect(await screen.findByText(/at least 30/)).toBeInTheDocument()
  })

  it('in another tenant the policy is read-only: save is off and the reason is shown (MOAVI)', () => {
    tenant.id = 'tenant-a'
    try {
      setup()
      expect(screen.getByTestId('policy-save')).toBeDisabled()
      expect(screen.getByTestId('policy-provider-only')).toBeInTheDocument()
    } finally {
      tenant.id = 'default'
    }
  })
})
