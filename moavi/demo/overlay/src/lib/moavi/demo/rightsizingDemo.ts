// MOAVI 데모 — 리소스 › 줄일 수 있는 VM 판단 정책(/api/v1/moavi/rightsizing)
//
//  실제 판은 엔진이 사용 기록의 평균·p95·최대로 판단함. 데모에는 기록이 없으므로 VM 마다 정해진(매번 같은) 사용 기록을
//  지어 내고, 제품과 같은 규칙(기간·판단 값·여유율·최소 절감량·최소 기록 일수·제외 태그/VM)으로 판단함.
//  - GET: 저장된 정책(표준)과 판단 결과, ?series=1 이면 VM 하나의 일별 평균·최대(판단 근거 그래프)
//  - POST: 저장 전 미리 보기 — 고친 정책으로 다시 판단 (저장하지 않음)
//  - PUT(정책 저장): 다른 데모 변경과 같이 '데모 모드에서는 할 수 없습니다'

import { NextResponse } from 'next/server'

import { RS_DEFAULT, GiB, type RsPolicy, type RsResult, type RsVm } from '@/lib/moavi/rightsizing/model'

const HDR = { 'x-demo-mode': 'true', 'Cache-Control': 'no-store' }
const json = (body: any, status = 200) => NextResponse.json(body, { status, headers: HDR })
const DAY = 86_400_000

/** 매번 같은 값이 나오는 0..1 난수 (VM·날짜마다) */
function unit(seed: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return (h % 100_000) / 100_000
}

type Conn = { id: string; name: string }
type Guest = { conn: Conn; v: any }

// 데모의 저장된 정책 — 표준, 설치 때 관리자가 저장한 것으로
const STORED: RsPolicy = { ...RS_DEFAULT, updatedAt: '2026-12-15T01:20:00.000Z', updatedBy: 'admin' }

/** VM 하나의 지어 낸 사용 기록 요약 — 평균·p95·최대(코어 수·바이트)와 최대가 난 시각, 기록 일수 */
function history(g: Guest, days: number) {
  const key = `${g.conn.id}:${g.v.vmid}`
  const cpus = Number(g.v.maxcpu) || 1
  const mem = Number(g.v.maxmem) || 0
  const cpuNow = Math.max(0.02, (Number(g.v.cpu) || 0) * cpus)
  const memNow = Math.max(0.05 * mem, Number(g.v.mem) || 0)
  const burst = 1.2 + unit(`burst:${key}`) * 1.4 // 순간 최대가 평균의 몇 배인지
  const cpu = { avg: cpuNow * 0.75, p95: Math.min(cpus, cpuNow * (0.95 + burst * 0.25)), max: Math.min(cpus, cpuNow * burst * 1.3) }
  const memo = { avg: memNow * 0.93, p95: Math.min(mem, memNow * 1.04), max: Math.min(mem, memNow * (1.08 + unit(`mem:${key}`) * 0.2)) }
  // 열에 한 대꼴로 최근에 만든 VM — 기록이 짧아 '판단 보류'가 나오게
  const recorded = unit(`new:${key}`) < 0.1 ? 3 + Math.floor(unit(`age:${key}`) * 9) : 90
  const at = (tag: string) => Date.now() - Math.floor(unit(`${tag}:${key}`) * Math.min(days, recorded)) * DAY - Math.floor(unit(`${tag}h:${key}`) * 20) * 3_600_000
  return { cpu, mem: memo, days: Math.min(days, recorded), cpuMaxAt: at('cpuAt'), memMaxAt: at('memAt') }
}

function judge(g: Guest, p: RsPolicy): RsVm {
  const h = history(g, p.days)
  const cpus = Math.max(0, Math.round(Number(g.v.maxcpu) || 0))
  const memBytes = Number(g.v.maxmem) || 0
  const allocMemGiB = Math.max(1, Math.round(memBytes / GiB))
  const cpuUsed = h.cpu[p.stat]
  const memUsed = h.mem[p.stat]
  const recCpu = Math.min(cpus, Math.max(1, Math.ceil(cpuUsed * (1 + p.cpuHeadroom / 100))))
  const recMemGiB = Math.min(allocMemGiB, Math.max(1, Math.ceil((memUsed * (1 + p.memHeadroom / 100)) / GiB)))
  const tags: string[] = Array.isArray(g.v.tags) ? g.v.tags : String(g.v.tags || '').split(/[;,\s]+/).filter(Boolean)
  const base: RsVm = {
    connId: g.conn.id, connName: g.conn.name, vmid: String(g.v.vmid), name: String(g.v.name || g.v.vmid), node: String(g.v.node || ''), type: String(g.v.type || 'qemu'),
    cpus, memBytes, tags,
    status: 'keep', days: h.days, cpuUsed, memUsed, recCpu, recMemGiB,
    saveCpu: Math.max(0, cpus - recCpu), saveMemGiB: Math.max(0, allocMemGiB - recMemGiB),
    cpuMax: h.cpu.max, cpuMaxAt: h.cpuMaxAt, memMax: h.mem.max, memMaxAt: h.memMaxAt,
  }
  const lower = tags.map(t => t.toLowerCase())
  if (p.excludeVms.includes(`${g.conn.id}:${g.v.vmid}`)) return { ...base, status: 'excluded', reason: 'vm', saveCpu: 0, saveMemGiB: 0 }
  if (p.excludeTags.some(t => lower.includes(t.toLowerCase()))) return { ...base, status: 'excluded', reason: 'tag', saveCpu: 0, saveMemGiB: 0 }
  if (h.days < p.minDays) return { ...base, status: 'hold', reason: 'short_history', recCpu: cpus, recMemGiB: allocMemGiB, saveCpu: 0, saveMemGiB: 0 }
  return { ...base, status: base.saveCpu >= p.minCpu || base.saveMemGiB >= p.minMemGiB ? 'adjust' : 'keep' }
}

