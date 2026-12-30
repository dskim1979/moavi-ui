import { afterEach, expect, it, vi } from 'vitest'
import { cleanup } from '@testing-library/react'

import { renderWithProviders, screen, fireEvent } from '@/__tests__/setup/renderWithProviders'
import { catalog, searchItems } from './settingsCatalog'
import MoaviSettingsTabs from './MoaviSettingsTabs'

vi.mock('@/contexts/LicenseContext', () => ({
  useLicense: () => ({ hasFeature: () => false, status: { edition: 'community' } }), Features: {}
}))

const expected = 'connections tenants vdc hardware ldap oidc security-policy access-control notifications alert-thresholds broadcast platform backup guest-file-restore green syslog sflow ai mcp license support appearance white-label'.split(' ')
const tabs = expected.map(name => ({ name }))
const keys = (x: string) => x

afterEach(() => { cleanup(); localStorage.clear(); vi.unstubAllGlobals() })

it('preserves all provider paths, the tenant identity tab and the five pairs', () => {
  const groups = catalog(tabs, keys)
  const items = groups.flatMap((group: any) => group.items)
  expect(groups.map((g: any) => g.items.length)).toEqual([3, 3, 3, 3, 3, 3])
  expect(items.flatMap((i: any) => i.members.map((m: any) => m.name)).sort()).toEqual([...expected].sort())
  expect(catalog([{ name: 'identity' }], keys)[0].items[0].first.name).toBe('identity')
  const index = searchItems(items, [], keys, keys, { logs: true, actions: true })
  for (const [label, target] of [['port', 'ssh'], ['smtpPort', 'smtpPort'], ['fingerprint', 'certs'], ['collect', 'logs']]) {
    expect(index.find((result: any) => result.label === label)?.target).toBe(target)
  }
  expect(index.filter((result: any) => result.label === 'retention')).toHaveLength(2)
})

it('never reads restricted values or mounts locked tabs and leaves personal appearance accessible', () => {
  vi.stubGlobal('fetch', vi.fn())
  const restricted = tabs.map(tab => ({ ...tab, restricted: !['appearance', 'white-label', 'ldap', 'oidc'].includes(tab.name),
    locked: ['white-label', 'ldap', 'oidc'].includes(tab.name) }))
  renderWithProviders(<MoaviSettingsTabs scope="viewer" tabs={restricted} />)
  expect(screen.getByRole('button', { name: /Appearance/ })).not.toHaveTextContent('Read only')
  fireEvent.click(screen.getByRole('button', { name: /Sign-in methods/ }))
  expect(screen.getByRole('dialog')).toHaveTextContent('Available with Standard')
  expect(fetch).not.toHaveBeenCalled()
})

it('keeps setup optional, skips one step and remembers dismissal per account', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{"data":[]}')))
  const ui = <MoaviSettingsTabs scope="admin" tabs={tabs} />
  renderWithProviders(ui)
  await screen.findByText('Required')
  expect(screen.getAllByText('Recommended')).toHaveLength(3)
  fireEvent.click(screen.getByLabelText('Add connection · Skip'))
  expect(screen.queryByText('Required')).toBeNull()
  fireEvent.click(screen.getByLabelText('Close'))
  cleanup()
  renderWithProviders(ui)
  await screen.findByText('Registered connections · 0')
  expect(screen.queryByText('Initial setup')).toBeNull()
  expect(vi.mocked(fetch).mock.calls.every(([, options]) => !options?.method)).toBe(true)
})

it('searches names without indexing addresses, tokens or unavailable products', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ data: [
    { type: 'pve', id: '1', name: 'Alpha', baseUrl: 'private-value', apiToken: 'secret' },
    { type: 'vmware', name: 'Beta' }
  ] }))))
  renderWithProviders(<MoaviSettingsTabs scope="admin" tabs={tabs} />)
  await screen.findByText('Alpha')
  fireEvent.keyDown(document.body, { key: '/' })
  const input = screen.getByRole('combobox')
  expect(input).toHaveFocus()
  for (const value of ['private-value', 'secret', 'Beta']) {
    fireEvent.change(input, { target: { value } })
    expect(screen.getByText('No matching settings.')).toBeInTheDocument()
  }
  fireEvent.change(input, { target: { value: 'port' } })
  expect(screen.getAllByRole('option').some(x => x.textContent.includes('SMTP port'))).toBe(true)
  fireEvent.keyDown(input, { key: 'Escape' })
  expect(input).toHaveValue('')
})
