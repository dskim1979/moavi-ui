// 한눈에 보기와 영역 상세가 공유하는 시간대 그래프
import { countAxis, OverviewTitle } from './OverviewTrend'
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent } from '@testing-library/react'

import ko from '@/messages/ko.json'
import { renderWithProviders, screen } from '@/__tests__/setup/renderWithProviders'
import TrafficTimeline from '@/app/(dashboard)/automation/network/components/TrafficTimeline'
import type { PostureTimeline } from '@/app/(dashboard)/automation/network/components/postureTimeline'

afterEach(cleanup)

it('rounds the overview count scale without changing the recorded peak', () => {
  expect(countAxis(1, 4)).toEqual({ max: 1, steps: 1 })
  expect(countAxis(988, 4)).toEqual({ max: 1000, steps: 2 })
  const data = series('db')
  data.max = data.total = data.buckets[0].total = data.buckets[0].counts.one = 3952
  renderWithProviders(<OverviewTitle.Provider value='추이'>
    <TrafficTimeline compact fill phase='ready' timeline={data} verdict='all' onVerdict={vi.fn()} range='1h' onRange={vi.fn()} />
  </OverviewTitle.Provider>, { locale: 'ko', messages: ko })
  expect(screen.getByTestId('timeline-max')).toHaveTextContent('4천회')
  expect(screen.getByText('1천회')).toBeInTheDocument()
  expect(data.max).toBe(3952)
})

function series(name: string): PostureTimeline {
  return {
    series: [{ key: 'one', kind: 'zone', name, color: '#1668E3' }],
    buckets: [{ start: 0, total: 5, counts: { one: 5 } }],
    total: 5, max: 5, stepMs: 60_000, windowMinutes: 1,
  }
}

it('keeps the full zone name and follows the displayed series when switching units', () => {
  const zone = 'long-zone-name-'.repeat(8)
  renderWithProviders(<TrafficTimeline compact fill phase='ready' timeline={series(zone)} volume={series('storage')}
    verdict='all' onVerdict={vi.fn()} range='1h' onRange={vi.fn()} />)
  expect(screen.getByTestId('timeline-legend')).toHaveTextContent(zone)
  expect(getComputedStyle(screen.getByTestId('timeline-legend')).flexWrap).toBe('wrap')
  fireEvent.click(screen.getByTestId('volume-tab'))
  expect(screen.getByTestId('timeline-legend')).toHaveTextContent('storage')
  expect(screen.getByTestId('timeline-legend')).not.toHaveTextContent(zone)
})

it('labels the two dates at midnight on the overview only', () => {
  const data = series('db')
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  data.buckets = [-1, 0].map(i => ({ ...data.buckets[0], start: today.getTime() + i * 60_000 }))
  renderWithProviders(<OverviewTitle.Provider value='Trend'>
    <TrafficTimeline compact fill phase='ready' timeline={data} verdict='all' onVerdict={vi.fn()} range='1h' onRange={vi.fn()} />
  </OverviewTitle.Provider>)
  expect(screen.getByText('Yesterday 23:59')).toHaveAttribute('font-size', '13')
  expect(screen.getByText('Today 00:00')).toHaveAttribute('text-anchor', 'end')
})
