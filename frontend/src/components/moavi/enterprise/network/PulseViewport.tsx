'use client'

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Box, IconButton, Tooltip, useTheme } from '@mui/material'
import type { PulseKind } from './flowPulse'
import type { pulseLayout } from './pulseLayout'
import { netRow, useNetText } from './NetPanels'

type Layout = ReturnType<typeof pulseLayout>
type Props = {
  layout: Layout
  colors: Record<PulseKind, string>
  children: ReactNode
  tools: ReactNode
  legend: ReactNode
  clear: () => void
  full?: boolean
  toggleFull?: () => void
}

const fit = { k: 1, x: 0, y: 0 }
function point(svg: SVGSVGElement, x: number, y: number) {
  const matrix = svg.getScreenCTM?.()
  if (!matrix) return { x, y }
  const p = svg.createSVGPoint()
  p.x = x
  p.y = y
  return p.matrixTransform(matrix.inverse())
}

// 이동 중에는 변환과 미니맵만 갱신한다. 카드·선 및 아래 표는 부모가 그린 상태로 둔다.
export default function PulseViewport({ layout, children, colors, tools, legend, clear, full, toggleFull }: Props) {
  const tr = useNetText()
  const { width, height, nodes, routes } = layout
  const theme = useTheme()
  const dark = theme.palette.mode === 'dark'
  const svg = useRef<SVGSVGElement>(null)
  const drag = useRef<{ x: number; y: number; px: number; py: number; moved: boolean } | null>(null)
  const [view, setView] = useState(fit)
  const [ratio, setRatio] = useState(width / height)
  // SVG meet 정렬로 남는 여백까지 실제 가시 범위에 포함한다.
  const vw = Math.max(width, height * ratio), vh = Math.max(height, width / ratio)
  const dx = (vw - width) / 2, dy = (vh - height) / 2
  const move = useCallback((v: typeof fit) => {
    const bound = (x: number, size: number, pad: number) =>
      Math.max(size * .12 - pad - size * v.k, Math.min(size * .88 + pad, x))
    setView({ k: v.k, x: bound(v.x, width, dx), y: bound(v.y, height, dy) })
  }, [width, height, dx, dy])
  const zoom = useCallback((factor: number, cx = width / 2, cy = height / 2) => {
    setView(v => {
      const k = Math.max(.4, Math.min(8, v.k * factor))
      return { k, x: cx - (cx - v.x) * k / v.k, y: cy - (cy - v.y) * k / v.k }
    })
  }, [width, height])
  useEffect(() => {
    const el = svg.current!
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      const p = point(el, e.clientX, e.clientY)
      zoom(e.deltaY < 0 ? 1.15 : 1 / 1.15, p.x, p.y)
    }
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(([entry]) => {
      const { width: w, height: h } = entry.contentRect
      if (w && h) setRatio(w / h)
    })
    observer?.observe(el)
    el.addEventListener('wheel', wheel, { passive: false })
    return () => {
      el.removeEventListener('wheel', wheel)
      observer?.disconnect()
    }
  }, [zoom])
  const miniMove = (el: SVGSVGElement, x: number, y: number) => {
    const p = point(el, x, y)
    move({ k: view.k, x: width / 2 - p.x * view.k, y: height / 2 - p.y * view.k })
  }
  const miniScene = useMemo(() => <>
    {routes.map(r => <path key={r.link.id} d={r.d} fill='none' stroke={colors[r.link.kind]} vectorEffect='non-scaling-stroke' />)}
    {[...nodes.values()].map(b => <rect key={b.key} x={b.x - 35} y={b.y - 23} width={70} height={46} rx={14} fill={b.key.startsWith('end:') ? '#8695ad' : colors.allowed} />)}
  </>, [routes, nodes, colors])
  const button = (label: string, icon: string, action: () => void) => (
    <Tooltip title={label}><IconButton size='small' aria-label={label} onClick={action}><i className={'ri-' + icon} /></IconButton></Tooltip>
  )
  return (
    <Box sx={{ minWidth: 0, flex: 1, display: 'flex', flexDirection: 'column' }}>
      <Box sx={{ flex: full ? '1 1 0' : '1 0 auto', height: full ? 0 : 'clamp(340px, 51vh, 620px)', position: 'relative', bgcolor: dark ? '#0d203b' : '#f7faff',
        backgroundImage: `radial-gradient(${dark ? '#25436a' : '#d3e3fa'} 1px, transparent 1px)`, backgroundSize: '18px 18px',
        '& [tabindex]:focus': { outline: 'none' },
        '& [tabindex]:focus-visible > .pulse-ring': { stroke: dark ? '#85ccff' : '#145bc8', strokeWidth: 3, strokeDasharray: '4 2' },
        '& [role=button]': { cursor: 'pointer' } }}>
        <svg ref={svg} role='group' aria-label={tr('영역 사이 통신 흐름 그림', 'Traffic between zones')}
          viewBox={`0 0 ${width} ${height}`} data-zoom={view.k === 1 && !view.x && !view.y ? 'fit' : view.k.toFixed(2)}
          style={{ display: 'block', position: 'absolute', inset: 0, width: '100%', height: '100%', userSelect: 'none', touchAction: 'none', cursor: 'grab' }}
          onPointerDown={e => {
            if (e.button !== 0) return
            const p = point(e.currentTarget, e.clientX, e.clientY)
            drag.current = { px: p.x, py: p.y, x: view.x, y: view.y, moved: false }
          }}
          onPointerMove={e => {
            const d = drag.current
            if (!d) return
            const p = point(e.currentTarget, e.clientX, e.clientY)
            const x = p.x - d.px, y = p.y - d.py
            if (!d.moved && Math.hypot(x, y) < 4) return
            if (!d.moved) e.currentTarget.setPointerCapture?.(e.pointerId)
            d.moved = true
            move({ ...view, x: d.x + x, y: d.y + y })
          }}
          onPointerCancel={() => { drag.current = null }}
          onPointerLeave={() => { if (!drag.current?.moved) drag.current = null }}
          onPointerUp={() => {
            const d = drag.current
            window.setTimeout(() => { if (drag.current === d) drag.current = null }, 0)
          }}
          onClickCapture={e => {
            if (drag.current?.moved) { e.stopPropagation(); e.preventDefault(); return }
            if (e.target === e.currentTarget) clear()
          }}>
          <g data-testid='pulse-viewport' transform={`translate(${view.x} ${view.y}) scale(${view.k})`}>{children}</g>
        </svg>
      </Box>
      <Box sx={{ ...netRow, borderTop: 1, borderColor: 'divider', px: 1.5, py: .75, fontSize: full ? 'inherit' : 12, columnGap: 1.25 }}>
        {legend}
        <Box className={full ? 'noc-tools' : undefined} sx={{ ...netRow, ml: 'auto', justifyContent: 'flex-end' }}>
          {tools}
          <Box sx={{ ...netRow, gap: .25, border: 1, borderColor: 'divider', borderRadius: '8px' }}>
            {button(tr('축소', 'Zoom out'), 'zoom-out-line', () => zoom(.8))}
            <b style={{ minWidth: 42, textAlign: 'center' }}>{Math.round(view.k * 100)}%</b>
            {button(tr('확대', 'Zoom in'), 'zoom-in-line', () => zoom(1.25))}
            {button(tr('화면에 맞춤', 'Fit to view'), 'focus-3-line', () => setView(fit))}
            {!full && toggleFull && button(tr('전체 화면', 'Full screen') + ' (F)', 'fullscreen-line', toggleFull)}
          </Box>
          <Box component='svg' tabIndex={0} role='group' data-testid='pulse-minimap'
            aria-label={tr('미니맵 · 방향키로 이동', 'Minimap · pan with arrow keys')}
            viewBox={`0 0 ${width} ${height}`} preserveAspectRatio='none'
            sx={{ width: 116, height: 48, border: 1, borderColor: 'divider', borderRadius: '6px', cursor: 'crosshair', touchAction: 'none',
              '&:focus:not(:focus-visible)': { outline: 'none' }, '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main' } }}
            onPointerDown={e => { e.currentTarget.setPointerCapture?.(e.pointerId); miniMove(e.currentTarget, e.clientX, e.clientY) }}
            onPointerMove={e => { if (e.buttons === 1) miniMove(e.currentTarget, e.clientX, e.clientY) }}
            onKeyDown={e => {
              const x = Number(e.key === 'ArrowLeft') - Number(e.key === 'ArrowRight')
              const y = Number(e.key === 'ArrowUp') - Number(e.key === 'ArrowDown')
              if (!x && !y) return
              e.preventDefault()
              move({ ...view, x: view.x + width * x / 8, y: view.y + height * y / 8 })
            }}>
            {miniScene}
            <rect x={(-view.x - dx) / view.k} y={(-view.y - dy) / view.k} width={vw / view.k} height={vh / view.k}
              fill={colors.allowed} fillOpacity={.08} stroke={colors.allowed} strokeWidth={2} vectorEffect='non-scaling-stroke' />
          </Box>
        </Box>
      </Box>
    </Box>
  )
}
