// MOAVI: 관리 작업 재인증(TTA-26-03298 3차 결함 6)은 시험의 기본에서 통과로 둠
//  사용자 · 세션 · 2FA 관리 API 와 그 창들의 기존 시험은 재인증과 상관없는 동작을 보므로.
//  재인증 자체는 lib/moavi/auth/adminReauth.test.ts · components/moavi/security/useAdminReauth.test.tsx 가
//  vi.unmock 으로 진짜를 불러 시험함.
// moavi/scripts/rebrand-moavi.py 가 frontend/src/__tests__/setup/ 로 복사합니다.
import { vi } from 'vitest'

vi.mock('@/lib/moavi/auth/adminReauth', () => ({
  REAUTH_ERROR_CODE: 'E_REAUTH',
  REAUTH_TICKET_TTL_MS: 60_000,
  requireAdminReauth: async () => null,
  issueReauthTicket: async () => new Response(JSON.stringify({ ticket: 'test-ticket', expiresIn: 60 }), { headers: { 'Content-Type': 'application/json' } }),
  withoutReauth: (body: any) => {
    if (!body || typeof body !== 'object') return body
    const { reauth: _drop, ...rest } = body
    return rest
  },
}))

// 화면: 본인 확인 창 없이 바로 보냄 (본문은 원래대로 — 기존 시험이 보는 요청 모양 그대로)
vi.mock('@/components/moavi/security/useAdminReauth', () => ({
  REAUTH_ERROR_CODE: 'E_REAUTH',
  useAdminReauth: () => ({
    ticket: async () => 'test-ticket',
    fetch: (url: string, init: { method: string; body?: Record<string, unknown> }) =>
      fetch(url, init.body
        ? { method: init.method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(init.body) }
        : { method: init.method }),
    dialog: null,
  }),
  fetchWithTicket: () => (url: string, init?: RequestInit) => fetch(url, init),
}))
