import { beforeEach, describe, expect, it, vi } from 'vitest'

const cur = vi.hoisted(() => ({ h: null as any }))
vi.mock('next/headers', () => ({ headers: async () => { if (!cur.h) throw new Error('outside a request'); return cur.h } }))

import { onceInRead, READ_HEADER, REUSE_MS } from './requestOnce'

const read = () => new Headers({ [READ_HEADER]: '1' })
beforeEach(() => { cur.h = null; vi.useRealTimers() })

describe('onceInRead', () => {
  it('읽기 요청 하나 안에서는 한 번만 읽음 (동시에 물어도)', async () => {
    cur.h = read()
    const f = vi.fn(async () => ({ n: 1 }))
    const [a, b] = await Promise.all([onceInRead('k', f), onceInRead('k', f)])
    expect(a).toBe(b)
    await onceInRead('k', f)
    expect(f).toHaveBeenCalledTimes(1)
    await onceInRead('other', f)
    expect(f).toHaveBeenCalledTimes(2)
  })

  it('다음 요청은 새로 확인 — 세션을 끊거나 권한을 바꾸면 바로 적용', async () => {
    let ok = true
    const f = vi.fn(async () => ok)
    cur.h = read()
    expect(await onceInRead('k', f)).toBe(true)
    ok = false
    cur.h = read()
    expect(await onceInRead('k', f)).toBe(false)
  })

  it('저장·변경 요청과 요청 밖에서는 기억하지 않음', async () => {
    const f = vi.fn(async () => 1)
    cur.h = new Headers()
    await onceInRead('k', f); await onceInRead('k', f)
    cur.h = null
    await onceInRead('k', f); await onceInRead('k', f)
    expect(f).toHaveBeenCalledTimes(4)
  })

  it('실패는 기억하지 않음', async () => {
    cur.h = read()
    const f = vi.fn().mockRejectedValueOnce(new Error('no')).mockResolvedValueOnce(2)
    await expect(onceInRead('k', f)).rejects.toThrow('no')
    expect(await onceInRead('k', f)).toBe(2)
  })

  it('오래 이어지는 응답은 REUSE_MS 뒤 다시 확인', async () => {
    vi.useFakeTimers()
    cur.h = read()
    const f = vi.fn(async () => 1)
    await onceInRead('k', f)
    vi.advanceTimersByTime(REUSE_MS + 1)
    await onceInRead('k', f)
    expect(f).toHaveBeenCalledTimes(2)
  })
})
