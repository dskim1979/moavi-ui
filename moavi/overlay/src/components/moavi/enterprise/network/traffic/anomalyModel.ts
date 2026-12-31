import { serverClock } from '../networkDisplay'

// MOAVI 이상 트래픽 계산 (화면과 분리 — 시험 대상)
//  sFlow 기록(엔진, 7일 보관)의 "지금 기간" 과 "7일" 합계를 비교 — 평소 = 7일에서 지금을 뺀 나머지를 같은 길이 기간으로 나눈 평균
//  찾는 것: VM 별 급증·급감 · 외부로 대량 전송(유출 의심) · 짧은 기간에 많은 대상(스캔 의심) · 외부에서 주의 포트 · 7일 동안 없던 연결
//  기준값은 보수적으로 — 작은 양은 배수가 커도 알리지 않음
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/enterprise/network/traffic/ 로 복사합니다. 수정은 moavi/overlay 에서.

export type Talker = { vmid: number; vm_name?: string; node?: string; bytes_in: number; bytes_out: number; packets?: number; connection_id?: string }
export type Pair = { src_ip: string; dst_ip: string; src_vmid?: number; dst_vmid?: number; bytes: number; packets?: number; protocol: string; dst_port: number; connection_id?: string }
export type Direction = 'out' | 'in' | 'both'
export type Level = 'danger' | 'warn' | 'drop' | 'normal'

export const WEEK_S = 7 * 86_400
const MB = 1024 * 1024

/** 밖에 열려 있으면 주의할 포트 */
export const RISKY_PORTS: Record<number, string> = {
  21: 'FTP', 23: 'Telnet', 135: 'RPC', 139: 'NetBIOS', 445: 'SMB', 1433: 'MSSQL', 3306: 'MySQL', 3389: 'RDP',
  5432: 'PostgreSQL', 5900: 'VNC', 6379: 'Redis', 9200: 'Elasticsearch', 27017: 'MongoDB', 22: 'SSH',
}

/** 탐지 기준 — 설정 > 네트워크 보안 이상 탐지에서 바꿀 수 있음 (MB 는 지금 기간의 양) */
export type Thresholds = {
  exfilMB: number; exfilRatio: number
  spikeDangerMB: number; spikeDangerRatio: number
  spikeWarnMB: number; spikeWarnRatio: number
  dropBaseMB: number; dropRatio: number
  scanTargets: number; scanPorts: number
}
export const DEFAULT_THRESHOLDS: Thresholds = {
  exfilMB: 100, exfilRatio: 5,
  spikeDangerMB: 50, spikeDangerRatio: 10,
  spikeWarnMB: 10, spikeWarnRatio: 3,
  dropBaseMB: 50, dropRatio: 0.2,
  scanTargets: 10, scanPorts: 20,
}
/** 들어온 값 검사 — 범위를 벗어나면 기본값 */
export function parseThresholds(v: unknown): Thresholds {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>
  const out = { ...DEFAULT_THRESHOLDS }
  for (const k of Object.keys(DEFAULT_THRESHOLDS) as (keyof Thresholds)[]) {
    const n = Number(o[k])
    if (Number.isFinite(n) && n > 0 && n <= 1_000_000) out[k] = n
  }
  if (out.dropRatio >= 1) out.dropRatio = DEFAULT_THRESHOLDS.dropRatio
  return out
}

