import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { MAX_STALE_MS, QuickStore } from './quickRead'

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { vi.useRealTimers() })

const slow = <T,>(v: T, ms: number) => () => new Promise<T>(r => setTimeout(() => r(v), ms))
const settle = () => vi.advanceTimersByTimeAsync(0)

it('gives the last value at once and reads the new one behind it, once', async () => {
  const s = new QuickStore<string>(1000)
  await s.get('a', 'k', async () => 'old')
  vi.advanceTimersByTime(5000)
  const read = vi.fn(slow('new', 12_000))
  expect(await s.quick('a', 'k', read)).toMatchObject({ value: 'old', refreshing: true })
  expect(await s.quick('a', 'k', read)).toMatchObject({ value: 'old', refreshing: true })
  await vi.advanceTimersByTimeAsync(12_000)
  expect(read).toHaveBeenCalledTimes(1)
  expect(await s.quick('a', 'k', read)).toMatchObject({ value: 'new', refreshing: false })
})

it('waits only so long for a first value, and says it is still reading', async () => {
  const s = new QuickStore<string>(1000)
  const p = s.quick('a', 'k', slow('v', 12_000), 1500)
  await vi.advanceTimersByTimeAsync(1500)
  expect(await p).toEqual({ refreshing: true })
  await vi.advanceTimersByTimeAsync(10_500)
  expect(await s.quick('a', 'k', slow('x', 1), 1500)).toMatchObject({ value: 'v', refreshing: false })
})

it('does not hide an outage behind the old value', async () => {
  const s = new QuickStore<string>(1000)
  await s.get('a', 'k', async () => 'old')
  vi.advanceTimersByTime(5000)
  await s.quick('a', 'k', async () => { throw new Error('down') })
  await settle()
  const r = await s.quick('a', 'k', async () => 'x')
  expect(r.error).toBe('down')
  expect(r.value).toBeUndefined()
})

it('never shows a value past the limit, nor one read with other settings', async () => {
  const s = new QuickStore<string>(1000)
  await s.get('a', 'k', async () => 'old')
  expect(await s.quick('a', 'k2', async () => 'other')).toMatchObject({ value: 'other' })
  vi.advanceTimersByTime(MAX_STALE_MS + 1)
  expect(await s.quick('a', 'k2', async () => 'new')).toMatchObject({ value: 'new', refreshing: false })
})

it('reads again after forget, and drops what was being read before it', async () => {
  const s = new QuickStore<string>(60_000)
  await s.get('a', 'k', async () => 'off')
  s.forget('a')
  const before = s.get('a', 'k', slow('off (read before the action)', 3000))
  s.forget('a')
  expect(await s.quick('a', 'k', slow('on', 1000))).toMatchObject({ value: 'off', refreshing: true })
  await vi.advanceTimersByTimeAsync(3000)
  await before
  expect(await s.get('a', 'k', async () => 'again')).toBe('on')
})
