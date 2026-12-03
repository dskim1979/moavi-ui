// MOAVI 네트워크 보안 현황 — 보안 점수 계산 · 지금 확인할 것 · 영역 카드
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/enterprise/network/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent } from '@testing-library/react'

import { renderWithProviders, screen } from '@/__tests__/setup/renderWithProviders'

import MoaviNetSummary, { netScore } from './MoaviNetSummary'

afterEach(() => cleanup())

const ok = { coverage: { enabled: 10, total: 10 }, flows: { blocked: 0, wouldBlock: 0, allowed: 3, total: 100, unknownHits: 0 }, policy: { appliedAt: '2026-12-03T00:00:00Z', pending: false, stopped: false, zones: 2 } }

describe('netScore', () => {
  it('is 100 with nothing to fix, and unknown figures cost nothing', () => {
    expect(netScore(ok).score).toBe(100)
    expect(netScore({ coverage: null, flows: null, policy: null }).score).toBe(100)
  })

  it('takes off the unprotected share, would-block flows, outside sources and the policy state', () => {
    const r = netScore({ coverage: { enabled: 25, total: 56 }, flows: { blocked: 29, wouldBlock: 2, allowed: 11, total: 1000, unknownHits: 50 }, policy: { appliedAt: null, pending: true, stopped: false, zones: 6 } })
    expect(r.parts.map(p => p.key)).toEqual(['coverage', 'wouldBlock', 'unknown', 'policy'])
    expect(r.parts.find(p => p.key === 'coverage')!.points).toBe(22)
    expect(r.parts.find(p => p.key === 'policy')!.points).toBe(20)
    expect(r.score).toBe(100 - 22 - 15 - 8 - 20)
  })

  it('an emergency stop costs the most', () => {
    expect(netScore({ ...ok, policy: { ...ok.policy, stopped: true } }).score).toBe(70)
  })
})

describe('MoaviNetSummary', () => {
  it('puts the problems first and opens what they count', () => {
    const onOpen = vi.fn()
    renderWithProviders(
      <MoaviNetSummary
        input={{ ...ok, coverage: { enabled: 25, total: 56 }, flows: { ...ok.flows, blocked: 29 } }}
        zones={[{ key: 'z1', name: 'web', color: '#378ADD', hits: 60, percent: 60, members: 3, spark: [1, 2, 3], onOpen: vi.fn() }]}
        totalHits={100}
        outsideHits={0}
        onOpen={onOpen}
      />,
    )
    expect(screen.getByTestId('net-score-value')).toHaveTextContent('78')
    fireEvent.click(screen.getByTestId('net-todo-fw'))
    expect(onOpen).toHaveBeenCalledWith('firewall')
    fireEvent.click(screen.getByTestId('net-todo-blocked'))
    expect(onOpen).toHaveBeenCalledWith('blocked')
    expect(screen.getByTestId('net-zone-z1')).toHaveTextContent('web')
    fireEvent.click(screen.getByTestId('net-zone-new'))
    expect(onOpen).toHaveBeenCalledWith('newZone')
  })
})
