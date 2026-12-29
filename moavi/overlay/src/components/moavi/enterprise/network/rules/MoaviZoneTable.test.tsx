import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent } from '@testing-library/react'

import { renderWithProviders, screen } from '@/__tests__/setup/renderWithProviders'

import MoaviZoneTable from './MoaviZoneTable'

const policy = vi.hoisted(() => vi.fn())
vi.mock('@/lib/microseg/useMicroseg', () => ({ useMicrosegPolicy: policy }))
afterEach(cleanup)

it('asks for a connection before showing an empty zone list', () => {
  policy.mockReturnValue({})
  renderWithProviders(<MoaviZoneTable connectionId={null} onOpenZone={vi.fn()} />)
  expect(screen.getByRole('status')).toHaveTextContent('Select a connection')
  expect(screen.queryByText(/No zone yet/)).toBeNull()
})

it('keeps the last known zone accessible with a warning when refresh fails', () => {
  const name = 'production-'.repeat(10)
  policy.mockReturnValue({ error: new Error(), data: { zones: [{ id: 'db', name, state: 'observe' }] } })
  const open = vi.fn()
  renderWithProviders(<MoaviZoneTable connectionId='c' onOpenZone={open} />)
  expect(screen.getByRole('alert')).toHaveTextContent('Policy refresh failed')
  fireEvent.click(screen.getByRole('button', { name }))
  expect(open).toHaveBeenCalledWith('db')
})