/** 탐지 정책 — 어떤 이상을 볼지 · 주의 포트 · 예외(탐지에서 뺄 주소·VM). 설정 창에서 편집 */
export type Rules = {
  kinds: Record<AnomalyKind, boolean>
  riskyPorts: { port: number; name: string }[]
  /** IPv4 주소 · IPv4 대역(CIDR) · 'vm:VMID' */
  exclude: string[]
}
export const ANOMALY_KINDS: AnomalyKind[] = ['exfil', 'scan', 'risky', 'spike', 'drop', 'new']
export const DEFAULT_RULES: Rules = {
  kinds: { exfil: true, scan: true, risky: true, spike: true, drop: true, new: true },
  riskyPorts: Object.entries(RISKY_PORTS).map(([p, name]) => ({ port: Number(p), name })),
  exclude: [],
}
const ipNum = (ip: string): number | null => {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip.trim())
  if (!m) return null
  const o = m.slice(1).map(Number)
  return o.some(x => x > 255) ? null : ((o[0] << 24) >>> 0) + (o[1] << 16) + (o[2] << 8) + o[3]
}
/** 예외 한 줄이 올바른지 — IPv4 · IPv4/0~32 · vm:숫자 */
export function validExclude(e: string): boolean {
  const v = e.trim()
  if (/^vm:\d{1,9}$/i.test(v)) return true
  const [ip, bits, extra] = v.split('/')
  if (extra !== undefined || ipNum(ip) === null) return false
  return bits === undefined || (/^\d{1,2}$/.test(bits) && Number(bits) <= 32)
}
/** 들어온 정책 검사 — 잘못된 칸은 기본값 · 잘못된 줄은 버림 */
export function parseRules(v: unknown): Rules {
  const o = (v && typeof v === 'object' ? v : {}) as any
  const kinds = { ...DEFAULT_RULES.kinds }
  for (const k of ANOMALY_KINDS) if (typeof o.kinds?.[k] === 'boolean') kinds[k] = o.kinds[k]
  const seen = new Set<number>()
  const riskyPorts = Array.isArray(o.riskyPorts)
    ? o.riskyPorts
        .map((x: any) => ({ port: Number(x?.port), name: String(x?.name ?? '').trim().slice(0, 40) }))
        .filter((x: { port: number }) => Number.isInteger(x.port) && x.port > 0 && x.port < 65536 && !seen.has(x.port) && seen.add(x.port))
        .map((x: { port: number; name: string }) => ({ port: x.port, name: x.name || `${x.port}` }))
        .slice(0, 200)
    : DEFAULT_RULES.riskyPorts
  const exclude = Array.isArray(o.exclude) ? [...new Set<string>(o.exclude.map((x: unknown) => String(x).trim()).filter(validExclude))].slice(0, 500) : []
  return { kinds, riskyPorts, exclude }
}
/** 예외에 걸리는지 (주소 또는 VM) */
export function excludeMatcher(list: string[]): (ip?: string, vmid?: number) => boolean {
  const vms = new Set<number>(), nets: Array<[number, number]> = []
  for (const e of list) {
    const v = e.trim()
    if (/^vm:/i.test(v)) { vms.add(Number(v.slice(3))); continue }
    const [ip, b] = v.split('/')
    const n = ipNum(ip); if (n === null) continue
    const bits = b === undefined ? 32 : Number(b)
    const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0
    nets.push([(n & mask) >>> 0, mask])
  }
  return (ip, vmid) => {
    if (vmid && vms.has(vmid)) return true
    const n = ip ? ipNum(ip) : null
    return n !== null && nets.some(([net, mask]) => ((n & mask) >>> 0) === net)
  }
}

const SERVICE_NAMES: Record<number, string> = { 53: 'DNS', 80: 'HTTP', 443: 'HTTPS', 8006: 'PVE API', 9100: 'Node Exp', 9090: 'Prometheus', 8080: 'HTTP-Alt' }
/** 포트 → 서비스 이름 (주의 포트 포함 — 차단 권고가 이 이름으로 판단) */
export const serviceNameOf = (port: number, proto: string) => SERVICE_NAMES[port] ?? RISKY_PORTS[port] ?? `${proto}/${port}`

/** 문자열 목록 → 짧은 16진수 (순서 무관, FNV-1a) */
export function hashKeys(keys: string[]): string {
  let h = 0x811c9dc5
  for (const ch of [...keys].sort().join('\n')) { h ^= ch.charCodeAt(0); h = Math.imul(h, 0x01000193) >>> 0 }
  return h.toString(16).padStart(8, '0')
}
/** 새 연결 이상의 id — 새로 생긴 연결 수가 바뀌어도 같은 이상으로 (알림이 겹치지 않게) */
export const NEW_LINKS_ID = 'new:links'
/** 새 연결 하나를 '정상으로 표시'할 때 쓰는 id — 연결마다 따로, 목록에 없는 새 연결은 다시 알림 */
export const newPairAckId = (key: string) => `new:${hashKeys([key])}`
export const pairKey = (p: Pick<Pair, 'src_ip' | 'dst_ip' | 'protocol' | 'dst_port'>) => `${p.src_ip}|${p.dst_ip}|${p.protocol}|${p.dst_port}`

