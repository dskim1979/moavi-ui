'use client'

// MOAVI 흐름 한눈에 — 영역(그룹)마다 VM, 그 사이 실제 통신이 점으로 움직임
//  허용(초록)은 끝까지 가고, 차단(빨강)은 가운데 ✕ 에서 멈춤, 보호 안 됨(주황: 정책을 켜면 막힐 흐름)은 끝까지 감
//  꾸밈은 줄임: 제품 테마 색, 얇은 실선과 작은 점, 무채색 이름표 (빛 효과 · 배경 무늬 · 기호 없음)
//  그림은 내용만큼 커짐: 영역당 VM 6대까지 (+N 을 누르면 그 영역을 모두 펼침 · 다시 누르면 접음), 영역 · 선이 아주 많으면 다른 영역 · "선 N개 더"
//  마우스를 올리면(또는 키보드로 고르면) 그 선 · VM · 영역에 닿는 흐름만 진하게 + 상세 카드, 오른쪽 목록 줄도 같이 밝힘
//  움직임 줄이기(prefers-reduced-motion)를 켰거나 멈춤을 누르면 점이 멈춘 그림
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/enterprise/network/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useId, useMemo, useState } from 'react'

import { useLocale } from 'next-intl'

import { Box, Button, IconButton, Tab, Tabs, Tooltip, Typography, alpha, useMediaQuery, useTheme } from '@mui/material'

import { EDGE_CARD_TOOLTIP } from '@/app/(dashboard)/automation/network/components/microseg/FlowEdge'
import { EDGE_COLORS, type FlowFilters, type MapInput } from '@/app/(dashboard)/automation/network/components/microseg/zoneGraph'

import { placeLabel, textWidth, type Box as LabelBox, type Pt } from './mapLabels'
import { PULSE_LIMITS, PULSE_UNZONED, buildFlowPulse, type PulseEnd, type PulseKind, type PulseLink, type PulseModel, type PulsePeer, type PulseZone } from './flowPulse'

const TEXT = {
  ko: {
    title: '흐름 한눈에', empty: '그릴 영역이 없습니다. 영역을 만들고 VM 을 넣으면 실제 통신 흐름이 여기에 보입니다.',
    noFlow: '아직 허용 규칙도, 관찰된 흐름도 없습니다.', loadingVms: 'VM 을 읽는 중',
    external: '알 수 없음 / 외부', outside: '영역 밖', others: (n: number) => `다른 영역 ${n}개`, othersShort: '다른 영역', more: (n: number) => `+${n} 펼치기`, fold: '접기', ports: (n: number) => `포트 ${n}개`, byVm: 'VM 단위로 보기',
    kind: { allowed: '허용됨', blocked: '차단됨', unprotected: '보호되지 않음' } as Record<PulseKind, string>,
    kindHint: { allowed: '허용 규칙 — 끝까지 갑니다', blocked: '방화벽이 막은 흐름', unprotected: '관찰된 흐름 — 규칙이 없어 정책을 켜면 막힙니다' } as Record<PulseKind, string>,
    hits: (n: number) => `${n.toLocaleString()}회 관찰`, rules: 'VM 별 규칙', unzoned: '영역 없는 게스트', unzonedHint: '어느 영역에도 들지 않은 켜진 VM — 마이크로세그멘테이션 규칙이 적용되지 않습니다', noZoneRule: '영역에 없어 규칙이 적용되지 않습니다', decide: '막힌 흐름에서 결정하기', zoneState: { allowed: '허용 흐름만 있음', blocked: '막힌 흐름 있음', unprotected: '규칙 없는 흐름 있음' } as Record<PulseKind, string>, detail: '선택한 흐름', close: '선택 풀기', services: '서비스', blockedBadge: (n: number) => `차단 ${n}`, zoomIn: '확대', zoomOut: '축소', fit: '화면에 맞춤', from: '출발', to: '도착', foldedNote: '흐름이 많아 VM 사이 선을 영역 단위로 묶었습니다. 영역의 펼치기를 누르면 그 영역은 VM 단위로 보입니다.', flowList: '흐름 목록', noFlowShown: '고른 판정의 흐름이 없습니다', filterHint: '눌러서 이 판정만 보기 · 다시 누르면 모두', legend: { allowed: '허용됨', blocked: '차단됨 (✕ 에서 멈춤)', unprotected: '보호되지 않음 (규칙 없음)' } as Record<PulseKind, string>, vmCount: (n: number) => `구성원 ${n}개`, flows: (n: number) => `흐름 ${n}개`, noRules: '규칙 없음 — 들어오는 흐름은 모두 막힙니다',
    moreLinks: (n: number) => `선 ${n}개 더 — 개요의 다른 보기나 관찰 탭에서 모두 볼 수 있습니다`, moreRules: (n: number) => `VM ${n}대 더`,
    moreEntries: (n: number) => `외 ${n}개`, pause: '움직임 멈춤', play: '움직임 다시', still: '움직임 줄이기 설정이 켜져 있어 멈춘 그림으로 보여 줍니다',
    region: '영역 사이 통신 흐름 그림', zoneHint: '누르면 영역 상세',
  },
  en: {
    title: 'Flows at a glance', empty: 'No zone to draw. Create zones and add VMs: their real traffic shows here.',
    noFlow: 'No allowed rule and no observed flow yet.', loadingVms: 'Reading VMs',
    external: 'Unknown / external', outside: 'Outside zones', others: (n: number) => `${n} other zones`, othersShort: 'Other zones', more: (n: number) => `+${n} — show all`, fold: 'Show fewer', ports: (n: number) => `${n} ports`, byVm: 'Show per VM',
    kind: { allowed: 'Allowed', blocked: 'Blocked', unprotected: 'Unprotected' } as Record<PulseKind, string>,
    kindHint: { allowed: 'Allowed rule — goes through', blocked: 'Dropped by the firewall', unprotected: 'Observed, no rule: blocked once enforced' } as Record<PulseKind, string>,
    hits: (n: number) => `seen ${n.toLocaleString()} times`, rules: 'Rules per VM', unzoned: 'Guests in no zone', unzonedHint: 'Running VMs in no zone: no micro-segmentation rule applies to them', noZoneRule: 'In no zone: no rule applies', decide: 'Decide in Blocked flows', zoneState: { allowed: 'Allowed flows only', blocked: 'Has blocked flows', unprotected: 'Has flows with no rule' } as Record<PulseKind, string>, detail: 'Selected flow', close: 'Clear selection', services: 'Services', blockedBadge: (n: number) => `${n} blocked`, zoomIn: 'Zoom in', zoomOut: 'Zoom out', fit: 'Fit to view', from: 'From', to: 'To', foldedNote: 'Many flows: lines between VMs are grouped per zone. Expand a zone to see its VMs one by one.', flowList: 'Flows', noFlowShown: 'No flow of the verdicts picked', filterHint: 'Click to show this verdict only · again for all', legend: { allowed: 'Allowed', blocked: 'Blocked (stops at ✕)', unprotected: 'Unprotected (no rule)' } as Record<PulseKind, string>, vmCount: (n: number) => `${n} members`, flows: (n: number) => `${n} flows`, noRules: 'No rule — every inbound flow is blocked',
    moreLinks: (n: number) => `${n} more lines — see the other views or the Observation tab`, moreRules: (n: number) => `${n} more VMs`,
    moreEntries: (n: number) => `+${n} more`, pause: 'Pause motion', play: 'Resume motion', still: 'Reduced motion is on: the picture is still',
    region: 'Traffic between zones', zoneHint: 'Click for the zone',
  },
}
type Text = (typeof TEXT)['ko']

