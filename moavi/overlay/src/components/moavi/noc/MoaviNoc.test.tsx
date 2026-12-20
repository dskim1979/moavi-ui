import { act, cleanup, fireEvent, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { renderWithProviders } from '@/__tests__/setup/renderWithProviders'
import type { NocAlert, NocSite } from '@/lib/moavi/noc/model'

import MoaviNoc from './MoaviNoc'

afterEach(cleanup)

const site = (id: string, o: Partial<NocSite> = {}): NocSite => ({ id, name: id.toUpperCase(), kind: 'pve', lat: 37.5, lng: 127, place: '', tone: 'ok', hosts: [{ name: `${id}-1`, tone: 'ok', cpu: 20, mem: 40 }], vms: 5, running: 4, cpu: 20, mem: 40, main: false, ...o })
const FAR = { lat: 35.1, lng: 129 }
const alarm: NocAlert = { id: 'al', siteId: 'b', severity: 'critical', state: 'open', who: 'b-1', what: 'node offline', since: Date.now() - 180_000, last: Date.now(), canAck: true }
const show = (p: object = {}) => renderWithProviders(<MoaviNoc sites={[site('a'), site('b', FAR)]} alerts={[]} links={[]} onAck={vi.fn()} onExit={vi.fn()} {...p} />)

describe('MoaviNoc', () => {
  it('shows the map for sites apart and servers for one place', () => {
    show()
    expect(screen.getByTestId('noc')).toHaveAttribute('data-view', 'map')
    cleanup()
    show({ sites: [site('a'), site('c')] })
    expect(screen.getByTestId('noc')).toHaveAttribute('data-view', 'hosts')
    expect(screen.getAllByTestId('noc-cluster')).toHaveLength(2)
  })
  it('lets the operator switch the view', () => {
    show()
    fireEvent.click(screen.getByRole('button', { name: 'Servers' }))
    expect(screen.getByTestId('noc')).toHaveAttribute('data-view', 'hosts')
  })
  it('raises the strip and acknowledges the alarm', async () => {
    const onAck = vi.fn(() => Promise.resolve())
    show({ alerts: [alarm], onAck })
    expect(screen.getByRole('alert')).toHaveTextContent('node offline')
    expect(screen.getByRole('status')).toHaveTextContent('1 critical')
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Acknowledge' })) })
    expect(onAck).toHaveBeenCalledWith(alarm)
  })
  it('has no acknowledge button without the permission', () => {
    show({ alerts: [{ ...alarm, canAck: false }] })
    expect(screen.queryByRole('button', { name: 'Acknowledge' })).toBeNull()
  })
  it('does not say all normal when something could not be read or is loading', () => {
    show()
    expect(screen.getByRole('status')).toHaveTextContent('All normal')
    cleanup()
    show({ failed: ['Alert'] })
    expect(screen.getByRole('status')).toHaveTextContent('Partly unknown')
    cleanup()
    // 다른 하이퍼바이저를 아직 읽는 중이면 지금 수가 일부라는 것을 알림
    show({ reading: true })
    expect(screen.getByRole('status')).toHaveTextContent('Checking')
    expect(screen.getByText(/Still reading other hypervisors/)).toBeInTheDocument()
    cleanup()
    show({ reading: true, alerts: [alarm] })
    expect(screen.getByRole('status')).toHaveTextContent('1 critical')
    cleanup()
    show({ loading: true, sites: [] })
    expect(screen.getByRole('status')).toHaveTextContent('Checking')
  })
})
