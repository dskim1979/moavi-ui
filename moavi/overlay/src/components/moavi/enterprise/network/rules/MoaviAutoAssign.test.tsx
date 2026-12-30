// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('next-intl', () => ({ useLocale: () => 'ko', useTimeZone: () => 'Asia/Seoul' }))
vi.mock('@/lib/microseg/api', () => ({ microsegBaseUrl: (id: string) => `/ms/${id}` }))

import { matchMicrosegRoute } from '@/lib/microseg/proxyRoutes'

import MoaviAutoAssign from './MoaviAutoAssign'

const zones = [{ id: 'z1', name: 'web', label: '웹' }]
let status = 200
const fetchMock = vi.fn(async (url: string, init?: RequestInit) => new Response(JSON.stringify(
  url.endsWith('/preview') ? { guests: [{ vmid: 101, name: 'web-01' }] } : init?.method ? {} : { enabled: false, apply: false, rules: [] }), { status }))

describe('auto-assign rules', () => {
  beforeEach(() => { status = 200; fetchMock.mockClear(); vi.stubGlobal('fetch', fetchMock) })
  afterEach(cleanup)

  it('previews and saves a rule, which needs a condition', async () => {
    const saved = vi.fn()
    render(<MoaviAutoAssign connectionId='c' zones={zones} canWrite onSaved={saved} />)
    fireEvent.click(screen.getByRole('button', { name: '자동 할당' }))
    fireEvent.click(await screen.findByRole('switch', { name: '자동 할당 사용' }))
    fireEvent.click(screen.getByRole('button', { name: '규칙 추가' }))
    const save = screen.getByRole('button', { name: '저장' }) as HTMLButtonElement
    expect(save.disabled).toBe(true)
    fireEvent.change(screen.getByLabelText('이름 (* 사용)'), { target: { value: 'web-*' } })
    fireEvent.click(screen.getByRole('button', { name: '지금 해당하는 VM 보기' }))
    expect(await screen.findByText(/web-01 \(101\)/)).toBeTruthy()
    await waitFor(() => expect(save.disabled).toBe(false))
    fireEvent.click(save)
    await waitFor(() => expect(saved).toHaveBeenCalled())
    const put = fetchMock.mock.calls.find(([, i]) => i?.method === 'PUT')!
    expect([put[0], JSON.parse(String(put[1]!.body))]).toEqual(['/ms/c/auto-assign', { enabled: true, apply: false, rules: [{ zone_id: 'z1', name: 'web-*' }] }])
  })

  it('says so when the engine is too old', async () => {
    status = 404
    render(<MoaviAutoAssign connectionId='c' zones={zones} canWrite />)
    fireEvent.click(screen.getByRole('button', { name: '자동 할당' }))
    expect(await screen.findByText(/엔진을 새 버전으로/)).toBeTruthy()
  })

  it('is relayed as a write of that cluster, except the read', () => {
    expect(matchMicrosegRoute('GET', ['auto-assign'])).toMatchObject({ write: false, scope: 'cluster' })
    expect(matchMicrosegRoute('PUT', ['auto-assign'])).toMatchObject({ write: true, scope: 'cluster', audit: 'relay' })
    expect(matchMicrosegRoute('POST', ['auto-assign', 'preview'])).toMatchObject({ write: true, audit: 'none' })
    expect(matchMicrosegRoute('DELETE', ['auto-assign'])).toBeNull()
  })
})
