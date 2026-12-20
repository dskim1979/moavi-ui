/** MOAVI 지도: 기본으로 나오고, 바깥 지도 서버에 묻지 않으며, 센터를 누르면 상세가 열림 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup } from '@testing-library/react'
import { SWRConfig } from 'swr'

import { fireEvent, renderWithProviders, screen, waitFor } from '@/__tests__/setup/renderWithProviders'

vi.mock('leaflet/dist/leaflet.css', () => ({}))
vi.mock('react-leaflet', () => ({ MapContainer: () => <div data-testid='tile-map' />, TileLayer: () => null, Marker: () => null, useMap: () => ({}) }))
vi.mock('leaflet', () => ({ default: {} }))
vi.mock('@/contexts/LicenseContext', () => ({ useLicense: () => ({ offline: true, loading: false, isEnterprise: true }) }))

vi.mock('@/hooks/useRefreshInterval', () => ({ useRefreshInterval: () => 0 }))

import GeoMapInner from './GeoMapInner'
import type { InventoryCluster } from '../types'

const conn = (id: string, name: string, lat: number, lng: number, extra: object = {}) => ({
  id, name, latitude: lat, longitude: lng, locationLabel: null, type: 'pve', isCluster: true, status: 'online',
  nodes: [{ node: 'n1', status: 'online', cpu: 0.31, mem: 58, maxmem: 100, guests: [{ vmid: 1, status: 'running' }, { vmid: 2, status: 'stopped' }, { vmid: 3, type: 'lxc', status: 'running' }, { vmid: 4, type: 'qemu', template: true, status: 'stopped' }] }], ...extra,
}) as unknown as InventoryCluster

const urls: string[] = []
function show(connections: InventoryCluster[], jobs: unknown = [], onSelect = vi.fn()) {
  urls.length = 0
  vi.stubGlobal('fetch', vi.fn(async (u: any) => {
    urls.push(String(u))

    return new Response(JSON.stringify(String(u).includes('replication') ? jobs : { data: { provider: 'moavi' } }), { status: 200 })
  }))
  renderWithProviders(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0, revalidateOnMount: true }}>
      <GeoMapInner connections={connections} onSelectCluster={onSelect} />
    </SWRConfig>,
  )

  return onSelect
}

afterEach(() => {
  cleanup()
  localStorage.clear()
  vi.unstubAllGlobals()
})

describe('TopologyMoaviMap', () => {
  it('폐쇄망에서도 나오고, 우리 서버 말고는 묻지 않음', async () => {
    const onSelect = show([conn('a', 'Seoul<b>x</b>', 37.56, 126.98), conn('b', 'Busan', 35.18, 129.07)])
    const card = await screen.findByRole('button', { name: /Seoul<b>x<\/b>/ })

    // VM 만 셈 (컨테이너·템플릿 제외 — 대시보드·관제 화면과 같은 수)
    expect(card.textContent).toContain('VM 21 PVE')
    expect(card.textContent).toContain('31%')
    expect(card.textContent).toContain('58%')
    expect(screen.queryByTestId('tile-map')).toBeNull()
    expect(urls.every(u => u.startsWith('/'))).toBe(true)

    fireEvent.click(card)
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ id: 'a' }))
  })

  it('DR 복제는 두 센터를 잇는 선으로, 지도에 없는 상대는 뺌', async () => {
    show([conn('a', 'Seoul', 37.56, 126.98), conn('b', 'Busan', 35.18, 129.07)], [
      { source_cluster: 'a', target_cluster: 'b', status: 'error' }, { source_cluster: 'a', target_cluster: 'zz', status: 'synced' },
    ])
    // 작업 목록이 오기 전에는 연결선
    await waitFor(() => expect(screen.getByTestId('map-link').getAttribute('data-state')).toBe('error'))
    const links = screen.getAllByTestId('map-link')
    expect(links[0].textContent).toContain('Seoul → Busan')
    // 실패한 선에는 패킷이 흐르지 않음
    expect(screen.queryByTestId('map-packets')).toBeNull()
  })

  it('센터 사이에 패킷이 오가고, 끄면 멈춘 채로 기억함', async () => {
    const conns = [conn('a', 'Seoul', 37.56, 126.98), conn('b', 'Busan', 35.18, 129.07), conn('c', 'Jeju', 33.5, 126.5, { status: 'offline' })]
    show(conns)
    expect(await screen.findAllByTestId('map-packets')).toHaveLength(1)
    expect(screen.getAllByTestId('map-link').map(l => l.getAttribute('data-state')).sort()).toEqual(['off', 'ok'])

    fireEvent.click(screen.getByRole('button', { name: 'Motion between sites' }))
    expect(screen.queryByTestId('map-packets')).toBeNull()
    cleanup()
    show(conns)
    await screen.findAllByTestId('map-link')
    expect(screen.queryByTestId('map-packets')).toBeNull()
  })

  it('상태 색: 끊김·일부 끊김·사용률 80% 이상', async () => {
    show([
      conn('a', 'A', 37.56, 126.98), conn('b', 'B', 35.18, 129.07, { status: 'offline' }),
      conn('c', 'C', 33.5, 126.5, { nodes: [{ node: 'n', status: 'online', cpu: 0.85, guests: [] }] }),
    ])
    await waitFor(() => expect(screen.getAllByTestId('map-tower').map(t => t.getAttribute('data-tone')).sort()).toEqual(['off', 'ok', 'warn']))
  })

  it('같은 자리의 여러 클러스터는 카드 한 장에 여러 줄', async () => {
    const onSelect = show([conn('a', 'One', 37.56, 126.98), conn('b', 'Two', 37.56, 126.98)])
    fireEvent.click(await screen.findByRole('button', { name: /Two/ }))

    expect(screen.getAllByTestId('map-tower')).toHaveLength(1)
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ id: 'b' }))
  })

  it('센터가 많으면 이름만, 가장 큰 곳과 문제 있는 곳만 사용률 카드', async () => {
    const at = [[37.9, 126.9], [37.8, 128.9], [36.6, 127.5], [36.0, 129.4], [35.2, 126.8], [35.2, 129.1], [33.5, 126.5], [35.9, 127.1], [36.9, 128.6], [34.8, 128.0]]
    const guests = Array.from({ length: 9 }, (_, i) => ({ vmid: i, status: 'running' }))
    show(at.map(([lat, lng], i) => conn(`s${i}`, `Site${i}`, lat, lng, i === 0
      ? { nodes: [{ node: 'n', status: 'online', cpu: 0.1, guests }] }
      : i === 3 ? { nodes: [{ node: 'n', status: 'online', cpu: 0.9, guests: [] }] } : {})))
    await screen.findByRole('button', { name: /Site0.*CPU/ })
    expect(screen.getByRole('button', { name: /Site3.*CPU/ })).toBeTruthy()
    expect(screen.getAllByRole('button', { name: /CPU/ })).toHaveLength(2)
    expect(screen.getAllByRole('button', { name: /^Site/ }).length).toBeGreaterThan(6)
  })
})
