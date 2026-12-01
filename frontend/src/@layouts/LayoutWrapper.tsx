'use client'

// Hook Imports
import { useEffect } from 'react'
import { useSettings } from '@core/hooks/useSettings'
import useLayoutInit from '@core/hooks/useLayoutInit'

// Type Imports
import type { ReactNode } from 'react'

import type { SystemMode } from '@core/theme/types'

interface LayoutWrapperProps {
  systemMode: SystemMode
  verticalLayout: ReactNode
  horizontalLayout: ReactNode
}

const LayoutWrapper = (props: LayoutWrapperProps) => {
  // Props
  const { systemMode, verticalLayout, horizontalLayout } = props

  // Hooks
  const { settings, updateSettings } = useSettings()

  // MOAVI: 가로 레이아웃 제외 — 예전에 가로로 저장된 설정은 세로로
  useEffect(() => {
    if (settings.layout === 'horizontal') updateSettings({ layout: 'vertical' })
  }, [settings.layout, updateSettings])

  useLayoutInit(systemMode)

  // Return the layout based on the layout context
  return (
    <div className='flex flex-col flex-auto' data-skin={settings.skin}>
      {verticalLayout /* MOAVI: 세로 레이아웃만 (horizontalLayout 미사용) */}
    </div>
  )
}

export default LayoutWrapper
