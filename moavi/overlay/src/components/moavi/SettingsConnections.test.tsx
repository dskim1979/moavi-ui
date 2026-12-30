import { expect, it, vi, afterEach } from 'vitest'
import { cleanup } from '@testing-library/react'
import { renderWithProviders, screen, fireEvent } from '@/__tests__/setup/renderWithProviders'
import SettingsConnections, { connectionSections } from './SettingsConnections'
import { products } from './ConnectionProduct'

afterEach(cleanup)

it('offers links only for sections that exist on the edited connection', () => {
  const keys = (type: string, subType = '', migration = true, sources = true, logs = true) =>
    connectionSections({ type, subType }, migration, sources, logs).map(([key]) => key)
  expect(keys('pve')).toEqual(['auth', 'ssh', 'siteRecovery', 'migrations', 'location', 'logs'])
  expect(keys('pve', '', true, false, false)).toEqual(['auth', 'ssh', 'siteRecovery', 'location'])
  expect(keys('pbs')).toEqual(['auth', 'ssh', 'location'])
  expect(keys('vmware', 'vcenter')).toEqual(['auth', 'migrations'])
  expect(keys('vmware', 'esxi')).toContain('ssh')
  expect(keys('xcpng', 'xo')).toEqual(['auth'])
  expect(keys('xcpng', 'xapi')).toContain('migrations')
  expect(keys('hyperv')).toEqual(['auth'])
  expect(keys('nutanix')).toEqual(['auth'])
})

it('filters the picker and changes details with the selected product', () => {
  const data = Object.fromEntries(Object.keys(products).map(type => [type, {
    rows: [{ name: 'row-' + type, type, id: type }], columns: [{ field: 'name' }]
  }]))
  const edit = vi.fn()
  renderWithProviders(<SettingsConnections data={data} migration={false} sources={false} logs={true}
    check={vi.fn()} diagnose={vi.fn()} edit={edit} add={vi.fn()} jump={{ target: 'logs' }} linkedId={null} />)
  const dialog = screen.getByRole('dialog')
  expect(dialog).not.toHaveTextContent('row-pbs')
  fireEvent.click(screen.getByRole('button', { name: 'row-pve' }))
  expect(edit).toHaveBeenCalledWith(data.pve.rows[0], 'logs')
  expect(screen.queryByText('row-vmware')).toBeNull()
})
