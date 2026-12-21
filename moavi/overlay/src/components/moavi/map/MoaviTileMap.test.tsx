// 타일 지도 부품 — 진짜 Leaflet 으로 확인합니다 (타일 그림은 받지 않음).
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'

vi.mock('leaflet/dist/leaflet.css', () => ({}))

import { MoaviMapMarker, MoaviTileMap } from './MoaviTileMap'

const base = { url: 'https://tiles.lan/{z}/{x}/{y}.png', attribution: '타일 출처', singleZoom: 5, maxZoom: 8, padding: 40 }
const pin = { size: [120, 50] as [number, number], anchor: [60, 50] as [number, number] }

afterEach(() => cleanup())

describe('MoaviTileMap', () => {
  it('출처와 표시를 그리고, 설정이 바뀌면 출처도 바꾼다', async () => {
    const view = (attribution: string, html: string) => (
      <MoaviTileMap {...base} attribution={attribution} positions={[[37.5, 127]]}>
        <MoaviMapMarker position={[37.5, 127]} html={html} {...pin} />
      </MoaviTileMap>
    )
    const { container, rerender } = render(view('첫 출처', '<b>서울</b>'))

    await waitFor(() => expect(screen.getByText('서울')).toBeInTheDocument())
    expect(container.querySelector('.leaflet-control-attribution')?.textContent).toContain('첫 출처')

    rerender(view('다음 출처', '<b>부산</b>'))
    await waitFor(() => expect(screen.getByText('부산')).toBeInTheDocument())
    expect(screen.queryByText('서울')).toBeNull()
    expect(container.querySelectorAll('.leaflet-marker-icon')).toHaveLength(1)
    expect(container.querySelector('.leaflet-control-attribution')?.textContent).toContain('다음 출처')
    expect(container.querySelector('.leaflet-control-attribution')?.textContent).not.toContain('첫 출처')
  })

  it('누른 요소를 넘겨주고, 최신 함수를 부른다', async () => {
    const first = vi.fn()
    const second = vi.fn()
    const view = (onSelect: (t: HTMLElement | null) => void) => (
      <MoaviTileMap {...base} positions={[[37.5, 127]]}>
        <MoaviMapMarker position={[37.5, 127]} html={'<span data-conn-id="c2">둘째</span>'} {...pin} onSelect={onSelect} />
      </MoaviTileMap>
    )
    const { rerender } = render(view(first))

    await waitFor(() => expect(screen.getByText('둘째')).toBeInTheDocument())
    rerender(view(second))
    fireEvent.click(screen.getByText('둘째'))

    expect(first).not.toHaveBeenCalled()
    expect(second.mock.calls[0][0].getAttribute('data-conn-id')).toBe('c2')
  })

  it('설명은 눌렀을 때만 뜨고, 값이 갱신돼도 열린 채로 있다', async () => {
    const view = (n: number) => (
      <MoaviTileMap {...base} positions={[[37.5, 127]]}>
        <MoaviMapMarker position={[37.5, 127]} html={`<b>핀 ${n}</b>`} {...pin}><p>VM {n}대</p></MoaviMapMarker>
      </MoaviTileMap>
    )
    const { rerender } = render(view(3))

    await waitFor(() => expect(screen.getByText('핀 3')).toBeInTheDocument())
    expect(screen.queryByText('VM 3대')).toBeNull()

    act(() => { fireEvent.click(screen.getByText('핀 3')) })
    await waitFor(() => expect(screen.getByText('VM 3대')).toBeInTheDocument())

    rerender(view(4))
    await waitFor(() => expect(screen.getByText('VM 4대')).toBeInTheDocument())
  })

  it('빠진 표시는 지도에서도 지우고, 닫으면 지도를 정리한다', async () => {
    const view = (ids: number[]) => (
      <MoaviTileMap {...base} positions={ids.map(i => [35 + i, 127] as [number, number])}>
        {ids.map(i => <MoaviMapMarker key={i} position={[35 + i, 127]} html={`<b>핀 ${i}</b>`} {...pin} />)}
      </MoaviTileMap>
    )
    const { container, rerender, unmount } = render(view([1, 2]))

    await waitFor(() => expect(container.querySelectorAll('.leaflet-marker-icon')).toHaveLength(2))
    rerender(view([2]))
    await waitFor(() => expect(container.querySelectorAll('.leaflet-marker-icon')).toHaveLength(1))
    expect(screen.getByText('핀 2')).toBeInTheDocument()
    expect(() => unmount()).not.toThrow()
  })
})
