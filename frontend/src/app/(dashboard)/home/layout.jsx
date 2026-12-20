// MOAVI: 대시보드 숫자를 다른 요청보다 먼저 받음 (lib/moavi/primed.ts) — 주소는 hooks/useDashboard.ts · vmwareModel.ts 와 같아야 함
import { primeScript } from '@/lib/moavi/primed'

const FIRST = ['/api/v1/dashboard?fast=1', '/api/v1/moavi/hv?partial=1']

export default function HomeLayout({ children }) {
  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: primeScript(FIRST) }} />
      {children}
    </>
  )
}
