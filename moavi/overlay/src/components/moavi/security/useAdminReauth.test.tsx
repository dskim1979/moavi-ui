// MOAVI: 관리 작업 본인 확인 창 (TTA-26-03298 3차 결함 6)
import { useState } from 'react'

import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup } from '@testing-library/react'

import { renderWithProviders, screen, userEvent, waitFor } from '@/__tests__/setup/renderWithProviders'
import { server, http, HttpResponse } from '@/__tests__/setup/msw-server'

vi.unmock('@/components/moavi/security/useAdminReauth')

import { useAdminReauth } from './useAdminReauth'

function Harness({ onDone }: { onDone: (r: Response | null) => void }) {
  const reauth = useAdminReauth()
  const [busy, setBusy] = useState(false)
  return (
    <>
      <button disabled={busy} onClick={async () => { setBusy(true); onDone(await reauth.fetch('/api/v1/users/u1', { method: 'PATCH', body: { enabled: false } }, '사용자 수정')); setBusy(false) }}>save</button>
      {reauth.dialog}
    </>
  )
}

afterEach(() => cleanup())

describe('useAdminReauth', () => {
  it('비밀번호로 확인표를 받아 본문 reauth.ticket 으로 보내고, 서버 응답을 돌려줌', async () => {
    const user = userEvent.setup()
    const asks: any[] = []
    const bodies: any[] = []
    server.use(
      http.post('*/api/v1/moavi/auth/reauth', async ({ request }) => { asks.push(await request.json()); return HttpResponse.json({ ticket: 'T1', expiresIn: 60 }) }),
      http.patch('*/api/v1/users/u1', async ({ request }) => { bodies.push(await request.json()); return HttpResponse.json({ data: {} }) }),
    )
    const onDone = vi.fn()
    renderWithProviders(<Harness onDone={onDone} />)

    await user.click(screen.getByRole('button', { name: 'save' }))
    await user.type(await screen.findByTestId('admin-reauth-password'), 'pw')
    await user.click(screen.getByTestId('admin-reauth-ok'))

    await waitFor(() => expect(onDone).toHaveBeenCalledOnce())
    expect((onDone.mock.calls[0][0] as Response).ok).toBe(true)
    expect(asks).toEqual([{ password: 'pw', operation: 'admin_action' }])
    expect(bodies).toEqual([{ enabled: false, reauth: { ticket: 'T1' } }])
    await waitFor(() => expect(screen.queryByTestId('admin-reauth')).toBeNull())
  })

  it('취소하면 아무것도 보내지 않고 null', async () => {
    const user = userEvent.setup()
    let calls = 0
    server.use(
      http.post('*/api/v1/moavi/auth/reauth', () => { calls += 1; return HttpResponse.json({ ticket: 'T' }) }),
      http.patch('*/api/v1/users/u1', () => { calls += 1; return HttpResponse.json({}) }),
    )
    const onDone = vi.fn()
    renderWithProviders(<Harness onDone={onDone} />)

    await user.click(screen.getByRole('button', { name: 'save' }))
    await screen.findByTestId('admin-reauth')
    await user.keyboard('{Escape}')

    await waitFor(() => expect(onDone).toHaveBeenCalledWith(null))
    expect(calls).toBe(0)
  })

  it('틀리면 창 안에 알리고 다시 받음, 2FA 계정이면 코드 칸을 보임', async () => {
    const user = userEvent.setup()
    const asks: any[] = []
    let patched = 0
    server.use(
      http.post('*/api/v1/moavi/auth/reauth', async ({ request }) => {
        const b: any = await request.json()
        asks.push({ password: b.password, totpCode: b.totpCode })
        if (b.totpCode === '123456') return HttpResponse.json({ ticket: 'T2' })
        return HttpResponse.json({ code: 'E_REAUTH', totp: true }, { status: 403 })
      }),
      http.patch('*/api/v1/users/u1', () => { patched += 1; return HttpResponse.json({ data: {} }) }),
    )
    const onDone = vi.fn()
    renderWithProviders(<Harness onDone={onDone} />)

    await user.click(screen.getByRole('button', { name: 'save' }))
    await user.type(await screen.findByTestId('admin-reauth-password'), 'pw')
    await user.click(screen.getByTestId('admin-reauth-ok'))

    // 처음엔 코드 칸이 없었음 → 서버가 2FA 계정이라 알리면 코드 칸이 나옴(오류 문구 없이)
    await screen.findByTestId('admin-reauth-code')
    expect(screen.queryByRole('alert')).toBeNull()
    await user.type(screen.getByTestId('admin-reauth-password'), 'pw')
    await user.type(screen.getByTestId('admin-reauth-code'), '000000')
    await user.click(screen.getByTestId('admin-reauth-ok'))
    expect(await screen.findByRole('alert')).toBeTruthy()
    expect(patched).toBe(0)

    await user.type(screen.getByTestId('admin-reauth-password'), 'pw')
    await user.type(screen.getByTestId('admin-reauth-code'), '123456')
    await user.click(screen.getByTestId('admin-reauth-ok'))

    await waitFor(() => expect(onDone).toHaveBeenCalledOnce())
    expect(patched).toBe(1)
    expect(asks).toEqual([{ password: 'pw' }, { password: 'pw', totpCode: '000000' }, { password: 'pw', totpCode: '123456' }])
  })
  it('다시 물을 비밀값이 없는 SSO 계정은 창 없이 확인표를 받아 보냄', async () => {
    const user = userEvent.setup()
    const bodies: any[] = []
    server.use(
      http.get('*/api/v1/moavi/auth/reauth', () => HttpResponse.json({ ask: 'none' })),
      http.post('*/api/v1/moavi/auth/reauth', () => HttpResponse.json({ ticket: 'T3', expiresIn: 60 })),
      http.patch('*/api/v1/users/u1', async ({ request }) => { bodies.push(await request.json()); return HttpResponse.json({ data: {} }) }),
    )
    const onDone = vi.fn()
    renderWithProviders(<Harness onDone={onDone} />)
    await user.click(screen.getByRole('button', { name: 'save' }))
    await waitFor(() => expect(onDone).toHaveBeenCalledOnce())
    expect(bodies).toEqual([{ enabled: false, reauth: { ticket: 'T3' } }])
    expect(screen.queryByTestId('admin-reauth')).toBeNull()
  })

  it('2FA 계정이면 처음부터 코드 칸을 보임', async () => {
    const user = userEvent.setup()
    server.use(http.get('*/api/v1/moavi/auth/reauth', () => HttpResponse.json({ ask: 'totp' })))
    renderWithProviders(<Harness onDone={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: 'save' }))
    expect(await screen.findByTestId('admin-reauth-code')).toBeTruthy()
  })
})
