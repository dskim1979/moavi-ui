'use client'

// MOAVI 자체 지도 — 토폴로지 지도와 vDC 데이터센터 지도가 같이 씀. 바깥 지도 서버가 필요 없어 폐쇄망에서도 나옴
//  기둥 = 데이터센터(높이 = VM 수, 색 = 상태), 파란 점선 = DR 복제, 가는 선 = 센터 연결, 선을 따라 패킷이 오감
//  끌어서 이동, 바퀴·단추·두 번 눌러 확대, 가까운 센터는 묶였다가 확대하면 나뉨
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'

import { Box, Button, ButtonBase, IconButton, Stack, Tooltip, Typography } from '@mui/material'
import { useTheme } from '@mui/material/styles'
import { useLocale } from 'next-intl'

import {
  DETAIL_K, MAX_K, REGIONS, TILT, arcPath, clampView, fitBounds, fitSites, groupNear, inBounds, minK, placeLabels, project, toScreen, worldView, zoomAt,
  type Point, type Size, type View,
} from '@/lib/moavi/map/geo'
import type { MapLink } from '@/lib/moavi/map/links'
import { MAP_COLORS, drawLand, loadLand, type LandData } from './landCanvas'

export type MapTone = 'ok' | 'warn' | 'off'

export interface MapSite {
  id: string
  name: string
  lat: number
  lng: number
  tone: MapTone
  vms: number
  /** 이름 옆 작은 글씨 (예: 'VM 42') */
  note: string
  /** 이름 아래 작은 글씨 (위치 등) */
  sub?: string
  metrics?: Array<{ label: string; pct: number }>
  /** 본사(중심 센터): 센터가 많아도 카드로 보임 */
  main?: boolean
}

const TONES: Record<MapTone, [string, string, string]> = {
  ok: ['#2fc37a', '#1f8a56', '#7be3ae'],
  warn: ['#f0a52e', '#ad7219', '#ffd184'],
  off: ['#ee5555', '#a83434', '#ff9c9c'],
}
const LINKS = { ok: '#58b4ff', error: '#ee5555', paused: '#8a99b8', off: '#ee5555', net: '#5fa8d8' }
const LINK_WORST: Array<MapLink['state']> = ['error', 'off', 'ok', 'paused']
const WORST: MapTone[] = ['off', 'warn', 'ok']
const barColor = (pct: number) => (pct >= 90 ? TONES.off[0] : pct >= 70 ? TONES.warn[0] : TONES.ok[0])

const CARD_W = 188
const PILL_H = 22
const MAX_ROWS = 4
const MANY = 8
const pillWidth = (text: string) => Math.min(210, 36 + [...text].reduce((w, c) => w + (c.charCodeAt(0) > 0x2000 ? 12.5 : 7.8), 0))
const rowHeight = (s: MapSite) => 26 + (s.sub ? 14 : 0) + (s.metrics?.length ?? 0) * 15

/** 선을 따라 오가는 패킷: 가는 것 셋(DR 복제는 크고 밝게), 돌아오는 것 둘. 실제 통신량이 아니라 연결돼 있음을 보이는 움직임 */
function Packets({ d, dur, dr, dark }: { d: string; dur: number; dr: boolean; dark: boolean }) {
  const out = dark ? '#c9ecff' : '#0b74d1', back = dark ? '#8ff0c0' : '#12915a'
  const w = dr ? 13 : 9, h = dr ? 3.6 : 2.6
  const packet = (key: string, color: string, delay: number, reverse: boolean) => (
    <g key={key}>
      <rect x={-w} y={-h * 0.9} width={w * 2} height={h * 1.8} rx={h} fill={color} opacity={0.22} />
      <rect x={-w / 2} y={-h / 2} width={w} height={h} rx={h / 2} fill={color} />
      <animateMotion path={d} dur={`${dur}s`} begin={`-${delay}s`} repeatCount='indefinite' rotate={reverse ? 'auto-reverse' : 'auto'}
        calcMode='linear' keyPoints={reverse ? '1;0' : '0;1'} keyTimes='0;1' />
    </g>
  )

  return (
    <g data-testid='map-packets' style={{ pointerEvents: 'none' }}>
      {[0, 1, 2].map(i => packet(`o${i}`, out, (dur * i) / 3, false))}
      {[0, 1].map(i => packet(`b${i}`, back, dur * (i / 2 + 0.17), true))}
    </g>
  )
}