/** 7일 안에 지금 기간과 같은 길이 기간이 몇 개 더 있나 (평소 = 나머지 ÷ 이 수) */
export const restWindows = (windowS: number) => Math.max(1, (WEEK_S - windowS) / windowS)

const amount = (t: Talker, dir: Direction) => (dir === 'out' ? t.bytes_out : dir === 'in' ? t.bytes_in : t.bytes_in + t.bytes_out) || 0

export type VmRow = {
  vmid: number
  name: string
  node: string
  connectionId: string
  now: number
  base: number
  /** 지금 ÷ 평소 (평소가 0 이면 지금이 있으면 Infinity) */
  ratio: number
  level: Level
  /**
   * 7일 기록(상위 목록)에 이 VM 이 있나. 없으면 평소를 모름 (상위 N개 밖으로 밀려난 VM 을 평소 0 으로 치면 급증으로 잘못 판정):
   * 급증·급감 판정에서 빼고 배수는 1
   */
  baseKnown: boolean
}

export function levelOf(now: number, base: number, th: Thresholds = DEFAULT_THRESHOLDS): Level {
  const ratio = base > 0 ? now / base : now > 0 ? Infinity : 1
  if (now >= th.spikeDangerMB * MB && ratio >= th.spikeDangerRatio) return 'danger'
  if (now >= th.spikeWarnMB * MB && ratio >= th.spikeWarnRatio) return 'warn'
  if (base >= th.dropBaseMB * MB && ratio <= th.dropRatio) return 'drop'
  return 'normal'
}

const LEVEL_RANK: Record<Level, number> = { danger: 0, warn: 1, drop: 2, normal: 3 }

/** VM 마다 지금·평소·배수 — 변화 큰 순 (단계 → 배수가 1 에서 먼 순) */
export function vmRows(now: Talker[], week: Talker[], windowS: number, dir: Direction, sort: 'change' | 'volume' = 'change', th: Thresholds = DEFAULT_THRESHOLDS): VmRow[] {
  const weekBy = new Map(week.map(t => [t.vmid, t]))
  const ids = new Set([...now.map(t => t.vmid), ...week.map(t => t.vmid)])
  const nowBy = new Map(now.map(t => [t.vmid, t]))
  const rows: VmRow[] = []
  for (const id of ids) {
    const n = nowBy.get(id), w = weekBy.get(id)
    const cur = n ? amount(n, dir) : 0
    const info = n ?? w!
    if (!w) {
      // 평소 기록이 없는 VM: 판정하지 않음
      rows.push({ vmid: id, name: info.vm_name || `VM ${id}`, node: info.node || '', connectionId: info.connection_id || '', now: cur, base: 0, ratio: 1, level: 'normal', baseKnown: false })
      continue
    }
    const total = amount(w, dir)
    const base = Math.max(0, total - cur) / restWindows(windowS)
    const ratio = base > 0 ? cur / base : cur > 0 ? Infinity : 1
    rows.push({ vmid: id, name: info.vm_name || `VM ${id}`, node: info.node || '', connectionId: info.connection_id || '', now: cur, base, ratio, level: levelOf(cur, base, th), baseKnown: true })
  }
  const away = (r: VmRow) => (r.ratio === Infinity ? 1e9 : Math.abs(Math.log((r.ratio || 1e-6))))
  return rows.sort((a, b) => sort === 'volume'
    ? b.now - a.now
    : LEVEL_RANK[a.level] - LEVEL_RANK[b.level] || away(b) - away(a) || b.now - a.now)
}

