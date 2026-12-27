// MOAVI 네트워크 구성 — PNG 내보내기용 "문서식 네트워크 구성도" (공공기관·회사 보고서·파워포인트에 붙이는 모양)
//  흰 바탕 · 맨 위 MOAVI · 연결(클러스터)마다 점선 영역 · 안에 서버 아이콘(이름 · IP · VM 수) · 직각 백본 선 · 범례 · 표제란
//  화면 그림을 찍는 것이 아니라 구성도 상자·선 정보로 새로 그림 (SVG → PNG)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/ipmac/ 로 복사합니다. 수정은 moavi/overlay 에서.
import type { Edge, Node } from '@xyflow/react'

import { KIND_COLOR, KIND_LABEL, KIND_ORDER, type IpMacKind } from './kinds'
import { PBS_EDGE_COLOR } from './topoLegend'

export type DocHealth = 'ok' | 'warning' | 'critical' | 'offline' | 'unknown'
export type DocHost = { name: string; ip: string; vmCount: number; running: number | null; health: DocHealth }
export type DocPbs = { name: string; online: boolean }
export type DocZone = { kind: IpMacKind | 'pbs'; name: string; hosts: DocHost[]; pbs: DocPbs[]; offline: boolean }
export type NetDoc = { zones: DocZone[]; totals: { conns: number; hosts: number; vms: number } }

const HOST_LIKE = new Set(['host', 'moaviHvHost', 'moaviHostBox'])

function healthOf(v: unknown): DocHealth {
  const s = String(v ?? '')
  return s === 'ok' || s === 'warning' || s === 'critical' || s === 'offline' ? s : 'unknown'
}

function kindOf(n: Node): IpMacKind {
  const k = (n.data as any)?.kind
  return typeof k === 'string' && (KIND_ORDER as string[]).includes(k) ? (k as IpMacKind) : 'pve'
}

/**
 * 구성도 상자·선 → 문서식 구성도 자료
 *  ips: Proxmox 노드 관리 IP (`<연결 id>|<노드 이름>` → IP). 다른 하이퍼바이저는 상자에 IP 가 있음
 */
export function buildNetDoc(nodes: Node[], edges: Edge[], ips: Map<string, string> = new Map()): NetDoc {
  const byId = new Map(nodes.map(n => [n.id, n]))
  const out = new Map<string, string[]>()
  for (const e of edges) {
    if (!out.has(e.source)) out.set(e.source, [])
    out.get(e.source)!.push(e.target)
  }
  const kids = (id: string) => (out.get(id) ?? []).map(t => byId.get(t)).filter((n): n is Node => !!n)

  const hostOf = (n: Node): DocHost => {
    const d = n.data as any
    if (n.type === 'moaviHostBox') {
      const sel = d.moaviSel?.data ?? {}
      const pve = d.kind === 'pve'
      const vms: any[] = d.vms ?? []
      const running = d.summary ? Number(d.summary.running ?? 0) : vms.length ? vms.filter(v => v.status === 'running').length : null
      return {
        name: String(d.label ?? ''),
        ip: pve ? ips.get(`${d.connId}|${d.nodeName}`) ?? '' : String(sel.ips?.[0] ?? ''),
        vmCount: Number(d.vmCount ?? vms.length ?? 0),
        running,
        health: healthOf(d.health),
      }
    }
    if (n.type === 'host') {
      return { name: String(d.label ?? ''), ip: ips.get(`${d.connectionId}|${d.nodeName}`) ?? '', vmCount: Number(d.vmCount ?? 0), running: null, health: healthOf(d.status) }
    }
    return { name: String(d.label ?? ''), ip: String(d.ips?.[0] ?? ''), vmCount: Number(d.vmCount ?? 0), running: null, health: healthOf(d.health) }
  }
  const pbsOf = (n: Node): DocPbs => ({ name: String((n.data as any)?.label ?? ''), online: (n.data as any)?.status === 'online' })

  const zones: DocZone[] = []
  const loosePbs: DocPbs[] = []
  for (const r of kids('proxcenter')) {
    if (r.type === 'pbsServer') { loosePbs.push(pbsOf(r)); continue }
    const d = r.data as any
    const children = kids(r.id)
    zones.push({
      kind: r.type === 'cluster' ? 'pve' : kindOf(r),
      name: String(d.label ?? ''),
      hosts: children.filter(c => HOST_LIKE.has(c.type ?? '')).map(hostOf).sort((a, b) => a.name.localeCompare(b.name)),
      pbs: children.filter(c => c.type === 'pbsServer').map(pbsOf),
      offline: (r.type === 'cluster' ? d.status : d.health) === 'offline',
    })
  }
  zones.sort((a, b) => (a.kind === 'pbs' ? 99 : KIND_ORDER.indexOf(a.kind)) - (b.kind === 'pbs' ? 99 : KIND_ORDER.indexOf(b.kind)) || a.name.localeCompare(b.name))
  if (loosePbs.length) zones.push({ kind: 'pbs', name: '', hosts: [], pbs: loosePbs, offline: false })

  const hosts = zones.reduce((s, z) => s + z.hosts.length, 0)
  const vms = zones.reduce((s, z) => s + z.hosts.reduce((t, h) => t + h.vmCount, 0), 0)
  return { zones, totals: { conns: zones.filter(z => z.kind !== 'pbs').length, hosts, vms } }
}

