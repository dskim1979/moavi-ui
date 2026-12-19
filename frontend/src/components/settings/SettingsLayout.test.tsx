/**
 * MOAVI: 설정 네 화면의 새 배치 — 탭을 옮겨도 입력하던 값이 남고, 저장 한 번에 모든 탭의 값이 간다.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup } from '@testing-library/react'

import { renderWithProviders, screen, waitFor, fireEvent } from '@/__tests__/setup/renderWithProviders'

import LdapConfigTab from './LdapConfigTab'
import NotificationsTab from './NotificationsTab'
import OidcConfigTab from './OidcConfigTab'
import AppearanceTab from './AppearanceTab'

const updateSettings = vi.fn()
const resetSettings = vi.fn()

vi.mock('@core/hooks/useSettings', () => ({
  useSettings: () => ({ settings: { mode: 'light', layout: 'vertical', globalTheme: 'default' }, updateSettings, resetSettings }),
}))
vi.mock('@/contexts/LicenseContext', async importOriginal => ({
  ...(await importOriginal<typeof import('@/contexts/LicenseContext')>()),
  useLicense: () => ({ hasFeature: () => false }),
}))

const LDAP = {
  enabled: true, url: 'ldaps://dc:636', bind_dn: 'cn=svc', base_dn: 'dc=x', user_filter: '(uid={{username}})', email_attribute: 'mail',
  name_attribute: 'cn', tls_insecure: false, ca_cert: '', group_attribute: 'memberOf', default_role: 'role_viewer', hasBindPassword: true,
  require_group: true, allowed_groups: ['CN=a'], group_role_mapping: [{ group: 'CN=admins', role: 'role_viewer' }],
}
const NOTIF = { email: { enabled: true, smtp_host: 'old', smtp_port: 587, default_recipients: [] }, min_severity: 'warning', rate_limit_per_hour: 100 }
let bmcStatus = 403
let put: { url: string; body: any } | null = null

beforeEach(() => {
  put = null
  bmcStatus = 403
  updateSettings.mockClear()
  resetSettings.mockClear()
  vi.stubGlobal('fetch', vi.fn(async (input: any, init?: RequestInit) => {
    const url = String(input)
    const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status })
    if (init?.method === 'PUT') { put = { url, body: JSON.parse(String(init.body)) }; return json({ success: true }) }
    if (url.includes('/rbac/roles')) return json({ data: [{ id: 'role_viewer', name: 'Viewer', is_system: false }] })
    if (url.includes('/auth/ldap')) return json({ data: LDAP })
    if (url.includes('/auth/oidc')) return json({ data: { enabled: true, issuer_url: 'https://idp', app_origin: 'https://m', group_role_mapping: '[]', hasClientSecret: true } })
    if (url.includes('/notifications/settings')) return json(NOTIF)
    if (url.includes('/hardware/monitor')) {
      return json({
        config: { enabled: true, email: true, emailMinSeverity: 'warning', remindHours: 6, notifyRecovery: true, locale: 'ko', hasSmtpPassword: false },
        mail: { available: true, enabled: true, host: 'x', defaultRecipients: ['a@b.kr'], passwordHidden: false, needsPassword: false }, state: {},
      }, bmcStatus)
    }
    if (url.includes('/retention')) return json({ retentionDays: 30, maxRetentionDays: 365 })
    return json({ data: [] })
  }))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const set = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })

describe('설정 화면 새 배치', () => {
  it('LDAP: 모든 항목이 저장에 그대로 실린다', async () => {
    renderWithProviders(<LdapConfigTab />)
    await screen.findByDisplayValue('ldaps://dc:636')
    set('Base DN', 'dc=y')
    set('CA certificate (PEM)', 'PEM')
    expect(screen.getByDisplayValue('CN=a')).toBeInTheDocument()
    expect(screen.getByDisplayValue('CN=admins')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(put).not.toBeNull())
    expect(put!.body).toMatchObject({ ...LDAP, base_dn: 'dc=y', ca_cert: 'PEM', bind_password: '', group_role_mapping: JSON.stringify(LDAP.group_role_mapping) })
  })

  it('OIDC: 탭을 옮겨도 값이 남고 한 번에 저장된다', async () => {
    renderWithProviders(<OidcConfigTab />)
    await screen.findByDisplayValue('https://idp')
    set('Client ID', 'abc')
    fireEvent.click(screen.getByRole('tab', { name: 'Sign-in page and advanced' }))
    set('Token URL', 'https://t')
    fireEvent.click(screen.getByRole('tab', { name: 'Users and roles' }))
    fireEvent.click(screen.getByRole('switch', { name: /Auto-provision/i }))
    fireEvent.click(screen.getByRole('button', { name: /^Save/ }))
    await waitFor(() => expect(put).not.toBeNull())
    expect(put!.body).toMatchObject({ client_id: 'abc', token_url: 'https://t', auto_provision: false })
  })

  it('알림: 메일·받을 알림·공개 URL 이 한 번에 저장되고, 볼 수 없는 하드웨어 탭은 감춘다', async () => {
    renderWithProviders(<NotificationsTab />)
    await screen.findByDisplayValue('old')
    set('SMTP Server', 'new')
    set('MOAVI public URL', 'https://m')
    fireEvent.click(screen.getByRole('tab', { name: 'What to notify' }))
    fireEvent.click(screen.getByRole('switch', { name: /^Backups/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(put).not.toBeNull())
    expect(put!.body).toMatchObject({ email: { smtp_host: 'new' }, public_url: 'https://m', enable_backups: false })
    await waitFor(() => expect(screen.queryByRole('tab', { name: 'Hardware (BMC)' })).toBeNull())
  })

  it('알림: 하드웨어 탭은 바꾸면 바로 저장하고 아래 저장 단추가 없다', async () => {
    bmcStatus = 200
    renderWithProviders(<NotificationsTab />)
    fireEvent.click(await screen.findByRole('tab', { name: 'Hardware (BMC)' }))
    fireEvent.click(await screen.findByRole('switch', { name: 'Email on recovery' }))
    await waitFor(() => expect(put).not.toBeNull())
    expect(put).toMatchObject({ url: '/api/v1/moavi/hardware/monitor', body: { notifyRecovery: false } })
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull()
  })

  it('모양: 누르면 바로 반영, 초기화도 그대로', async () => {
    renderWithProviders(<AppearanceTab />)
    fireEvent.click(screen.getByRole('button', { name: 'Dracula' }))
    expect(updateSettings).toHaveBeenCalledWith({ globalTheme: 'dracula' })
    fireEvent.click(screen.getByRole('button', { name: 'Dark' }))
    expect(updateSettings).toHaveBeenCalledWith({ mode: 'dark' })
    fireEvent.click(screen.getByRole('button', { name: 'Reset to defaults' }))
    expect(resetSettings).toHaveBeenCalled()
  })
})
