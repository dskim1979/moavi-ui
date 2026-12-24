/** Alert widgets name severities with the translated words, not CRIT / WARN / OK. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup } from '@testing-library/react'

import { renderWithProviders, screen } from '@/__tests__/setup/renderWithProviders'
import koMessages from '@/messages/ko.json'

vi.mock('@/components/moavi/vmware/vmwareModel', () => ({ useVmwareTotals: () => null, useVmwareReading: () => false }))

import KpiAlertsWidget from './KpiAlertsWidget'
import AlertsListWidget from './AlertsListWidget'

afterEach(cleanup)

const alerts = [
  { severity: 'crit', message: 'node down', source: 'pve' },
  { severity: 'warn', message: 'cpu high', source: 'pve' },
]

describe('alert widget severities', () => {
  it('KPI shows the Korean count words, and 정상 when nothing is open', () => {
    renderWithProviders(<KpiAlertsWidget data={{ alertsSummary: { crit: 2, warn: 1 }, alerts }} loading={false} />, { locale: 'ko', messages: koMessages })
    expect(screen.getByText('2 심각')).toBeInTheDocument()
    expect(screen.getByText('2 심각 \u2022 1 경고')).toBeInTheDocument()
    cleanup()

    renderWithProviders(<KpiAlertsWidget data={{ alertsSummary: { crit: 0, warn: 0 }, alerts: [] }} loading={false} />, { locale: 'ko', messages: koMessages })
    expect(screen.getByText('정상')).toBeInTheDocument()
  })

  it('list chips use the Korean severity words', () => {
    renderWithProviders(<AlertsListWidget data={{ alerts }} loading={false} />, { locale: 'ko', messages: koMessages })
    expect(screen.getByText('심각')).toBeInTheDocument()
    expect(screen.getByText('경고')).toBeInTheDocument()
    expect(screen.queryByText('CRIT')).not.toBeInTheDocument()
  })
})
