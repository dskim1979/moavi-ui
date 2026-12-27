'use client'

import { useCallback, useEffect, useRef } from 'react'

import { useReactFlow, useStore } from '@xyflow/react'

// 구성도 영역의 크기가 바뀌면 화면에 다시 맞춤 — 처음 열 때 왼쪽 메뉴가 늦게 펼쳐져
// 영역이 좁아지면 오른쪽이 잘리던 것. 사용자가 직접 끌거나 확대한 뒤에는 그 자리를 지킴.
//  rebrand-moavi.py 가 topology/components/TopologyCanvas.tsx 에 넣음
export function useMoaviRefitOnResize() {
  const { fitView } = useReactFlow()
  const width = useStore(s => s.width)
  const height = useStore(s => s.height)
  const moved = useRef(false)

  useEffect(() => {
    if (!width || !height || moved.current) return
    const timer = setTimeout(() => {
      if (!moved.current) void fitView({ padding: 0.15, duration: 300, maxZoom: 1 })
    }, 150)

    return () => clearTimeout(timer)
  }, [width, height, fitView])

  // 이벤트가 있으면 사용자가 움직인 것, 없으면(null) fitView 같은 코드가 움직인 것
  return useCallback((event: MouseEvent | TouchEvent | null) => {
    if (event) moved.current = true
  }, [])
}
