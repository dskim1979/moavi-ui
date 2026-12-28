// MOAVI 현황 숫자 네 개 — 값 · 색 · 누르면 갈 곳
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import MoaviNetKpis from './MoaviNetKpis'

vi.mock('next-intl', () => ({ useLocale: () => 'ko' }))

afterEach(cleanup)

describe('MoaviNetKpis', () => {
  it('네 숫자와 누르면 갈 곳', () => {
    const onOpen = vi.fn()
    render(<MoaviNetKpis input={{ coverage: { enabled: 25, total: 73 }, blocked: 29, pending: 2, appliedAt: null, stopped: false }} onOpen={onOpen} />)
    expect(screen.getByTestId('moavi-kpi-covered')).toHaveTextContent('25 / 73')
    expect(screen.getByTestId('moavi-kpi-covered')).toHaveTextContent('방화벽 없는 VM 48대')
    expect(screen.getByTestId('moavi-kpi-blocked')).toHaveTextContent('29종류')
    expect(screen.getByTestId('moavi-kpi-pending')).toHaveTextContent('2')
    expect(screen.getByTestId('moavi-kpi-applied')).toHaveTextContent('아직 없음')
    fireEvent.click(screen.getByTestId('moavi-kpi-blocked'))
    fireEvent.click(screen.getByTestId('moavi-kpi-covered'))
    fireEvent.click(screen.getByTestId('moavi-kpi-pending'))
    expect(onOpen.mock.calls.map(c => c[0])).toEqual(['blocked', 'guests', 'policy'])
  })
  it('긴급 중지 중이면 마지막 적용 칸이 알림으로', () => {
    render(<MoaviNetKpis input={{ coverage: null, blocked: 0, pending: 0, appliedAt: null, stopped: true }} onOpen={() => {}} />)
    expect(screen.getByTestId('moavi-kpi-applied')).toHaveTextContent('긴급 중지 중')
    expect(screen.getByTestId('moavi-kpi-blocked')).toHaveTextContent('판단할 통신 없음')
  })
})