/** 7일 동안 (지금 기간 말고는) 없던 연결 */
export function newPairKeys(now: Pair[], week: Pair[]): Set<string> {
  const weekBy = new Map<string, number>()
  for (const p of week) weekBy.set(pairKey(p), (weekBy.get(pairKey(p)) ?? 0) + p.bytes)
  const out = new Set<string>()
  for (const p of now) {
    const w = weekBy.get(pairKey(p))
    if (w === undefined || w <= p.bytes * 1.05 + 1) out.add(pairKey(p))
  }
  return out
}

export type Destination = { key: string; label: string; ip: string; vmid?: number; service: string; now: number; week: number; isNew: boolean }

/** 한 VM 이 보낸 곳 — 지금 / 7일, 7일 동안 없던 곳은 새 */
export function destinationsOf(vmid: number, now: Pair[], week: Pair[], names: ReadonlyMap<number, string>, service: (port: number, proto: string) => string): Destination[] {
  const weekBy = new Map<string, number>()
  for (const p of week) if (p.src_vmid === vmid) weekBy.set(pairKey(p), (weekBy.get(pairKey(p)) ?? 0) + p.bytes)
  const fresh = newPairKeys(now, week)
  return now.filter(p => p.src_vmid === vmid).map(p => ({
    key: pairKey(p), ip: p.dst_ip, vmid: p.dst_vmid || undefined,
    label: p.dst_vmid ? names.get(p.dst_vmid) || p.dst_ip : p.dst_ip,
    service: service(p.dst_port, p.protocol), now: p.bytes, week: weekBy.get(pairKey(p)) ?? p.bytes, isNew: fresh.has(pairKey(p)),
  })).sort((a, b) => b.now - a.now)
}

export type AnomalyKind = 'exfil' | 'scan' | 'risky' | 'spike' | 'drop' | 'new'
export type Anomaly = {
  id: string
  kind: AnomalyKind
  level: 'danger' | 'warn' | 'info'
  vmid?: number
  /** 화면 글에 쓰는 값 */
  who: string
  target?: string
  bytes?: number
  ratio?: number
  count?: number
  service?: string
  /** 흐름 지도에서 빨갛게 칠할 연결 */
  pairKeys: string[]
  /** 스캔: 출발지 주소 · 바깥 주소인지 · 대상 수 / 유출: 7일 동안 처음 보는 주소인지 */
  srcIp?: string; external?: boolean; targets?: number; isNew?: boolean
}

