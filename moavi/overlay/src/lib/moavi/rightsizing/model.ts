// MOAVI 리소스 › 줄일 수 있는 VM — 화면·API 가 함께 쓰는 정책 모양과 계산
//  판단 본체는 엔진(modules/usage/rightsizing.ts — 사용 기록의 평균·p95·최대). 여기 judgeNow 는 사용 기록이 없을 때
//  (보고서 기능이 없는 판·엔진 없음) 지금 사용률로 같은 정책 규칙을 적용하는 대체 계산 — 화면에 '지금 사용률 기준'으로 표시
//
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/rightsizing/ 로 복사합니다. 수정은 moavi/overlay 에서.

export type RsStat = 'avg' | 'p95' | 'max'
export type RsPreset = 'conservative' | 'standard' | 'aggressive'
export type RsPolicy = {
  preset: RsPreset | 'custom'
  days: number
  stat: RsStat
  cpuHeadroom: number
  memHeadroom: number
  minCpu: number
  minMemGiB: number
  minDays: number
  excludeTags: string[]
  excludeVms: string[]
  updatedAt?: string | null
  updatedBy?: string | null
}
export type RsStatus = 'adjust' | 'hold' | 'excluded' | 'keep'
export type RsVm = {
  connId: string; vmid: string; name: string; node: string; connName?: string; type?: string
  cpus: number; memBytes: number; tags?: string[]
  status: RsStatus
  reason?: 'no_history' | 'short_history' | 'tag' | 'vm'
  days: number
  cpuUsed: number | null; memUsed: number | null
  recCpu: number; recMemGiB: number; saveCpu: number; saveMemGiB: number
  cpuMax: number | null; cpuMaxAt: number | null; memMax: number | null; memMaxAt: number | null
}
export type RsResult = {
  policy: RsPolicy
  results: RsVm[]
  /** history: 사용 기록으로 판단 · now: 사용 기록이 없어 지금 사용률로 */
  mode: 'history' | 'now'
  note?: string
}

export const RS_DAYS = [7, 14, 30, 90] as const
export const RS_PRESETS: Record<RsPreset, Pick<RsPolicy, 'days' | 'stat' | 'cpuHeadroom' | 'memHeadroom' | 'minCpu' | 'minMemGiB' | 'minDays'>> = {
  conservative: { days: 90, stat: 'max', cpuHeadroom: 40, memHeadroom: 30, minCpu: 4, minMemGiB: 4, minDays: 30 },
  standard: { days: 30, stat: 'p95', cpuHeadroom: 30, memHeadroom: 20, minCpu: 2, minMemGiB: 2, minDays: 14 },
  aggressive: { days: 14, stat: 'avg', cpuHeadroom: 20, memHeadroom: 10, minCpu: 1, minMemGiB: 1, minDays: 7 },
}
export const RS_DEFAULT: RsPolicy = { preset: 'standard', ...RS_PRESETS.standard, excludeTags: [], excludeVms: [] }

export const GiB = 1024 ** 3

/** 정책이 미리 만든 것과 같으면 그 이름, 아니면 custom */
export function presetOf(p: Omit<RsPolicy, 'preset'>): RsPolicy['preset'] {
  for (const [k, v] of Object.entries(RS_PRESETS) as [RsPreset, (typeof RS_PRESETS)[RsPreset]][]) {
    if ((Object.keys(v) as (keyof typeof v)[]).every(f => v[f] === p[f])) return k
  }
  return 'custom'
}

type NowVm = Omit<RsVm, 'status' | 'reason' | 'days' | 'cpuUsed' | 'memUsed' | 'recCpu' | 'recMemGiB' | 'saveCpu' | 'saveMemGiB' | 'cpuMax' | 'cpuMaxAt' | 'memMax' | 'memMaxAt'> & {
  /** 지금 쓰는 코어 수 · 바이트 */
  cpuNow: number | null; memNow: number | null
}

/** 사용 기록이 없을 때 — 지금 사용률에 정책의 여유율·최소 절감량·제외만 적용 (기간·판단 값·최소 기록은 쓸 수 없음) */
export function judgeNow(vm: NowVm, p: RsPolicy): RsVm {
  const { cpuNow, memNow, ...rest } = vm
  const allocMemGiB = Math.max(1, Math.round(vm.memBytes / GiB))
  const cpus = Math.max(0, Math.round(vm.cpus))
  const recCpu = cpuNow === null ? cpus : Math.min(cpus, Math.max(1, Math.ceil(cpuNow * (1 + p.cpuHeadroom / 100))))
  const recMemGiB = memNow === null ? allocMemGiB : Math.min(allocMemGiB, Math.max(1, Math.ceil((memNow * (1 + p.memHeadroom / 100)) / GiB)))
  const base: RsVm = {
    ...rest, status: 'keep', days: 0, cpuUsed: cpuNow, memUsed: memNow, recCpu, recMemGiB,
    saveCpu: Math.max(0, cpus - recCpu), saveMemGiB: Math.max(0, allocMemGiB - recMemGiB),
    cpuMax: null, cpuMaxAt: null, memMax: null, memMaxAt: null,
  }
  const tags = (vm.tags || []).map(t => t.toLowerCase())
  if (p.excludeVms.includes(`${vm.connId}:${vm.vmid}`)) return { ...base, status: 'excluded', reason: 'vm', saveCpu: 0, saveMemGiB: 0 }
  if (p.excludeTags.some(t => tags.includes(t.toLowerCase()))) return { ...base, status: 'excluded', reason: 'tag', saveCpu: 0, saveMemGiB: 0 }
  if (cpuNow === null || memNow === null) return { ...base, status: 'hold', reason: 'no_history', recCpu: cpus, recMemGiB: allocMemGiB, saveCpu: 0, saveMemGiB: 0 }
  return { ...base, status: base.saveCpu >= p.minCpu || base.saveMemGiB >= p.minMemGiB ? 'adjust' : 'keep' }
}

