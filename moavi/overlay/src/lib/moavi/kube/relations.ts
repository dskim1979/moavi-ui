// MOAVI 쿠버네티스 — 앱 묶음, 자원 사이의 연결, 배포 이력 (순수 함수)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import yaml from "js-yaml"

import { podOwner, podView, workloadView, type Level } from "./model"

export interface Objects { workloads: { kind: string; item: any }[]; pods: any[]; services: any[]; ingresses: any[]; pvcs: any[] }
export interface GraphNode { id: string; kind: string; name: string; namespace: string; level: Level; note: string }
export interface Graph { nodes: GraphNode[]; edges: [string, string][] }

const matches = (selector: Record<string, string> | undefined, labels: Record<string, string> | undefined) =>
  !!selector && Object.keys(selector).length > 0 && Object.entries(selector).every(([k, v]) => labels?.[k] === v)
const idOf = (kind: string, o: any) => `${kind}/${o.metadata.namespace}/${o.metadata.name}`
const WORST: Level[] = ["bad", "warn", "ok", "idle"]
export const worst = (l: Level[]): Level => WORST.find(x => l.includes(x)) ?? "idle"

/** 외부 주소 → 서비스 → 워크로드 → 파드 → 디스크 */
export function graphOf(d: Objects): Graph {
  const nodes = new Map<string, GraphNode>()
  const edges = new Set<string>()
  const add = (kind: string, o: any, level: Level, note = "") => nodes.set(idOf(kind, o), { id: idOf(kind, o), kind, name: o.metadata.name, namespace: o.metadata.namespace, level, note })
  const link = (a: string, b: string) => { if (nodes.has(a) && nodes.has(b)) edges.add(JSON.stringify([a, b])) }

  for (const { kind, item } of d.workloads) {
    const v = workloadView(kind, item)
    add(kind, item, v.level, kind === "CronJob" ? v.note : `${v.ready}/${v.want}`)
  }
  for (const p of d.pods) add("Pod", p, podView(p).level, podView(p).phase)
  for (const c of d.pvcs) add("PersistentVolumeClaim", c, c.status?.phase === "Bound" ? "ok" : "warn", c.status?.capacity?.storage ?? c.status?.phase ?? "")
  for (const s of d.services) {
    const backed = d.pods.filter(p => p.metadata.namespace === s.metadata.namespace && matches(s.spec?.selector, p.metadata.labels))
    const alive = backed.some(p => podView(p).level === "ok")
    add("Service", s, !s.spec?.selector ? "idle" : alive ? "ok" : "bad", s.spec?.type ?? "")
  }
  for (const i of d.ingresses) add("Ingress", i, "ok", [...new Set((i.spec?.rules ?? []).map((r: any) => r.host).filter(Boolean))].join(", "))
  for (const p of d.pods) {
    const ns = p.metadata.namespace
    const owner = podOwner(p)
    let from = owner ? `${owner.kind}/${ns}/${owner.name}` : ""
    const cron = owner?.kind === "Job" ? d.workloads.find(w => w.kind === "Job" && idOf("Job", w.item) === from)?.item.metadata.ownerReferences?.find((r: any) => r.kind === "CronJob") : null
    if (cron) link(`CronJob/${ns}/${cron.name}`, from)
    if (from && !nodes.has(from)) from = ""
    link(from, idOf("Pod", p))
    for (const v of p.spec?.volumes ?? []) if (v.persistentVolumeClaim) link(idOf("Pod", p), `PersistentVolumeClaim/${ns}/${v.persistentVolumeClaim.claimName}`)
    for (const s of d.services) if (s.metadata.namespace === ns && matches(s.spec?.selector, p.metadata.labels)) link(idOf("Service", s), from || idOf("Pod", p))
  }
  for (const i of d.ingresses) {
    const backends = [i.spec?.defaultBackend, ...(i.spec?.rules ?? []).flatMap((r: any) => (r.http?.paths ?? []).map((x: any) => x.backend))]
    for (const b of backends) if (b?.service?.name) link(idOf("Ingress", i), `Service/${i.metadata.namespace}/${b.service.name}`)
  }

  return { nodes: [...nodes.values()], edges: [...edges].map(e => JSON.parse(e)) }
}

