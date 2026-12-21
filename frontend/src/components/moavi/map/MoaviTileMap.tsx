'use client'

// MOAVI: 타일 지도 — Leaflet(BSD-2-Clause)을 직접 씁니다. 화면이 쓰는 만큼만 있습니다.
//  MoaviTileMap    지도 하나와 배경 타일 한 장, 표시가 모두 보이게 맞추기
//  MoaviMapMarker  HTML 표시 하나 (클릭, 또는 눌렀을 때 뜨는 설명)

import { createContext, useContext, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'

import { createPortal } from 'react-dom'
import L from 'leaflet'

import 'leaflet/dist/leaflet.css'

export type LatLng = [number, number]

const MapContext = createContext<L.Map | null>(null)

interface MoaviTileMapProps {
  url: string
  attribution: string
  nativeZoom?: { minNativeZoom: number; maxNativeZoom: number }

  /** 모두 보이게 맞출 위치. 하나뿐이면 singleZoom 으로 그곳을 봅니다. 위치가 바뀔 때만 다시 맞춥니다. */
  positions: LatLng[]
  fallbackCenter?: LatLng
  singleZoom: number
  maxZoom: number
  padding: number
  wheelZoom?: boolean
  minHeight?: number
  children?: ReactNode
}

export function MoaviTileMap({
  url, attribution, nativeZoom, positions, fallbackCenter = [0, 0], singleZoom, maxZoom, padding,
  wheelZoom = true, minHeight, children,
}: Readonly<MoaviTileMapProps>) {
  const box = useRef<HTMLDivElement | null>(null)
  const [map, setMap] = useState<L.Map | null>(null)
  const start = useRef<LatLng>(positions[0] || fallbackCenter)

  useEffect(() => {
    if (!box.current) return
    const created = L.map(box.current, { zoomControl: true, scrollWheelZoom: wheelZoom }).setView(start.current, 5)

    setMap(created)

    return () => {
      setMap(null)
      created.remove()
    }
  }, [wheelZoom])

  const minNative = nativeZoom?.minNativeZoom
  const maxNative = nativeZoom?.maxNativeZoom

  useEffect(() => {
    if (!map) return
    const layer = L.tileLayer(url, {
      attribution,
      ...(minNative !== undefined && maxNative !== undefined ? { minNativeZoom: minNative, maxNativeZoom: maxNative } : {}),
    }).addTo(map)

    return () => { layer.remove() }
  }, [map, url, attribution, minNative, maxNative])

  const spots = JSON.stringify(positions)

  useEffect(() => {
    if (!map) return
    const list = JSON.parse(spots) as LatLng[]

    if (list.length === 1) map.setView(list[0], singleZoom)
    else if (list.length > 1) map.fitBounds(L.latLngBounds(list), { padding: [padding, padding], maxZoom })
  }, [map, spots, singleZoom, maxZoom, padding])

  return (
    <>
      <div ref={box} data-testid='moavi-tile-map' style={{ width: '100%', height: '100%', minHeight }} />
      {map && <MapContext.Provider value={map}>{children}</MapContext.Provider>}
    </>
  )
}

interface MoaviMapMarkerProps {
  position: LatLng

  /** 표시로 그릴 HTML — 사용자가 적은 글자는 부르는 쪽에서 escapeHtml 로 바꿔서 줍니다. */
  html: string
  size: [number, number]
  anchor: [number, number]

  /** target 은 표시 안에서 실제로 누른 요소 (키보드로 눌렀으면 null) */
  onSelect?: (target: HTMLElement | null) => void

  /** 표시를 누르면 뜨는 설명 */
  children?: ReactNode
}

export function MoaviMapMarker({ position, html, size, anchor, onSelect, children }: Readonly<MoaviMapMarkerProps>) {
  const map = useContext(MapContext)
  const [lat, lng] = position
  const [width, height] = size
  const [anchorX, anchorY] = anchor
  const [marker, setMarker] = useState<L.Marker | null>(null)
  const [popupBox, setPopupBox] = useState<HTMLElement | null>(null)
  const [open, setOpen] = useState(false)
  const select = useRef(onSelect)
  const hasPopup = Boolean(children)

  useEffect(() => { select.current = onSelect })

  useEffect(() => {
    if (!map) return
    const icon = L.divIcon({ className: '', html, iconSize: [width, height], iconAnchor: [anchorX, anchorY] })

    if (marker) {
      marker.setIcon(icon)

      return
    }

    const created = L.marker([lat, lng], { icon }).addTo(map)

    created.on('click', e => {
      const target = (e as L.LeafletMouseEvent).originalEvent?.target

      select.current?.(target instanceof HTMLElement || target instanceof SVGElement ? (target as HTMLElement) : null)
    })
    setMarker(created)
    // 위치는 아래 효과가 맞춥니다. 표시를 다시 만들면 열어 둔 설명이 닫힙니다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, marker, html, width, height, anchorX, anchorY])

  useEffect(() => () => { marker?.remove() }, [marker])

  useEffect(() => { marker?.setLatLng([lat, lng]) }, [marker, lat, lng])

  useEffect(() => {
    if (!marker || !hasPopup) return
    const el = document.createElement('div')
    const onOpen = () => setOpen(true)
    const onClose = () => setOpen(false)

    marker.bindPopup(el)
    marker.on('popupopen', onOpen)
    marker.on('popupclose', onClose)
    setPopupBox(el)

    return () => {
      marker.off('popupopen', onOpen)
      marker.off('popupclose', onClose)
      marker.unbindPopup()
      setPopupBox(null)
      setOpen(false)
    }
  }, [marker, hasPopup])

  // 내용이 그려진 뒤에야 크기를 알 수 있어, 설명 창의 크기와 위치를 다시 맞춥니다.
  useEffect(() => {
    if (open) marker?.getPopup()?.update()
  }, [open, marker, children])

  return open && popupBox ? createPortal(children, popupBox) : null
}