/** 상태별 개수와 조정 대상 합계 */
export function summarize(rows: RsVm[]) {
  const by = (s: RsStatus) => rows.filter(r => r.status === s)
  const adjust = by('adjust')
  return {
    adjust: adjust.length, hold: by('hold').length, excluded: by('excluded').length, keep: by('keep').length,
    saveCpu: adjust.reduce((s, r) => s + r.saveCpu, 0),
    saveMemGiB: adjust.reduce((s, r) => s + r.saveMemGiB, 0),
  }
}

const pctOf = (part: number | null, whole: number) => (part === null || !(whole > 0) ? 0 : Math.round((part / whole) * 100))

/** 판단 결과를 리소스 개요·보고서가 쓰는 모양(줄일 VM 상위 10대·회수 합계)으로 — 화면과 보고서가 같은 정책 결과를 씀 */
export function overprovisioningFromPolicy<T extends { topOverprovisioned: unknown[]; recoverable?: unknown }>(over: T, rows: RsVm[]): T {
  const adjust = rows.filter(r => r.status === 'adjust')
  const top = [...adjust]
    .sort((a, b) => b.saveMemGiB - a.saveMemGiB || b.saveCpu - a.saveCpu)
    .slice(0, 10)
    .map(r => ({
      id: `${r.connId}:${r.type || 'qemu'}:${r.node}:${r.vmid}`, vmid: r.vmid, name: r.name, node: r.node, connName: r.connName,
      cpuAllocated: r.cpus, cpuUsedPct: pctOf(r.cpuUsed, r.cpus),
      ramAllocatedGB: Math.max(1, Math.round(r.memBytes / GiB)), ramUsedPct: pctOf(r.memUsed, r.memBytes),
      recommendedCpu: r.recCpu, recommendedRamGB: r.recMemGiB, potentialSavings: { cpu: r.saveCpu, ramGB: r.saveMemGiB },
    }))
  const s = summarize(rows)
  return { ...over, topOverprovisioned: top, recoverable: { ramGB: s.saveMemGiB, cpu: s.saveCpu, vms: s.adjust } }
}

const STAT_KO: Record<RsStat, string> = { avg: '평균', p95: '상위 5% 부하(p95)', max: '최대' }
const STAT_EN: Record<RsStat, string> = { avg: 'average', p95: '95th percentile (p95)', max: 'peak' }
const PRESET_KO: Record<RsPolicy['preset'], string> = { conservative: '보수적', standard: '표준', aggressive: '적극적', custom: '사용자 지정' }
const PRESET_EN: Record<RsPolicy['preset'], string> = { conservative: 'Conservative', standard: 'Standard', aggressive: 'Aggressive', custom: 'Custom' }

export const presetName = (p: RsPolicy['preset'], en: boolean) => (en ? PRESET_EN : PRESET_KO)[p]
export const statName = (s: RsStat, en: boolean) => (en ? STAT_EN : STAT_KO)[s]

/** 판단 기준 한 줄 (화면 요약·보고서 '작성 기준') */
export function policyLine(p: RsPolicy, mode: RsResult['mode'], en: boolean): string {
  const basis = mode === 'now'
    ? (en ? 'current usage (no history yet)' : '지금 사용률(사용 기록 없음)')
    : (en ? `last ${p.days} days · ${statName(p.stat, true)}` : `최근 ${p.days}일 · ${statName(p.stat, false)}`)
  return en
    ? `${presetName(p.preset, true)} policy: ${basis}, headroom CPU ${p.cpuHeadroom}% · memory ${p.memHeadroom}%, listed when at least ${p.minCpu} vCPU or ${p.minMemGiB} GB can be saved${mode === 'now' ? '' : `, at least ${p.minDays} days of history`}.`
    : `${presetName(p.preset, false)} 정책: ${basis}, 여유 CPU ${p.cpuHeadroom}% · 메모리 ${p.memHeadroom}%, vCPU ${p.minCpu}개 또는 메모리 ${p.minMemGiB} GB 이상 줄일 수 있으면 조정 대상${mode === 'now' ? '' : `, 기록 ${p.minDays}일 이상`}.`
}

/** 사용률 열 이름 — 화면 두 곳과 보고서가 같은 이름을 씀 (정책의 판단 값 기준) */
export function usageColLabel(p: RsPolicy | null | undefined, mode: RsResult['mode'] | undefined, en: boolean): string {
  if (!p || mode !== 'history') return en ? 'Current use' : '지금 사용률'
  return p.stat === 'p95' ? (en ? 'p95 use' : 'p95 사용률') : p.stat === 'max' ? (en ? 'Peak use' : '최대 사용률') : (en ? 'Avg use' : '평균 사용률')
}

/** 기간 중 최대 부하가 권장량을 넘는지 (줄이면 최대 부하 때 모자랄 수 있음) */
export function peakOver(v: RsVm): { cpu: boolean; mem: boolean } {
  return {
    cpu: v.cpuMax !== null && v.cpuMax > v.recCpu,
    mem: v.memMax !== null && v.memMax > v.recMemGiB * GiB,
  }
}

/** CPU 사용률 표시 — Proxmox 는 순간 부하가 할당 vCPU 를 넘으면 100% 를 넘는 값을 줌 → '100%+' 로 */
export function cpuPctText(pct: number | null): string {
  if (pct === null) return '—'
  return pct > 100 ? '100%+' : `${Math.round(pct)}%`
}