/** 이상 찾기 — 심한 순 */
export function detectAnomalies(input: {
  talkersNow: Talker[]; talkersWeek: Talker[]; pairsNow: Pair[]; pairsWeek: Pair[]; windowS: number
  service: (port: number, proto: string) => string
  thresholds?: Thresholds
  rules?: Rules
  /** '정상으로 표시' id — 새 연결은 연결마다 걸러냄 */
  acked?: ReadonlySet<string>
}): Anomaly[] {
  const { windowS, service } = input
  const th = input.thresholds ?? DEFAULT_THRESHOLDS
  const rules = input.rules ?? DEFAULT_RULES
  // 예외 — 그 주소·VM 이 낀 흐름과 그 VM 의 사용량을 판정에서 뺌
  const skip = excludeMatcher(rules.exclude)
  const keepPair = (p: Pair) => !skip(p.src_ip, p.src_vmid) && !skip(p.dst_ip, p.dst_vmid)
  const keepTalker = (t: Talker) => !skip(undefined, t.vmid)
  const pairsNow = input.pairsNow.filter(keepPair), pairsWeek = input.pairsWeek.filter(keepPair)
  const talkersNow = input.talkersNow.filter(keepTalker), talkersWeek = input.talkersWeek.filter(keepTalker)
  const riskyName = new Map(rules.riskyPorts.map(r => [r.port, r.name]))
  const names = new Map<number, string>()
  for (const t of [...talkersWeek, ...talkersNow]) if (t.vm_name) names.set(t.vmid, t.vm_name)
  const nameOf = (vmid?: number, ip?: string) => (vmid && names.get(vmid)) || (vmid ? `VM ${vmid}` : ip || '')
  const fresh = newPairKeys(pairsNow, pairsWeek)
  const out = vmRows(talkersNow, talkersWeek, windowS, 'out', 'change', th)
  const outBy = new Map(out.map(r => [r.vmid, r]))
  const found: Anomaly[] = []
  const covered = new Set<number>()

  // 유출 의심 — VM → 바깥 주소로 많이 (새 주소거나 그 VM 이 평소보다 많이 보냄)
  const toOutside = new Map<string, { vmid: number; ip: string; bytes: number; keys: string[]; isNew: boolean; svc: string }>()
  for (const p of pairsNow) {
    if (!p.src_vmid || p.dst_vmid) continue
    const k = `${p.src_vmid}|${p.dst_ip}`
    const x = toOutside.get(k) ?? { vmid: p.src_vmid, ip: p.dst_ip, bytes: 0, keys: [], isNew: true, svc: service(p.dst_port, p.protocol) }
    x.bytes += p.bytes
    x.keys.push(pairKey(p))
    x.isNew &&= fresh.has(pairKey(p))
    toOutside.set(k, x)
  }
  for (const x of toOutside.values()) {
    const row = outBy.get(x.vmid)
    const hot = x.isNew || (row && (row.ratio >= th.exfilRatio))
    if (x.bytes >= th.exfilMB * MB && hot) {
      found.push({ id: `exfil:${x.vmid}:${x.ip}`, kind: 'exfil', level: 'danger', vmid: x.vmid, who: nameOf(x.vmid), target: x.ip, bytes: x.bytes, ratio: row?.ratio, service: x.svc, pairKeys: x.keys, isNew: x.isNew })
      covered.add(x.vmid)
    }
  }

  // 스캔 의심 — 한 출발지가 짧은 기간에 대상 10곳 이상 또는 포트 20개 이상
  const bySrc = new Map<string, { vmid?: number; dst: Set<string>; ports: Set<number>; keys: string[]; port: number; proto: string }>()
  for (const p of pairsNow) {
    const x = bySrc.get(p.src_ip) ?? { vmid: p.src_vmid, dst: new Set<string>(), ports: new Set<number>(), keys: [], port: p.dst_port, proto: p.protocol }
    x.dst.add(p.dst_ip)
    x.ports.add(p.dst_port)
    x.keys.push(pairKey(p))
    bySrc.set(p.src_ip, x)
  }
  for (const [ip, x] of bySrc) {
    if (x.dst.size >= th.scanTargets || x.ports.size >= th.scanPorts) {
      found.push({ id: `scan:${ip}`, kind: 'scan', level: 'warn', vmid: x.vmid, who: nameOf(x.vmid, ip), count: x.dst.size >= th.scanTargets ? x.dst.size : x.ports.size, srcIp: ip, external: !x.vmid, targets: x.dst.size, service: x.ports.size === 1 ? service(x.port, x.proto) : undefined, pairKeys: x.keys })
    }
  }

  // 주의 포트 — 바깥에서 VM 의 주의 포트로
  const risky = new Map<string, { vmid: number; port: number; proto: string; bytes: number; keys: string[]; from: Set<string> }>()
  for (const p of pairsNow) {
    if (p.src_vmid || !p.dst_vmid || !riskyName.has(p.dst_port)) continue
    const k = `${p.dst_vmid}|${p.dst_port}`
    const x = risky.get(k) ?? { vmid: p.dst_vmid, port: p.dst_port, proto: p.protocol, bytes: 0, keys: [], from: new Set<string>() }
    x.bytes += p.bytes
    x.keys.push(pairKey(p))
    x.from.add(p.src_ip)
    risky.set(k, x)
  }
  for (const x of risky.values()) {
    found.push({ id: `risky:${x.vmid}:${x.port}`, kind: 'risky', level: 'warn', vmid: x.vmid, who: nameOf(x.vmid), service: riskyName.get(x.port) || service(x.port, x.proto), count: x.from.size, bytes: x.bytes, pairKeys: x.keys })
  }

  // 급증·급감 (유출로 이미 잡은 VM 은 빼고)
  for (const r of out) {
    if (covered.has(r.vmid)) continue
    if (r.level === 'danger' || r.level === 'warn') found.push({ id: `spike:${r.vmid}`, kind: 'spike', level: r.level, vmid: r.vmid, who: r.name, bytes: r.now, ratio: r.ratio, pairKeys: pairsNow.filter(p => p.src_vmid === r.vmid).map(pairKey) })
    else if (r.level === 'drop') found.push({ id: `drop:${r.vmid}`, kind: 'drop', level: 'info', vmid: r.vmid, who: r.name, bytes: r.now, ratio: r.ratio, pairKeys: [] })
  }

  // 새 연결 (VM 이 낀 것만, 하나로 묶어서)
  // MOAVI: 정상으로 표시한 새 연결은 빼고 묶음 (연결마다 따로 표시)
  const newKeys = pairsNow.filter(p => (p.src_vmid || p.dst_vmid) && fresh.has(pairKey(p)) && !input.acked?.has(newPairAckId(pairKey(p))))
  if (newKeys.length) {
    const top = [...newKeys].sort((a, b) => b.bytes - a.bytes)[0]
    found.push({ id: NEW_LINKS_ID, kind: 'new', level: 'info', who: nameOf(top.src_vmid, top.src_ip), target: nameOf(top.dst_vmid, top.dst_ip), service: service(top.dst_port, top.protocol), count: newKeys.length, pairKeys: newKeys.map(pairKey) })
  }

  const rank = { danger: 0, warn: 1, info: 2 }
  return found.filter(a => rules.kinds[a.kind] !== false).sort((a, b) => rank[a.level] - rank[b.level] || (b.bytes ?? 0) - (a.bytes ?? 0))
}