// ── 그리기 ──────────────────────────────────────────────────────────
const FONT = "'Malgun Gothic','맑은 고딕','Apple SD Gothic Neo','Noto Sans KR','Noto Sans CJK KR',sans-serif"
const TILE_W = 150
const TILE_H = 92
const PBS_H = 34
const ZPAD = 14
const ZHEAD = 30
const GAP = 28
const MARGIN = 40
const MAX_INNER = 1700

const HEALTH_COLOR: Record<DocHealth, string> = { ok: '#2e7d32', warning: '#ef6c00', critical: '#c62828', offline: '#757575', unknown: '#9e9e9e' }

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const cut = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + '…' : s)
const tint = (hex: string) => `${hex}12`

type Placed = { z: DocZone; x: number; y: number; w: number; h: number; cols: number }

function zoneSize(z: DocZone): { w: number; h: number; cols: number } {
  const cols = Math.max(1, Math.min(4, z.hosts.length || 1))
  const rows = Math.ceil(z.hosts.length / cols)
  const pbsCols = Math.max(1, Math.min(cols, z.pbs.length))
  const pbsRows = z.pbs.length ? Math.ceil(z.pbs.length / pbsCols) : 0
  const w = Math.max(230, cols * TILE_W + ZPAD * 2)
  const h = ZHEAD + rows * TILE_H + pbsRows * (PBS_H + 10) + ZPAD
  return { w, h: Math.max(h, ZHEAD + 50), cols }
}

function serverIcon(x: number, y: number, health: DocHealth): string {
  // 랙 서버 아이콘 (44×34) + 상태 점
  const lines = [9, 17, 25].map(dy => `<line x1="${x + 6}" y1="${y + dy}" x2="${x + 30}" y2="${y + dy}" stroke="#8a8a8a" stroke-width="1.2"/>`).join('')
  const leds = [9, 17, 25].map(dy => `<circle cx="${x + 37}" cy="${y + dy}" r="1.6" fill="#66bb6a"/>`).join('')
  return `<rect x="${x}" y="${y}" width="44" height="34" rx="3" fill="#f5f6f8" stroke="#55595f" stroke-width="1.2"/>${lines}${leds}`
    + `<circle cx="${x + 44}" cy="${y}" r="5" fill="${HEALTH_COLOR[health]}" stroke="#fff" stroke-width="1.5"/>`
}

export type NetDocText = {
  title: string; date: string; source: string; legend: string; scale: string; docName: string; made: string
  mgmt: string; backup: string; zone: string; server: string; state: string; ok: string; warn: string; crit: string; off: string
  vm: (n: number, run: number | null) => string; noHost: string; pbsZone: string; pbs: string; scaleText: (c: number, h: number, v: number) => string
}

