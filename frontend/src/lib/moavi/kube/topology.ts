// MOAVI 쿠버네티스 — 구성도: 들어오는 길 → 서비스 → 앱 → 노드(VM) → 물리 서버 (순수 함수, 화면도 함께 씀)
//  앱까지와 앱이 도는 노드는 클러스터에서(topologyOf), 노드 뒤의 VM·서버는 서버 연결과 같은 자료에서(withHosts) 옴
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { appUse, nodeView, podView, workloadView, type Level } from "./model"
import { hostOf, type NodePlace } from "./placement"

export const COLUMNS = ["entry", "service", "app", "node", "host"] as const
export type Column = (typeof COLUMNS)[number]
export type Why = "noService" | "noPods" | "notReady" | "down" | "nodeDown" | "oneHost"
export interface Item {
  id: string; col: Column; kind: string; name: string; namespace: string; level: Level
  /** 이름 아래 한 줄: 주소, 포트, 정상/원하는 수 */
  note: string
  why?: Why
  system?: boolean
  ready?: number; want?: number
  disks?: string[]
}
export type Link = [from: string, to: string, pods?: number]
export interface Topology { items: Item[]; links: Link[] }
export interface TopologyInput { nodes: any[]; pods: any[]; workloads: { kind: string; item: any }[]; services: any[]; ingresses: any[]; routes: any[] }

const SYSTEM = /^(kube-(system|public|node-lease|flannel)|.*-system|tigera-operator|local-path-storage)$/
const idOf = (kind: string, namespace: string, name: string) => `${kind}/${namespace}/${name}`
const picks = (selector: Record<string, string> | undefined, labels: Record<string, string> | undefined) =>
  !!selector && Object.keys(selector).length > 0 && Object.entries(selector).every(([k, v]) => labels?.[k] === v)

export function topologyOf(d: TopologyInput): Topology {
  const items = new Map<string, Item>()
  const links = new Map<string, Link>()
  const add = (i: Omit<Item, "id">) => { const id = idOf(i.kind, i.namespace, i.name); items.set(id, { id, ...i, ...(SYSTEM.test(i.namespace) ? { system: true } : {}) }); return id }
  const link = (a: string, b: string, n?: number) => { if (items.has(a) && items.has(b)) links.set(`${a}\n${b}`, n === undefined ? [a, b] : [a, b, n]) }

  for (const n of d.nodes) { const v = nodeView(n); add({ col: "node", kind: "Node", namespace: "", name: v.name, level: v.level, note: v.ip, ...(v.level === "bad" ? { why: "nodeDown" } : {}) }) }

  // 앱: 늘 떠 있어야 하는 것(Deployment 등)은 파드가 없어도, 나머지(Job 등)는 지금 도는 것만
  const long = d.workloads.filter(w => ["Deployment", "StatefulSet", "DaemonSet"].includes(w.kind))
  for (const { kind, item } of long) { const v = workloadView(kind, item); add({ col: "app", kind, namespace: item.metadata.namespace, name: item.metadata.name, level: v.level, note: "", ready: v.ready, want: v.want }) }
  const uses = appUse(d.pods)
  for (const a of uses) {
    const id = idOf(a.kind, a.namespace, a.name)
    const [ok, bad] = a.at.reduce(([x, y], n) => [x + n.ok, y + n.bad], [0, 0])
    if (!items.has(id)) add({ col: "app", kind: a.kind, namespace: a.namespace, name: a.name, level: !bad ? "ok" : ok ? "warn" : "bad", note: "", ready: ok, want: ok + bad })
    for (const x of a.at) if (x.node) link(id, idOf("Node", "", x.node), x.ok + x.bad)
  }
  const owners = new Map(d.pods.map(p => { const [a] = appUse([p]); return [p, a && idOf(a.kind, a.namespace, a.name)] as const }))
  for (const p of d.pods) {
    const app = items.get(owners.get(p) ?? "")
    if (app) for (const v of p.spec?.volumes ?? []) { const name = v.persistentVolumeClaim?.claimName; if (name && !app.disks?.includes(name)) (app.disks ??= []).push(name) }
  }

  // 서비스 → 앱. 파드가 없어도 선택 조건이 앱의 이름표와 맞으면 이음 (끊긴 길도 보이게)
  const targets = [...d.ingresses, ...d.routes].map(o => ({ o, to: backends(o) }))
  const asked = new Set(targets.flatMap(t => t.to))
  for (const s of d.services) {
    const ns = s.metadata.namespace
    const key = `${ns}/${s.metadata.name}`
    if (!s.spec?.selector && !asked.has(key)) continue
    const backed = d.pods.filter(p => p.metadata.namespace === ns && podView(p).level !== "idle" && picks(s.spec?.selector, p.metadata.labels))
    const alive = backed.some(p => podView(p).level === "ok")
    const why: Why | undefined = !s.spec?.selector || alive ? undefined : backed.length ? "notReady" : "noPods"
    const outside = (s.status?.loadBalancer?.ingress ?? []).map((x: any) => x.ip ?? x.hostname).filter(Boolean)
    const ports = (s.spec?.ports ?? []).map((p: any) => (p.nodePort && s.spec.type === "NodePort" ? `${p.port}→${p.nodePort}` : p.port)).join(", ")
    const id = add({ col: "service", kind: "Service", namespace: ns, name: s.metadata.name, level: !s.spec?.selector ? "idle" : why ? "bad" : "ok", note: [s.spec?.type === "ClusterIP" ? "" : s.spec?.type, ports].filter(Boolean).join(" · "), why })
    for (const p of backed) link(id, owners.get(p) ?? "")
    for (const { kind, item } of long) if (item.metadata.namespace === ns && picks(s.spec?.selector, item.spec?.template?.metadata?.labels)) link(id, idOf(kind, ns, item.metadata.name))
    if (["LoadBalancer", "NodePort"].includes(s.spec?.type)) {
      const entry = add({ col: "entry", kind: s.spec.type, namespace: ns, name: s.metadata.name, level: why ? "bad" : s.spec.type === "LoadBalancer" && !outside.length ? "warn" : "ok", note: outside.length ? outside.slice(0, 2).join(", ") + (outside.length > 2 ? ` +${outside.length - 2}` : "") : s.spec.type === "NodePort" ? ports : "", why: why ? "down" : undefined })
      link(entry, id)
    }
  }
  for (const { o, to } of targets) {
    const found = to.map(x => items.get(`Service/${x}`))
    const why: Why | undefined = found.some(x => !x) ? "noService" : found.some(x => x?.level === "bad") ? "down" : undefined
    const hosts = [...new Set<string>([...(o.spec?.hostnames ?? []), ...(o.spec?.rules ?? []).map((r: any) => r.host)].filter(Boolean))]
    const id = add({ col: "entry", kind: o.kind === "HTTPRoute" || d.routes.includes(o) ? "HTTPRoute" : "Ingress", namespace: o.metadata.namespace, name: o.metadata.name, level: why ? "bad" : "ok", note: hosts.join(", "), why })
    for (const x of to) link(id, `Service/${x}`)
  }

  return { items: [...items.values()], links: [...links.values()] }
}

