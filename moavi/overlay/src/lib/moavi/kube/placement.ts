// MOAVI 쿠버네티스 — 서버 → VM → 쿠버네티스 노드 → 파드 연결과 쏠림 점검 (순수 함수)
//  같은 것으로 보는 근거: ① 노드의 systemUUID = VM 의 smbios uuid (확실) ② 이름이 같은 VM 이 하나뿐 (추정)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { nodeView, podOwner, type AppUse } from "./model"

export interface Vm { connectionId: string; cluster: string; host: string; vmid: number; name: string; status: string; uuid?: string }
export interface NodePlace { node: string; controlPlane: boolean; ready: boolean; pods: number; vm: (Vm & { sure: boolean }) | null }
export interface Risk { level: "bad" | "warn"; code: "control-plane" | "quorum" | "workload" | "single-host"; host: string; names: string[]; total?: number }

/** smbios uuid 는 앞 세 덩어리의 바이트 순서가 뒤집혀 보이는 게스트가 있음 (DMI 버전에 따라) */
export const swapUuid = (u: string) => {
  const p = u.toLowerCase().split("-")
  if (p.length !== 5) return u.toLowerCase()
  const rev = (h: string) => (h.match(/../g) ?? []).reverse().join("")

  return [rev(p[0]), rev(p[1]), rev(p[2]), p[3], p[4]].join("-")
}

export function matchNodes(nodes: any[], pods: any[], vms: Vm[]): NodePlace[] {
  const byUuid = new Map<string, Vm>()
  for (const v of vms) if (v.uuid) for (const u of [v.uuid.toLowerCase(), swapUuid(v.uuid)]) if (!byUuid.has(u)) byUuid.set(u, v)
  const count = new Map<string, number>()
  for (const p of pods) if (p.spec?.nodeName && !["Succeeded", "Failed"].includes(p.status?.phase)) count.set(p.spec.nodeName, (count.get(p.spec.nodeName) ?? 0) + 1)

  return nodes.map(n => {
    const v = nodeView(n)
    const sure = v.uuid ? byUuid.get(v.uuid) : undefined
    const short = v.name.split(".")[0].toLowerCase()
    const same = sure ? [] : vms.filter(x => x.name.split(".")[0].toLowerCase() === short && !(v.uuid && x.uuid))
    const vm = sure ?? (same.length === 1 ? same[0] : undefined)

    return { node: v.name, controlPlane: v.roles.some(r => r === "control-plane" || r === "etcd"), ready: v.status === "Ready", pods: count.get(v.name) ?? 0, vm: vm ? { ...vm, sure: !!sure } : null }
  })
}

export const hostOf = (p: NodePlace) => (p.vm ? [p.vm.cluster, p.vm.host].filter(Boolean).join(" / ") : "")

/** 서버 한 대가 멈추면 무엇이 멈추는지 */
export function findRisks(places: NodePlace[], pods: any[]): Risk[] {
  const risks: Risk[] = []
  const linked = places.filter(p => p.vm)
  const hosts = new Map<string, NodePlace[]>()
  for (const p of linked) hosts.set(hostOf(p), [...(hosts.get(hostOf(p)) ?? []), p])
  if (linked.length === places.length && places.length > 1 && hosts.size === 1) risks.push({ level: "bad", code: "single-host", host: [...hosts.keys()][0], names: places.map(p => p.node) })
  const cps = places.filter(p => p.controlPlane)
  if (cps.length > 1 && hosts.size > 1) for (const [host, list] of hosts) {
    const here = list.filter(p => p.controlPlane)
    if (here.length === cps.length) risks.push({ level: "bad", code: "control-plane", host, names: here.map(p => p.node), total: cps.length })
    else if (cps.length - here.length < Math.floor(cps.length / 2) + 1) risks.push({ level: "bad", code: "quorum", host, names: here.map(p => p.node), total: cps.length })
  }
  if (hosts.size > 1) {
    const at = new Map(linked.map(p => [p.node, hostOf(p)]))
    const groups = new Map<string, { host: Set<string>; n: number; label: string }>()
    for (const p of pods) {
      const owner = podOwner(p)
      if (!owner || owner.kind === "DaemonSet" || owner.kind === "Job" || owner.kind === "Node" || p.status?.phase !== "Running") continue
      const label = `${p.metadata.namespace}/${owner.name}`
      const g = groups.get(`${owner.kind} ${label}`) ?? { host: new Set<string>(), n: 0, label }
      g.host.add(at.get(p.spec?.nodeName) ?? "?")
      g.n++
      groups.set(`${owner.kind} ${label}`, g)
    }
    const perHost = new Map<string, string[]>()
    for (const g of groups.values()) if (g.n > 1 && g.host.size === 1 && !g.host.has("?")) perHost.set([...g.host][0], [...(perHost.get([...g.host][0]) ?? []), g.label])
    for (const [host, names] of perHost) risks.push({ level: "warn", code: "workload", host, names: names.sort() })
  }

  return risks
}

export interface Affected { kind: string; namespace: string; name: string; left: number; total: number; after: "moves" | "stays" | "gone" | "none" }
export interface Impact { manage: "ok" | "lost" | "unknown"; left: number; total: number; stopped: Affected[]; reduced: Affected[]; same: number }

/** 서버 하나가 멈추면: 관리(과반수)가 이어지는지, 앱마다 정상 파드가 몇 개 남는지. 노드마다 하나씩 도는 것(DaemonSet·정적 파드)은 세지 않음 */
export const whatIf = (places: NodePlace[], apps: AppUse[], host: string): Impact => lossOf(places, apps, new Set(places.filter(p => hostOf(p) === host).map(p => p.node)))
/** 이 노드들이 멈추면 */
export function lossOf(places: NodePlace[], apps: AppUse[], gone: Set<string>): Impact {
  const cps = places.filter(p => p.controlPlane)
  const left = cps.filter(p => p.ready && !gone.has(p.node)).length
  const manage = !cps.length ? "unknown" : left >= Math.floor(cps.length / 2) + 1 ? "ok" : "lost"
  const spare = manage !== "lost" && places.some(p => p.ready && !gone.has(p.node))
  const r: Impact = { manage, left, total: cps.length, stopped: [], reduced: [], same: 0 }
  for (const a of apps) {
    if (a.kind === "DaemonSet" || a.kind === "Static") continue
    const total = a.at.reduce((n, x) => n + x.ok, 0)
    if (!total) continue
    const still = a.at.reduce((n, x) => n + (gone.has(x.node) ? 0 : x.ok), 0)
    if (still === total) { r.same++; continue }
    const after = a.kind === "Pod" ? "gone" : !spare ? "none" : a.kind === "StatefulSet" ? "stays" : "moves"
    ;(still ? r.reduced : r.stopped).push({ kind: a.kind, namespace: a.namespace, name: a.name, left: still, total, after })
  }
  const byName = (a: Affected, b: Affected) => a.namespace.localeCompare(b.namespace) || a.name.localeCompare(b.name)
  r.stopped.sort(byName)
  r.reduced.sort(byName)

  return r
}

/** 노드를 서버 세 대에 번갈아 나눈 예시 (관리 노드부터) */
export function splitExample(places: NodePlace[], name: (i: number) => string): NodePlace[] {
  return [...places].sort((a, b) => Number(b.controlPlane) - Number(a.controlPlane) || a.node.localeCompare(b.node)).map((p, i) => (p.vm ? { ...p, vm: { ...p.vm, cluster: "", host: name(i % 3) } } : p))
}