// 그림 크기 — 영역 · VM 줄 수만큼 늘어남 (영역당 기본 6대, +N 을 누르면 그 영역을 펼침)
const COL_WIDE = 310
/** 영역이 많으면 칸을 좁혀 한 화면에 (글자가 너무 작아지지 않게) */
const COL_TIGHT = 240
const BOX_W = 156
const TOP = 80
const HEAD = 52
const VM_H = 36
const VM_GAP = 6
const SIDE_W = 120
const SIDE_GAP = 130


type Seg = { p0: Pt; p1: Pt; p2: Pt; p3: Pt }
const cubicAt = (s: Seg, t: number): Pt => {
  const u = 1 - t
  return {
    x: u ** 3 * s.p0.x + 3 * u * u * t * s.p1.x + 3 * u * t * t * s.p2.x + t ** 3 * s.p3.x,
    y: u ** 3 * s.p0.y + 3 * u * u * t * s.p1.y + 3 * u * t * t * s.p2.y + t ** 3 * s.p3.y,
  }
}
/** 곡선을 t 에서 둘로 (차단 흐름: ✕ 앞은 빨간 실선, 뒤는 흐린 점선) */
export function splitSeg(s: Seg, t: number): [Seg, Seg] {
  const lerp = (a: Pt, b: Pt) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t })
  const a = lerp(s.p0, s.p1), b = lerp(s.p1, s.p2), c = lerp(s.p2, s.p3)
  const d = lerp(a, b), e = lerp(b, c), m = lerp(d, e)
  return [{ p0: s.p0, p1: a, p2: d, p3: m }, { p0: m, p1: e, p2: c, p3: s.p3 }]
}
/** 글자 폭에 맞춰 자름 (한글 · 영문 섞여도) */
const fitText = (t: string, size: number, maxW: number) => {
  if (textWidth(t, size) <= maxW) return t
  let n = t.length
  while (n > 1 && textWidth(`${t.slice(0, n)}…`, size) > maxW) n--
  return `${t.slice(0, n)}…`
}
const pathOf = (s: Seg) => `M${s.p0.x.toFixed(1)},${s.p0.y.toFixed(1)} C${s.p1.x.toFixed(1)},${s.p1.y.toFixed(1)} ${s.p2.x.toFixed(1)},${s.p2.y.toFixed(1)} ${s.p3.x.toFixed(1)},${s.p3.y.toFixed(1)}`

