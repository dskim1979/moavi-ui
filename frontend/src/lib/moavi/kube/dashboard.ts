// MOAVI 쿠버네티스 — 대시보드: 모든 클러스터의 지금 상태를 한 번에, 고른 클러스터의 지난 추이
//  여러 사람이 함께 열어 두어도 클러스터에는 15초에 한 번만 물음
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { kube, type Kube } from "./client"
import type { AppUse, Level, Problem } from "./model"
import { targetOf, type KubeCluster } from "./store"
import { eventView, trend, VIEWS, type Trend } from "./views"

const KEEP_MS = 15_000
const WAIT_MS = 20_000
const APPS = 200
const PROBLEMS = 40

export interface DashNode { name: string; level: Level; status: string; control: boolean; cpu: number; memory: number; pods: number; bad: number }
export interface DashApp { kind: string; namespace: string; name: string; ok: number; bad: number }
export interface DashEvent { reason: string; message: string; count: number; at: string; kind: string; name: string; namespace: string }
export interface Use { used: number; of: number }
export interface DashState {
  version: string; metrics: boolean; nodes: DashNode[]; cpu: Use; memory: Use; pods: Use; namespaces: number
  apps: DashApp[]; appCount: number; problems: Problem[]; problemCount: { bad: number; warn: number }; events: DashEvent[]
}
export interface DashCluster { id: string; name: string; readOnly: boolean; state: DashState | null }

const add = <X>(list: X[], f: (x: X) => number) => list.reduce((n, x) => n + f(x), 0)

/** 개요 화면의 자료에서 대시보드에 쓰는 것만. 사용량을 알 수 없으면 앱이 예약한 양 */
export function condense(d: any, events: DashEvent[]): DashState {
  const apps = (d.apps as AppUse[]).map(a => { const ok = add(a.at, x => x.ok); return { kind: a.kind, namespace: a.namespace, name: a.name, ok, bad: Math.max(add(a.at, x => x.bad), a.want - ok, 0) } }).sort((a, b) => b.bad - a.bad || b.ok - a.ok)
  const onNode = (name: string) => (d.apps as AppUse[]).flatMap(a => a.at).filter(x => x.node === name)
  const use = (n: any, what: "cpu" | "memory") => (d.metrics ? n.used?.[what] ?? 0 : n.asked[what])
  const part = (used: number, of: number) => (of > 0 ? Math.min(100, (used / of) * 100) : 0)
  const total = (what: "cpu" | "memory") => ({ used: add(d.nodes, n => use(n, what)), of: add(d.nodes, (n: any) => n[what]) })

  return {
    version: d.version, metrics: d.metrics, namespaces: d.counts.namespaces, cpu: total("cpu"), memory: total("memory"), pods: { used: d.counts.running, of: d.counts.pods },
    nodes: d.nodes.map((n: any) => ({ name: n.name, level: n.level, status: n.status, control: n.roles.includes("control-plane"), cpu: part(use(n, "cpu"), n.cpu), memory: part(use(n, "memory"), n.memory), pods: add(onNode(n.name), x => x.ok + x.bad), bad: add(onNode(n.name), x => x.bad) })),
    apps: apps.slice(0, APPS), appCount: apps.length, problems: d.problems.slice(0, PROBLEMS), events,
    problemCount: { bad: d.problems.filter((p: Problem) => p.level === "bad").length, warn: d.problems.filter((p: Problem) => p.level !== "bad").length },
  }
}

/** 경고 이벤트는 볼 권한이 없거나 늦어도 대시보드를 막지 않음 */
async function warnings(k: Kube): Promise<DashEvent[]> {
  const r = await kube<any>(k, `/api/v1/events?${new URLSearchParams({ fieldSelector: "type=Warning", limit: "500" })}`, { timeoutMs: 8000 }).catch(() => null)

  return (r?.items ?? []).map(eventView).map((e: any) => ({ reason: e.reason ?? "", message: String(e.message ?? "").slice(0, 300), count: e.count, at: String(e.at ?? ""), kind: e.kind ?? "", name: e.name ?? "", namespace: e.namespace ?? "" }))
    .sort((a: DashEvent, b: DashEvent) => b.at.localeCompare(a.at)).slice(0, 12)
}

const soon = async <X>(p: Promise<X>): Promise<X> => {
  let timer: ReturnType<typeof setTimeout> | undefined
  try { return await Promise.race([p, new Promise<never>((_, no) => { timer = setTimeout(() => no(new Error("timeout")), WAIT_MS) })]) } finally { clearTimeout(timer) }
}

const seen = new Map<string, { at: number; state: Promise<DashState | null> }>()
/** 모니터링 앱이 없는 클러스터: 대시보드가 물을 때마다 본 값을 적어 둠 (서버를 다시 시작하면 처음부터) */
const samples = new Map<string, { at: number; cpu: number; memory: number }[]>()
const SAMPLES = 720

async function read(k: Kube): Promise<DashState | null> {
  try {
    const [d, events] = await soon(Promise.all([VIEWS.overview(k, new URLSearchParams()), warnings(k)]))
    const s = condense(d, events)
    if (s.metrics && s.cpu.of && s.memory.of) samples.set(k.id, [...(samples.get(k.id) ?? []), { at: Date.now(), cpu: (s.cpu.used / s.cpu.of) * 100, memory: (s.memory.used / s.memory.of) * 100 }].slice(-SAMPLES))

    return s
  } catch { return null }
}

export async function dashboard(clusters: KubeCluster[]): Promise<DashCluster[]> {
  return Promise.all(clusters.map(async c => {
    const key = `${c.id} ${c.server}`
    let hit = seen.get(key)
    if (!hit || Date.now() - hit.at > KEEP_MS) seen.set(key, hit = { at: Date.now(), state: read({ id: c.id, target: targetOf(c) }) })

    return { id: c.id, name: c.name, readOnly: !!c.readOnly, state: await hit.state }
  }))
}

const SPAN: Record<string, number> = { "1h": 3600e3, "6h": 21600e3, "24h": 86400e3 }
const reach = (t: Trend) => Math.max(...[t.cpu, t.memory].map(p => (p.length > 1 ? p[p.length - 1][0] - p[0][0] : 0)))
/** from: prometheus = 클러스터의 모니터링 앱, seen = 이 서버가 보고 적어 둔 것, starting = 모니터링 앱이 막 모으기 시작해 아직은 적어 둔 것이 더 긺 */
export async function trendOf(c: KubeCluster, range: string): Promise<Trend & { from: "prometheus" | "seen" | "starting" }> {
  const got = await soon(trend({ id: c.id, target: targetOf(c) }, range)).catch(() => null)
  const rows = (samples.get(c.id) ?? []).filter(x => Date.now() - x.at < (SPAN[range] ?? SPAN["6h"]))
  const own: Trend = { cpu: rows.map(x => [x.at, x.cpu]), memory: rows.map(x => [x.at, x.memory]) }
  if (got && reach(got) > 0 && reach(got) >= reach(own)) return { ...got, from: "prometheus" }

  return { ...own, from: got ? "starting" : "seen" }
}
