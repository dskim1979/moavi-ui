import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, waitFor, render, screen, within } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'

import AffinityRulesManager from '@/components/automation/drs/AffinityRulesManager'
import { DrsFold, DrsHistoryTools, DrsRulesButton, DrsScope, useDrsSections } from './DrsLayout'
import { drsRecentMoves } from './drsModel'
import ko from '@/messages/ko.json'
import en from '@/messages/en.json'
import de from '@/messages/de.json'
import fr from '@/messages/fr.json'
import es from '@/messages/es.json'
import zh from '@/messages/zh-CN.json'

vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(window.location.search),
}))

const openSettings = vi.fn()
function Page({ ready = true }: { ready?: boolean }) {
  const sections = useDrsSections(ready, openSettings)
  return <NextIntlClientProvider locale="en" messages={en}>
    {sections.location}
    <DrsRulesButton count={ready ? 0 : undefined} onClick={() => sections.jump('rules')} />
    <button onClick={() => sections.jump('map')}>Jump</button>
    {ready && <section id="drs-moves" tabIndex={-1} />}
    <DrsFold {...sections.fold('details')}><section id="drs-map" tabIndex={-1} /></DrsFold>
    <DrsFold {...sections.fold('rules')}>Rule list</DrsFold>
    <DrsFold {...sections.fold('history')}>Timeline</DrsFold>
  </NextIntlClientProvider>
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  window.history.replaceState(null, '', '/')
})

