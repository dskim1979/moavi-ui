// MOAVI 네트워크 구성 — 선 색 범례 (화면 왼쪽 아래 · PNG 내려받기에도 그려 넣음)
//  그림에 실제로 있는 선만 골라 "무엇과 무엇을 잇는 선인지 · 색이 뜻하는 상태"를 보여 줌
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/ipmac/ 로 복사합니다. 수정은 moavi/overlay 에서.
import type { Edge, Node } from '@xyflow/react'

import { KIND_LABEL, KIND_ORDER, type IpMacKind } from './kinds'

export type LegendRow = { key: string; color: string; label: string }

/** PBS 선 — 노드 정상(초록)과 헷갈리지 않게 따로 */
export const PBS_EDGE_COLOR = '#00a3a3'

const STATUS: Record<string, { ko: string; en: string }> = {
  '#4caf50': { ko: '정상', en: 'OK' },
  '#ff9800': { ko: '사용률 높음 (주의)', en: 'High usage (warning)' },
  '#f44336': { ko: '위험 · 응답 없음', en: 'Critical / not responding' },
  '#9e9e9e': { ko: '꺼짐 · 연결 끊김', en: 'Offline / disconnected' },
}

const lc = (c: unknown) => String(c ?? '').toLowerCase()

function kindOfNode(n: Node | undefined): IpMacKind | null {
  const k = (n?.data as any)?.kind
  return typeof k === 'string' && (KIND_ORDER as string[]).includes(k) ? (k as IpMacKind) : null
}

/** 그림에 있는 선을 뜻별로 묶어 범례 줄로 (순서: 연결 → 노드 → VM → 묶음 → PBS) */
export function topoLegend(nodes: Node[], edges: Edge[], en = false): LegendRow[] {
  const byId = new Map(nodes.map(n => [n.id, n]))
  const rows = new Map<string, LegendRow & { rank: number }>()
  const shown = new Map<string, string>() // 소문자 → 원래 표기
  const put = (rank: number, key: string, color: string, label: string) => {
    if (!rows.has(key)) rows.set(key, { key, color: shown.get(color) ?? color, label, rank })
  }
  const L = (ko: string, e: string) => (en ? e : ko)

  for (const e of edges) {
    const s = byId.get(e.source)
    const t = byId.get(e.target)
    if (!s || !t) continue
    const raw = String((e.style as any)?.stroke ?? '')
    const color = lc(raw)
    if (!color) continue
    if (!shown.has(color)) shown.set(color, raw)
    const tt = t.type ?? ''
    const st = STATUS[color]

    if (tt === 'pbsServer') {
      put(90, 'pbs', color, L('PBS 백업 서버 (쓰는 클러스터와 이음)', 'PBS backup server (linked to the cluster using it)'))
    } else if (s.type === 'proxcenter' && tt === 'cluster') {
      put(10, 'conn-pve', color, L('MOAVI ↔ Proxmox VE 클러스터', 'MOAVI ↔ Proxmox VE cluster'))
    } else if (s.type === 'proxcenter') {
      const k = kindOfNode(t)
      if (k) put(10 + KIND_ORDER.indexOf(k), `conn-${k}`, color, L(`MOAVI ↔ ${KIND_LABEL[k]} 연결`, `MOAVI ↔ ${KIND_LABEL[k]} connection`))
    } else if (tt === 'host' || tt === 'moaviHvHost') {
      if (st) put(30 + Object.keys(STATUS).indexOf(color), `host-${color}`, color, L(`노드 ${st.ko}`, `Node ${st.en}`))
      else {
        const k = kindOfNode(t) ?? kindOfNode(s)
        if (k) put(29, `host-${k}`, color, L(`${KIND_LABEL[k]} 호스트 (연결됨)`, `${KIND_LABEL[k]} host (connected)`))
      }
    } else if (tt === 'vm' || tt === 'moaviHvVm') {
      put(50, `vm-${color}`, color, color === '#4caf50' ? L('VM 실행 중', 'VM running') : L('VM 멈춤', 'VM stopped'))
    } else if (tt === 'vmSummary' || tt === 'moaviHvSummary') {
      const lab = color === '#4caf50' ? L('VM 묶음: 절반 넘게 실행', 'VM group: mostly running')
        : color === '#ff9800' ? L('VM 묶음: 일부만 실행', 'VM group: partly running')
        : L('VM 묶음: 모두 멈춤', 'VM group: all stopped')
      put(60, `vms-${color}`, color, lab)
    } else if (tt === 'vlanGroup' || tt === 'vlanContainer') {
      put(70, 'vlan', color, L('VLAN 묶음', 'VLAN group'))
    } else if (tt === 'tagGroup') {
      put(71, 'tag', color, L('태그 묶음', 'Tag group'))
    } else if (tt === 'moaviHvNet') {
      put(72, `net-${color}`, color, L('하이퍼바이저 네트워크', 'Hypervisor network'))
    }
  }
  return [...rows.values()].sort((a, b) => a.rank - b.rank).map(({ rank: _r, ...r }) => r)
}