/** 그림 배치 (화면과 분리, 시험 대상): 상자 자리 · 선 모양 · 글자 자리 */
export function pulseLayout(model: PulseModel, labelWords: { blocked: string; ports: (n: number) => string } = { blocked: '차단', ports: n => `포트 ${n}개` }) {
  // 영역 없는 게스트 카드는 왼쪽 열(알 수 없음 / 외부 아래)에 — 다른 영역으로 가는 선이 그 위를 넘지 않게
  const regular = model.zones.filter(z => !z.unzoned)
  const unz = model.zones.find(z => z.unzoned)
  const rows = (z: PulseZone) => Math.max(1, z.vms.length + (z.more || model.expandable.includes(z.id) ? 1 : 0))
  const rowsMax = Math.max(1, ...regular.map(rows))
  const boxH = HEAD + rowsMax * (VM_H + VM_GAP) + 6
  const COL = regular.length > 4 ? COL_TIGHT : COL_WIDE
  const leftW = unz ? BOX_W : model.external ? SIDE_W : 0
  const left = leftW ? 20 + leftW + SIDE_GAP : 30
  const externalX = 20 + (leftW - SIDE_W) / 2
  const zoneX = new Map(regular.map((z, i) => [z.id, left + i * COL]))
  if (unz) zoneX.set(unz.id, 20)
  const othersX = left + regular.length * COL
  const hasOthers = model.links.some(l => l.from.kind === 'others' || l.to.kind === 'others')
  const outsideX = othersX + (hasOthers ? COL : 0) - COL + BOX_W + SIDE_GAP - 20
  const width = model.outside ? outsideX + 20 + SIDE_W + 20 : othersX + (hasOthers ? COL : 0) - COL + BOX_W + 30
  // 영역마다 제 높이 (VM 이 적은 영역은 짧게) — 영역 단위 선은 모두 같은 높이(첫 두 줄 사이)로
  const zoneH = new Map(model.zones.map(z => [z.id, HEAD + rows(z) * (VM_H + VM_GAP) + 6]))
  const midY = TOP + HEAD + Math.min(VM_H + VM_GAP / 2, (boxH - HEAD) / 2)
  const zoneTop = new Map(model.zones.map(z => [z.id, z.unzoned && model.external ? midY + 26 + 34 : TOP]))
  const vmY = (zoneId: string, key: string) => {
    const i = model.zones.find(z => z.id === zoneId)?.vms.findIndex(v => v.key === key) ?? -1
    return i < 0 ? null : (zoneTop.get(zoneId) ?? TOP) + HEAD + i * (VM_H + VM_GAP) + VM_H / 2
  }
  // 끝마다 { 가로 시작, 가로 끝, 세로 } — 상자 왼쪽 · 오른쪽 가장자리, 열 번호(앞 · 뒤 판단)
  const endBox = (e: PulseEnd) => {
    if (e.kind === 'external') return { col: -1, x0: externalX, x1: externalX + SIDE_W, y: midY, top: midY - 26, bottom: midY + 26 }
    if (e.kind === 'outside') return { col: 1e3, x0: outsideX + 20, x1: outsideX + 20 + SIDE_W, y: midY, top: midY - 26, bottom: midY + 26 }
    if (e.kind === 'others') return { col: regular.length, x0: othersX, x1: othersX + BOX_W, y: midY, top: TOP, bottom: TOP + boxH }
    const x = zoneX.get(e.zone!) ?? othersX
    const top = zoneTop.get(e.zone!) ?? TOP
    const y = (e.vm && vmY(e.zone!, e.vm)) || midY - TOP + top
    const col = e.zone === unz?.id ? -1 : regular.findIndex(z => z.id === e.zone)
    return { col, x0: x, x1: x + BOX_W, y, top, bottom: top + (zoneH.get(e.zone!) ?? boxH) }
  }
  // 두 곳 사이를 오가는 흐름(A→B 와 B→A): 뒤로 오는 쪽도 아래로 돌지 않고 같은 쪽(위 · 옆)으로 — 다만 제 칸(높이 · 붙는 자리)을 따로 가져 겹치지 않게
  const endKey = (e: PulseEnd) => `${e.kind}:${e.zone ?? ''}:${e.vm ?? ''}`
  const byEnds = new Map(model.links.map(l => [`${endKey(l.from)}>${endKey(l.to)}`, l]))
  const partner = new Set<string>()
  for (const l of model.links) {
    if (byEnds.has(`${endKey(l.to)}>${endKey(l.from)}`) && endBox(l.to).col < endBox(l.from).col) partner.add(l.id)
  }
  // 그리는 방향(왼쪽 → 오른쪽)으로 본 두 끝 — 짝이 있는 뒤로 오는 흐름은 뒤집어서
  const ends = (l: PulseLink) => (partner.has(l.id) ? [l.to, l.from] : [l.from, l.to]) as [PulseEnd, PulseEnd]
  const isUnz = (e: PulseEnd) => !!unz && e.zone === unz.id
  type Shape = 'unzFrom' | 'unzTo' | 'side' | 'over' | 'under'
  const shapeOf = (l: PulseLink): Shape => {
    const [f, t] = ends(l)
    const a = endBox(f), b = endBox(t)
    if (isUnz(f) && b.col > 0) return 'unzFrom'
    if (isUnz(t) && a.col >= 0) return 'unzTo'
    if (b.col === a.col + 1 || (b.col > a.col && (a.col === -1 || b.col === 1e3) && Math.abs(b.col - a.col) <= 1)) return 'side'
    return b.col > a.col ? 'over' : 'under'
  }
  // 같은 두 열 사이 선이 여럿이면 칸을 나눔 (옆 칸 선은 세로로, 위로 넘는 선은 높이로)
  const laneCount = new Map<string, number>()
  const laneOf = new Map<string, number>()
  for (const l of model.links) {
    const [f, t] = ends(l)
    const a = endBox(f), b = endBox(t)
    const sh = shapeOf(l)
    const k = sh === 'over' ? `o|${a.col}|${b.col}` : `${sh}|${Math.min(a.col, b.col)}|${Math.max(a.col, b.col)}|${a.col <= b.col ? a.y : b.y}|${a.col <= b.col ? b.y : a.y}`
    const i = laneCount.get(k) ?? 0
    laneCount.set(k, i + 1)
    laneOf.set(l.id, i)
  }
  // 위로 넘는 선이 상자 위쪽에 붙는 자리: 한 점에 모이지 않게 상자 너비에 고르게,
  // 바깥(멀리 가는) 선이 바깥 자리를 잡아 서로 엇갈리지 않게
  const attach = new Map<string, number>()
  {
    const atBox = new Map<string, { key: string; dir: number; dist: number; lane: number }[]>()
    const boxId = (e: PulseEnd) => `${e.kind}:${e.zone ?? ''}`
    for (const l of model.links) {
      if (shapeOf(l) !== 'over') continue
      const [f, t] = ends(l)
      const dist = endBox(t).col - endBox(f).col
      const lane = laneOf.get(l.id) ?? 0
      for (const [e, dir, key] of [[f, 1, `${l.id}|0`], [t, -1, `${l.id}|1`]] as const) {
        const list = atBox.get(boxId(e)) ?? []
        list.push({ key, dir, dist, lane })
        atBox.set(boxId(e), list)
      }
    }
    for (const [id, list] of atBox) {
      const e = model.links.flatMap(l => ends(l)).find(x => boxId(x) === id)!
      const box = endBox({ kind: e.kind, zone: e.zone })
      // 왼쪽으로 가는 선 (가까운 것 → 먼 것), 그다음 오른쪽으로 가는 선 (먼 것 → 가까운 것)
      const left = list.filter(x => x.dir < 0).sort((p, q) => p.dist - q.dist || p.lane - q.lane)
      const right = list.filter(x => x.dir > 0).sort((p, q) => q.dist - p.dist || q.lane - p.lane)
      const all = [...left, ...right]
      const pad = 14, span = box.x1 - box.x0 - pad * 2
      all.forEach((x, i) => attach.set(x.key, box.x0 + pad + (all.length === 1 ? span / 2 : (span * i) / (all.length - 1))))
    }
  }
  const bottom = Math.max(TOP + boxH, ...(unz ? [zoneTop.get(unz.id)! + zoneH.get(unz.id)!] : []))
  // 글자는 상자(영역 · 외부 네트워크)와도 겹치지 않게
  const taken: LabelBox[] = [
    ...model.zones.map(z => ({ x: zoneX.get(z.id)! + BOX_W / 2, y: zoneTop.get(z.id)! + zoneH.get(z.id)! / 2, w: BOX_W, h: zoneH.get(z.id)! })),
    ...(hasOthers ? [{ x: othersX + BOX_W / 2, y: TOP + boxH / 2, w: BOX_W, h: boxH }] : []),
    ...(model.external ? [{ x: externalX + SIDE_W / 2, y: midY, w: SIDE_W, h: 52 }] : []),
    ...(model.outside ? [{ x: outsideX + 20 + SIDE_W / 2, y: midY, w: SIDE_W, h: 52 }] : []),
  ]
  const route = (l: PulseLink): Seg => {
    const [f, t] = ends(l)
    const a = endBox(f), b = endBox(t)
    const lane = laneOf.get(l.id) ?? 0
    const shift = (lane % 2 ? 1 : -1) * Math.ceil(lane / 2) * 10
    const sh = shapeOf(l)
    let seg: Seg
    if (sh === 'unzFrom') {
      // 영역 없는 게스트 → 먼 영역: 카드 오른쪽에서 나와 상자 아래로 돌아 아래쪽으로 들어감
      const drop = bottom + 30 + lane * 12
      const p0 = { x: a.x1, y: a.y + shift }, p3 = { x: (b.x0 + b.x1) / 2 + 18 + lane * 8, y: b.bottom }
      seg = { p0, p1: { x: p0.x + 90, y: drop }, p2: { x: p3.x, y: drop }, p3 }
    } else if (sh === 'unzTo') {
      const drop = bottom + 30 + lane * 12
      const p0 = { x: (a.x0 + a.x1) / 2 - 18 - lane * 8, y: a.bottom }, p3 = { x: b.x1, y: b.y + shift }
      seg = { p0, p1: { x: p0.x, y: drop }, p2: { x: p3.x + 90, y: drop }, p3 }
    } else if (sh === 'side') {
      // 옆 칸: 가로로 곧게 (조금 휨)
      const p0 = { x: a.x1, y: a.y + shift }, p3 = { x: b.x0, y: b.y + shift }
      const dx = (p3.x - p0.x) / 2
      seg = { p0, p1: { x: p0.x + dx, y: p0.y }, p2: { x: p3.x - dx, y: p3.y }, p3 }
    } else if (sh === 'over') {
      // 앞쪽으로 건너뜀: 상자 위로 넘어감 — 멀리 갈수록 높이, 같은 두 열 사이는 칸마다 높이를 달리
      const lift = Math.min(a.top, b.top) - 40 - Math.min(5, b.col - a.col - 1) * 26 - lane * 16
      const p0 = { x: attach.get(`${l.id}|0`) ?? a.x1 - 16, y: a.top }, p3 = { x: attach.get(`${l.id}|1`) ?? b.x0 + 16, y: b.top }
      seg = { p0, p1: { x: p0.x, y: lift }, p2: { x: p3.x, y: lift }, p3 }
    } else {
      // 뒤로 오는 흐름(짝 없음) · 같은 열: 상자 아래로 돌아감
      const drop = bottom + 30 + Math.min(3, Math.abs(a.col - b.col)) * 10 + lane * 12
      const p0 = { x: (a.x0 + a.x1) / 2 - 18 - lane * 8, y: a.bottom }, p3 = { x: (b.x0 + b.x1) / 2 + 18 + lane * 8 + (a.col === b.col ? 36 : 0), y: b.bottom }
      seg = { p0, p1: { x: p0.x, y: drop }, p2: { x: p3.x, y: drop }, p3 }
    }
    // 짝이 있는 뒤로 오는 흐름은 그린 길을 거꾸로 (화살표 · 점이 실제 방향으로)
    return partner.has(l.id) ? { p0: seg.p3, p1: seg.p2, p2: seg.p1, p3: seg.p0 } : seg
  }
  const segs = model.links.map(l => {
    const seg = route(l)
    const svc = l.services.length > 2 ? labelWords.ports(l.services.length) : `${l.services[0]}${l.services.length > 1 ? ` +${l.services.length - 1}` : ''}`
    const text = svc
    const w = textWidth(text, 11.5) + 22
    // 차단은 ✕ 바로 위, 나머지는 선을 따라 빈 자리
    const at = l.kind === 'blocked'
      ? (t: number) => { const p = cubicAt(seg, 0.5 + (t - 0.5) * 0.3); return { x: p.x, y: p.y - 22 } }
      : (t: number) => { const p = cubicAt(seg, t); return { x: p.x, y: p.y - 14 } }
    let label = placeLabel(at, w, 20, taken)
    let shown = text
    // 자리가 모자라면 짧게 (첫 서비스의 포트만) — 그래도 없으면 숨기고 마우스를 올리면 카드로
    if (!label) {
      const short = `${l.services[0].split(' ').pop()}${l.services.length > 1 ? '+' : ''}`
      label = placeLabel(at, textWidth(short, 11.5) + 22, 20, taken)
      if (label) shown = short
    }
    const [before, after] = splitSeg(seg, 0.5)
    return { link: l, seg, d: pathOf(seg), dBefore: pathOf(before), dAfter: pathOf(after), mid: cubicAt(seg, 0.5), label, text: shown }
  })
  const height = Math.max(bottom + 40, ...segs.map(s => Math.max(s.seg.p1.y, s.seg.p2.y) + 12))
  const minY = Math.min(0, ...segs.map(s => Math.min(s.seg.p1.y, s.seg.p2.y) - 24))
  return { boxH, zoneH, zoneX, zoneTop, externalX, othersX, outsideX, hasOthers, width, height, minY, midY, segs }
}

