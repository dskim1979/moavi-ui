import { cleanup } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { renderWithProviders, screen } from '@/__tests__/setup/renderWithProviders'

const ctx = vi.hoisted(() => ({ tenant: { currentTenant: { id: 'default' }, loading: false } as any, rbac: { scopeTypes: [], isAdmin: true, loading: false } as any }))
vi.mock('@/contexts/TenantContext', () => ({ useTenant: () => ctx.tenant }))
vi.mock('@/contexts/RBACContext', () => ({ useRBAC: () => ctx.rbac }))

import { moaviMenu } from '@/@menu/moaviMenu'

import NocButton from './NocButton'

afterEach(cleanup)

describe('NocButton', () => {
  it('opens the control room, which is not in the side menu', () => {
    renderWithProviders(<NocButton />)
    expect(screen.getByRole('link', { name: 'Control Room' })).toHaveAttribute('href', '/infrastructure/noc')
    const menu = JSON.stringify(moaviMenu([], (k: string) => k))
    expect(menu).toContain('/infrastructure/hardware')
    expect(menu).not.toContain('/infrastructure/noc')
  })
  it('is hidden for another tenant and for a role without infrastructure scope', () => {
    ctx.tenant = { currentTenant: { id: 'customer' }, loading: false }
    renderWithProviders(<NocButton />)
    expect(screen.queryByRole('link')).toBeNull()
    cleanup()
    ctx.tenant = { currentTenant: { id: 'default' }, loading: false }
    ctx.rbac = { scopeTypes: ['vm'], isAdmin: false, loading: false }
    renderWithProviders(<NocButton />)
    expect(screen.queryByRole('link')).toBeNull()
  })
})
