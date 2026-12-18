// MOAVI 쿠버네티스 — 저장소 연결 화면. 서버 응답만 가짜
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { SWRConfig } from 'swr'

vi.mock('next-intl', () => ({ useLocale: () => 'ko', useTranslations: () => (k: string) => k }))

import StoragePanel from './StoragePanel'

const local = { name: 'local-path', driver: 'rancher.io/local-path', storage: '', fs: '', keep: false, isDefault: true, ours: false, used: 2 }
const ceph = { name: 'proxmox-ceph', driver: 'csi.proxmox.sinextra.dev', storage: 'ceph', fs: 'ext4', keep: false, isDefault: false, ours: true, used: 0 }
const link = { connectionId: 'c1', url: 'https://pve1:8006', region: 'edge', user: 'moavi-k8s-x@pve', owner: 1, doing: 'setup', status: 'done', step: '', startedAt: '', stalled: false }
let posts: any[]
let view: any
beforeEach(() => {
  posts = []
  view = { link: null, classes: [local], disks: [], foreign: false, nodes: [{ name: 'm1', ready: false, uses: false, zone: '' }] }
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method) { posts.push(JSON.parse(String(init.body))); return new Response(JSON.stringify({ data: {} })) }
    const data = url.includes('/connections') ? [{ id: 'c1', name: 'edge' }, { id: 'c2', name: 'other' }] : url.includes('options=') ? { region: 'edge', urls: ['https://pve1:8006', 'https://pve2:8006'], storages: [{ name: 'ceph', type: 'rbd', shared: true, hosts: ['pve1', 'pve2'], free: 1, total: 2 }, { name: 'Local_LVM', type: 'lvmthin', shared: false, hosts: ['pve1'], free: 1, total: 2 }] } : view

    return new Response(JSON.stringify({ data }))
  }))
})
const show = (more: object = {}) => render(<SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}><StoragePanel {...({ cluster: { id: 'k1', name: 'prod', connectionIds: ['c1'], health: { up: true } }, canManage: true, go: vi.fn(), ...more } as any)} /></SWRConfig>)
const dialog = () => within(screen.getByRole('dialog'))

describe('storage', () => {
  it('connects the chosen storage and warns about local ones', async () => {
    show()
    await waitFor(() => expect((screen.getByRole('button', { name: '연결하기' }) as HTMLButtonElement).disabled).toBe(false))
    fireEvent.click(screen.getByRole('button', { name: '연결하기' }))
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Local_LVM' }))
    expect(screen.getByText(/같은 물리 서버에 있는 노드끼리만/)).toBeTruthy()
    fireEvent.click(dialog().getByRole('button', { name: '연결' }))
    await waitFor(() => expect(posts[0]).toEqual({ op: 'setup', connectionId: 'c1', url: 'https://pve1:8006', classes: [{ name: 'proxmox-local-lvm', storage: 'Local_LVM', fs: 'ext4', keep: false }], makeDefault: 'proxmox-local-lvm' }))
  })
  it('shows the step that runs, and offers a retry with the reason', async () => {
    view.link = { ...link, status: 'running', step: 'check' }
    const { unmount } = show()
    expect(await screen.findByText(/시험 디스크를 만들어 보고/)).toBeTruthy()
    unmount()
    view.link = { ...link, status: 'failed', step: 'pve', error: { code: 'pveRights', text: '403' } }
    show()
    expect(await screen.findByText(/계정과 권한을 만들 권한이 없습니다/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '다시 시도' }))
    await waitFor(() => expect(posts[0]).toEqual({ op: 'retry' }))
  })
  it('changes the default, deletes an unused class, and asks for the name to disconnect', async () => {
    view = { ...view, link, classes: [local, ceph], nodes: [{ name: 'm1', ready: true, uses: true, zone: 'pve1' }], disks: [{ claim: 'app/data', volume: 'v', size: '8Gi', class: 'proxmox-ceph', node: 'm1', state: 'Bound' }] }
    show()
    fireEvent.click(await screen.findByRole('button', { name: 'proxmox-ceph 기본으로' }))
    fireEvent.click(dialog().getByRole('button', { name: '바꾸기' }))
    await waitFor(() => expect(posts[0]).toEqual({ op: 'default', name: 'proxmox-ceph' }))
    expect(screen.queryByRole('button', { name: 'local-path 지우기' })).toBeNull()
    expect(screen.getByText('app/data')).toBeTruthy()
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    fireEvent.click(screen.getByRole('button', { name: '연결 끊기' }))
    expect((dialog().getByRole('button', { name: '끊기' }) as HTMLButtonElement).disabled).toBe(true)
  })
  it('moves the data of an app, shows the steps, and continues a failed swap', async () => {
    view = { ...view, link, classes: [local, { ...ceph, isDefault: true }], nodes: [{ name: 'm1', ready: true, uses: true, zone: 'pve1' }], claims: [{ ns: 'logging', name: 'storage-loki-0', size: '10Gi', class: 'local-path' }], old: [], move: null }
    const { unmount } = show()
    fireEvent.click(await screen.findByRole('button', { name: 'logging/storage-loki-0 옮기기' }))
    expect(dialog().getByText(/옮길 곳: proxmox-ceph/)).toBeTruthy()
    fireEvent.click(dialog().getByRole('button', { name: '옮기기' }))
    await waitFor(() => expect(posts[0]).toEqual({ op: 'move', ns: 'logging', claim: 'storage-loki-0', to: 'proxmox-ceph' }))
    unmount()
    view.move = { ns: 'logging', claim: 'storage-loki-0', to: 'proxmox-ceph', status: 'running', step: 'copy', owners: [], startedAt: '', stalled: false }
    const second = show()
    expect(await screen.findByText(/proxmox-ceph 로 옮기는 중/)).toBeTruthy()
    expect((screen.getByRole('button', { name: 'logging/storage-loki-0 옮기기' }) as HTMLButtonElement).disabled).toBe(true)
    second.unmount()
    view.move = { ...view.move, status: 'failed', step: 'swap', newPv: 'pvc-new', error: { code: 'swap', text: 'x' } }
    view.old = [{ name: 'pvc-old', from: 'logging/storage-loki-0', size: '10Gi', class: 'local-path', state: 'Released' }]
    show()
    expect(await screen.findByText(/앱은 멈춰 있습니다/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '이어서 하기' }))
    await waitFor(() => expect(posts[1]).toEqual({ op: 'moveRetry' }))
    fireEvent.click(screen.getByRole('button', { name: 'pvc-old 지우기' }))
    fireEvent.click(dialog().getByRole('button', { name: '지우기' }))
    await waitFor(() => expect(posts[2]).toEqual({ op: 'dropOld', name: 'pvc-old' }))
  })
  it('lets a viewer only look', async () => {
    show({ canManage: false })
    expect(await screen.findByText('local-path')).toBeTruthy()
    expect(screen.queryByRole('button')).toBeNull()
  })
})
