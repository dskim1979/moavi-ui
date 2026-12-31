// MOAVI 관찰 흐름 — 영역·규칙의 관찰 상태를 한곳에 모으는 순수 함수
//  관찰은 막지 않고 기록만 한다. 며칠 볼지는 관리자가 정하고, 기간이 지나도 자동으로 막지 않는다(검토 배지만).
//  규칙 단위 관찰은 엔진이 지원할 때만(GET policy?rule_observations=1 이 rules·pending 배열을 줄 때) 쓴다.
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/enterprise/network/observe/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { zoneEgress, type MicrosegFlow, type MicrosegPolicy, type MicrosegRun, type RuleChange, type RuleObservation } from '@/lib/microseg/types'

const DAY = 86_400_000

/** 시작일을 1일째로 센 날 수(엔진 day 와 같은 셈) — 모르면 null */
export function dayOf(since: string | null | undefined, now: number = Date.now()): number | null {
  const t = since ? Date.parse(since) : NaN
  if (!Number.isFinite(t)) return null
  return Math.max(0, Math.floor((now - t) / DAY)) + 1
}

export type ZoneObservation = {
  id: string
  name: string
  /** 들어오기 관찰 시작(관찰 중일 때만) */
  inSince: string | null
  /** 나가기 관찰 시작(관찰 중일 때만) */
  outSince: string | null
  inDay: number | null
  outDay: number | null
}

/** 들어오기나 나가기 중 하나라도 관찰 중인 영역 — 먼저 시작한 방향 순 */
export function observedZones(policy: Pick<MicrosegPolicy, 'zones'>, now: number = Date.now()): ZoneObservation[] {
  return policy.zones
    .map(z => {
      const inSince = z.state === 'observe' ? z.observe_since ?? null : null
      const outSince = zoneEgress(z) === 'observe' ? z.egress_observe_since ?? null : null
      const observing = z.state === 'observe' || zoneEgress(z) === 'observe'
      return observing ? { id: z.id, name: z.name, inSince, outSince, inDay: dayOf(inSince, now), outDay: dayOf(outSince, now) } : null
    })
    .filter((z): z is ZoneObservation => !!z)
    .sort((a, b) => (Math.max(a.inDay ?? 0, a.outDay ?? 0) - Math.max(b.inDay ?? 0, b.outDay ?? 0)) * -1 || a.name.localeCompare(b.name))
}

/** 지금 관찰 중이거나 정지 중인 규칙(끝냈거나 적용한 것은 빼고) */
export const activeRules = (rules: readonly RuleObservation[]) => rules.filter(r => r.state === 'observe' || r.state === 'paused')

export type Stage = 'zones' | 'observe' | 'review' | 'enforce' | 'operate'
export type StageCounts = Record<Stage, number>
export type NextAction =
  | { kind: 'createZone' }
  | { kind: 'reviewRules'; n: number }
  | { kind: 'applyPending' }
  | { kind: 'reviewRecords' }
  | { kind: 'startObserve' }
  | { kind: 'operate' }

/**
 * 단계 막대의 숫자와 '다음 할 일' 하나.
 *  영역 구성 = 영역 수, 관찰 중 = 관찰 중인 영역 + 관찰·정지 중 규칙, 검토 대기 = 목표 기간을 넘긴 규칙,
 *  적용 = 들어오기가 적용인 영역 + 적용으로 전환한 규칙, 운영·이상 = 설정 불일치·이상 트래픽 수(모르면 0).
 */
export function stageOf(
  policy: Pick<MicrosegPolicy, 'zones' | 'pending_changes'>,
  rules: readonly RuleObservation[] | null,
  operate = 0,
  now: number = Date.now(),
): { counts: StageCounts; current: Stage; next: NextAction } {
  const zones = observedZones(policy, now)
  const active = activeRules(rules ?? [])
  const review = active.filter(r => r.target_passed).length
  const enforcedZones = policy.zones.filter(z => z.state === 'enforce').length
  const enforcedRules = (rules ?? []).filter(r => r.state === 'enforce' && r.observe_action === 'block').length
  const counts: StageCounts = {
    zones: policy.zones.length,
    observe: zones.length + active.length,
    review,
    enforce: enforcedZones + enforcedRules,
    operate,
  }
  const next: NextAction =
    policy.zones.length === 0 ? { kind: 'createZone' }
      : review > 0 ? { kind: 'reviewRules', n: review }
        : policy.pending_changes ? { kind: 'applyPending' }
          : counts.observe > 0 ? { kind: 'reviewRecords' }
            : enforcedZones === 0 ? { kind: 'startObserve' }
              : { kind: 'operate' }
  const current: Stage =
    next.kind === 'createZone' ? 'zones'
      : next.kind === 'reviewRules' || next.kind === 'applyPending' ? 'review'
        : next.kind === 'reviewRecords' ? 'observe'
          : next.kind === 'startObserve' ? 'zones'
            : operate > 0 ? 'operate' : 'enforce'
  return { counts, current, next }
}

/** 계획 실행들에 담긴 규칙 변경(연결마다 같은 초안이라 규칙 ID로 한 번씩) */
export function ruleChangesOf(runs: readonly (MicrosegRun | null | undefined)[]): RuleChange[] {
  const seen = new Map<string, RuleChange>()
  for (const run of runs) {
    const list = (run?.result as { rule_changes?: RuleChange[] } | null | undefined)?.rule_changes
    if (Array.isArray(list)) for (const c of list) if (c && !seen.has(c.rule_id + c.action)) seen.set(c.rule_id + c.action, c)
  }
  return [...seen.values()]
}

/** 실제로 통신을 막게 되는 규칙 변경 — 막기 관찰의 적용 전환, 임시 허용의 관찰 끝내기 */
export function closesTraffic(c: RuleChange): boolean {
  const f = c.after ?? c.before
  if (c.action === 'enforce') return f?.observe_action === 'block'
  if (c.action === 'end') return !!(c.before?.observe_temporary || c.after?.observe_temporary)
  return false
}

/** 적용 단추를 켜기 전에 관리자가 읽고 확인해야 하는 계획인가 */
export const needsRuleAck = (runs: readonly (MicrosegRun | null | undefined)[]) => ruleChangesOf(runs).some(closesTraffic)

/** 규칙의 경로 한 줄 — 영역 이름(없으면 주소 범위) → 영역 · 서비스 */
export function rulePath(f: Pick<MicrosegFlow, 'src_zone_id' | 'src_cidr' | 'dst_zone_id' | 'dst_cidr' | 'proto' | 'dport'>, zoneName: (id: string) => string | undefined, any: string) {
  const end = (zone: string, cidr: string) => (zone ? zoneName(zone) ?? zone : cidr || any)
  const svc = f.proto && f.proto !== 'any' ? `${f.proto.toUpperCase()}${f.dport ? ' ' + f.dport : ''}` : any
  return { from: end(f.src_zone_id, f.src_cidr), to: end(f.dst_zone_id, f.dst_cidr), service: svc }
}

/** 상태마다 고를 수 있는 동작 — 짝을 모두(시작↔끝내기, 정지↔재개, 적용 전환↔관찰로 되돌리기) */
export function rulesActions(r: Pick<RuleObservation, 'state' | 'observe_ended_at'>): Array<'pause' | 'resume' | 'end' | 'enforce' | 'revert' | 'start'> {
  switch (r.state) {
    case 'observe': return ['enforce', 'pause', 'end']
    case 'paused': return ['resume', 'enforce', 'end']
    case 'ended': return ['start']
    case 'enforce': return r.observe_ended_at ? ['revert'] : []
  }
}
