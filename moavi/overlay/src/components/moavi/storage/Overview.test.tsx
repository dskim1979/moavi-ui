import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Page from '@/app/(dashboard)/storage/overview/page'
import ko from '@/messages/ko.json'
import en from '@/messages/en.json'
import { aggregateStorage } from '@/lib/proxmox/storage'

vi.mock('./overview.css', () => ({}))
const state = vi.hoisted(() => ({ allowed: true, tab: '', replace: vi.fn() }))
vi.mock('next/navigation', () => ({
  usePathname: () => '/storage/overview',
  useSearchParams: () => new URLSearchParams('keep=1&tab=' + state.tab),
  useRouter: () => ({ replace: state.replace })
}))
vi.mock('@/contexts/RBACContext', () => ({
  useRBAC: () => ({
    loading: false,
    hasPermissionOn: () => false,
    hasPermission: (p: string) => state.allowed && p === 'storage.admin'
  })
}))
vi.mock('@/hooks/useConnections', () => ({
  usePVEConnections: () => ({ data: { data: [{ id: 'fc', name: 'FC-DC' }] } })
}))
vi.mock('@/hooks/useDiskLatency', () => ({
  useDiskLatency: () => ({ available: true, storages: new Map(), windowMinutes: 5 })
}))
vi.mock('@/contexts/ProxCenterTasksContext', () => ({ useProxCenterTasks: () => ({}) }))
vi.mock('@/components/storage/TemplateDownloadDialog', () => ({ default: () => null }))
vi.mock('@/contexts/TenantContext', () => ({ useTenant: () => ({ isFullClusterView: false }) }))

const nodes = ['node-a', 'node-b', 'node-c']
const bytes = 2 ** 30
const fixture = () => ({
  data: aggregateStorage(
    nodes.flatMap(node =>
      [
        { storage: 'pure-iscsi-100g', type: 'lvm', total: 100, used: 71 },
        { storage: 'iscsitest02', type: 'iscsi', total: 0, used: 0 },
        { storage: 'local', type: 'dir', total: 100, used: 3 },
        { storage: 'nfs', type: 'nfs', total: 2 ** 26, used: 10 }
      ].map(s => ({
        ...s,
        connId: 'fc',
        connName: 'FC-DC',
        node,
        tenantId: 'main',
        status: 'available',
        used: s.used * bytes,
        total: s.total * bytes
      }))
    )
  ).map(s => ({
    ...s,
    overview: {
      base: s.type === 'lvm' ? 'iscsitest02:0.0.1.disk' : null,
      target: s.type === 'iscsi' ? 'iqn.2020-01.example:store' : null,
      vgname: 'vg-pure',
      clusterNodes: nodes,
      observations: s.nodeBreakdown.map(n => ({ ...n, vgname: 'vg-pure' }))
    }
  })),
  tenants: [
    { id: 'main', name: 'Primary', connectionCount: 1, storageCount: 4 },
    { id: 'empty', name: 'Other', connectionCount: 0, storageCount: 0 }
  ],
  connections: [{ id: 'fc', name: 'FC-DC', tenantId: 'main' }],
  unavailable: [{ connId: 'down', connName: 'Unreachable', tenantId: 'main' }]
})

const mount = (english = false) =>
  render(
    <NextIntlClientProvider locale={english ? 'en' : 'ko'} messages={english ? en : ko}>
      <Page />
    </NextIntlClientProvider>
  )
