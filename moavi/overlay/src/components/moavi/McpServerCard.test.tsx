// MOAVI MCP 서버 카드 — 토큰 폐기 결과(성공·실패)를 알림으로
import { cleanup, fireEvent, waitFor, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'

import { renderWithProviders, screen } from '@/__tests__/setup/renderWithProviders'

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }))
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => toast }))

import McpServerCard from './McpServerCard'

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.clearAllMocks() })

const token = { id: 't1', name: 'claude-ops', prefix: 'mcp_ab', scopes: ['nodes:read'], createdAt: '2026-12-01T00:00:00Z' }

function stub(deleteStatus: number) {
  const fetchMock = vi.fn(async (_u: string, init?: RequestInit) => init?.method === 'DELETE'
    ? new Response(JSON.stringify(deleteStatus === 200 ? { ok: true } : { error: '권한이 없습니다' }), { status: deleteStatus })
    : new Response(JSON.stringify({ tokens: [token], path: '/api/v1/moavi/mcp', policy: { enabled: true, allowOps: false, allowedCidrs: [], require2fa: false, notify: false } }), { status: 200 }))
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

async function revoke() {
  renderWithProviders(<McpServerCard />)
  fireEvent.click(await screen.findByRole('button', { name: 'Revoke' }))
  const dlg = await screen.findByTestId('confirm-dialog')
  expect(dlg.textContent).toContain('claude-ops')
  fireEvent.click(within(dlg).getAllByText('Revoke').at(-1)!)
}

it('shows a success message after revoking', async () => {
  const fetchMock = stub(200)
  await revoke()
  await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Token "claude-ops" revoked'))
  expect(fetchMock).toHaveBeenCalledWith('/api/v1/moavi/ai/mcp-tokens?id=t1', { method: 'DELETE' })
  expect(toast.error).not.toHaveBeenCalled()
})

it('reports a refused revoke instead of ignoring it', async () => {
  stub(403)
  await revoke()
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Could not revoke the token "claude-ops": 권한이 없습니다'))
  expect(toast.success).not.toHaveBeenCalled()
})
