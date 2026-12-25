// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { FOLLOW_LIMIT_MS } from '@/lib/moavi/vmware/hostMoveJobs'

const updateTask = vi.fn()
const error = vi.fn()
let tasks: any[] = []
vi.mock('next-intl', () => ({ useLocale: () => 'ko' }))
vi.mock('@/contexts/ProxCenterTasksContext', () => ({ useProxCenterTasks: () => ({ tasks, updateTask }) }))
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: vi.fn(), error }) }))

import MoaviHostMoveWatcher, { HOST_MOVE_POLL_MS } from './MoaviHostMoveWatcher'
import { HOST_MOVE_TASK_PREFIX } from './MoaviVmwareHostMove'

const task = (createdAt = Date.now()) => ({ id: `${HOST_MOVE_TASK_PREFIX}1`, label: 'web01', status: 'running', statusUrl: '/x?task=t', createdAt })

describe('host move watcher', () => {
  beforeEach(() => { vi.useFakeTimers(); updateTask.mockClear(); error.mockClear() })
  afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals() })

  it('ends the task as unknown when the status cannot be read (403), instead of asking forever', async () => {
    tasks = [task()]
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 403 })))
    render(<MoaviHostMoveWatcher />)
    await vi.advanceTimersByTimeAsync(HOST_MOVE_POLL_MS)
    expect(updateTask).toHaveBeenCalledWith(tasks[0].id, expect.objectContaining({ status: 'error', error: expect.stringContaining('결과를 확인할 수 없음') }))
  })

  it('keeps asking while the server cannot be reached for a moment (500)', async () => {
    tasks = [task()]
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 500 })))
    render(<MoaviHostMoveWatcher />)
    await vi.advanceTimersByTimeAsync(HOST_MOVE_POLL_MS)
    expect(updateTask).not.toHaveBeenCalled()
  })

  it('stops after the time the server follows a move', async () => {
    tasks = [task(Date.now() - FOLLOW_LIMIT_MS - 1000)]
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ data: { status: 'running', progress: 40 } }), { status: 200 })))
    render(<MoaviHostMoveWatcher />)
    await vi.advanceTimersByTimeAsync(HOST_MOVE_POLL_MS)
    expect(updateTask).toHaveBeenCalledWith(tasks[0].id, expect.objectContaining({ status: 'error', error: expect.stringContaining('결과를 확인할 수 없음') }))
  })
})
