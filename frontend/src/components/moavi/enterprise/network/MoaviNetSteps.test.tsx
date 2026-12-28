// MOAVI 일하는 순서 — 지금 할 단계 고르기, 누르면 그 화면으로
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

vi.mock('next-intl', () => ({ useLocale: () => 'ko' }))

import MoaviNetSteps, { currentNetStep, type NetStepsInput } from './MoaviNetSteps'
import { topBlockedPairs } from './netWatch'
import type { MicrosegSuggestion } from '@/lib/microseg/types'

const base: NetStepsInput = { observing: 0, enforcing: 3, blocked: 0, wouldBlock: 0, pending: false, appliedAt: null, stopped: false }

describe('currentNetStep', () => {
  it('긴급 중지가 먼저', () => expect(currentNetStep({ ...base, stopped: true, blocked: 4 })).toBe('apply'))
  it('막힌 · 막힐 통신이 있으면 제안', () => expect(currentNetStep({ ...base, wouldBlock: 2, pending: true })).toBe('suggest'))
  it('변경 대기면 검토', () => expect(currentNetStep({ ...base, pending: true, observing: 1 })).toBe('review'))
  it('관찰 중 영역만 있으면 관찰', () => expect(currentNetStep({ ...base, observing: 2 })).toBe('observe'))
  it('할 일이 없으면 감시', () => expect(currentNetStep(base)).toBe('watch'))
})

describe('MoaviNetSteps', () => {
  it('다섯 칸을 그리고 지금 단계를 표시, 누르면 그 화면을 연다', () => {
    const onOpen = vi.fn()
    render(<MoaviNetSteps input={{ ...base, blocked: 3, wouldBlock: 1 }} onOpen={onOpen} />)
    expect(screen.getByTestId('moavi-net-step-suggest')).toHaveAttribute('aria-current', 'step')
    expect(screen.getByText('막힌 · 막힐 통신 4종류')).toBeInTheDocument()
    expect(screen.getByText('적용 중인 영역 3개')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('moavi-net-step-suggest'))
    expect(onOpen).toHaveBeenCalledWith('observation')
    fireEvent.click(screen.getByTestId('moavi-net-step-apply'))
    expect(onOpen).toHaveBeenCalledWith('history')
  })
})

// ── 현황 '막히고 있는 통신' 표 묶기 ──

describe('topBlockedPairs', () => {
  const s = (o: Partial<MicrosegSuggestion>) => ({ id: Math.random().toString(36), status: 'pending', kind: 'blocked', src_ip: '10.0.0.1', src_key: '', src_zone_id: 'web', dst_ip: '10.0.0.2', dst_zone_id: 'db', proto: 'tcp', dport: '3306', hits: 1, last_seen: '2026-12-28T00:00:00Z', ...o } as MicrosegSuggestion)
  it('출발 · 목적 · 서비스마다 합쳐 많은 순, 처리한 것은 빼기', () => {
    const got = topBlockedPairs([s({ hits: 3 }), s({ hits: 4, kind: 'would_block' }), s({ dport: '22', hits: 50, kind: 'would_block' }), s({ hits: 999, status: 'dismissed' })])
    expect(got.map(p => [p.hits, p.blocked])).toEqual([[50, false], [7, true]])
  })
  it('영역 밖 출발은 주소로', () => {
    expect(topBlockedPairs([s({ src_zone_id: '', src_ip: '192.0.2.9' })])[0].src).toBe('192.0.2.9')
  })
})