/** 범례 아래 한 줄 설명 */
export function legendNote(en = false): string {
  return en
    ? 'Moving dashes = online / running · still line = offline / stopped · box border = node health'
    : '움직이는 선 = 켜짐 · 실행 중, 멈춘 선 = 꺼짐 · 멈춤 · 상자 테두리 색 = 노드 상태'
}

export function legendTitle(en = false): string {
  return en ? 'Legend' : '범례'
}

/** PNG 내보내기: 그림을 가리지 않게 그림 아래에 범례 칸을 덧붙임 (pixelRatio 배율 그대로) */
export async function drawLegendOnPng(dataUrl: string, rows: LegendRow[], en = false, ratio = 2): Promise<string> {
  if (!rows.length || typeof document === 'undefined') return dataUrl
  const img = await new Promise<HTMLImageElement>((res, rej) => {
    const i = new Image()
    i.onload = () => res(i)
    i.onerror = rej
    i.src = dataUrl
  })
  const font = '"Pretendard", "Noto Sans KR", system-ui, sans-serif'
  const W = img.width / ratio
  const pad = 16
  const lineH = 20
  const note = legendNote(en)
  // 범례 줄을 가로로 여러 칸에 나눠 놓음
  const probe = document.createElement('canvas').getContext('2d')
  if (!probe) return dataUrl
  probe.font = `12px ${font}`
  const colW = Math.max(...rows.map(r => 40 + probe.measureText(r.label).width)) + 24
  const cols = Math.max(1, Math.min(rows.length, Math.floor((W - pad * 2) / colW)))
  const lines = Math.ceil(rows.length / cols)
  const H = pad + 18 + lines * lineH + 20 + pad
  const c = document.createElement('canvas')
  c.width = img.width
  c.height = img.height + Math.ceil(H * ratio)
  const g = c.getContext('2d')
  if (!g) return dataUrl
  g.fillStyle = '#1e1e2d'
  g.fillRect(0, 0, c.width, c.height)
  g.drawImage(img, 0, 0)
  g.scale(ratio, ratio)
  const y0 = img.height / ratio
  g.strokeStyle = 'rgba(255,255,255,0.15)'
  g.lineWidth = 1
  g.beginPath()
  g.moveTo(pad, y0 + 0.5)
  g.lineTo(W - pad, y0 + 0.5)
  g.stroke()
  g.fillStyle = '#ffffff'
  g.font = `bold 13px ${font}`
  g.fillText(legendTitle(en), pad, y0 + pad + 12)
  g.font = `12px ${font}`
  rows.forEach((r, i) => {
    const x = pad + (i % cols) * colW
    const ly = y0 + pad + 18 + lineH * Math.floor(i / cols) + 14
    g.strokeStyle = r.color
    g.lineWidth = 3
    g.beginPath()
    g.moveTo(x, ly - 4)
    g.lineTo(x + 28, ly - 4)
    g.stroke()
    g.fillStyle = '#e6e6ef'
    g.fillText(r.label, x + 38, ly)
  })
  g.fillStyle = '#a0a3b5'
  g.font = `11px ${font}`
  g.fillText(note, pad, y0 + H - pad)
  return c.toDataURL('image/png')
}
