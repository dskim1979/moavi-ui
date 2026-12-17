// MOAVI 쿠버네티스 — 대시보드: 추이의 '지금'은 모니터링 앱의 마지막 값이 아니라 위의 원형과 같은 값
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.
import { render, screen } from '@testing-library/react'
import { SWRConfig } from 'swr'
import { expect, it, vi } from 'vitest'

vi.mock('next-intl', () => ({ useLocale: () => 'ko', useTranslations: () => (k: string) => k }))

import Dashboard from './Dashboard'

const show = (metrics: boolean, from = 'prometheus') => {
  const state = { version: 'v1', metrics, nodes: [], cpu: { used: 1, of: 20 }, memory: { used: 25, of: 100 }, pods: { used: 1, of: 1 }, namespaces: 1, apps: [], appCount: 0, problems: [], problemCount: { bad: 0, warn: 0 }, events: [] }
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  vi.stubGlobal('fetch', vi.fn(async (url: string) => new Response(JSON.stringify({ data: String(url).includes('trend=') ? { from, cpu: [[1000, 6], [2000, 6]], memory: [[1000, 29], [2000, 29]] } : [{ id: 'k1', name: 'x', readOnly: false, state }] }), { headers: { 'content-type': 'application/json' } })))
  render(<SWRConfig value={{ provider: () => new Map() }}><Dashboard canManage go={vi.fn()} /></SWRConfig>)
}

it('says the same use now as the ring, and that the line is measured differently', async () => {
  show(true)
  expect(await screen.findByText('지금 25%')).toBeTruthy()
  expect(screen.getByText('지금 5%')).toBeTruthy()
  expect(screen.getByRole('img', { name: /메모리.* 25%/ })).toBeTruthy()
  expect(screen.getByText(/재는 방법이 달라/)).toBeTruthy()
})

it('without use from the cluster, now is the last point of the line', async () => {
  show(false)
  expect(await screen.findByText('지금 29%')).toBeTruthy()
  expect(screen.queryByText(/재는 방법이 달라/)).toBeNull()
})
