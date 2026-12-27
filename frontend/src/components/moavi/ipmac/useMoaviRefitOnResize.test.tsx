import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { fitView, size } = vi.hoisted(() => ({ fitView: vi.fn(), size: { width: 0, height: 0 } }))

vi.mock('@xyflow/react', () => ({
  useReactFlow: () => ({ fitView }),
  useStore: (pick: (s: typeof size) => number) => pick(size),
}))

import { useMoaviRefitOnResize } from './useMoaviRefitOnResize'

const resize = (width: number, height: number) => Object.assign(size, { width, height })
const wait = () => act(() => { vi.advanceTimersByTime(500) })

describe('useMoaviRefitOnResize', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    fitView.mockReset().mockResolvedValue(true)
    resize(1840, 718)
  })
  afterEach(() => {
    cleanup()
    vi.useRealTimers()
  })

  it('영역이 좁아지면 다시 맞춤', () => {
    const h = renderHook(() => useMoaviRefitOnResize())
    wait()
    fitView.mockClear()
    resize(1648, 718)
    h.rerender()
    wait()
    expect(fitView).toHaveBeenCalledTimes(1)
  })

  it('크기가 잇달아 바뀌면 마지막에 한 번만', () => {
    const h = renderHook(() => useMoaviRefitOnResize())
    for (const w of [1800, 1750, 1648]) { resize(w, 718); h.rerender(); act(() => { vi.advanceTimersByTime(50) }) }
    wait()
    expect(fitView).toHaveBeenCalledTimes(1)
  })

  it('사용자가 움직인 뒤에는 그대로, 코드가 움직인 것은 세지 않음', () => {
    const h = renderHook(() => useMoaviRefitOnResize())
    wait()
    fitView.mockClear()
    h.result.current(null)
    resize(1700, 718)
    h.rerender()
    wait()
    expect(fitView).toHaveBeenCalledTimes(1)
    h.result.current(new MouseEvent('mousedown'))
    resize(1648, 718)
    h.rerender()
    wait()
    expect(fitView).toHaveBeenCalledTimes(1)
  })

  it('크기를 아직 모르면 맞추지 않음', () => {
    resize(0, 0)
    renderHook(() => useMoaviRefitOnResize())
    wait()
    expect(fitView).not.toHaveBeenCalled()
  })
})