export interface AppView { key: string; name: string; namespace: string; manager: string; version: string; level: Level; workloads: number; pods: number; hosts: string[]; members: string[] }

/** 앱 = 같은 네임스페이스에서 이어진 것들. 표식(app.kubernetes.io/instance 등)이 같으면 이어지지 않아도 한 앱 */
export function appsOf(d: Objects): AppView[] {
  const g = graphOf(d)
  const parent = new Map(g.nodes.map(n => [n.id, n.id]))
  const root = (x: string): string => { let r = x; while (parent.get(r) !== r) r = parent.get(r)!; parent.set(x, r); return r }
  const join = (a: string, b: string) => { const [x, y] = [root(a), root(b)]; if (x !== y) parent.set(y, x) }
  const objects = new Map<string, any>()
  for (const { kind, item } of d.workloads) objects.set(idOf(kind, item), item)
  for (const [kind, list] of [["Service", d.services], ["Ingress", d.ingresses], ["PersistentVolumeClaim", d.pvcs], ["Pod", d.pods]] as const) for (const o of list) objects.set(idOf(kind, o), o)
  const label = (o: any) => o?.metadata?.labels?.["app.kubernetes.io/instance"] ?? o?.metadata?.annotations?.["meta.helm.sh/release-name"]
  const first = new Map<string, string>()
  for (const [id, o] of objects) {
    const l = label(o)
    if (!l) continue
    const k = `${o.metadata.namespace}\n${l}`
    if (first.has(k)) join(first.get(k)!, id)
    else first.set(k, id)
  }
  // 이름표가 서로 다른 앱은 이어져 있어도 합치지 않음 (공용 서비스 하나가 모든 앱을 묶어 버리지 않게)
  for (const [a, b] of g.edges) { const [x, y] = [label(objects.get(a)), label(objects.get(b))]; if (!x || !y || x === y) join(a, b) }

  const groups = new Map<string, GraphNode[]>()
  for (const n of g.nodes) groups.set(root(n.id), [...(groups.get(root(n.id)) ?? []), n])

  return [...groups.values()].flatMap(list => {
    const work = list.filter(n => objects.has(n.id) && d.workloads.some(w => idOf(w.kind, w.item) === n.id))
    const pods = list.filter(n => n.kind === "Pod")
    if (!work.length && !pods.length) return []
    const lead = objects.get((work[0] ?? pods[0]).id)
    const named = list.map(n => label(objects.get(n.id))).find(Boolean)
    const hosts = list.filter(n => n.kind === "Ingress" && n.note).flatMap(n => n.note.split(", "))

    return [{
      key: (work[0] ?? pods[0]).id, name: named ?? lead.metadata.labels?.["app.kubernetes.io/name"] ?? lead.metadata.name, namespace: lead.metadata.namespace,
      manager: lead.metadata.annotations?.["argocd.argoproj.io/tracking-id"] ? "Argo CD" : lead.metadata.labels?.["kustomize.toolkit.fluxcd.io/name"] ? "Flux" : lead.metadata.labels?.["app.kubernetes.io/managed-by"] ?? "",
      version: lead.metadata.labels?.["app.kubernetes.io/version"] ?? String((lead.spec?.template?.spec ?? lead.spec)?.containers?.[0]?.image ?? "").split("/").pop()!.split("@")[0],
      level: worst(work.length ? work.map(n => n.level) : pods.map(n => n.level)), workloads: work.length, pods: pods.length, hosts: [...new Set(hosts)], members: list.map(n => n.id),
    }]
  }).sort((a, b) => WORST.indexOf(a.level) - WORST.indexOf(b.level) || a.name.localeCompare(b.name))
}

