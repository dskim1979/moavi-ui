// 국가용 모드 카드 — 멈출 항목을 확인해야 켤 수 있고, 켜진 뒤에는 끄는 버튼이 없음
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'

import NationalModeCard from './NationalModeCard'

const mock = (info: any, findings: any[]) => {
  const f = vi.fn(async (url: string, init?: any) => ({
    ok: true,
    json: async () => ({ data: init?.method === 'POST' ? { on: true, at: new Date().toISOString(), by: 'a@t' } : url.includes('check=1') ? { ...info, findings } : info }),
  }))

  vi.stubGlobal('fetch', f)

  return f
}

afterEach(() => vi.unstubAllGlobals())

it('멈출 항목을 확인해야 켜지고, 켜지면 끄는 버튼이 없음', async () => {
  const f = mock({ on: false, canEnable: true }, [{ kind: 'syslog', level: 'block', name: 'siem', ko: 'TLS 가 아님', en: 'not TLS' }])

  render(<NationalModeCard en={false} />)
  fireEvent.click(await screen.findByTestId('national-enable'))
  expect((await screen.findByTestId('national-findings')).textContent).toContain('siem')
  expect(screen.getByTestId('national-confirm')).toHaveProperty('disabled', true)
  fireEvent.click(screen.getByRole('checkbox'))
  fireEvent.click(screen.getByTestId('national-confirm'))
  await screen.findByTestId('national-on')
  expect(JSON.parse(f.mock.calls.at(-1)![1].body)).toEqual({ on: true, accept: true })
  await waitFor(() => expect(screen.queryByTestId('national-enable')).toBeNull())
})

it('최고 관리자가 아니면 켤 수 없음', async () => {
  mock({ on: false, canEnable: false }, [])
  render(<NationalModeCard en={false} />)
  expect(await screen.findByTestId('national-enable')).toHaveProperty('disabled', true)
})