const FLOW_KEY = 'moavi-map-flow'

interface Props {
  sites: MapSite[]
  links?: MapLink[]
  selectedId?: string | null
  onSelect: (id: string) => void
  /** 화면 안에 작게 들어간 지도는 바퀴로 화면을 내릴 수 있게 끔 */
  wheelZoom?: boolean
  minHeight?: number
  /** 제품 화면 색과 상관없이 어둡게 (관제 화면) */
  dark?: boolean
  /** 새로 경보가 난 센터: 잠시 그곳을 크게 보여 줌. null 이면 처음 모습으로 */
  focusId?: string | null
  children?: ReactNode
}

export default function MoaviGeoMap({ sites, links = [], selectedId = null, onSelect, wheelZoom = true, minHeight = 400, dark, focusId, children }: Props) {
  const ko = useLocale() !== 'en'
  const theme = useTheme()
  const isDark = dark || theme.palette.mode === 'dark'
  const colors = MAP_COLORS[isDark ? 'dark' : 'light']
  const ink = isDark
    ? { text: '#e8eefc', mute: '#93a5cc', card: 'rgba(16,31,69,.95)', line: '#2b4278' }
    : { text: '#14213f', mute: '#566892', card: 'rgba(255,255,255,.96)', line: '#c5d2e8' }

  const boxRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [size, setSize] = useState<Size>({ w: 800, h: minHeight || 400 })
  const [land, setLand] = useState<LandData | null>(null)
  const [failed, setFailed] = useState(false)
  const [moving, setMoving] = useState(false)
  const [hover, setHover] = useState<string | null>(null)
  // 패킷 움직임 켜기·끄기는 이 브라우저에 기억. 처음에는 운영체제의 '움직임 줄이기'를 따름
  const [flowing, setFlowing] = useState(() => {
    try {
      const saved = localStorage.getItem(FLOW_KEY)
      if (saved) return saved === 'on'
    } catch { /* 저장소를 못 쓰면 기본값 */ }

    return !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  })
  const toggleFlow = () => {
    setFlowing(!flowing)
    try { localStorage.setItem(FLOW_KEY, flowing ? 'off' : 'on') } catch { /* 이번 화면에서만 */ }
  }
  // null = 아직 손대지 않음: 센터에 맞춘 처음 모습을 크기에 따라 따라감
  const [moved, setMoved] = useState<View | null>(null)

  useEffect(() => {
    let alive = true
    loadLand().then(d => { if (alive) setLand(d) }, () => { if (alive) setFailed(true) })

    return () => { alive = false }
  }, [])

  useLayoutEffect(() => {
    const el = boxRef.current
    if (!el) return
    const read = () => { if (el.clientWidth > 0 && el.clientHeight > 0) setSize({ w: el.clientWidth, h: el.clientHeight }) }
    read()
    const ro = new ResizeObserver(read)
    ro.observe(el)

    return () => ro.disconnect()
  }, [])

  const home = useMemo(() => fitSites(sites, size), [sites, size])
  const view = useMemo(() => (moved ? clampView(moved, size) : home), [moved, home, size])
  const viewRef = useRef(view)
  const sizeRef = useRef(size)
  useLayoutEffect(() => {
    viewRef.current = view
    sizeRef.current = size
  }, [view, size])

  useLayoutEffect(() => {
    if (land && canvasRef.current) drawLand(canvasRef.current, land, view, size, colors, moving)
  }, [land, view, size, colors, moving])

  // ---- 움직이기
  const anim = useRef(0)
  const stop = useCallback(() => cancelAnimationFrame(anim.current), [])
  useEffect(() => stop, [stop])

  const fly = useCallback((to: View, after?: () => void) => {
    stop()
    const from = viewRef.current
    if (typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setMoved(to)
      after?.()

      return
    }
    const t0 = performance.now()
    setMoving(true)
    const tick = (now: number) => {
      const t = Math.min(1, (now - t0) / 350)
      const e = 1 - (1 - t) ** 3
      setMoved({ cx: from.cx + (to.cx - from.cx) * e, cy: from.cy + (to.cy - from.cy) * e, k: from.k * (to.k / from.k) ** e })
      if (t < 1) anim.current = requestAnimationFrame(tick)
      else {
        setMoving(false)
        after?.()
      }
    }
    anim.current = requestAnimationFrame(tick)
  }, [stop])

  const focused = useRef(false)
  useEffect(() => {
    const site = focusId ? sites.find(s => s.id === focusId) : undefined
    if (site) {
      focused.current = true
      const p = project(site.lat, site.lng)
      fly(clampView({ cx: p.x, cy: p.y, k: Math.max(home.k * 1.9, viewRef.current.k) }, sizeRef.current))
    } else if (focused.current && !focusId) {
      focused.current = false
      fly(home, () => setMoved(null))
    }
    // 자료가 새로 올 때마다 다시 움직이지 않게 focusId 가 바뀔 때만
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusId])

  const zoomBy = useCallback((f: number, at?: Point) => {
    const s = sizeRef.current
    fly(zoomAt(viewRef.current, s, at ?? { x: s.w / 2, y: s.h / 2 }, f))
  }, [fly])

  const local = (e: { clientX: number; clientY: number }): Point => {
    const r = boxRef.current!.getBoundingClientRect()

    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }

  useEffect(() => {
    const el = boxRef.current
    if (!el || !wheelZoom) return
    let idle: ReturnType<typeof setTimeout>
    const onWheel = (e: WheelEvent) => {
      // 이름표 목록 안에서는 목록을 내림
      if ((e.target as HTMLElement).closest?.('[data-map-scroll]')) return
      e.preventDefault()
      stop()
      setMoving(true)
      const next = zoomAt(viewRef.current, sizeRef.current, local(e), Math.exp(-Math.max(-120, Math.min(120, e.deltaY)) * 0.0022))
      viewRef.current = next
      setMoved(next)
      clearTimeout(idle)
      idle = setTimeout(() => setMoving(false), 160)
    }
    el.addEventListener('wheel', onWheel, { passive: false })

    return () => {
      clearTimeout(idle)
      el.removeEventListener('wheel', onWheel)
    }
  }, [wheelZoom, stop])

  const pointers = useRef(new Map<number, Point>())
  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest('button, a')) return
    stop()
    pointers.current.set(e.pointerId, local(e))
    e.currentTarget.setPointerCapture?.(e.pointerId)
    setMoving(true)
  }
  const onPointerMove = (e: React.PointerEvent) => {
    const before = pointers.current.get(e.pointerId)
    if (!before) return
    const now = local(e)
    const v = viewRef.current, s = sizeRef.current
    const other = [...pointers.current].find(([id]) => id !== e.pointerId)?.[1]
    pointers.current.set(e.pointerId, now)
    let next: View
    if (other) {
      const d0 = Math.hypot(before.x - other.x, before.y - other.y), d1 = Math.hypot(now.x - other.x, now.y - other.y)
      next = zoomAt(v, s, { x: (now.x + other.x) / 2, y: (now.y + other.y) / 2 }, d1 / Math.max(1, d0))
    } else next = clampView({ ...v, cx: v.cx - (now.x - before.x) / v.k, cy: v.cy - (now.y - before.y) / v.k / TILT }, s)
    viewRef.current = next
    setMoved(next)
  }
  const onPointerUp = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId)
    if (pointers.current.size === 0) setMoving(false)
  }
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.target !== e.currentTarget) return
    const v = viewRef.current
    const step = 80 / v.k
    const pan: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }
    if (pan[e.key]) setMoved(clampView({ ...v, cx: v.cx + pan[e.key][0], cy: v.cy + pan[e.key][1] }, size))
    else if (e.key === '+' || e.key === '=') zoomBy(1.6)
    else if (e.key === '-') zoomBy(1 / 1.6)
    else return
    e.preventDefault()
  }

  const nameOf = useMemo(() => new Map(sites.map(s => [s.id, s.name])), [sites])

  // ---- 센터 묶기: 가장 크게 봐도 안 갈라지는 것은 한 자리(카드 한 장에 여러 줄), 나머지는 지금 배율에서만 묶음
  const spots = useMemo(() => groupNear(sites.map(s => ({ item: s, p: project(s.lat, s.lng) })), MAX_K, 40), [sites])
  const groups = useMemo(() => groupNear(spots.map(s => ({ item: s, p: s.p })), view.k, 30).map(g => {
    const members = g.items.flatMap(i => i.items)
    const tone = WORST.find(t => members.some(m => m.tone === t)) ?? 'ok'

    return { id: members[0].id, p: g.p, members, tone, many: g.items.length > 1, vms: members.reduce((n, m) => n + m.vms, 0) }
  }), [spots, view.k])

  // 국내 센터가 모두 한 묶음일 때만 '한국 N곳', 일부면 '이름 외 N곳'
  const inKorea = sites.filter(m => inBounds(m.lat, m.lng, REGIONS.korea)).length
  const scale = view.k >= DETAIL_K ? 1 : view.k >= 350 ? 0.75 : 0.6
  const most = Math.max(1, ...groups.map(g => g.vms))
  const hasMain = sites.some(s => s.main)
  const drawn = groups.map(g => {
    const at = toScreen(g.p, view, size)
    const tower = (16 + 36 * Math.sqrt(g.vms / most)) * scale
    const label = g.many
      ? g.members.length === inKorea && g.members.every(m => inBounds(m.lat, m.lng, REGIONS.korea))
        ? (ko ? `한국 ${g.members.length}곳` : `Korea: ${g.members.length} sites`)
        : (ko ? `${g.members[0].name} 외 ${g.members.length - 1}곳` : `${g.members[0].name} +${g.members.length - 1}`)
      : g.members.length > 1
        ? (ko ? `${g.members[0].name} 외 ${g.members.length - 1}개` : `${g.members[0].name} +${g.members.length - 1}`)
        : g.members[0].name

    return { ...g, at, tower, label, chosen: g.members.some(m => m.id === selectedId), on: g.id === hover || g.members.some(m => m.id === selectedId) }
  }).filter(g => g.at.x > -20 && g.at.x < size.w + 20 && g.at.y > -10 && g.at.y < size.h + 60)

  // 많이 보일 때는 이름만. 카드는 가장 큰 센터와 문제 있는 곳·고른 곳만 펼침
  const cards = (g: (typeof drawn)[number]) =>
    view.k >= DETAIL_K && !g.many && (drawn.length <= MANY || g.chosen || g.tone !== 'ok' || g.members.some(m => m.main) || (!hasMain && g.vms === most))
  const places = placeLabels(
    [...drawn].sort((a, b) => Number(b.chosen) - Number(a.chosen) || WORST.indexOf(a.tone) - WORST.indexOf(b.tone) || b.vms - a.vms).map(g => ({
      id: g.id, x: g.at.x, y: g.at.y, tower: g.tower,
      sizes: [
        ...(cards(g) ? [{ w: CARD_W, h: g.members.slice(0, MAX_ROWS).reduce((h, m) => h + rowHeight(m), 10) }] : []),
        { w: pillWidth(g.label), h: PILL_H },
      ],
    })),
    size,
    // 왼쪽 위 지역 단추, 오른쪽 아래 확대 단추, 왼쪽 아래 설명 자리
    [{ x: 0, y: 0, w: 300, h: 44 }, { x: size.w - 48, y: size.h - 116, w: 48, h: 116 }, { x: 0, y: size.h - 34, w: 300, h: 34 }],
  )
  const placeOf = new Map(places.map(p => [p.id, p]))
  // 자리가 없어 이름표를 뺀 센터: 마우스를 올리면 이름만 (다른 이름표 자리는 그대로)
  const bare = drawn.find(g => g.id === hover && !placeOf.has(g.id))
  if (bare) {
    const w = pillWidth(bare.label)
    const x = bare.at.x + 26 + w > size.w ? bare.at.x - 26 - w : bare.at.x + 26
    placeOf.set(bare.id, { id: bare.id, size: 1, rect: { x, y: bare.at.y - bare.tower / 2 - PILL_H / 2, w, h: PILL_H } })
  }

  const pick = (g: (typeof drawn)[number]) => {
    if (g.many) {
      const to = fitSites(g.members, size)
      // 국내 묶음은 한국 전체로. 이미 그만큼 크면 더 확대
      fly(to.k > view.k * 1.3 ? to : zoomAt(view, size, g.at, 2.5))
    } else onSelect(g.members[0].id)
  }

  // 같은 두 자리를 잇는 선은 하나로 (센터가 묶였을 때)
  const siteGroup = new Map(drawn.flatMap(g => g.members.map(m => [m.id, g] as const)))
  const arcMap = new Map<string, { a: Point; b: Point; kind: MapLink['kind']; jobs: number; state: MapLink['state']; names: string[] }>()
  for (const l of links) {
    const a = siteGroup.get(l.from), b = siteGroup.get(l.to)
    if (!a || !b || a === b) continue
    const key = `${l.kind}:${a.id}>${b.id}`
    const arc = arcMap.get(key) ?? { a: a.at, b: b.at, kind: l.kind, jobs: 0, state: l.state, names: [] }
    arc.jobs += l.jobs
    arc.names.push(`${nameOf.get(l.from)} → ${nameOf.get(l.to)}`)
    arc.state = LINK_WORST.find(st => st === arc.state || st === l.state)!
    arcMap.set(key, arc)
  }
  const arcs = [...arcMap].map(([key, l]) => {
    const note = { ok: '', error: ko ? ' · 실패 있음' : ' · failing', paused: ko ? ' · 멈춤' : ' · paused', off: ko ? ' · 끊김' : ' · offline' }[l.state]
    const head = l.kind === 'dr' ? (ko ? 'DR 복제' : 'DR replication') : (ko ? '센터 연결' : 'Site link')
    const jobs = l.kind === 'dr' ? (ko ? ` · 작업 ${l.jobs}개` : ` · ${l.jobs} job(s)`) : ''

    // 한 바퀴 도는 시간은 0.5초 단위로: 확대하는 동안 패킷이 튀지 않게
    return { key, ...l, d: arcPath(l.a, l.b), dur: Math.max(1.5, Math.min(6, Math.round(Math.hypot(l.a.x - l.b.x, l.a.y - l.b.y) / 45) / 2)), title: `${head}: ${l.names.join(', ')}${jobs}${note}` }
  })
  const dokdo = { at: toScreen(project(37.241, 131.867), view, size), ul: toScreen(project(37.5, 130.87), view, size) }

  const hasFlow = arcs.some(l => l.state === 'ok') || drawn.some(g => g.tone === 'off')
  const regionButtons = [
    { label: ko ? '맞춤' : 'Fit', go: () => fly(home, () => setMoved(null)) },
    { label: ko ? '한국' : 'Korea', go: () => fly(fitBounds(REGIONS.korea, size)) },
    { label: ko ? '아시아' : 'Asia', go: () => fly(fitBounds(REGIONS.asia, size)) },
    { label: ko ? '전 세계' : 'World', go: () => fly(worldView(size)) },
  ]

  return (
    <Box
      ref={boxRef}
      role='group'
      aria-label={ko ? '데이터센터 지도' : 'Data center map'}
      tabIndex={0}
      onKeyDown={onKeyDown}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onDoubleClick={e => { if (!(e.target as HTMLElement).closest('button')) zoomBy(2, local(e)) }}
      sx={{
        position: 'relative', width: '100%', height: '100%', minHeight, overflow: 'hidden', userSelect: 'none',
        bgcolor: colors.sea, color: ink.text, cursor: moving ? 'grabbing' : 'grab', touchAction: wheelZoom ? 'none' : 'pan-y',
        '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: -2 },
      }}
    >
      <canvas ref={canvasRef} aria-hidden style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }} />
      {failed && (
        <Typography variant='body2' sx={{ position: 'absolute', top: 52, left: 12, color: ink.mute }}>
          {ko ? '지도 그림을 불러오지 못했습니다. 화면을 새로 고쳐 주세요.' : 'The map drawing could not be loaded. Refresh the page.'}
        </Typography>
      )}

      <svg width={size.w} height={size.h} style={{ position: 'absolute', inset: 0 }}>
        {view.k >= DETAIL_K && (
          <g fontSize={11} fill={ink.mute} textAnchor='middle' style={{ pointerEvents: 'none' }}>
            <path d='M-3,1L0,-4L3,1Z' transform={`translate(${dokdo.at.x},${dokdo.at.y})`} fill={colors.home} stroke={colors.homeEdge} />
            <text x={dokdo.at.x} y={dokdo.at.y + 18}>{ko ? '독도' : 'Dokdo'}</text>
            <text x={dokdo.ul.x} y={dokdo.ul.y + 20}>{ko ? '울릉도' : 'Ulleungdo'}</text>
          </g>
        )}
        {arcs.map(l => (
          <g key={l.key} data-testid='map-link' data-kind={l.kind} data-state={l.state} fill='none' stroke={l.kind === 'net' && l.state === 'ok' ? LINKS.net : LINKS[l.state]}>
            <title>{l.title}</title>
            <path d={l.d} strokeWidth={l.kind === 'dr' ? 5 : 4} strokeOpacity={l.kind === 'dr' ? 0.28 : 0.14} />
            <path d={l.d} strokeWidth={l.kind === 'dr' ? 1.8 : 1.1} strokeOpacity={l.kind === 'dr' ? 1 : 0.6} strokeDasharray={l.kind === 'dr' || l.state === 'off' ? '5 7' : undefined} />
          </g>
        ))}
        {flowing && arcs.filter(l => l.state === 'ok').map(l => <Packets key={l.key} d={l.d} dur={l.dur} dr={l.kind === 'dr'} dark={isDark} />)}
        {[...drawn].sort((a, b) => a.at.y - b.at.y).map(g => {
          const { x, y } = g.at
          const [front, side, top] = TONES[g.tone]
          const r = 11 * scale, t = r / 2, h = g.tower
          const place = placeOf.get(g.id)
          const left = place && place.rect.x < x

          return (
            <g key={g.id} data-testid='map-tower' data-tone={g.tone} style={{ cursor: 'pointer' }}
              onPointerDown={e => e.stopPropagation()} onDoubleClick={e => e.stopPropagation()}
              onPointerEnter={() => setHover(g.id)} onPointerLeave={() => setHover(null)} onClick={() => pick(g)}>
              {place && (
                <path d={`M${x + (left ? -r : r)},${y - h / 2}L${left ? place.rect.x + place.rect.w : place.rect.x},${place.rect.y + place.rect.h / 2}`} stroke={front} fill='none' />
              )}
              {g.tone === 'off' && flowing && [0, 0.8, 1.6].map(d => (
                <ellipse key={d} cx={x} cy={y} rx={r * 2} ry={r} fill={front} fillOpacity={0.08} stroke={front} strokeWidth={2} style={{ pointerEvents: 'none' }}>
                  <animate attributeName='rx' from={r * 2} to={r * 11} dur='2.4s' begin={`-${d}s`} repeatCount='indefinite' />
                  <animate attributeName='ry' from={r} to={r * 5.5} dur='2.4s' begin={`-${d}s`} repeatCount='indefinite' />
                  <animate attributeName='opacity' from='0.9' to='0' dur='2.4s' begin={`-${d}s`} repeatCount='indefinite' />
                </ellipse>
              ))}
              <ellipse cx={x} cy={y} rx={r * 2} ry={r} fill={front} fillOpacity={0.18} stroke={front} strokeOpacity={g.on ? 1 : 0.45} strokeWidth={g.on ? 2 : 1} />
              <path d={`M${x - r},${y}L${x},${y + t}V${y + t - h}L${x - r},${y - h}Z`} fill={front} />
              <path d={`M${x + r},${y}L${x},${y + t}V${y + t - h}L${x + r},${y - h}Z`} fill={side} />
              <path d={`M${x},${y - t - h}L${x + r},${y - h}L${x},${y + t - h}L${x - r},${y - h}Z`} fill={top} />
            </g>
          )
        })}
      </svg>

      {drawn.map(g => {
        const place = placeOf.get(g.id)
        if (!place) return null
        const { x, y, w, h } = place.rect
        const card = h !== PILL_H
        const frame = {
          position: 'absolute', left: Math.round(x), top: Math.round(y), width: w, height: h, zIndex: g.on ? 2 : 1,
          bgcolor: ink.card, color: ink.text, border: '1px solid', borderColor: g.on ? TONES[g.tone][0] : ink.line, borderRadius: '6px',
        } as const
        if (!card) {
          return (
            <ButtonBase key={g.id} onClick={() => pick(g)} onPointerEnter={() => setHover(g.id)} onPointerLeave={() => setHover(null)}
              sx={{ ...frame, px: 2, fontSize: 12, fontWeight: 500, fontFamily: 'inherit', justifyContent: 'flex-start' }}>
              <Box component='span' sx={{ width: 7, height: 7, borderRadius: '50%', bgcolor: TONES[g.tone][0], mr: 1.5, flexShrink: 0 }} />
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{g.label}</span>
            </ButtonBase>
          )
        }

        return (
          <Box key={g.id} data-map-scroll={g.members.length > MAX_ROWS ? '' : undefined}
            onPointerEnter={() => setHover(g.id)} onPointerLeave={() => setHover(null)}
            sx={{ ...frame, overflowY: g.members.length > MAX_ROWS ? 'auto' : 'hidden', py: 1 }}>
            {g.members.map(m => (
              <ButtonBase key={m.id} onClick={() => onSelect(m.id)} aria-pressed={m.id === selectedId}
                sx={{ display: 'block', width: '100%', height: rowHeight(m), px: 2.5, textAlign: 'left', fontFamily: 'inherit', fontSize: 11, color: ink.mute, '&:hover, &.Mui-focusVisible': { bgcolor: 'action.hover' } }}>
                <Stack direction='row' alignItems='center' spacing={1.5} sx={{ height: 24 }}>
                  <Box sx={{ width: 7, height: 7, borderRadius: '50%', bgcolor: TONES[m.tone][0], flexShrink: 0 }} />
                  <Box title={m.name} sx={{ flex: 1, minWidth: 0, color: ink.text, fontSize: 13, fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{m.name}</Box>
                  <span style={{ whiteSpace: 'nowrap' }}>{m.note}</span>
                </Stack>
                {m.sub && <Box title={m.sub} sx={{ height: 14, lineHeight: '14px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{m.sub}</Box>}
                {m.metrics?.map(x2 => (
                  <Stack key={x2.label} direction='row' alignItems='center' spacing={1.5} sx={{ height: 15 }}>
                    <Box sx={{ width: 36, whiteSpace: 'nowrap' }}>{x2.label}</Box>
                    <Box sx={{ flex: 1, height: 5, borderRadius: 1, bgcolor: ink.line, overflow: 'hidden' }}>
                      <Box sx={{ width: `${Math.min(100, x2.pct)}%`, height: '100%', bgcolor: barColor(x2.pct) }} />
                    </Box>
                    <Box sx={{ width: 30, textAlign: 'right', color: ink.text }}>{x2.pct}%</Box>
                  </Stack>
                ))}
              </ButtonBase>
            ))}
          </Box>
        )
      })}

      <Stack direction='row' spacing={1} sx={{ position: 'absolute', top: 8, left: 8, zIndex: 3 }}>
        {regionButtons.map(b => (
          <Button key={b.label} size='small' onClick={b.go}
            sx={{ minWidth: 0, px: 2.5, py: 0.5, fontSize: 12, color: ink.text, bgcolor: ink.card, border: '1px solid', borderColor: ink.line, '&:hover': { bgcolor: ink.line } }}>
            {b.label}
          </Button>
        ))}
      </Stack>
      <Stack spacing={1} sx={{ position: 'absolute', right: 8, bottom: 8, zIndex: 3 }}>
        {hasFlow && (
          <Tooltip placement='left' title={ko ? '센터 사이 움직임 켜기·끄기 (연결 표시이며 실제 통신량은 아님)' : 'Turn the motion between sites on or off (shows the link, not measured traffic)'}>
            <IconButton size='small' aria-label={ko ? '센터 사이 움직임' : 'Motion between sites'} aria-pressed={flowing} onClick={toggleFlow}
              sx={{ width: 30, height: 30, borderRadius: '6px', color: ink.text, bgcolor: ink.card, border: '1px solid', borderColor: flowing ? LINKS.ok : ink.line, '&:hover': { bgcolor: ink.line } }}>
              <i className={flowing ? 'ri-pause-line' : 'ri-play-line'} style={{ fontSize: 16 }} />
            </IconButton>
          </Tooltip>
        )}
        {([['ri-add-line', 1.6, ko ? '확대' : 'Zoom in', view.k >= MAX_K], ['ri-subtract-line', 1 / 1.6, ko ? '축소' : 'Zoom out', view.k <= minK(size) * 1.001]] as const).map(([icon, f, label, end]) => (
          <IconButton key={icon} size='small' aria-label={label} aria-disabled={end} onClick={() => { if (!end) zoomBy(f) }}
            sx={{ width: 30, height: 30, borderRadius: '6px', color: ink.text, opacity: end ? 0.4 : 1, bgcolor: ink.card, border: '1px solid', borderColor: ink.line, '&:hover': { bgcolor: ink.line } }}>
            <i className={icon} style={{ fontSize: 16 }} />
          </IconButton>
        ))}
      </Stack>
      <Stack direction='row' alignItems='center' spacing={2.5} sx={{ position: 'absolute', left: 8, bottom: 8, zIndex: 3, px: 2, py: 0.5, fontSize: 11, color: ink.mute, bgcolor: ink.card, borderRadius: '6px' }}>
        {([['ok', ko ? '정상' : 'OK'], ['warn', ko ? '주의' : 'Warning'], ['off', ko ? '끊김' : 'Offline']] as const).map(([tone, label]) => (
          <Tooltip key={tone} title={tone === 'warn' ? (ko ? '일부 서버가 꺼졌거나 사용률이 80% 이상' : 'A node is down, or usage is 80% or more') : ''}>
            <Stack direction='row' alignItems='center' spacing={1}>
              <Box sx={{ width: 8, height: 8, borderRadius: '2px', bgcolor: TONES[tone][0] }} /><span>{label}</span>
            </Stack>
          </Tooltip>
        ))}
        {arcs.some(l => l.kind === 'dr') && (
          <Stack direction='row' alignItems='center' spacing={1}>
            <Box sx={{ width: 18, borderTop: `2px dashed ${LINKS.ok}` }} /><span>{ko ? 'DR 복제' : 'DR replication'}</span>
          </Stack>
        )}
      </Stack>
      {children}
    </Box>
  )
}