export interface Revision { revision: number; current: boolean; createdAt: string; images: string[]; cause: string; template: any; changed: DiffLine[] }
export interface DiffLine { op: " " | "+" | "-"; text: string }

/** 줄 단위 차이 (LCS). 바뀐 곳 앞뒤 context 줄만 */
export function lineDiff(a: string, b: string, context = 3): DiffLine[] {
  const [x, y] = [a.split("\n"), b.split("\n")]
  let s = 0
  while (s < x.length && s < y.length && x[s] === y[s]) s++
  let e = 0
  while (e < x.length - s && e < y.length - s && x[x.length - 1 - e] === y[y.length - 1 - e]) e++
  const [mx, my] = [x.slice(s, x.length - e), y.slice(s, y.length - e)]
  const mid: DiffLine[] = []
  if (mx.length * my.length > 4_000_000) mid.push(...mx.map(text => ({ op: "-" as const, text })), ...my.map(text => ({ op: "+" as const, text })))
  else {
    const t = Array.from({ length: mx.length + 1 }, () => new Uint32Array(my.length + 1))
    for (let i = mx.length - 1; i >= 0; i--) for (let j = my.length - 1; j >= 0; j--) t[i][j] = mx[i] === my[j] ? t[i + 1][j + 1] + 1 : Math.max(t[i + 1][j], t[i][j + 1])
    let [i, j] = [0, 0]
    while (i < mx.length || j < my.length) {
      if (i < mx.length && j < my.length && mx[i] === my[j]) { mid.push({ op: " ", text: mx[i] }); i++; j++ }
      else if (i < mx.length && (j >= my.length || t[i + 1][j] >= t[i][j + 1])) mid.push({ op: "-", text: mx[i++] })
      else mid.push({ op: "+", text: my[j++] })
    }
  }
  if (!mid.some(l => l.op !== " ")) return []
  const all = [...x.slice(0, s).map(text => ({ op: " " as const, text })), ...mid, ...x.slice(x.length - e).map(text => ({ op: " " as const, text }))]
  const keep = new Set<number>()
  all.forEach((l, i) => { if (l.op !== " ") for (let k = i - context; k <= i + context; k++) keep.add(k) })
  const out: DiffLine[] = []
  let gap = false
  all.forEach((l, i) => {
    if (keep.has(i)) { out.push(l); gap = false }
    else if (!gap && out.length) { out.push({ op: " ", text: "⋯" }); gap = true }
  })

  return out
}

export const toYaml = (v: unknown) => yaml.dump(v, { lineWidth: 160, noRefs: true })

const dropHash = (t: any) => {
  const { "pod-template-hash": _h, ...labels } = t?.metadata?.labels ?? {}

  return { ...t, metadata: { ...t?.metadata, labels } }
}

/** Deployment 는 ReplicaSet, StatefulSet·DaemonSet 은 ControllerRevision 이 이력 */
export function revisionsOf(kind: string, workload: any, history: any[]): Revision[] {
  const uid = workload.metadata.uid
  const rows = history.filter(h => (h.metadata.ownerReferences ?? []).some((r: any) => r.uid === uid)).map(h => {
    const template = kind === "Deployment" ? dropHash(h.spec?.template) : (({ $patch: _p, ...t }: any) => t)(h.data?.spec?.template ?? {})

    return {
      revision: kind === "Deployment" ? Number(h.metadata.annotations?.["deployment.kubernetes.io/revision"] ?? 0) : Number(h.revision ?? 0),
      createdAt: h.metadata.creationTimestamp, cause: h.metadata.annotations?.["kubernetes.io/change-cause"] ?? "", template,
      images: (template?.spec?.containers ?? []).map((c: any) => c.image),
    }
  }).sort((a, b) => b.revision - a.revision)

  return rows.map((r, i) => ({ ...r, current: i === 0, changed: rows[i + 1] ? lineDiff(toYaml(rows[i + 1].template), toYaml(r.template)) : [] }))
}