export function netDocText(en = false, version = ''): NetDocText {
  return en ? {
    title: 'MOAVI network diagram', date: 'Date', source: 'Source', legend: 'Legend', scale: 'Scale', docName: 'Document',
    made: `MOAVI ${version} (generated)`.replace('  ', ' '),
    mgmt: 'Management link (MOAVI ↔ hypervisor)', backup: 'Backup (PBS)', zone: 'Area (cluster / connection)', server: 'Server (node)',
    state: 'Status', ok: 'OK', warn: 'Warning', crit: 'Critical', off: 'Offline',
    vm: (n, r) => (r === null ? `VM ${n}` : `VM ${n} · running ${r}`), pbsZone: 'PBS not used by any cluster', noHost: 'No node information', pbs: 'PBS',
    scaleText: (c, h, v) => `Connections ${c} · nodes ${h} · VMs ${v}`,
  } : {
    title: 'MOAVI 네트워크 구성도', date: '작성일', source: '출처', legend: '범례', scale: '규모', docName: '문서명',
    made: `MOAVI ${version} 자동 생성`.replace('  ', ' '),
    mgmt: '관리 연결 (MOAVI ↔ 하이퍼바이저)', backup: '백업 (PBS)', zone: '영역 (클러스터 · 연결)', server: '서버 (노드)',
    state: '상태', ok: '정상', warn: '주의', crit: '위험', off: '꺼짐',
    vm: (n, r) => (r === null ? `VM ${n}` : `VM ${n} · 실행 ${r}`), pbsZone: '클러스터가 쓰지 않는 PBS', noHost: '노드 정보 없음', pbs: 'PBS',
    scaleText: (c, h, v) => `연결 ${c} · 노드 ${h} · VM ${v}`,
  }
}

