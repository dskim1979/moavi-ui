'use client'

// MOAVI VMware 호스트 이동 — 작업 센터의 이동 작업을 어느 화면에서나(새로고침 뒤에도) 따라가 진행률·결과를 바꿈
//  조회가 끊기면(stale) 실패로 치지 않고 '확인 중' 으로 두고 다음에 다시 물음. 화면 틀(layout)에 한 번 붙음
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/vmware/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useEffect, useRef } from 'react'

import { useProxCenterTasks, type PCTask } from '@/contexts/ProxCenterTasksContext'
import { useToast } from '@/contexts/ToastContext'
import { useLocale } from 'next-intl'

import { FOLLOW_LIMIT_MS } from '@/lib/moavi/vmware/hostMoveJobs'

import { HOST_MOVE_TASK_PREFIX } from './MoaviVmwareHostMove'

export const HOST_MOVE_POLL_MS = 5000

export const isHostMoveTask = (t: Pick<PCTask, 'id'>) => t.id.startsWith(HOST_MOVE_TASK_PREFIX)

type State = { status: 'running' | 'done' | 'error'; progress?: number | null; error?: string; stale?: boolean } | { status: 'gone' | 'unreadable' } | null

async function read(url: string): Promise<State> {
  try {
    const r = await fetch(url, { cache: 'no-store' })
    if (r.status === 404) return { status: 'gone' }
    // 권한이 없거나(403) 요청이 맞지 않으면(400) 다시 물어도 같음: 계속 묻지 않고 끝냄
    if (r.status === 403 || r.status === 400) return { status: 'unreadable' }
    if (!r.ok) return null
    const j = await r.json()
    return j?.data?.status ? j.data : null
  } catch {
    return null
  }
}

export default function MoaviHostMoveWatcher() {
  const ko = useLocale() !== 'en'
  const { tasks, updateTask } = useProxCenterTasks()
  const toast = useToast()
  const running = tasks.filter(t => t.status === 'running' && isHostMoveTask(t) && !!t.statusUrl)
  const ref = useRef(running)
  const toastRef = useRef(toast)
  const busy = useRef(false)
  useEffect(() => { ref.current = running; toastRef.current = toast })
  const has = running.length > 0

  useEffect(() => {
    if (!has) return
    const tick = async () => {
      if (busy.current) return
      busy.current = true
      try {
        const list = ref.current
        const states = await Promise.all(list.map(t => read(t.statusUrl as string)))
        list.forEach((t, i) => {
          const s = states[i]
          // 서버도 이만큼만 따라감: 그 뒤로는 화면도 더 묻지 않음
          if (s?.status !== 'done' && s?.status !== 'error' && Date.now() - t.createdAt > FOLLOW_LIMIT_MS) {
            const error = ko ? '결과를 확인할 수 없음 — 너무 오래 걸려 더 확인하지 않습니다. vCenter 에서 확인하세요.' : 'Result unknown — it took too long and is no longer checked. Check it in vCenter.'
            updateTask(t.id, { status: 'error', error, finishedAt: Date.now() })
            toastRef.current.error(`${t.label}: ${error}`, 8000)
            return
          }
          if (!s) return
          if (s.status === 'running') {
            const detail = (t.detail ?? '').replace(/ · (확인 중|re-checking)…$/, '')
            updateTask(t.id, { progress: typeof s.progress === 'number' ? s.progress : t.progress, detail: s.stale ? `${detail} · ${ko ? '확인 중' : 're-checking'}…` : detail })
            return
          }
          if (s.status === 'done') {
            updateTask(t.id, { status: 'done', progress: 100, finishedAt: Date.now() })
            toastRef.current.showToast(`${t.label} — ${ko ? '끝났습니다' : 'done'}`, 'success')
            return
          }
          const error = s.status === 'gone' ? (ko ? '연결을 찾지 못해 결과를 확인하지 못했습니다' : 'The connection is gone; the result could not be checked')
            : s.status === 'unreadable' ? (ko ? '결과를 확인할 수 없음 — 권한이 없거나 요청이 올바르지 않습니다. vCenter 에서 확인하세요.' : 'Result unknown — no permission or the request is not valid. Check it in vCenter.')
            : ('error' in s && s.error) || (ko ? '이동에 실패했습니다' : 'The move failed')
          updateTask(t.id, { status: 'error', error, finishedAt: Date.now() })
          toastRef.current.error(`${t.label}: ${error}`, 8000)
        })
      } finally {
        busy.current = false
      }
    }
    const timer = setInterval(() => void tick(), HOST_MOVE_POLL_MS)
    return () => clearInterval(timer)
  }, [has, updateTask, ko])

  return null
}
