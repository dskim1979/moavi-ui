import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({ signOut: vi.fn(), pingStatus: 200 }))
vi.mock('next-auth/react', () => ({ signOut: m.signOut }))
vi.mock('next-intl', () => ({ useLocale: () => 'ko' }))

// @ts-ignore — JSX component without types
import MoaviIdleLogout, { pingMsOf, warnMsOf } from './MoaviIdleLogout'

const fetchMock = vi.fn()
const pings = () => fetchMock.mock.calls.filter(c => c[1]?.method === 'POST').length

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: false })
  localStorage.clear()
  m.pingStatus = 200
  fetchMock.mockImplementation(async (_u: string, o?: any) =>
    o?.method === 'POST'
      ? new Response('{}', { status: m.pingStatus })
      : new Response(JSON.stringify({ data: { timeoutMinutes: 1 } }), { status: 200 }))
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.clearAllMocks() })

const flush = async () => { await act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve() }) }
const advance = async (ms: number) => { await act(async () => { vi.advanceTimersByTime(ms) }); await flush() }

it('warning and heartbeat intervals shrink with short time limits', () => {
  expect(warnMsOf(60_000)).toBe(30_000)
  expect(warnMsOf(10 * 60_000)).toBe(60_000)
  expect(pingMsOf(60_000)).toBe(20_000)
  expect(pingMsOf(30 * 60_000)).toBe(60_000)
})

it('with a 1-minute limit the warning appears only in the last 30 s and closes on [계속 사용]', async () => {
  render(<MoaviIdleLogout />)
  await flush()
  await advance(20_000)
  expect(screen.queryByText('곧 자동 로그아웃됩니다')).toBeNull()
  await advance(15_000)
  expect(screen.getByText('곧 자동 로그아웃됩니다')).toBeTruthy()
  const before = pings()
  fireEvent.click(screen.getByText('계속 사용'))
  await flush()
  expect(screen.queryByText('곧 자동 로그아웃됩니다')).toBeNull()
  expect(pings()).toBe(before + 1)
  await advance(2_000)
  expect(screen.queryByText('곧 자동 로그아웃됩니다')).toBeNull()
})

it('sends the heartbeat on activity once a third of the limit has passed', async () => {
  render(<MoaviIdleLogout />)
  await flush()
  const first = pings()
  await advance(10_000)
  fireEvent.keyDown(window)
  await flush()
  expect(pings()).toBe(first)
  await advance(11_000)
  fireEvent.keyDown(window)
  await flush()
  expect(pings()).toBe(first + 1)
})

it('goes to the login page when the heartbeat answers 401', async () => {
  render(<MoaviIdleLogout />)
  await flush()
  m.pingStatus = 401
  await advance(35_000)
  fireEvent.click(screen.getByText('계속 사용'))
  await flush()
  expect(m.signOut).toHaveBeenCalledWith({ callbackUrl: '/login' })
})