const button = (name: string | RegExp) => screen.getByRole('button', { name })
beforeEach(() => {
  state.replace.mockClear()
  state.allowed = true
  state.tab = ''
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) =>
      Response.json(
        url === '/api/v1/storage'
          ? fixture()
          : url.endsWith('/content')
            ? { data: [{ volid: 'pure-iscsi-100g:iso/test.iso', content: 'iso', size: bytes }] }
            : { nodes: [], luns: [], candidates: [] }
      )
    )
  )
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('storage at a glance', () => {
  it('shows logical counts, weighted usage and the inference behind a storage total', async () => {
    mount()
    await screen.findByText(/연결 경로 1\(숨김\)/)
    expect(screen.getByText('20.0%')).toBeVisible()
    expect(screen.getByText(/Unreachable/)).toBeVisible()
    expect(screen.queryByText('iscsitest02')).toBeNull()
    fireEvent.click(button(/스토리지3개/))
    expect(screen.getByRole('dialog', { name: '스토리지 집계 기준' })).toHaveTextContent('공유 추정 LVM 1개')
    fireEvent.click(button('닫기'))
    fireEvent.click(button(/로컬 1 개/))
    expect(button('local 상세')).toBeVisible()
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'iscsitest02' } })
    expect(button(/스토리지1개/)).toHaveTextContent('공유 1 · 로컬 0')
    fireEvent.click(button(/pure-iscsi-100g연결/))
    expect(screen.getAllByText('vg-pure')).toHaveLength(3)
    expect(screen.getByText(/iqn.2020/)).toBeVisible()
    fireEvent.click(button('상세·콘텐츠'))
    fireEvent.change(screen.getByLabelText('조회 노드'), { target: { value: 'node-b' } })
    expect(screen.getByRole('link')).toHaveAttribute(
      'href',
      '/infrastructure/inventory?selectType=storage&selectId=fc%3Apure-iscsi-100g%3Anode-b'
    )
    fireEvent.click(button('콘텐츠 보기'))
    expect(await screen.findByText('test.iso')).toBeVisible()
    expect(fetch).toHaveBeenCalledWith('/api/v1/connections/fc/nodes/node-b/storage/pure-iscsi-100g/content', {
      cache: 'no-store'
    })
  })
  it('filters unlimited NFS, counts tenants after hiding paths and allows an empty selection', async () => {
    mount()
    await screen.findByText('20.0%')
    fireEvent.change(screen.getByLabelText('전체 유형'), { target: { value: 'nfs' } })
    expect(button(/전체 용량/)).toHaveTextContent('0B')
    expect(button(/^사용률—/)).toBeVisible()
    fireEvent.click(button('전체 테넌트'))
    expect(screen.getByText('Primary (3)')).toBeVisible()
    expect(screen.getByText('연결 없음')).toBeVisible()
    fireEvent.click(button('전체 해제'))
    fireEvent.click(button('닫기'))
    expect(screen.getByText('테넌트를 선택하세요.')).toBeVisible()
    fireEvent.click(button('필터 초기화'))
    expect(screen.getByText('20.0%')).toBeVisible()
  })
  it.each([
    ['san', 'SAN status'],
    ['multipath', 'Multipath setup'],
    ['add', 'Add shared storage']
  ])('opens the legacy %s address and preserves other query parameters on close', async (key, title) => {
    state.tab = key
    mount(true)
    const dialog = await screen.findByRole('dialog', { name: title })
    expect(within(dialog).getByRole('combobox')).toHaveTextContent('FC-DC')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }))
    expect(state.replace).toHaveBeenCalledWith('/storage/overview?keep=1', { scroll: false })
  })
  it('opens management from the overview and keeps other parameters', async () => {
    mount()
    await screen.findByText('20.0%')
    for (const [name, key] of [
      ['공유 스토리지 추가', 'add'],
      ['상세 보기', 'san'],
      ['설정', 'multipath']
    ]) {
      fireEvent.click(button(name))
      expect(state.replace).toHaveBeenLastCalledWith('/storage/overview?keep=1&tab=' + key, { scroll: false })
    }
  })
  it('keeps overview and management calls behind storage.admin', () => {
    state.allowed = false
    state.tab = 'add'
    mount()
    expect(fetch).not.toHaveBeenCalled()
    expect(screen.queryByRole('dialog')).toBeNull()
  })
  it('distinguishes a failed request from a successful empty view', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response(null, { status: 503 }))
    mount()
    expect(await screen.findByRole('alert')).toHaveTextContent('503')
    fireEvent.click(button('새로 고침'))
    expect(await screen.findByText('20.0%')).toBeVisible()
  })
})
