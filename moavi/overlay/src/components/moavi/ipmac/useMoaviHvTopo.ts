'use client'

// MOAVI 네트워크 구성 — 다른 하이퍼바이저 자료 (/api/v1/moavi/ipmac) 를 구성도·네트워크 탭이 씀
//  처음 읽는 연결이 있으면 5초 뒤 다시, 그 뒤로는 60초마다 (주소 기억 시간과 같음). 권한이 없거나 실패하면 빈 목록 → Proxmox 만 그려짐
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/ipmac/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useEffect, useState } from 'react'

import type { IpMacHvConn } from '@/lib/moavi/ipmac/merge'

export function useMoaviHvTopo(enabled = true): IpMacHvConn[] | null {
  const [data, setData] = useState<IpMacHvConn[] | null>(null)

  useEffect(() => {
    if (!enabled) return
    let stop = false
    let timer: ReturnType<typeof setTimeout> | null = null
    const load = async () => {
      let next = 60_000
      try {
        const res = await fetch('/api/v1/moavi/ipmac', { cache: 'no-store' })
        const json = res.ok ? await res.json().catch(() => null) : null
        const list: IpMacHvConn[] = Array.isArray(json?.data) ? json.data : []
        if (!stop) setData(list)
        if (list.some(c => c.reading)) next = 5_000
      } catch {
        if (!stop) setData(prev => prev ?? [])
      }
      if (!stop) timer = setTimeout(load, next)
    }
    load()
    return () => { stop = true; if (timer) clearTimeout(timer) }
  }, [enabled])

  return data
}