const touches = (l: PulseLink, focus: string) => {
  const keys = [l.from, l.to].flatMap(e => [e.vm ? `vm:${e.vm}` : '', e.zone ? `zone:${e.zone}` : '', `end:${e.kind}`])
  return focus === `link:${l.id}` || keys.includes(focus)
}

function peerText(L: Text, p: PulsePeer) {
  if (p.kind === 'external') return p.name ? `${L.external} ${p.name}` : L.external
  if (p.kind === 'outside') return L.outside
  if (p.kind === 'others') return L.othersShort
  if (p.kind === 'unzoned') return L.unzoned
  return p.name ?? '?'
}

/** `onOpenObservation`: 막힌 흐름(관찰) 탭을 그 영역으로 엶 — 차단 · 보호 안 됨 흐름을 허용할지 정하는 곳 */
/** `filters`: 도구 막대의 '흐름' 체크박스 — 끈 종류의 선은 그리지 않음 (합계는 그대로) */
export default function MoaviFlowPulse({ input, onSelectZone, onOpenObservation, filters }: { input: MapInput; onSelectZone?: (zoneId: string) => void; onOpenObservation?: (zoneId?: string) => void; filters?: FlowFilters }) {
  const theme = useTheme()
  const dark = theme.palette.mode === 'dark'
  const L = TEXT[useLocale() === 'en' ? 'en' : 'ko']
  const reduced = useMediaQuery('(prefers-reduced-motion: reduce)', { noSsr: true })
  const [paused, setPaused] = useState(false)
  const still = reduced || paused
  const [hoverFocus, setFocus] = useState<string | null>(null)
  // 누른 선은 고정 선택 (다시 누르거나 풀기) — 오른쪽에 상세
  const [selected, setSelected] = useState<string | null>(null)
  const focus = hoverFocus ?? (selected ? `link:${selected}` : null)
  const uid = useId().replace(/:/g, '')
  const pick = (id: string) => setSelected(s => (s === id ? null : id))
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set())
  const toggle = (zoneId: string) => setExpanded(prev => {
    const next = new Set(prev)
    if (next.has(zoneId)) next.delete(zoneId)
    else next.add(zoneId)
    return next
  })
  const built = useMemo(() => buildFlowPulse(input, PULSE_LIMITS, expanded), [input, expanded])
  // 판정 필터 (요약을 누름): 고른 판정의 선만 그림 — 합계는 그대로
  const [only, setOnly] = useState<PulseKind | null>(null)
  const model = useMemo(() => {
    const shown = (k: PulseKind) => (only ? k === only : true) && (!filters || filters[k])
    return only || filters ? { ...built, links: built.links.filter(l => shown(l.kind)) } : built
  }, [built, only, filters])
  const lay = useMemo(() => pulseLayout(model, { blocked: L.kind.blocked, ports: L.ports }), [model, L])
  const [panel, setPanel] = useState<'flows' | 'rules'>('flows')
  // 확대 · 축소 (null: 화면에 맞춤)
  const [zoom, setZoom] = useState<number | null>(null)
  const zoomBy = (f: number) => setZoom(z => Math.min(2.5, Math.max(0.5, (z ?? 1) * f)))

  // 다른 지도 보기 · 도구 막대 범례와 같은 색: 보호되지 않음 빨강, 차단됨 파랑, 허용됨 초록
  const C: Record<PulseKind, string> = { allowed: EDGE_COLORS.allowed, blocked: EDGE_COLORS.blocked, unprotected: EDGE_COLORS.unprotected }
  const ink = theme.palette.text.primary
  const sub = theme.palette.text.secondary
  const line = theme.palette.divider
  const paper = theme.palette.background.paper
  const canvas = dark ? alpha(theme.palette.common.white, 0.02) : alpha(theme.palette.common.black, 0.015)
  const rowBg = dark ? alpha(theme.palette.common.white, 0.04) : alpha(theme.palette.common.black, 0.025)

  if (!model.zones.length) {
    return <Box sx={{ flex: 1, display: 'grid', placeItems: 'center', color: 'text.secondary', p: 3, textAlign: 'center' }}>{L.empty}</Box>
  }

  const zoneName = (e: PulseEnd) => (e.kind === 'zone' ? (e.zone === PULSE_UNZONED ? L.unzoned : model.zones.find(z => z.id === e.zone)?.name ?? '') : e.kind === 'others' ? L.others(model.hiddenZones) : e.kind === 'external' ? L.external : L.outside)
  const vmName = (e: PulseEnd) => (e.vm ? model.zones.flatMap(z => z.vms).find(v => v.key === e.vm)?.name : undefined)
  const endText = (e: PulseEnd) => vmName(e) ?? zoneName(e)
  const lit = (l: PulseLink) => !focus || touches(l, focus)
  const vmLit = (zoneId: string, key: string) => !focus || focus === `vm:${key}` || focus === `zone:${zoneId}` || model.links.some(l => touches(l, focus) && (l.from.vm === key || l.to.vm === key))
  const hoverProps = (id: string) => ({
    onMouseEnter: () => setFocus(id), onMouseLeave: () => setFocus(null), onFocus: () => setFocus(id), onBlur: () => setFocus(null),
  })
  const dot = (k: PulseKind, size = 8) => <Box component='span' sx={{ width: size, height: size, borderRadius: '50%', bgcolor: C[k], flexShrink: 0, display: 'inline-block' }} />

  const card = (l: PulseLink) => (
    <Box sx={{ p: 1.25, minWidth: 220 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, mb: 0.5 }}>
        {dot(l.kind)}
        <Typography variant='caption' sx={{ fontWeight: 600, color: 'text.secondary' }}>{L.kind[l.kind]}</Typography>
      </Box>
      <Typography variant='body2' sx={{ fontWeight: 600 }}>{endText(l.from)} → {endText(l.to)}</Typography>
      <Typography variant='body2' color='text.secondary'>{l.services.slice(0, 8).join(', ')}{l.services.length > 8 ? ` ${L.moreEntries(l.services.length - 8)}` : ''}</Typography>
      {l.hits !== null && <Typography variant='caption' color='text.secondary' sx={{ display: 'block' }}>{L.hits(l.hits)}</Typography>}
      <Typography variant='caption' color='text.secondary' sx={{ display: 'block', mt: 0.5 }}>{L.kindHint[l.kind]}</Typography>
    </Box>
  )

  const sideBox = (x: number, text: string, kind: string) => (
    <g {...hoverProps(`end:${kind}`)} style={{ opacity: !focus || model.links.some(l => touches(l, focus) && (l.from.kind === kind || l.to.kind === kind)) ? 1 : 0.35, transition: 'opacity .15s' }}>
      <rect x={x} y={lay.midY - 26} width={SIDE_W} height={52} rx={6} fill={paper} stroke={line} />
      <g transform={`translate(${x + SIDE_W / 2 - 7} ${lay.midY - 18})`} stroke={sub} strokeWidth={1.2} fill='none'>
        <circle cx={7} cy={7} r={6.5} />
        <path d='M0.5 7 H13.5 M7 0.5 C3.5 3.5 3.5 10.5 7 13.5 M7 0.5 C10.5 3.5 10.5 10.5 7 13.5' />
      </g>
      <text x={x + SIDE_W / 2} y={lay.midY + 15} fill={ink} fontSize={11.5} fontWeight={500} textAnchor='middle'>{fitText(text, 11.5, SIDE_W - 10)}</text>
    </g>
  )

  const kinds: PulseKind[] = ['allowed', 'blocked', 'unprotected']
  const selLink = selected ? model.links.find(l => l.id === selected) ?? null : null

  return (
    <Box sx={{ flex: 1, display: 'flex', gap: 2, p: 2, flexWrap: { xs: 'wrap', md: 'nowrap' }, minHeight: 0, overflow: 'auto', height: { md: 'max(560px, calc(100vh - 260px))' }, boxSizing: 'border-box' }} data-testid='flow-pulse'>
      <Box sx={{ flex: '1 1 0', minWidth: 0, display: 'flex', flexDirection: 'column', border: 1, borderColor: 'divider', borderRadius: 1, overflow: 'hidden' }}>
        {/* 머리줄: 판정별 합계 (눌러서 거르기) · 움직임 */}
        <Box sx={{ display: 'flex', alignItems: 'stretch', borderBottom: 1, borderColor: 'divider' }}>
          {kinds.map(k => (k !== 'unprotected' || model.totals.unprotected > 0) && (
            <Tooltip key={k} title={`${L.kindHint[k]} — ${L.filterHint}`}>
              <Box data-testid={`pulse-total-${k}`} role='button' tabIndex={0} aria-pressed={only === k}
                onClick={() => setOnly(o => (o === k ? null : k))}
                onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setOnly(o => (o === k ? null : k)) } }}
                sx={{
                  px: 2, py: 1.25, minWidth: 120, cursor: 'pointer', userSelect: 'none', borderRight: 1, borderColor: 'divider',
                  borderBottom: '2px solid', borderBottomColor: only === k ? C[k] : 'transparent', mb: '-1px',
                  opacity: only && only !== k ? 0.5 : 1, '&:hover': { bgcolor: 'action.hover' }, transition: 'opacity .15s',
                }}>
                <Typography variant='caption' color='text.secondary' sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>{dot(k)}{L.kind[k]}</Typography>
                <Typography sx={{ fontSize: 20, fontWeight: 600, lineHeight: 1.3, fontVariantNumeric: 'tabular-nums' }}>{model.totals[k].toLocaleString()}</Typography>
              </Box>
            </Tooltip>
          ))}
          <Box sx={{ flex: 1 }} />
          <Box sx={{ display: 'flex', alignItems: 'center', px: 1 }}>
            {reduced ? (
              <Typography variant='caption' color='text.secondary' data-testid='pulse-still' sx={{ px: 1 }}>{L.still}</Typography>
            ) : (
              <Tooltip title={paused ? L.play : L.pause}>
                <IconButton size='small' aria-label={paused ? L.play : L.pause} aria-pressed={paused} onClick={() => setPaused(p => !p)}>
                  <i className={paused ? 'ri-play-line' : 'ri-pause-line'} style={{ fontSize: 18 }} />
                </IconButton>
              </Tooltip>
            )}
          </Box>
        </Box>

        <Box sx={{ position: 'relative', flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
        {/* 왼쪽 아래 확대 · 축소 · 맞춤 (다른 지도 보기와 같은 자리) */}
        <Box sx={{ position: 'absolute', left: 12, bottom: 12, zIndex: 2, display: 'flex', flexDirection: 'column', bgcolor: 'background.paper', border: 1, borderColor: 'divider', borderRadius: 1 }}>
          <IconButton size='small' aria-label={L.zoomIn} onClick={() => zoomBy(1.25)}><i className='ri-add-line' /></IconButton>
          <IconButton size='small' aria-label={L.zoomOut} onClick={() => zoomBy(0.8)}><i className='ri-subtract-line' /></IconButton>
          <IconButton size='small' aria-label={L.fit} onClick={() => setZoom(null)}><i className='ri-fullscreen-line' /></IconButton>
        </Box>
        <Box sx={{ flex: 1, minHeight: 0, display: 'grid', gridTemplateRows: 'minmax(0, 1fr)', gridTemplateColumns: 'minmax(0, 1fr)', placeItems: 'start', overflow: 'auto', p: 2, bgcolor: canvas }}>
          <svg
            role='img'
            aria-label={L.region}
            viewBox={`0 ${lay.minY} ${lay.width} ${lay.height - lay.minY}`}
            // 캔버스에 맞춰 채움 (너무 커지지 않게 원래 크기의 1.5배까지)
            data-zoom={zoom ?? 'fit'}
            style={zoom === null
              ? { width: '100%', height: '100%', maxWidth: lay.width * 1.5, maxHeight: (lay.height - lay.minY) * 1.5, display: 'block', margin: 'auto', fontFamily: 'inherit' }
              : { width: lay.width * zoom, maxWidth: 'none', height: 'auto', display: 'block', margin: 'auto', fontFamily: 'inherit', flexShrink: 0 }}
          >
            <defs>
              {kinds.map(k => (
                <marker key={k} id={`pulse-arrow-${uid}-${k}`} viewBox='0 0 10 10' refX={9} refY={5} markerWidth={6} markerHeight={6} orient='auto-start-reverse'>
                  <path d='M0,1 L9,5 L0,9 z' fill={C[k]} />
                </marker>
              ))}
            </defs>
            {/* 영역 카드: 왼쪽 색 막대 · 이름 · VM 수, 아래 VM 줄 */}
            {model.zones.map(z => {
              const x = lay.zoneX.get(z.id)!
              const h = lay.zoneH.get(z.id)!
              const top = lay.zoneTop.get(z.id)!
              const count = L.vmCount(z.vms.length + z.more)
              const badge = z.blockedIn > 0 ? L.blockedBadge(z.blockedIn) : ''
              const badgeW = badge ? textWidth(badge, 10.5) + 12 : 0
              const zName = z.unzoned ? L.unzoned : z.name
              const clickable = !!onSelectZone && !z.unzoned
              const on = !focus || focus === `zone:${z.id}` || model.links.some(l => touches(l, focus) && (l.from.zone === z.id || l.to.zone === z.id))
              // 영역 상태 (가장 나쁜 흐름): 규칙 없는 흐름 > 막힌 흐름 > 허용만 — 테두리 색과 머리줄 점
              const mine = built.links.filter(l => l.from.zone === z.id || l.to.zone === z.id)
              const state: PulseKind | null = mine.some(l => l.kind === 'unprotected') ? 'unprotected' : mine.some(l => l.kind === 'blocked') ? 'blocked' : mine.length ? 'allowed' : null
              return (
                <g key={z.id} data-testid={`pulse-zone-${z.id}`} style={{ opacity: on ? 1 : 0.35, transition: 'opacity .15s' }}>
                  <rect x={x} y={top} width={BOX_W} height={h} rx={6} fill={paper} stroke={focus === `zone:${z.id}` ? z.color : state && state !== 'allowed' ? alpha(C[state], 0.7) : line} strokeWidth={state && state !== 'allowed' ? 1.4 : 1} strokeDasharray={z.unzoned ? '4 3' : undefined} data-state={state ?? 'none'} data-testid={`pulse-zone-box-${z.id}`} />
                  <rect x={x} y={top} width={3} height={h} rx={1.5} fill={z.color} />
                  <g
                    {...hoverProps(`zone:${z.id}`)}
                    role={clickable ? 'button' : 'img'}
                    tabIndex={clickable ? 0 : undefined}
                    aria-label={z.unzoned ? `${zName} — ${L.unzonedHint}` : `${zName} — ${L.zoneHint}`}
                    onClick={() => { if (clickable) onSelectZone!(z.id) }}
                    onKeyDown={e => { if (clickable && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onSelectZone!(z.id) } }}
                    style={{ cursor: clickable ? 'pointer' : 'default' }}
                  >
                    <title>{z.unzoned ? `${zName} — ${L.unzonedHint}` : `${zName}${state ? ` · ${L.zoneState[state]}` : ''} — ${L.zoneHint}`}</title>
                    <rect x={x + 3} y={top} width={BOX_W - 3} height={HEAD - 6} fill='transparent' />
                    {/* 두 줄 머리글: 이름 (오른쪽에 차단 배지) / 아래 작게 구성원 수 */}
                    <text x={x + 14} y={top + 21} fill={ink} fontSize={13} fontWeight={600}>{fitText(zName, 13, BOX_W - 24 - (badgeW ? badgeW + 6 : 0))}</text>
                    {!z.unknown && <text x={x + 14} y={top + 37} fill={sub} fontSize={11}>{count}</text>}
                    {badge && (
                      <g data-testid={`pulse-blocked-in-${z.id}`}>
                        <rect x={x + BOX_W - 10 - badgeW} y={top + 9} width={badgeW} height={17} rx={8.5} fill={alpha(C.blocked, 0.14)} />
                        <text x={x + BOX_W - 10 - badgeW / 2} y={top + 21} fill={C.blocked} fontSize={10.5} fontWeight={600} textAnchor='middle'>{badge}</text>
                      </g>
                    )}
                  </g>
                  <line x1={x + 3} y1={top + HEAD - 6} x2={x + BOX_W} y2={top + HEAD - 6} stroke={line} />
                  {z.unknown && <text x={x + BOX_W / 2} y={top + HEAD + 18} fill={sub} fontSize={11.5} textAnchor='middle'>{L.loadingVms}</text>}
                  {z.vms.map((v, i) => {
                    const y = top + HEAD + i * (VM_H + VM_GAP) - 2
                    return (
                      <g key={v.key} {...hoverProps(`vm:${v.key}`)} tabIndex={0} role='img' aria-label={`${zName} · ${v.name}`}
                        style={{ opacity: vmLit(z.id, v.key) ? 1 : 0.35, transition: 'opacity .15s', outline: 'none' }} data-testid={`pulse-vm-${v.key}`}>
                        <title>{`${zName} · ${v.name}`}</title>
                        <rect x={x + 10} y={y} width={BOX_W - 18} height={VM_H} rx={4} fill={focus === `vm:${v.key}` ? alpha(z.color, 0.14) : rowBg} />
                        <circle cx={x + 21} cy={y + 12} r={3} fill={v.running ? C.allowed : sub} />
                        <text x={x + 31} y={y + 15.5} fill={ink} fontSize={12} fontWeight={500}>{v.name.length > 15 ? `${v.name.slice(0, 14)}…` : v.name}</text>
                        {v.ip && <text x={x + 31} y={y + 29} fill={sub} fontSize={10.5} style={{ fontVariantNumeric: 'tabular-nums' }}>{v.ip}</text>}
                      </g>
                    )
                  })}
                  {model.expandable.includes(z.id) && (
                    <text x={x + BOX_W / 2} y={top + HEAD + z.vms.length * (VM_H + VM_GAP) + 12} fill={theme.palette.primary.main} fontSize={11.5} textAnchor='middle'
                      role='button' tabIndex={0} style={{ cursor: 'pointer' }} data-testid={`pulse-more-${z.id}`}
                      onClick={() => toggle(z.id)} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(z.id) } }}>
                      {z.more > 0 ? L.more(z.more) : expanded.has(z.id) ? L.fold : L.byVm}
                    </text>
                  )}
                </g>
              )
            })}
            {lay.hasOthers && (
              <g {...hoverProps('end:others')} data-testid='pulse-others'>
                <rect x={lay.othersX} y={TOP} width={BOX_W} height={lay.boxH} rx={6} fill='none' stroke={line} strokeDasharray='4 4' />
                <text x={lay.othersX + BOX_W / 2} y={lay.midY + 4} fill={sub} fontSize={12} textAnchor='middle'>{L.others(model.hiddenZones)}</text>
              </g>
            )}
            {model.external && sideBox(lay.externalX, L.external, 'external')}
            {model.outside && sideBox(lay.outsideX + 20, L.outside, 'outside')}

            {/* 선 · 움직이는 점 · ✕ */}
            {lay.segs.map(({ link: l, seg, d, dBefore, dAfter, mid, label, text }, i) => {
              const color = C[l.kind]
              const blocked = l.kind === 'blocked'
              const hot = focus === `link:${l.id}` || selected === l.id
              // 선 굵기: 관찰 횟수가 많을수록 조금 굵게
              const weight = 1.5 + (l.hits ? Math.min(2, Math.log10(l.hits + 1) * 0.7) : 0) + (hot ? 0.8 : 0)
              const dur = 2.6
              const near = cubicAt(seg, 0.8)
              return (
                <Tooltip key={l.id} title={card(l)} slotProps={EDGE_CARD_TOOLTIP} followCursor disableInteractive>
                  <g {...hoverProps(`link:${l.id}`)} tabIndex={0} role='img' aria-label={`${L.kind[l.kind]}: ${endText(l.from)} → ${endText(l.to)}, ${l.services.join(', ')}`}
                    onClick={() => pick(l.id)} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(l.id) } }}
                    aria-pressed={selected === l.id}
                    data-testid={`pulse-link-${i}`} data-kind={l.kind} style={{ opacity: lit(l) ? 1 : 0.12, transition: 'opacity .15s', outline: 'none', cursor: 'pointer' }}>
                    <path d={d} fill='none' stroke='transparent' strokeWidth={12} />
                    {blocked ? (
                      <>
                        <path d={dBefore} fill='none' stroke={color} strokeWidth={weight} strokeOpacity={0.85} />
                        <path d={dAfter} fill='none' stroke={sub} strokeOpacity={0.35} strokeWidth={1} strokeDasharray='3 4' />
                      </>
                    ) : (
                      <path d={d} fill='none' stroke={color} strokeWidth={weight} strokeOpacity={hot ? 0.9 : 0.6} strokeDasharray={l.kind === 'unprotected' ? '5 4' : undefined} markerEnd={`url(#pulse-arrow-${uid}-${l.kind})`} />
                    )}
                    {still ? (
                      <circle r={3.5} fill={color} data-testid='pulse-dot-still' cx={blocked ? mid.x - 14 : near.x} cy={blocked ? mid.y : near.y} />
                    ) : (
                      [0, dur / 2].map(begin => (
                        <circle key={begin} r={3.5} fill={color} opacity={blocked ? 0 : 1} data-testid='pulse-dot'>
                          {blocked ? (
                            <>
                              <animateMotion dur={`${dur}s`} begin={`${-begin}s`} repeatCount='indefinite' path={d} keyPoints='0;0.5;0.5' keyTimes='0;0.5;1' calcMode='linear' />
                              <animate attributeName='opacity' values='1;1;0;0' keyTimes='0;0.48;0.56;1' dur={`${dur}s`} begin={`${-begin}s`} repeatCount='indefinite' />
                            </>
                          ) : (
                            <animateMotion dur={`${dur}s`} begin={`${-begin}s`} repeatCount='indefinite' path={d} />
                          )}
                        </circle>
                      ))
                    )}
                    {blocked && (
                      <g transform={`translate(${mid.x.toFixed(1)} ${mid.y.toFixed(1)})`} data-testid='pulse-cross'>
                        <circle r={8} fill={paper} stroke={color} strokeWidth={1.5} />
                        <path d='M-3.2,-3.2 L3.2,3.2 M3.2,-3.2 L-3.2,3.2' stroke={color} strokeWidth={1.8} strokeLinecap='round' />
                      </g>
                    )}
                    {label && (
                      <g>
                        <rect x={label.x - label.w / 2} y={label.y - label.h / 2} width={label.w} height={label.h} rx={4} fill={paper} stroke={hot ? color : line} />
                        <circle cx={label.x - label.w / 2 + 9} cy={label.y} r={3} fill={color} />
                        <text x={label.x + 5} y={label.y + 4} fill={ink} fontSize={11.5} textAnchor='middle'>{text}</text>
                      </g>
                    )}
                  </g>
                </Tooltip>
              )
            })}
          </svg>
        </Box>
        </Box>

        {/* 범례 · 안내 */}
        <Box data-testid='pulse-legend' sx={{ display: 'flex', alignItems: 'center', gap: 2.5, flexWrap: 'wrap', px: 2, py: 1, borderTop: 1, borderColor: 'divider' }}>
          {kinds.map(k => (
            <Box key={k} sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
              <svg width={28} height={10} aria-hidden>
                {k === 'blocked' ? (
                  <>
                    <line x1={1} y1={5} x2={14} y2={5} stroke={C[k]} strokeWidth={1.8} />
                    <line x1={14} y1={5} x2={27} y2={5} stroke={sub} strokeOpacity={0.4} strokeDasharray='3 3' />
                    <circle cx={14} cy={5} r={4} fill={paper} stroke={C[k]} strokeWidth={1.3} />
                  </>
                ) : (
                  <line x1={1} y1={5} x2={27} y2={5} stroke={C[k]} strokeWidth={1.8} strokeDasharray={k === 'unprotected' ? '4 3' : undefined} />
                )}
              </svg>
              <Typography variant='caption' color='text.secondary'>{L.legend[k]}</Typography>
            </Box>
          ))}
          {(model.folded || model.hiddenLinks > 0 || !model.links.length) && <Box sx={{ flex: 1 }} />}
          {model.folded && <Typography variant='caption' color='text.secondary' data-testid='pulse-folded'>{L.foldedNote}</Typography>}
          {!model.links.length && <Typography variant='caption' color='text.secondary'>{only ? L.noFlowShown : L.noFlow}</Typography>}
          {model.hiddenLinks > 0 && <Typography variant='caption' color='text.secondary' data-testid='pulse-more-links'>{L.moreLinks(model.hiddenLinks)}</Typography>}
        </Box>
      </Box>

      {/* 오른쪽: 흐름 목록 · VM 별 규칙 */}
      <Box sx={{ width: { xs: '100%', md: 320 }, flexShrink: 0, border: 1, borderColor: 'divider', borderRadius: 1, overflow: 'auto', maxHeight: { md: '100%' }, bgcolor: 'background.paper' }} data-testid='pulse-side'>
        {selLink && (
          <Box data-testid='pulse-detail' sx={{ p: 1.75, borderBottom: 1, borderColor: 'divider', bgcolor: alpha(C[selLink.kind], dark ? 0.08 : 0.05) }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1 }}>
              {dot(selLink.kind)}
              <Typography variant='caption' color='text.secondary' sx={{ flex: 1, fontWeight: 600 }}>{L.detail} · {L.kind[selLink.kind]}</Typography>
              <Tooltip title={L.close}>
                <IconButton size='small' aria-label={L.close} onClick={() => setSelected(null)}><i className='ri-close-line' style={{ fontSize: 16 }} /></IconButton>
              </Tooltip>
            </Box>
            <Box sx={{ display: 'grid', gridTemplateColumns: 'auto 1fr', columnGap: 1.5, rowGap: 0.5, alignItems: 'baseline' }}>
              <Typography variant='caption' color='text.secondary'>{L.from}</Typography>
              <Typography variant='body2' sx={{ fontWeight: 600 }}>{endText(selLink.from)}</Typography>
              <Typography variant='caption' color='text.secondary'>{L.to}</Typography>
              <Typography variant='body2' sx={{ fontWeight: 600 }}>{endText(selLink.to)}</Typography>
              <Typography variant='caption' color='text.secondary'>{L.services}</Typography>
              <Typography variant='body2'>{selLink.services.join(', ')}</Typography>
            </Box>
            {selLink.hits !== null && <Typography variant='caption' color='text.secondary' sx={{ display: 'block', mt: 0.75 }}>{L.hits(selLink.hits)}</Typography>}
            <Typography variant='caption' color='text.secondary' sx={{ display: 'block' }}>{L.kindHint[selLink.kind]}</Typography>
            {onOpenObservation && selLink.kind !== 'allowed' && (
              <Button size='small' variant='outlined' sx={{ mt: 1, textTransform: 'none' }} startIcon={<i className='ri-hand' />}
                onClick={() => onOpenObservation(selLink.to.zone)}>{L.decide}</Button>
            )}
          </Box>
        )}
        <Box sx={{ borderBottom: 1, borderColor: 'divider', position: 'sticky', top: 0, bgcolor: 'background.paper', zIndex: 1 }}>
          <Tabs value={panel} onChange={(_e, v) => setPanel(v)} variant='fullWidth' sx={{ minHeight: 40, '& .MuiTab-root': { minHeight: 40, textTransform: 'none', fontWeight: 600 } }}>
            <Tab value='flows' label={`${L.flowList} (${model.links.length + model.hiddenLinks})`} />
            <Tab value='rules' label={L.rules} />
          </Tabs>
        </Box>
        {panel === 'flows' && (
          <Box data-testid='pulse-flows'>
            {model.links.length === 0 && <Typography variant='caption' color='text.secondary' sx={{ display: 'block', p: 2 }}>{only ? L.noFlowShown : L.noFlow}</Typography>}
            {model.links.map((l, i) => (
              <Box key={l.id} {...hoverProps(`link:${l.id}`)} data-testid={`pulse-flow-row-${i}`} role='button' tabIndex={0} aria-pressed={selected === l.id}
                onClick={() => pick(l.id)} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(l.id) } }}
                sx={{
                  display: 'flex', gap: 1.25, alignItems: 'flex-start', px: 1.75, py: 1, borderBottom: 1, borderColor: 'divider',
                  cursor: 'pointer', bgcolor: selected === l.id ? 'action.selected' : 'transparent', '&:hover': { bgcolor: 'action.hover' },
                  opacity: !focus || touches(l, focus) ? 1 : 0.45, transition: 'opacity .15s',
                }}>
                <Box sx={{ pt: '6px' }}>{dot(l.kind)}</Box>
                <Box sx={{ flex: 1, minWidth: 0 }}>
                  <Typography variant='body2' noWrap sx={{ fontWeight: 500 }}>{endText(l.from)} <Box component='span' sx={{ color: 'text.disabled' }}>→</Box> {endText(l.to)}</Typography>
                  <Typography variant='caption' color='text.secondary' noWrap component='div'>
                    {l.services.slice(0, 3).join(', ')}{l.services.length > 3 ? ` ${L.moreEntries(l.services.length - 3)}` : ''}
                  </Typography>
                </Box>
                <Box sx={{ textAlign: 'right', flexShrink: 0 }}>
                  <Typography variant='caption' color='text.secondary' sx={{ display: 'block' }}>{L.kind[l.kind]}</Typography>
                  {l.hits !== null && <Typography variant='caption' sx={{ fontVariantNumeric: 'tabular-nums' }}>{l.hits.toLocaleString()}</Typography>}
                </Box>
              </Box>
            ))}
            {model.hiddenLinks > 0 && <Typography variant='caption' color='text.secondary' sx={{ display: 'block', px: 1.75, py: 1 }}>{L.moreLinks(model.hiddenLinks)}</Typography>}
          </Box>
        )}
        {panel === 'rules' && (
          <Box data-testid='pulse-rules'>
            {model.rules.map(r => (
              <Box key={r.vmKey} {...hoverProps(`vm:${r.vmKey}`)} data-testid={`pulse-rule-${r.vmKey}`}
                sx={{ px: 1.75, py: 1, borderBottom: 1, borderColor: 'divider', opacity: !focus || vmLit(r.zoneId, r.vmKey) ? 1 : 0.45, transition: 'opacity .15s', '&:hover': { bgcolor: 'action.hover' } }}>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                  <Box component='span' sx={{ width: 3, height: 14, borderRadius: 1, bgcolor: r.color, flexShrink: 0 }} />
                  <Typography variant='body2' noWrap sx={{ fontWeight: 600, flex: 1, minWidth: 0 }}>{r.vm}</Typography>
                  <Typography variant='caption' color='text.secondary' noWrap>{r.zoneId === PULSE_UNZONED ? L.unzoned : r.zone}</Typography>
                </Box>
                {r.entries.length === 0 && <Typography variant='caption' color='text.secondary' sx={{ pl: 1.5 }}>{r.zoneId === PULSE_UNZONED ? L.noZoneRule : L.noRules}</Typography>}
                {r.entries.map((e, ei) => (
                  <Box key={ei} sx={{ display: 'flex', alignItems: 'center', gap: 1, pl: 1.5, mt: 0.25 }}>
                    {dot(e.kind, 6)}
                    <Typography variant='caption' color='text.secondary' noWrap sx={{ flex: 1, minWidth: 0 }}>{peerText(L, e.peer)} → {r.vm}</Typography>
                    <Typography variant='caption' noWrap>{e.service}</Typography>
                  </Box>
                ))}
                {r.more > 0 && <Typography variant='caption' color='text.secondary' sx={{ pl: 1.5 }}>{L.moreEntries(r.more)}</Typography>}
              </Box>
            ))}
            {model.moreRules > 0 && <Typography variant='caption' color='text.secondary' sx={{ display: 'block', px: 1.75, py: 1 }}>{L.moreRules(model.moreRules)}</Typography>}
          </Box>
        )}
      </Box>
    </Box>
  )
}
