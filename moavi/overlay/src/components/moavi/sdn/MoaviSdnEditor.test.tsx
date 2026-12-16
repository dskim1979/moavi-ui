// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('next-intl', () => ({ useLocale: () => 'ko' }))
const can = { value: true }
vi.mock('@/contexts/RBACContext', () => ({ useRBAC: () => ({ hasPermissionOn: () => can.value }) }))

import MoaviSdnEditor, { toItem } from './MoaviSdnEditor'

const data = {
  zones: [{ zone: 'prod', type: 'vlan', bridge: 'vmbr0', managed: false }, { zone: 'cust', type: 'vxlan', managed: true }],
  vnets: [{ vnet: 'web', zone: 'prod', tag: 10, managed: false, state: 'new', subnets: [{ subnet: 'prod-10.0.0.0-24', cidr: '10.0.0.0/24' }] }], controllers: [],
}
const fetchMock = vi.fn(async (_u: string, i?: RequestInit) => new Response(JSON.stringify({ data: i?.method ? { ok: true } : data }), { status: 200 }))

describe('SDN editor', () => {
  beforeEach(() => { can.value = true; fetchMock.mockClear(); vi.stubGlobal('fetch', fetchMock) })
  afterEach(cleanup)

  it('drops the values of fields the chosen type does not show', () => {
    expect(toItem({ kind: 'zone', create: true, v: { id: 'a', type: 'vxlan', bridge: 'vmbr0', peers: '10.0.0.1, 10.0.0.2', mtu: '' } })).toEqual({ kind: 'zone', id: 'a', type: 'vxlan', peers: ['10.0.0.1', '10.0.0.2'] })
  })

  it('adds a VNet to its zone', async () => {
    const changed = vi.fn()
    render(<MoaviSdnEditor connId='c' onChanged={changed} />)
    fireEvent.click(await screen.findByRole('button', { name: 'VNet 추가' }))
    fireEvent.change(screen.getByLabelText(/이름/), { target: { value: 'db' } })
    fireEvent.change(screen.getByLabelText(/VLAN·VXLAN 번호/), { target: { value: '20' } })
    fireEvent.click(screen.getByRole('button', { name: '저장' }))
    await waitFor(() => expect(changed).toHaveBeenCalled())
    expect(JSON.parse(String(fetchMock.mock.calls.find(([, i]) => i?.method === 'POST')![1]!.body))).toEqual({ connectionId: 'c', create: true, item: { kind: 'vnet', zone: 'prod', id: 'db', tag: 20, vlanAware: false, isolatePorts: false } })
  })

  it('locks a vDC zone, and hides every edit without the right', async () => {
    const { unmount } = render(<MoaviSdnEditor connId='c' />)
    await screen.findByText('cust')
    expect(screen.queryByRole('button', { name: 'cust 고치기' })).toBeNull()
    expect(screen.getByRole('button', { name: 'prod 고치기' })).toBeTruthy()
    unmount()
    can.value = false
    render(<MoaviSdnEditor connId='c' />)
    await screen.findByText('prod')
    expect(screen.queryAllByRole('button')).toEqual([])
  })
})
