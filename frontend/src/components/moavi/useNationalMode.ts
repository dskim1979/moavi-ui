'use client'

// MOAVI: 국가용 모드가 켜졌는지 — 켜져 있으면 설정 화면에서 약한 선택지를 숨김 (막는 것은 서버가 함)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useEffect, useState } from 'react'

export function useNationalMode(): boolean {
  const [on, setOn] = useState(false)

  useEffect(() => {
    let live = true

    Promise.resolve()
      .then(() => fetch('/api/v1/moavi/national-mode', { cache: 'no-store' }))
      .then(r => (r?.ok ? r.json() : null))
      .then(j => { if (live && j?.data?.on === true) setOn(true) })
      .catch(() => {})

    return () => { live = false }
  }, [])

  return on
}