// ── Proxmox RRD (VM 네트워크 기록) ──

export type RrdPoint = { time: number; netin?: number; netout?: number }

/** RRD 점 → 시간·값(초당 바이트) — 방향에 맞게 */
export function rrdSeries(points: RrdPoint[], dir: Direction): Array<{ t: number; v: number }> {
  return points
    .filter(p => p.time && (p.netin != null || p.netout != null))
    .map(p => ({ t: p.time * 1000, v: dir === 'out' ? p.netout || 0 : dir === 'in' ? p.netin || 0 : (p.netin || 0) + (p.netout || 0) }))
}

/** 일주일 기록을 하루씩 자름 — [오늘, 어제, …] 각각 하루 안 시각(0~86400초)·값 */
export function splitDays(series: Array<{ t: number; v: number }>, now = Date.now(), timeZone?: string) {
  const clock = serverClock(timeZone)
  const today = clock(now).date
  const days: Array<Array<{ s: number; v: number }>> = []
  for (const p of series) {
    if (!Number.isFinite(p.t)) continue
    const { date, seconds } = clock(p.t)
    const back = (today - date) / 86_400_000
    if (back < 0 || back > 6) continue
    ;(days[back] ??= []).push({ s: seconds, v: p.v })
  }
  // 기록 없는 날은 빈 칸(hole)이 되므로 map 대신 길이만큼 채움 — 빈 칸은 for…of 에서 'is not iterable'
  return Array.from({ length: days.length }, (_, i) => (days[i] ?? []).sort((a, b) => a.s - b.s))
}

/** 하루 안 시각별 평소 범위 (지난 날들의 최소·최대) — 칸 수 만큼 */
export function dayBand(days: Array<Array<{ s: number; v: number }>>, slots = 48) {
  const lo = new Array(slots).fill(Infinity), hi = new Array(slots).fill(0)
  for (const day of days.slice(1)) {
    for (const p of day ?? []) {
      const i = Math.min(slots - 1, Math.floor((p.s / 86_400) * slots))
      lo[i] = Math.min(lo[i], p.v)
      hi[i] = Math.max(hi[i], p.v)
    }
  }
  return lo.map((l, i) => ({ lo: l === Infinity ? 0 : l, hi: hi[i] }))
}