describe('DRS single-page sections', () => {
  it.each(['4', 'configuration', 'settings'])('opens the settings window for tab %s', async tab => {
    openSettings.mockClear()
    window.history.replaceState(null, '', '/?tab=' + tab)
    render(<Page />)
    await waitFor(() => expect(openSettings).toHaveBeenCalled())
  })

  it.each([['1','moves'], ['2','history'], ['3','rules'], ['affinity','rules'], ['rules','rules'], ['affinity-rules','rules']])(
    'opens tab %s and waits for the target before scrolling', async (tab, id) => {
      window.history.replaceState(null, '', '/?tab=' + tab)
      const { rerender } = render(<Page ready={false} />)
      const scroll = vi.fn()
      if (id === 'rules') document.getElementById('drs-rules')!.scrollIntoView = scroll
      expect(scroll).not.toHaveBeenCalled()
      rerender(<Page />)
      await waitFor(() => expect(document.activeElement?.id).toBe('drs-' + id))
      if (id === 'rules') expect(scroll).toHaveBeenCalledWith({ block: 'start', behavior: 'smooth' })
      if (id !== 'moves') expect(document.activeElement).toHaveAttribute('aria-expanded', 'true')
    })

  it.each([false, true])('opens and revisits rules with reduced motion set to %s', async reduced => {
    vi.stubGlobal('matchMedia', () => ({ matches: reduced }))
    const { rerender } = render(<Page ready={false} />)
    expect(screen.getByTitle(en.drsOverview.rulesHint)).not.toHaveTextContent('0')
    rerender(<Page />)
    const jump = screen.getByRole('button', { name: 'Placement rules 0' })
    expect(jump.querySelector('.ri-links-line')).toBeInTheDocument()
    const toggle = screen.getByRole('button', { name: 'Placement rules' })
    const scroll = vi.fn()
    toggle.scrollIntoView = scroll
    for (const n of [1, 2]) {
      fireEvent.click(jump)
      await waitFor(() => expect(scroll).toHaveBeenCalledTimes(n))
      expect(scroll).toHaveBeenCalledWith({ block: 'start', behavior: reduced ? 'auto' : 'smooth' })
      expect(toggle).toHaveFocus()
      expect(screen.getByText('Rule list')).toBeInTheDocument()
    }
  })

  it('keeps the cluster picker and add action beside a single rules heading', () => {
    const toggle = vi.fn()
    const change = vi.fn()
    render(<NextIntlClientProvider locale="ko" messages={ko}>
      <DrsFold name="rules" expanded toggle={toggle}>
        <AffinityRulesManager rules={[]} vms={[]} nodes={[]} connectionId="a"
          onCreateRule={vi.fn()} onUpdateRule={vi.fn()} onDeleteRule={vi.fn()}
          scope={<DrsScope selected="a" onChange={change} options={[{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }]} />} />
      </DrsFold>
    </NextIntlClientProvider>)
    const heading = screen.getByRole('heading', { name: '배치 규칙' })
    expect(screen.queryByText(ko.drs.affinityRules)).toBeNull()
    const row = within(heading.parentElement!)
    fireEvent.change(row.getByRole('combobox'), { target: { value: 'b' } })
    expect(change).toHaveBeenCalledWith('b')
    fireEvent.click(row.getByRole('button', { name: '규칙 추가' }))
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(toggle).not.toHaveBeenCalled()
  })

  it('opens history filters from the same heading on small screens', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
    const toggle = vi.fn()
    render(<NextIntlClientProvider locale="ko" messages={ko}>
      <DrsFold name="history" expanded toggle={toggle}>
        <DrsHistoryTools active={1}><input aria-label="검색" /></DrsHistoryTools>
      </DrsFold>
    </NextIntlClientProvider>)
    const row = within(screen.getByRole('heading', { name: '이동 기록' }).parentElement!)
    const filters = row.getByRole('button', { name: /검색 및 필터/ })
    expect(filters).toHaveTextContent('1')
    fireEvent.click(filters)
    const dialog = screen.getByRole('dialog', { name: '검색 및 필터' })
    expect(within(dialog).getByRole('textbox', { name: '검색' })).toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole('button', { name: ko.common.close }))
    expect(toggle).not.toHaveBeenCalled()
  })

  it('opens a hash target and leaves other sections open when jumping to the map', async () => {
    window.history.replaceState(null, '', '/#drs-history')
    render(<Page />)
    expect(await screen.findByText('Timeline')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Jump' }))
    await waitFor(() => expect(document.activeElement?.id).toBe('drs-map'))
    expect(screen.getByText('Timeline')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Move history' }))
    expect(screen.queryByText('Timeline')).toBeNull()
  })

  it('counts only finished moves in this cluster within the last day and flags a full history window', () => {
    const now = Date.parse('2026-12-30T10:00:00Z')
    const move = { connection_id: 'se', started_at: '2026-12-29T09:59:00Z', status: 'completed' }
    const recent = { ...move, completed_at: '2026-12-29T10:00:00Z' }
    const rows = [move, recent, { ...recent, status: 'failed' }, { ...recent, status: 'running' }, { ...recent, connection_id: 'other' }]
    expect(drsRecentMoves(rows, 'se', now)).toEqual({ done: 1, failed: 1, limited: false })
    expect(drsRecentMoves(Array(200).fill(move), 'se', now).limited).toBe(true)
  })

  it('keeps keys and placeholders in sync and localizes node details in all six languages', () => {
    expect(Object.keys(ko.drsOverview).sort()).toEqual(Object.keys(en.drsOverview).sort())
    for (const messages of [ko, de, fr, es, zh]) {
      for (const name of ['drsOverview', 'drsDetail', 'drsTrend', 'drsPlacement'] as const) {
        expect(Object.keys(messages[name]).sort()).toEqual(Object.keys(en[name]).sort())
        for (const [key, value] of Object.entries(messages[name])) {
          const params = (s: string) => [...s.matchAll(/\{(\w+)(?:,|\})/g)].map(m => m[1]).sort()
          expect(params(value), key).toEqual(params((en[name] as Record<string, string>)[key]))
        }
      }
      expect(messages.drsOverview.detailsHint).not.toEqual(en.drsOverview.detailsHint)
      expect(messages.drsDetail.roleHint).not.toEqual(en.drsDetail.roleHint)
    }
  })
})

it('groups the same moves by the server calendar day across midnight', async () => {
  const { groupByDay } = await import('@/components/automation/drs/migrationHistory')
  const history = ['14:59', '15:01'].map(time => ({
    id: time, connection_id: 'a', vmid: 1, vm_name: 'db', source_node: 'a', target_node: 'b',
    started_at: '2026-12-29T' + time + ':00Z', status: 'completed' as const,
  }))
  expect(groupByDay(history, 'UTC')).toHaveLength(1)
  expect(groupByDay(history, 'Asia/Seoul').map(day => day.key)).toEqual(['2026-12-29', '2026-12-30'])
})
