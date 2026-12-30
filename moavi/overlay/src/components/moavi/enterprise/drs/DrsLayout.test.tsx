import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, waitFor, render, screen } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'

import { DrsFold, useDrsSections } from './DrsLayout'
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

function Page({ ready = true }: { ready?: boolean }) {
  const sections = useDrsSections(ready)
  return <NextIntlClientProvider locale="en" messages={en}>
    {sections.location}
    <button onClick={() => sections.jump('map')}>Jump</button>
    {ready && <section id="drs-moves" tabIndex={-1} />}
    <DrsFold {...sections.fold('details')}><section id="drs-map" tabIndex={-1} /></DrsFold>
    <DrsFold {...sections.fold('rules')}>Rule list</DrsFold>
    <DrsFold {...sections.fold('history')}>Timeline</DrsFold>
    <DrsFold {...sections.fold('settings')}>Schedule</DrsFold>
  </NextIntlClientProvider>
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  window.history.replaceState(null, '', '/')
})

describe('DRS single-page sections', () => {
  it.each([['1','moves'], ['2','history'], ['3','rules'], ['4','settings'], ['configuration','settings'], ['affinity','rules']])(
    'opens tab %s and waits for the target before scrolling', async (tab, id) => {
      window.history.replaceState(null, '', '/?tab=' + tab)
      const { rerender } = render(<Page ready={false} />)
      rerender(<Page />)
      await waitFor(() => expect(document.activeElement?.id).toBe('drs-' + id))
      if (id !== 'moves') expect(document.activeElement).toHaveAttribute('aria-expanded', 'true')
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

  it('supplies Korean and English and keeps four English fallbacks in sync', () => {
    expect(Object.keys(ko.drsOverview).sort()).toEqual(Object.keys(en.drsOverview).sort())
    for (const messages of [de, fr, es, zh]) expect(messages.drsOverview).toEqual(en.drsOverview)
  })
})
