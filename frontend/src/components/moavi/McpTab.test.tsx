// MCP 연동 — 서버 삭제 결과(성공·실패)를 알림으로
import { cleanup, fireEvent, waitFor, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'

import { renderWithProviders, screen } from '@/__tests__/setup/renderWithProviders'

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }))
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => toast }))
vi.mock('./McpAiChecks', () => ({ default: () => null }))
vi.mock('./McpServerCard', () => ({ default: () => null }))
vi.mock('./PureStorageCard', () => ({ default: () => null }))

import McpTab from './McpTab'

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.clearAllMocks() })

const server = { id: 's1', name: 'Zabbix', url: 'https://zabbix.local/mcp', headerName: 'Authorization', enabled: true, adminOnly: true, allowedTools: [], hasToken: false }

function stub(deleteStatus: number) {
  vi.stubGlobal('fetch', vi.fn(async (_u: string, init?: RequestInit) => init?.method === 'DELETE'
    ? new Response(JSON.stringify(deleteStatus === 200 ? { ok: true } : { error: '사용 중입니다' }), { status: deleteStatus })
    : new Response(JSON.stringify({ servers: [server] }), { status: 200 })))
}

async function remove() {
  renderWithProviders(<McpTab />)
  fireEvent.click(await screen.findByRole('button', { name: 'Delete' }))
  const dlg = await screen.findByTestId('confirm-dialog')
  expect(dlg.textContent).toContain('Zabbix')
  fireEvent.click(within(dlg).getByText('Delete'))
}

it('shows a success message after deleting', async () => {
  stub(200)
  await remove()
  await waitFor(() => expect(toast.success).toHaveBeenCalledWith('MCP integration "Zabbix" deleted'))
})

it('reports a refused delete instead of ignoring it', async () => {
  stub(409)
  await remove()
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Could not delete the MCP integration "Zabbix": 사용 중입니다'))
  expect(toast.success).not.toHaveBeenCalled()
})
