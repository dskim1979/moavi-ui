/**
 * MOAVI: Hyper-V guidance puts WinRM over HTTPS (5986) with a certificate first;
 * the unencrypted HTTP variant is shown only as a test-only warning. Nutanix help is translated.
 */
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup } from '@testing-library/react'

import { renderWithProviders, screen } from '@/__tests__/setup/renderWithProviders'

vi.mock('@/contexts/LicenseContext', () => ({ useLicense: () => ({ hasFeature: () => true }), Features: { VMWARE_MIGRATION: 'vmware_migration' } }))
vi.mock('@/contexts/TenantContext', () => ({ useTenant: () => ({ isProvider: true, currentTenant: { id: 'default' }, tenants: [] }) }))

import ConnectionDialog from './ConnectionDialog'

afterEach(() => cleanup())

it('Hyper-V: HTTPS listener with a certificate first, AllowUnencrypted only in the test-only warning', () => {
  renderWithProviders(<ConnectionDialog open onClose={vi.fn()} onSave={vi.fn()} type="hyperv" mode="create" />)
  const help = screen.getByTestId('hyperv-setup-help').textContent || ''
  expect(help).toContain('HTTPS (5986)')
  expect(help).toContain('-Transport HTTPS')
  expect(help).toContain('-LocalPort 5986')
  expect(help).not.toContain('AllowUnencrypted')
  const warn = screen.getByTestId('hyperv-http-warning').textContent || ''
  expect(warn).toMatch(/Test only/)
  expect(warn).toContain('AllowUnencrypted')
})

it('Nutanix help comes from the messages', () => {
  renderWithProviders(<ConnectionDialog open onClose={vi.fn()} onSave={vi.fn()} type="nutanix" mode="create" />)
  expect(screen.getAllByText(/Nutanix Prism Central hostname or IP \(port 9440\)/).length).toBeGreaterThan(0)
})