/** Ingress·HTTPRoute 가 보내는 서비스 ('네임스페이스/이름') */
function backends(o: any): string[] {
  const ns = o.metadata.namespace
  const ingress = [o.spec?.defaultBackend, ...(o.spec?.rules ?? []).flatMap((r: any) => (r.http?.paths ?? []).map((p: any) => p.backend))].map(b => b?.service?.name && `${ns}/${b.service.name}`)
  const route = (o.spec?.rules ?? []).flatMap((r: any) => r.backendRefs ?? []).map((b: any) => (b.kind ?? "Service") === "Service" && b.name && `${b.namespace ?? ns}/${b.name}`)

  return [...new Set<string>([...ingress, ...route].filter(Boolean))]
}

/** 노드 뒤에 VM 과 물리 서버를 붙이고, 여러 개로 늘렸는데 서버 한 대에 몰린 앱을 표시 */
export function withHosts(t: Topology, places: NodePlace[]): Topology {
  const host = new Map(places.filter(p => p.vm).map(p => [idOf("Node", "", p.node), { name: hostOf(p), vm: p.vm! }]))
  const names = [...new Set([...host.values()].map(h => h.name))]
  const at = new Map<string, Set<string>>()
  for (const [a, b] of t.links) if (b.startsWith("Node//")) at.set(a, (at.get(a) ?? new Set()).add(host.get(b)?.name ?? `?${b}`))
  const items = t.items.map((i): Item => {
    const h = i.col === "node" ? host.get(i.id) : undefined
    if (h) return { ...i, note: [`VM ${h.vm.vmid}`, i.note].filter(Boolean).join(" · ") }
    // 서버가 한 대뿐이면 모두가 그러므로 앱마다 말하지 않음
    const alone = i.col === "app" && names.length > 1 && i.kind !== "DaemonSet" && i.kind !== "Static" && (i.want ?? 0) > 1 && at.get(i.id)?.size === 1 && ![...at.get(i.id)!][0].startsWith("?")

    return alone && i.level === "ok" ? { ...i, level: "warn", why: "oneHost" } : i
  })

  return {
    items: [...items, ...names.map((name): Item => ({ id: `Host//${name}`, col: "host", kind: "Host", namespace: "", name, level: "ok", note: `VM × ${[...host.values()].filter(h => h.name === name).length}` }))],
    links: [...t.links, ...[...host].map(([id, h]): Link => [id, `Host//${h.name}`])],
  }
}

const RANK: Record<Level, number> = { bad: 0, warn: 1, ok: 2, idle: 3 }
export const MAX_APPS = 120