/** 문서식 구성도 SVG (width·height 는 px) */
export function netDocSvg(doc: NetDoc, opt: { date: string; version?: string; en?: boolean; moaviSub?: string }): { svg: string; width: number; height: number } {
  const T = netDocText(!!opt.en, opt.version ?? '')
  const sized = doc.zones.map(z => ({ z, ...zoneSize(z) }))

  // 영역을 줄로 나눠 놓음 (한 줄 최대 MAX_INNER)
  const rows: (typeof sized)[] = []
  let cur: typeof sized = []
  let curW = 0
  for (const s of sized) {
    if (cur.length && curW + GAP + s.w > MAX_INNER) { rows.push(cur); cur = []; curW = 0 }
    curW += (cur.length ? GAP : 0) + s.w
    cur.push(s)
  }
  if (cur.length) rows.push(cur)
  const rowW = rows.map(r => r.reduce((a, s) => a + s.w, 0) + GAP * (r.length - 1))
  const inner = Math.max(1100, ...rowW, 0)
  const W = inner + MARGIN * 2 + 30

  const titleH = 64
  const moaviY = titleH + 30
  const moaviH = 58
  let y = moaviY + moaviH + 60
  const placed: Placed[] = []
  const busY: number[] = []
  rows.forEach((r, i) => {
    const h = Math.max(...r.map(s => s.h))
    busY.push(y - 26)
    let x = MARGIN + 30 + (inner - rowW[i]) / 2
    for (const s of r) {
      placed.push({ z: s.z, x, y, w: s.w, h: s.h, cols: s.cols })
      x += s.w + GAP
    }
    y += h + 56
  })
  const legendY = y - 20
  const footH = 120
  const H = legendY + footH + MARGIN

  const p: string[] = []
  p.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="${FONT}">`)
  p.push(`<rect width="${W}" height="${H}" fill="#ffffff"/>`)
  p.push(`<rect x="16" y="16" width="${W - 32}" height="${H - 32}" fill="none" stroke="#222" stroke-width="1.5"/>`)
  // 제목 줄
  p.push(`<text x="${MARGIN}" y="${16 + 34}" font-size="22" font-weight="700" fill="#111">${esc(T.title)}</text>`)
  p.push(`<text x="${W - MARGIN}" y="${16 + 34}" font-size="13" fill="#555" text-anchor="end">${esc(`${T.date} ${opt.date}`)}</text>`)
  p.push(`<line x1="16" y1="${titleH + 8}" x2="${W - 16}" y2="${titleH + 8}" stroke="#222" stroke-width="1.2"/>`)

  // MOAVI
  const mx = W / 2
  p.push(`<rect x="${mx - 110}" y="${moaviY}" width="220" height="${moaviH}" rx="6" fill="#eef4ff" stroke="#1668E3" stroke-width="1.8"/>`)
  p.push(`<text x="${mx}" y="${moaviY + 25}" font-size="16" font-weight="700" fill="#0c3c8c" text-anchor="middle">MOAVI</text>`)
  p.push(`<text x="${mx}" y="${moaviY + 45}" font-size="12" fill="#345" text-anchor="middle">${esc(opt.moaviSub ?? T.scaleText(doc.totals.conns, doc.totals.hosts, doc.totals.vms))}</text>`)

  // 백본: MOAVI 아래 → 왼쪽 간선 → 줄마다 버스 → 영역 위 가운데
  const trunkX = MARGIN + 6
  const LINE = 'stroke="#3a3f47" stroke-width="1.6" fill="none"'
  if (placed.length) {
    // 첫 줄: MOAVI 에서 곧게 내려와 버스. 줄이 여럿이면 버스를 왼쪽 간선까지 늘려 아래 줄 버스로
    const many = rows.length > 1
    p.push(`<path d="M${mx} ${moaviY + moaviH} V${busY[0]}" ${LINE}/>`)
    rows.forEach((r, i) => {
      const zs = placed.filter(pl => r.some(s => s.z === pl.z))
      const cs = zs.map(z => z.x + z.w / 2)
      const left = Math.min(...cs, i === 0 ? mx : Infinity, many ? trunkX : Infinity)
      const right = Math.max(...cs, i === 0 ? mx : -Infinity)
      p.push(`<path d="M${left} ${busY[i]} H${right}" ${LINE}/>`)
      for (const z of zs) {
        const dash = z.z.kind === 'pbs' ? ` stroke-dasharray="6 4"` : ''
        const col = z.z.kind === 'pbs' ? `stroke="${PBS_EDGE_COLOR}" stroke-width="1.6" fill="none"` : LINE
        p.push(`<path d="M${z.x + z.w / 2} ${busY[i]} V${z.y}" ${col}${dash}/>`)
        p.push(`<circle cx="${z.x + z.w / 2}" cy="${busY[i]}" r="3" fill="#3a3f47"/>`)
      }
    })
    if (many) p.push(`<path d="M${trunkX} ${busY[0]} V${busY[busY.length - 1]}" ${LINE}/>`)
  }

  // 영역
  for (const pl of placed) {
    const z = pl.z
    const color = z.kind === 'pbs' ? PBS_EDGE_COLOR : KIND_COLOR[z.kind]
    p.push(`<rect x="${pl.x}" y="${pl.y}" width="${pl.w}" height="${pl.h}" rx="4" fill="${tint(color)}" stroke="${color}" stroke-width="1.6" stroke-dasharray="7 4"/>`)
    const head = z.kind === 'pbs' ? T.pbsZone : `${KIND_LABEL[z.kind]} · ${z.name}`
    p.push(`<rect x="${pl.x}" y="${pl.y}" width="${pl.w}" height="24" rx="4" fill="${color}"/>`)
    p.push(`<text x="${pl.x + 10}" y="${pl.y + 16.5}" font-size="12.5" font-weight="700" fill="#ffffff">${esc(cut(head, Math.floor(pl.w / 7.5)))}${z.offline ? ` (${esc(T.off)})` : ''}</text>`)
    z.hosts.forEach((h, i) => {
      const tx = pl.x + ZPAD + (i % pl.cols) * TILE_W
      const ty = pl.y + ZHEAD + Math.floor(i / pl.cols) * TILE_H
      const cx = tx + TILE_W / 2
      p.push(serverIcon(cx - 22, ty + 6, h.health))
      p.push(`<text x="${cx}" y="${ty + 56}" font-size="12" font-weight="700" fill="#111" text-anchor="middle">${esc(cut(h.name, 20))}</text>`)
      if (h.ip) p.push(`<text x="${cx}" y="${ty + 70}" font-size="11" fill="#333" text-anchor="middle">${esc(h.ip)}</text>`)
      p.push(`<text x="${cx}" y="${ty + (h.ip ? 84 : 70)}" font-size="10.5" fill="#666" text-anchor="middle">${esc(T.vm(h.vmCount, h.running))}</text>`)
    })
    if (!z.hosts.length && !z.pbs.length) p.push(`<text x="${pl.x + pl.w / 2}" y="${pl.y + ZHEAD + 24}" font-size="11.5" fill="#777" text-anchor="middle">${esc(T.noHost)}</text>`)
    const rowsUsed = Math.ceil(z.hosts.length / pl.cols)
    const pbsCols = Math.max(1, Math.min(pl.cols, z.pbs.length))
    const pbsW = (pl.w - ZPAD * 2 - (pbsCols - 1) * 10) / pbsCols
    z.pbs.forEach((b, i) => {
      const bx = pl.x + ZPAD + (i % pbsCols) * (pbsW + 10)
      const by = pl.y + ZHEAD + rowsUsed * TILE_H + Math.floor(i / pbsCols) * (PBS_H + 10) + 4
      if (z.kind !== 'pbs' && rowsUsed) p.push(`<line x1="${bx + pbsW / 2}" y1="${by}" x2="${bx + pbsW / 2}" y2="${by - 10}" stroke="${PBS_EDGE_COLOR}" stroke-width="1.4" stroke-dasharray="4 3"/>`)
      p.push(`<rect x="${bx}" y="${by}" width="${pbsW}" height="${PBS_H}" rx="3" fill="#effaf9" stroke="${PBS_EDGE_COLOR}" stroke-width="1.3"/>`)
      p.push(`<rect x="${bx + 8}" y="${by + 9}" width="16" height="16" rx="2" fill="none" stroke="${PBS_EDGE_COLOR}" stroke-width="1.3"/><line x1="${bx + 8}" y1="${by + 17}" x2="${bx + 24}" y2="${by + 17}" stroke="${PBS_EDGE_COLOR}"/>`)
      p.push(`<text x="${bx + 32}" y="${by + 21}" font-size="11.5" fill="#044" >${esc(cut(`${T.pbs} · ${b.name}`, Math.floor((pbsW - 40) / 6.5)))}${b.online ? '' : ` (${esc(T.off)})`}</text>`)
    })
  }

  // 범례 (왼쪽 아래)
  const ly = legendY
  const lw = 560
  p.push(`<rect x="${MARGIN}" y="${ly}" width="${lw}" height="${footH}" fill="#fff" stroke="#222" stroke-width="1.2"/>`)
  p.push(`<text x="${MARGIN + 12}" y="${ly + 22}" font-size="13" font-weight="700" fill="#111">${esc(T.legend)}</text>`)
  const L = (i: number) => ly + 44 + i * 22
  p.push(`<line x1="${MARGIN + 14}" y1="${L(0) - 4}" x2="${MARGIN + 48}" y2="${L(0) - 4}" ${LINE}/><text x="${MARGIN + 56}" y="${L(0)}" font-size="11.5" fill="#222">${esc(T.mgmt)}</text>`)
  p.push(`<line x1="${MARGIN + 14}" y1="${L(1) - 4}" x2="${MARGIN + 48}" y2="${L(1) - 4}" stroke="${PBS_EDGE_COLOR}" stroke-width="1.6" stroke-dasharray="6 4"/><text x="${MARGIN + 56}" y="${L(1)}" font-size="11.5" fill="#222">${esc(T.backup)}</text>`)
  p.push(`<rect x="${MARGIN + 14}" y="${L(2) - 12}" width="34" height="14" fill="none" stroke="#555" stroke-dasharray="5 3"/><text x="${MARGIN + 56}" y="${L(2)}" font-size="11.5" fill="#222">${esc(T.zone)}</text>`)
  // 오른쪽 칸: 서버 · 상태 · 하이퍼바이저 색
  const rx = MARGIN + 320
  p.push(`<rect x="${rx}" y="${L(0) - 13}" width="20" height="15" rx="2" fill="#f5f6f8" stroke="#55595f"/><text x="${rx + 28}" y="${L(0)}" font-size="11.5" fill="#222">${esc(T.server)}</text>`)
  const st: [DocHealth, string][] = [['ok', T.ok], ['warning', T.warn], ['critical', T.crit], ['offline', T.off]]
  let sx = rx
  p.push(`<text x="${rx}" y="${L(1)}" font-size="11.5" fill="#222">${esc(T.state)}</text>`)
  sx = rx + 36
  for (const [h, lab] of st) {
    p.push(`<circle cx="${sx + 5}" cy="${L(1) - 4}" r="5" fill="${HEALTH_COLOR[h]}"/><text x="${sx + 14}" y="${L(1)}" font-size="11" fill="#222">${esc(lab)}</text>`)
    sx += 14 + lab.length * (opt.en ? 6.5 : 11.5) + 10
  }
  const kinds = KIND_ORDER.filter(k => doc.zones.some(z => z.kind === k))
  let kx = MARGIN + 14
  for (const k of kinds) {
    p.push(`<rect x="${kx}" y="${L(3) - 11}" width="12" height="12" fill="${KIND_COLOR[k]}"/><text x="${kx + 17}" y="${L(3)}" font-size="11" fill="#222">${esc(KIND_LABEL[k])}</text>`)
    kx += 17 + KIND_LABEL[k].length * 6.6 + 14
  }

  // 표제란 (오른쪽 아래)
  const tw = 420
  const tx = W - MARGIN - tw
  const rowsT: [string, string][] = [
    [T.docName, T.title], [T.date, opt.date], [T.source, T.made], [T.scale, T.scaleText(doc.totals.conns, doc.totals.hosts, doc.totals.vms)],
  ]
  const rh = footH / rowsT.length
  p.push(`<rect x="${tx}" y="${ly}" width="${tw}" height="${footH}" fill="#fff" stroke="#222" stroke-width="1.2"/>`)
  p.push(`<line x1="${tx + 90}" y1="${ly}" x2="${tx + 90}" y2="${ly + footH}" stroke="#222"/>`)
  rowsT.forEach(([k, v], i) => {
    if (i) p.push(`<line x1="${tx}" y1="${ly + rh * i}" x2="${tx + tw}" y2="${ly + rh * i}" stroke="#222"/>`)
    p.push(`<rect x="${tx + 0.6}" y="${ly + rh * i + 0.6}" width="89" height="${rh - 1.2}" fill="#f1f3f6"/>`)
    p.push(`<text x="${tx + 45}" y="${ly + rh * i + rh / 2 + 4}" font-size="12" font-weight="700" fill="#222" text-anchor="middle">${esc(k)}</text>`)
    p.push(`<text x="${tx + 102}" y="${ly + rh * i + rh / 2 + 4}" font-size="12" fill="#222">${esc(v)}</text>`)
  })

  p.push('</svg>')
  return { svg: p.join(''), width: W, height: H }
}

/** SVG → PNG (data URL). scale 2 = 파워포인트에서 키워도 선명하게 */
export async function svgToPng(svg: string, width: number, height: number, scale = 2): Promise<string> {
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }))
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => {
      const i = new Image()
      i.onload = () => res(i)
      i.onerror = rej
      i.src = url
    })
    const c = document.createElement('canvas')
    c.width = Math.round(width * scale)
    c.height = Math.round(height * scale)
    const g = c.getContext('2d')
    if (!g) throw new Error('canvas')
    g.fillStyle = '#ffffff'
    g.fillRect(0, 0, c.width, c.height)
    g.drawImage(img, 0, 0, c.width, c.height)
    return c.toDataURL('image/png')
  } finally {
    URL.revokeObjectURL(url)
  }
}

/** 화면 구성도 → 문서식 PNG 내려받기. Proxmox 노드 IP 는 인벤토리에서 (실패해도 IP 없이 그림) */
export async function exportNetDocPng(nodes: Node[], edges: Edge[], en = false): Promise<void> {
  const ips = new Map<string, string>()
  try {
    const res = await fetch('/api/v1/inventory', { cache: 'no-store' })
    const inv = (await res.json().catch(() => null))?.data
    for (const c of inv?.clusters ?? []) for (const n of c.nodes ?? []) {
      const ip = n.ip || n.ips?.[0]
      if (ip) ips.set(`${c.id}|${n.node}`, String(ip))
    }
  } catch { /* IP 없이 */ }
  const d = new Date()
  const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  const version = (process.env.NEXT_PUBLIC_APP_VERSION || '').split('-')[0]
  const { svg, width, height } = netDocSvg(buildNetDoc(nodes, edges, ips), { date, version, en })
  const png = await svgToPng(svg, width, height, 2)
  const a = document.createElement('a')
  a.download = `${en ? 'MOAVI-network-diagram' : 'MOAVI-네트워크구성도'}-${date.replace(/-/g, '')}.png`
  a.href = png
  a.click()
}
