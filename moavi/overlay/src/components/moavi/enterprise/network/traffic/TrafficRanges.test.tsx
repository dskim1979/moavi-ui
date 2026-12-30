import { afterEach, expect, it, vi } from 'vitest'
import { cleanup } from '@testing-library/react'
import { renderWithProviders, screen } from '@/__tests__/setup/renderWithProviders'
import type { MicrosegSuggestion, MicrosegZone } from '@/lib/microseg/types'
import TrafficByZone from '@/app/(dashboard)/automation/network/components/TrafficByZone'
import { postureTraffic } from '@/app/(dashboard)/automation/network/components/dashboardPosture'
import { portBreakdown } from './portBreakdown'

afterEach(cleanup)

it('shows exactly the 14 omitted directed links of 20', () => {
  const zones = Array.from({ length: 5 }, (_, i) => ({ id: 'z' + i, name: 'zone' + i, color: '#3377aa', state: 'observe' })) as MicrosegZone[]
  const suggestions = zones.flatMap(a => zones.filter(b => b !== a).map(b => ({
    src_zone_id: a.id, dst_zone_id: b.id, hits: 1, src_ip: '', dst_ip: '',
  }))) as MicrosegSuggestion[]
  const traffic = postureTraffic({ groupBy: 'zone', zones, suggestions, guests: [], tagPrefix: '', addresses: true })
  expect(traffic.chords).toHaveLength(6)
  renderWithProviders(<TrafficByZone phase='ready' traffic={traffic} groupBy='zone' onGroupBy={vi.fn()} truncated={false} addresses />)
  expect(screen.getByTestId('traffic-card')).toHaveTextContent('+14 links omitted')
})

it('keeps the exact port share of 5 hidden pairs separate from bytes outside the query', () => {
  const rows = Array.from({ length: 25 }, () => ({ bytes: 4 }))
  const { visiblePairs, otherPairs, otherBytes, outsideBytes } = portBreakdown(rows, 125)
  expect(visiblePairs).toHaveLength(20)
  expect(otherPairs).toBe(5)
  expect(otherBytes / 125).toBe(0.16)
  expect(outsideBytes).toBe(25)
  expect(portBreakdown(rows, 100).outsideBytes).toBe(0)
})