/** 보일 것만: 네임스페이스·시스템 앱 거르기, 문제 있는 앱부터 MAX_APPS 개. 노드와 서버는 늘 남김 */
export function narrow(t: Topology, o: { ns: string; system: boolean; badOnly: boolean }): Topology & { hidden: number } {
  const own = (i: Item) => i.col === "node" || i.col === "host"
  let keep = t.items.filter(i => own(i) || ((!o.ns || i.namespace === o.ns) && (o.system || !!o.ns || !i.system)))
  if (o.badOnly) {
    const bad = new Set<string>()
    for (const i of keep) if (!own(i) && (i.level === "bad" || i.level === "warn")) for (const id of chain(t, i.id)) bad.add(id)
    keep = keep.filter(i => own(i) || bad.has(i.id))
  }
  const apps = keep.filter(i => i.col === "app").sort((a, b) => RANK[a.level] - RANK[b.level] || a.namespace.localeCompare(b.namespace) || a.name.localeCompare(b.name))
  const drop = new Set(apps.slice(MAX_APPS).map(i => i.id))
  if (drop.size) {
    // 앱이 빠져 갈 곳이 없어진 서비스와 길도 함께 뺌 (원래 이어진 앱이 없던 것은 남김: 그게 문제이므로)
    for (const col of ["service", "entry"] as const) for (const i of keep) if (i.col === col) { const to = t.links.filter(l => l[0] === i.id).map(l => l[1]); if (to.length && to.every(x => drop.has(x))) drop.add(i.id) }
  }
  const items = keep.filter(i => !drop.has(i.id))
  const ids = new Set(items.map(i => i.id))

  return { items, links: t.links.filter(([a, b]) => ids.has(a) && ids.has(b)), hidden: Math.max(0, apps.length - MAX_APPS) }
}

/** 이것에 걸린 길: 왼쪽(무엇이 이리로 오는지)과 오른쪽(무엇 위에서 도는지)을 따로 따라감 */
export function chain(t: Topology, id: string): Set<string> {
  const seen = new Set([id])
  for (const [from, to] of [[0, 1], [1, 0]] as const) {
    const next = new Map<string, string[]>()
    for (const l of t.links) next.set(l[from], [...(next.get(l[from]) ?? []), l[to]])
    const queue = [id]
    const went = new Set(queue)
    while (queue.length) for (const n of next.get(queue.pop()!) ?? []) if (!went.has(n)) { went.add(n); seen.add(n); queue.push(n) }
  }

  return seen
}

/** 카드의 세로 자리. 앱을 먼저 놓고 양옆은 이어진 것들의 가운데로, 겹치면 아래로 밀고 열 전체를 다시 가운데로 */
export function layout(t: Topology, step: number): { y: Map<string, number>; height: number } {
  const y = new Map<string, number>()
  const of = (c: Column) => t.items.filter(i => i.col === c)
  const near = (id: string) => { const n = t.links.flatMap(([a, b]) => (a === id ? [y.get(b)] : b === id ? [y.get(a)] : [])).filter((v): v is number => v !== undefined); return n.length ? n.reduce((a, b) => a + b, 0) / n.length : null }
  const hostName = new Map(t.links.filter(l => l[1].startsWith("Host//")).map(l => [l[0], l[1]]))
  const put = (list: { id: string; want: number | null }[]) => {
    let last = -step
    for (const x of list) { const at = Math.max(last + step, x.want ?? last + step); y.set(x.id, at); last = at }
    const linked = list.filter(x => x.want !== null)
    if (!linked.length) return
    const off = linked.reduce((s, x) => s + y.get(x.id)! - x.want!, 0) / linked.length
    const up = Math.min(off, Math.min(...list.map(x => y.get(x.id)!)))
    if (up > 0) for (const x of list) y.set(x.id, y.get(x.id)! - up)
  }
  const byWant = (a: { id: string; want: number | null }, b: { id: string; want: number | null }) => (a.want ?? Infinity) - (b.want ?? Infinity) || a.id.localeCompare(b.id, undefined, { numeric: true })
  const apps = of("app").sort((a, b) => a.namespace.localeCompare(b.namespace) || RANK[a.level] - RANK[b.level] || a.name.localeCompare(b.name))
  apps.forEach((a, i) => y.set(a.id, i * step))
  for (const c of ["service", "entry"] as const) put(of(c).map(i => ({ id: i.id, want: near(i.id) })).sort(byWant))
  // 같은 서버의 노드끼리 붙여 선이 엇갈리지 않게
  put(of("node").sort((a, b) => (hostName.get(a.id) ?? "~").localeCompare(hostName.get(b.id) ?? "~", undefined, { numeric: true }) || a.name.localeCompare(b.name, undefined, { numeric: true })).map(i => ({ id: i.id, want: near(i.id) })))
  put(of("host").map(i => ({ id: i.id, want: near(i.id) })).sort(byWant))

  return { y, height: Math.max(step, ...[...y.values()].map(v => v + step)) }
}
