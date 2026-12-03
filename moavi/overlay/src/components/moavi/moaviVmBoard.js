// MOAVI: 'VM 상태 현황' 관제판 계산 (화면과 분리 — 테스트 대상)
//  상태별 대수 · 정상률 · 클러스터 → 노드 → VM 묶기와 정렬 · 위젯 크기에 따른 보기(관제판/색 칸)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { MOAVI_PROBLEM_RANK, moaviIsProblem, moaviProblemState } from './moaviVmHealth'

/** 관제판으로 볼 만큼 큰지 (자동일 때) */
export const BOARD_MIN = { w: 720, h: 400 }
/** 오른쪽 이상 VM 칸을 따로 둘 만큼 넓은지 */
export const RAIL_MIN_W = 1000

/** 보기: settings.view 'board' | 'tiles' | 'auto'(기본) — 자동이면 크기로 */
export function moaviBoardMode(view, w, h) {
  if (view === 'board' || view === 'tiles') return view
  return w >= BOARD_MIN.w && h >= BOARD_MIN.h ? 'board' : 'tiles'
}

const ON = new Set(['running', 'hang-suspect', 'unresponsive'])

/** 상태별 대수 (점검 중 VM 은 점검 중으로만 셈) */
export function moaviCounts(vms) {
  const all = vms || []
  const problems = all.filter(moaviIsProblem)
  const live = all.filter(v => !v.maintenance)
  const k = {
    total: all.length,
    ok: live.filter(v => v.state === 'running' || (v.watch === false && (v.state === 'hang-suspect' || v.state === 'unresponsive'))).length,
    bad: problems.filter(v => v.state === 'unexpected-stop' || v.state === 'unresponsive').length,
    stop: problems.filter(v => v.state === 'unexpected-stop').length,
    hung: problems.filter(v => v.state === 'unresponsive').length,
    warn: problems.filter(v => v.state === 'hang-suspect' || moaviProblemState(v) === 'unexpected-restart').length,
    suspect: problems.filter(v => v.state === 'hang-suspect').length,
    admin: live.filter(v => v.state === 'admin-stop').length,
    off: live.filter(v => v.state === 'stopped').length,
    maint: all.length - live.length,
  }
  return k
}

/** 정상률 (%) = 정상 운영 ÷ 켜져 있어야 할 VM(정상·비정상·주의). 그런 VM 이 없으면 null */
export function moaviHealthPct(k) {
  // 예기치 않은 재시작(주의)은 상태가 running 이라 정상 운영에 이미 들어 있음 — 응답 없음 의심만 더함
  const base = k.ok + k.bad + (k.suspect || 0)
  if (!base) return null
  return Math.round((k.ok / base) * 1000) / 10
}

const rankOf = v => {
  if (moaviIsProblem(v)) return MOAVI_PROBLEM_RANK[moaviProblemState(v)]
  if (v.maintenance) return 10
  if (ON.has(v.state)) return 20
  return 30
}

/** 노드 안 VM 순서: 이상(위험 → 주의) → 점검 중 → 켜진 VM → 꺼진 VM, 같은 무리 안에서는 VMID */
export function moaviSortVms(list) {
  return [...list].sort((a, b) => rankOf(a) - rankOf(b) || (a.vmid || 0) - (b.vmid || 0))
}

/**
 * 클러스터 → 노드 → VM
 *  vms: 위젯이 받은 VM 목록(키 _k 포함), nodes: API 의 nodes('<connId>:<node>' → CPU·메모리)
 *  이상 VM 이 있는 클러스터·노드를 앞으로, 그다음 이름 순
 */
export function moaviBoardGroups(vms, nodes = {}) {
  const clusters = new Map()
  for (const v of vms || []) {
    const ck = v.connId || v.cluster || '?'
    if (!clusters.has(ck)) clusters.set(ck, { key: ck, cluster: v.cluster || ck, nodes: new Map() })
    const c = clusters.get(ck)
    const nk = `${v.connId}:${v.node || '?'}`
    if (!c.nodes.has(nk)) c.nodes.set(nk, { key: nk, node: v.node || '?', usage: nodes?.[nk] || null, vms: [] })
    c.nodes.get(nk).vms.push(v)
  }
  const byProblemThenName = (a, b) => (b.problems > 0) - (a.problems > 0) || String(a.name).localeCompare(String(b.name))
  return [...clusters.values()].map(c => {
    const nodeList = [...c.nodes.values()].map(n => {
      const vmsSorted = moaviSortVms(n.vms)
      return { ...n, name: n.node, vms: vmsSorted, problems: vmsSorted.filter(moaviIsProblem).length }
    }).sort(byProblemThenName)
    return {
      key: c.key, cluster: c.cluster, name: c.cluster, nodes: nodeList,
      vmCount: nodeList.reduce((s, n) => s + n.vms.length, 0),
      problems: nodeList.reduce((s, n) => s + n.problems, 0),
    }
  }).sort(byProblemThenName)
}

/** 0~1 비율 → 정수 % (값이 없으면 null) */
export const moaviPct = (part, whole) => (whole > 0 && part >= 0 ? Math.min(100, Math.round((part / whole) * 100)) : null)
export const moaviCpuPct = cpu => (typeof cpu === 'number' && cpu >= 0 ? Math.min(100, Math.round(cpu * 100)) : null)