/** 정책에 없는 칸은 저장된 정책 값으로 채움 (미리 보기 요청이 일부만 보내도) */
function policyFrom(body: any): RsPolicy {
  const p = body && typeof body === 'object' ? body : {}
  return { ...STORED, ...p, excludeTags: Array.isArray(p.excludeTags) ? p.excludeTags : STORED.excludeTags, excludeVms: Array.isArray(p.excludeVms) ? p.excludeVms : STORED.excludeVms }
}

function result(guests: Guest[], p: RsPolicy): RsResult {
  return { policy: p, results: guests.map(g => judge(g, p)), mode: 'history' }
}

/** 판단 근거 그래프 — 기간의 일별 평균·최대 (코어 수·바이트), 최대가 난 날에 최대값 */
function series(g: Guest, days: number) {
  const h = history(g, days)
  const today = Math.floor(Date.now() / DAY) * DAY
  const key = `${g.conn.id}:${g.v.vmid}`
  const points = Array.from({ length: h.days }, (_, i) => {
    const t = today - (h.days - 1 - i) * DAY
    const wobble = (tag: string) => 0.8 + unit(`${tag}:${key}:${i}`) * 0.4
    const peakDay = (at: number) => Math.floor(at / DAY) * DAY === t
    return {
      t,
      cpuAvg: h.cpu.avg * wobble('ca'),
      cpuMax: peakDay(h.cpuMaxAt) ? h.cpu.max : Math.min(h.cpu.max, h.cpu.p95 * wobble('cm')),
      memAvg: Math.min(h.mem.max, h.mem.avg * (0.97 + unit(`ma:${key}:${i}`) * 0.06)),
      memMax: peakDay(h.memMaxAt) ? h.mem.max : Math.min(h.mem.max, h.mem.p95 * (0.97 + unit(`mm:${key}:${i}`) * 0.05)),
    }
  })
  return { points }
}

/** 저장된 정책(표준)으로 판단한 결과 — 리소스 보고서가 화면과 같은 '줄일 수 있는 VM'을 쓰도록 */
export function demoRightsizing(conns: Conn[], guestsOf: (connId: string) => any[], only?: string | null): RsResult {
  return result(scoped(conns, guestsOf, only), STORED)
}

function scoped(conns: Conn[], guestsOf: (connId: string) => any[], only?: string | null): Guest[] {
  return conns
    .filter(c => !only || c.id === only)
    .flatMap(conn => guestsOf(conn.id)
      .filter((v: any) => v && v.vmid && v.status === 'running' && !v.template && (v.type === 'qemu' || v.type === 'lxc'))
      .map((v: any) => ({ conn, v })))
}

export async function rightsizingDemo(req: Request, method: string, en: boolean, conns: Conn[], guestsOf: (connId: string) => any[]): Promise<Response> {
  const url = new URL(req.url)
  const only = url.searchParams.get('connectionId')
  const guests = scoped(conns, guestsOf, only)

  if (method === 'PUT') return json({ error: en ? 'This action is disabled in demo mode.' : '데모 모드에서는 이 작업을 할 수 없습니다.' }, 403)
  if (method === 'POST') {
    const body: any = await req.json().catch(() => ({}))
    return json(result(guests, policyFrom(body?.policy)))
  }
  if (url.searchParams.get('series') === '1') {
    const g = guests.find(x => x.conn.id === url.searchParams.get('connId') && String(x.v.vmid) === url.searchParams.get('vmid'))
      ?? conns.flatMap(conn => guestsOf(conn.id).map((v: any) => ({ conn, v }))).find(x => x.conn.id === url.searchParams.get('connId') && String(x.v.vmid) === url.searchParams.get('vmid'))
    if (!g) return json({ error: 'VM not found' }, 404)
    return json(series(g, Math.max(1, Number(url.searchParams.get('days')) || STORED.days)))
  }
  return json(result(guests, STORED))
}
