// 서버 인증서 카드 — 고정 인증서·CA 지우기는 화면 확인 창(대상 이름 포함)으로
import { cleanup, fireEvent, waitFor, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'

import { renderWithProviders, screen } from '@/__tests__/setup/renderWithProviders'

import { NextIntlClientProvider } from 'next-intl'
import ko from '@/messages/ko.json'
import PeerTlsCard from './PeerTlsCard'

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

const pin = {
  host: '10.0.0.5', port: 8006, label: 'pve-01', connectionId: 'c1', fingerprint: 'AA:BB:CC:DD:EE:FF:00:11:22:33:44:55', subject: 'CN=pve-01', issuer: 'CN=pve-01',
  notAfter: '2030-01-01T00:00:00Z', source: 'user', confirmedAt: null, confirmedBy: null, pendingFingerprint: null, pendingSeenAt: null, pending: null, state: 'confirmed',
}
const ca = { id: 'ca1', name: '기관 CA', fingerprint: '11:22:33:44:55:66:77:88:99:00:AA:BB', subject: 'CN=Org CA', notAfter: '2035-01-01T00:00:00Z', createdBy: 'admin' }

function stubFetch() {
  const fetchMock = vi.fn(async (_u: string, init?: RequestInit) => new Response(JSON.stringify(init?.method === 'POST' ? { ok: true } : { data: { pins: [pin], cas: [ca] } }), { status: 200 }))
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

it('asks in the product dialog, naming the pinned server, before removing a pin', async () => {
  const fetchMock = stubFetch()
  const browserConfirm = vi.spyOn(window, 'confirm')
  renderWithProviders(<NextIntlClientProvider locale='ko' messages={ko} timeZone='America/New_York'><PeerTlsCard /></NextIntlClientProvider>)
  fireEvent.click(await screen.findByLabelText('고정 지우기'))
  const dlg = await screen.findByTestId('confirm-dialog')
  expect(screen.getByText(/2029.*12.*31/)).toBeInTheDocument()
  expect(dlg.textContent).toContain('"pve-01" (10.0.0.5:8006)')
  expect(browserConfirm).not.toHaveBeenCalled()
  fireEvent.click(within(dlg).getByText('지우기'))
  await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/v1/moavi/peer-tls', expect.objectContaining({ method: 'POST', body: JSON.stringify({ action: 'remove', host: '10.0.0.5', port: 8006 }) })))
})

it('names the CA and does nothing when cancelled', async () => {
  const fetchMock = stubFetch()
  renderWithProviders(<NextIntlClientProvider locale='ko' messages={ko} timeZone='America/New_York'><PeerTlsCard /></NextIntlClientProvider>)
  fireEvent.click(await screen.findByLabelText('CA 기관 CA 지우기'))
  const dlg = await screen.findByTestId('confirm-dialog')
  expect(dlg.textContent).toContain('"기관 CA"')
  fireEvent.click(within(dlg).getByText(ko.common.cancel))
  await waitFor(() => expect(screen.queryByTestId('confirm-dialog')).toBeNull())
  expect(fetchMock.mock.calls.some(c => (c[1] as RequestInit | undefined)?.method === 'POST')).toBe(false)
})
