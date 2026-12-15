import type { ReactNode } from 'react'

import MoaviActivityPing from '@/components/moavi/MoaviActivityPing' // MOAVI: 무활동 판정(국가용 6.1.1)

export default function FullscreenLayout({ children }: { children: ReactNode }) {
  return (
    <div style={{ 
      position: 'fixed',
      inset: 0,
      margin: 0, 
      padding: 0, 
      overflow: 'hidden',
      background: '#000'
    }}>
      <MoaviActivityPing />
      {children}
    </div>
  )
}
