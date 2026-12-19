// MOAVI 쿠버네티스 — 보기: 화면 하나가 부르는 읽기 작업들. 클러스터의 자원은 그때그때 읽고 저장하지 않음
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { argoItem, certView, decodeRelease, fluxItem, latestSecrets, releaseView, veleroBackup, type CertView } from "./addons"
import { kube, KubeError, kubeList, type Kube } from "./client"
import { docs } from "./helm/plan"
import { basePath, checkName, KINDS, known, refFromKey, resourcePath, type KindRef } from "./kinds"
import { cleanObject } from "./mask"
import { appUse, condition, findProblems, nodeView, podOwner, podRequests, podView, quantity, workloadView } from "./model"
import { accessRows, auditCluster, auditPods, bySeverity, vulnsByImage } from "./posture"
import { rbacCis } from "./rbac-cis"
import { appsOf, graphOf, revisionsOf, toYaml, type Objects } from "./relations"
import { topologyOf } from "./topology"

export type Query = URLSearchParams
const TABLE = "application/json;as=Table;v=v1;g=meta.k8s.io,application/json"
const META = "application/json;as=PartialObjectMetadataList;v=v1;g=meta.k8s.io,application/json"
const ref = (kind: string) => known(kind)!
const nsOf = (q: Query) => { const n = q.get("ns"); return n ? checkName(n, "namespace") : null }

/** 없는 종류(설치 안 됨)·권한 없음은 빈 목록으로, 연결 실패는 그대로 오류로 */
async function optional(k: Kube, path: string, o: Parameters<typeof kubeList>[3] = {}): Promise<{ items: any[]; state: "ok" | "absent" | "denied" }> {
  try {
    return { items: (await kubeList(k, path, 5000, o)).items, state: "ok" }
  } catch (e) {
    if (e instanceof KubeError && e.status === 404) return { items: [], state: "absent" }
    if (e instanceof KubeError && e.status === 403) return { items: [], state: "denied" }
    throw e
  }
}
const items = async (k: Kube, kind: string, ns: string | null = null) => (await kubeList(k, resourcePath(ref(kind), ns))).items
const soft = async (k: Kube, kind: string, ns: string | null = null) => (await optional(k, resourcePath(ref(kind), ns))).items

/** 목록에 없는 종류: API 서버에 복수형 이름과 네임스페이스 여부를 물음 */
export async function resolveKind(k: Kube, r: KindRef | { kind: string; group: string; version: string }): Promise<KindRef> {
  if ("plural" in r) return r
  const d = await kube<any>(k, basePath(r))
  const hit = (d.resources ?? []).find((x: any) => x.kind === r.kind && !x.name.includes("/"))
  if (!hit) throw new KubeError(`The cluster has no ${r.kind} in ${r.group}/${r.version}`, 404)

  return { ...r, plural: hit.name, namespaced: !!hit.namespaced }
}

async function workloads(k: Kube, ns: string | null = null) {
  const kinds = ["Deployment", "StatefulSet", "DaemonSet", "Job", "CronJob"]
  const lists = await Promise.all(kinds.map(x => soft(k, x, ns)))

  return kinds.flatMap((kind, i) => lists[i].map(item => ({ kind, item })))
}

async function usage(k: Kube, what: "nodes" | "pods", ns: string | null = null) {
  return optional(k, `/apis/metrics.k8s.io/v1beta1${what === "pods" && ns ? `/namespaces/${ns}` : ""}/${what}`).catch(() => ({ items: [], state: "absent" as const }))
}

async function overview(k: Kube) {
  const [version, nodes, pods, work, pvcs, namespaces, nodeUse] = await Promise.all([
    kube<any>(k, "/version"), items(k, "Node"), items(k, "Pod"), workloads(k), soft(k, "PersistentVolumeClaim"), soft(k, "Namespace"), usage(k, "nodes"),
  ])
  const use = new Map(nodeUse.items.map(n => [n.metadata.name, n.usage]))
  const asked = new Map<string, { cpu: number; memory: number; pods: number }>()
  for (const p of pods) {
    if (!p.spec?.nodeName || ["Succeeded", "Failed"].includes(p.status?.phase)) continue
    const r = podRequests(p)
    const a = asked.get(p.spec.nodeName) ?? { cpu: 0, memory: 0, pods: 0 }
    asked.set(p.spec.nodeName, { cpu: a.cpu + r.cpu, memory: a.memory + r.memory, pods: a.pods + 1 })
  }
  const clientCert = k.target.auth.cert ? certView("", "MOAVI", k.target.auth.cert) : null

  return {
    version: version?.gitVersion ?? "", platform: version?.platform ?? "", metrics: nodeUse.state === "ok" && nodeUse.items.length > 0,
    nodes: nodes.map(n => { const v = nodeView(n); const u = use.get(v.name); return { ...v, asked: asked.get(v.name) ?? { cpu: 0, memory: 0, pods: 0 }, used: u ? { cpu: quantity(u.cpu), memory: quantity(u.memory) } : null } }),
    counts: { namespaces: namespaces.length, pods: pods.filter(p => podView(p).level !== "idle").length, running: pods.filter(p => podView(p).level === "ok").length, workloads: work.filter(w => w.kind !== "Job").length, volumes: pvcs.length, finished: pods.filter(p => podView(p).level === "idle").length },
    apps: appUse(pods, work),
    problems: findProblems({ nodes, pods, workloads: work, pvcs }).slice(0, 200), accessExpires: clientCert?.notAfter ?? null,
  }
}

async function list(k: Kube, q: Query) {
  const r = await resolveKind(k, refFromKey(q.get("kind") ?? "Pod"))
  const params = new URLSearchParams({ limit: "500" })
  for (const [from, to] of [["label", "labelSelector"], ["field", "fieldSelector"], ["next", "continue"]] as const) { const v = q.get(from); if (v) params.set(to, v.slice(0, 4000)) }
  const t = await kube<any>(k, `${resourcePath(r, nsOf(q))}?${params}`, { accept: TABLE })
  // 시크릿 표에는 종류와 개수만 있고 값은 없음
  const columns = (t.columnDefinitions ?? []).map((c: any) => ({ name: c.name, wide: (c.priority ?? 0) > 0 }))
  const rows = (t.rows ?? []).map((x: any) => ({ cells: (x.cells ?? []).map((c: any) => (c === null || c === undefined ? "" : String(c))), name: x.object?.metadata?.name ?? "", namespace: x.object?.metadata?.namespace ?? null, createdAt: x.object?.metadata?.creationTimestamp ?? null }))

  return { kind: r.kind, namespaced: r.namespaced, columns, rows, next: t.metadata?.continue || null, more: t.metadata?.remainingItemCount ?? 0 }
}

export const eventView = (e: any) => ({ type: e.type, reason: e.reason, message: e.message ?? e.note, count: e.count ?? e.series?.count ?? 1, at: e.lastTimestamp ?? e.eventTime ?? e.series?.lastObservedTime ?? e.metadata.creationTimestamp, kind: e.involvedObject?.kind, name: e.involvedObject?.name, namespace: e.involvedObject?.namespace ?? e.metadata.namespace })
const newest = (a: { at: string }, b: { at: string }) => String(b.at).localeCompare(String(a.at))

async function object(k: Kube, q: Query) {
  const r = await resolveKind(k, refFromKey(q.get("kind") ?? ""))
  const name = checkName(q.get("name"), "name", true)
  const ns = r.namespaced ? checkName(q.get("ns"), "namespace") : null
  const raw = await kube<any>(k, resourcePath(r, ns, name))
  const sel = new URLSearchParams({ fieldSelector: `involvedObject.name=${name},involvedObject.kind=${r.kind}` })
  const events = await optional(k, `/api/v1${ns ? `/namespaces/${ns}` : ""}/events?${sel}`).catch(() => ({ items: [] as any[] }))
  const o = cleanObject({ apiVersion: r.group ? `${r.group}/${r.version}` : r.version, kind: r.kind, ...raw })
  const selector = raw.spec?.selector?.matchLabels ?? (r.kind === "Service" ? raw.spec?.selector : undefined)
  const pods = selector && ns && Object.keys(selector).length ? (await optional(k, `/api/v1/namespaces/${ns}/pods?labelSelector=${encodeURIComponent(Object.entries(selector).map(([a, b]) => `${a}=${b}`).join(","))}`)).items : []

  return { yaml: toYaml(o), kind: r.kind, name, namespace: ns, createdAt: raw.metadata?.creationTimestamp, labels: raw.metadata?.labels ?? {}, secretKeys: r.kind === "Secret" ? Object.keys(raw.data ?? {}) : undefined, replicas: raw.spec?.replicas, suspended: raw.spec?.suspend, unschedulable: raw.spec?.unschedulable,
    containers: r.kind === "Pod" ? [...(raw.spec?.containers ?? []), ...(raw.spec?.initContainers ?? [])].map((c: any) => c.name) : undefined, owner: r.kind === "Pod" ? podOwner(raw) : undefined,
    pods: pods.map(p => ({ name: p.metadata.name, node: p.spec?.nodeName ?? "", ...podView(p) })), events: events.items.map(eventView).sort(newest).slice(0, 100) }
}

async function gather(k: Kube, ns: string | null): Promise<Objects> {
  const [work, pods, services, ingresses, pvcs] = await Promise.all([workloads(k, ns), items(k, "Pod", ns), items(k, "Service", ns), soft(k, "Ingress", ns), soft(k, "PersistentVolumeClaim", ns)])

  return { workloads: work, pods, services, ingresses, pvcs }
}

async function topology(k: Kube) {
  const kinds = ["Deployment", "StatefulSet", "DaemonSet"]
  const [nodes, pods, services, ingresses, routes, ...work] = await Promise.all([items(k, "Node"), items(k, "Pod"), items(k, "Service"), soft(k, "Ingress"), optional(k, "/apis/gateway.networking.k8s.io/v1/httproutes").then(r => r.items), ...kinds.map(x => soft(k, x))])

  return topologyOf({ nodes, pods, services, ingresses, routes, workloads: kinds.flatMap((kind, i) => work[i].map(item => ({ kind, item }))) })
}

async function history(k: Kube, q: Query) {
  const kind = q.get("kind") ?? ""
  if (!["Deployment", "StatefulSet", "DaemonSet"].includes(kind)) throw new KubeError("This kind has no revision history", 400)
  const ns = checkName(q.get("ns"), "namespace")
  const w = await kube<any>(k, resourcePath(ref(kind), ns, checkName(q.get("name"))))
  const rows = (await kubeList(k, kind === "Deployment" ? resourcePath(ref("ReplicaSet"), ns) : `/apis/apps/v1/namespaces/${ns}/controllerrevisions`)).items

  return { revisions: revisionsOf(kind, w, rows).map(({ template: _t, ...r }) => r) }
}

// ---------- 성능 ----------

async function findServices(k: Kube, test: (s: any) => boolean, ports: (number | string)[]) {
  return (await items(k, "Service")).filter(test).flatMap(s => {
    const p = (s.spec?.ports ?? []).find((x: any) => ports.includes(x.port) || ports.includes(x.name))

    return p ? [{ ns: s.metadata.namespace as string, name: s.metadata.name as string, path: `/api/v1/namespaces/${s.metadata.namespace}/services/${/https/.test(String(p.port)) ? "https:" : "http:"}${s.metadata.name}:${p.port}/proxy` }] : []
  })
}
export const findService = async (k: Kube, test: (s: any) => boolean, ports: (number | string)[]) => (await findServices(k, test, ports))[0]?.path ?? null
const isProm = (s: any) => s.metadata.labels?.["app.kubernetes.io/name"] === "prometheus" || /(^|-)prometheus(-server|-k8s|-prometheus)?$/.test(s.metadata.name) || s.metadata.name === "prometheus-operated"
/** Thanos 의 조회 창구 (아코디언은 acc-system/thanos-querier). 여러 클러스터의 값이 섞여 있을 수 있어 Prometheus 다음으로 씀 */
const isThanos = (s: any) => /(^|-)thanos-quer(y|ier)$/.test(s.metadata.name)

const RANGES: Record<string, [number, number]> = { "1h": [3600, 60], "6h": [21600, 300], "24h": [86400, 900], "7d": [604800, 7200] }
const PROM = (ns: string | null) => {
  const s = ns ? `namespace="${ns}",` : ""
  const by = ns ? "pod" : "namespace"

  return {
    cpu: `topk(10, sum by (${by}) (rate(container_cpu_usage_seconds_total{${s}container!="",container!="POD"}[5m])))`,
    memory: `topk(10, sum by (${by}) (container_memory_working_set_bytes{${s}container!="",container!="POD"}))`,
    received: `topk(10, sum by (${by}) (rate(container_network_receive_bytes_total{${s}pod!=""}[5m])))`,
    sent: `topk(10, sum by (${by}) (rate(container_network_transmit_bytes_total{${s}pod!=""}[5m])))`,
  }
}

async function metrics(k: Kube, q: Query) {
  const ns = nsOf(q)
  const [now, pods, sources] = await Promise.all([usage(k, "pods", ns), items(k, "Pod", ns), findServices(k, s => isProm(s) || isThanos(s), [9090, 80, "http-web", "web", "http"])])
  const spec = new Map(pods.map(p => [`${p.metadata.namespace}/${p.metadata.name}`, p]))
  const rows = now.items.map(m => {
    const p = spec.get(`${m.metadata.namespace}/${m.metadata.name}`)
    const sum = (key: string) => (m.containers ?? []).reduce((n: number, c: any) => n + quantity(c.usage?.[key]), 0)
    const limit = (key: string) => { const l = (p?.spec?.containers ?? []).map((c: any) => quantity(c.resources?.limits?.[key])); return l.length && l.every(Boolean) ? l.reduce((a: number, b: number) => a + b, 0) : 0 }

    return { namespace: m.metadata.namespace, name: m.metadata.name, owner: p ? podOwner(p)?.name ?? null : null, cpu: sum("cpu"), memory: sum("memory"), asked: p ? podRequests(p) : { cpu: 0, memory: 0 }, limit: { cpu: limit("cpu"), memory: limit("memory") } }
  }).sort((a, b) => b.memory - a.memory)
  let series: Record<string, { name: string; points: [number, number][] }[]> | null = null
  let source: { name: string; thanos: boolean } | null = null
  const [span, step] = RANGES[q.get("range") ?? "6h"] ?? RANGES["6h"]
  const end = Math.floor(Date.now() / 1000 / step) * step
  const asked = Object.entries(PROM(ns))
  const thanos = (x: { name: string }) => isThanos({ metadata: x })
  // 이름이 맞아도 답하지 않거나 컨테이너 지표가 없을 수 있음(앱 전용 Prometheus 등): 값이 있는 첫 곳을 씀
  for (const at of sources.sort((a, b) => Number(thanos(a)) - Number(thanos(b))).slice(0, 4)) {
    const got = await Promise.all(asked.map(([, query]) => kube<any>(k, `${at.path}/api/v1/query_range?${new URLSearchParams({ query, start: String(end - span), end: String(end), step: String(step) })}`).catch(() => null)))
    const found = got.some(g => g?.data?.result?.length)
    if (!found && (series || !got.some(Boolean))) continue
    source = { name: `${at.ns}/${at.name}`, thanos: thanos(at) }
    series = Object.fromEntries(asked.map(([key], i) => [key, (got[i]?.data?.result ?? []).map((r: any) => ({ name: r.metric.pod ?? r.metric.namespace ?? "", points: (r.values ?? []).map(([t, v]: [number, string]) => [t * 1000, Number(v)]) }))]))
    if (found) break
  }

  return { live: now.state === "ok", pods: rows.slice(0, 500), series, source }
}

/** 클러스터 전체 CPU·메모리 사용률의 지난 추이(%). 클러스터 안의 Prometheus 만 씀: Thanos 는 다른 클러스터가 섞일 수 있음 */
const TREND = { cpu: '100 * (1 - avg(rate(node_cpu_seconds_total{mode="idle"}[5m])))', memory: "100 * (1 - sum(node_memory_MemAvailable_bytes) / sum(node_memory_MemTotal_bytes))" }
export type Trend = Record<keyof typeof TREND, [number, number][]>
export async function trend(k: Kube, range: string): Promise<Trend | null> {
  const [span, step] = RANGES[range] ?? RANGES["6h"]
  const end = Math.floor(Date.now() / 1000 / step) * step
  for (const at of (await findServices(k, isProm, [9090, 80, "http-web", "web", "http"])).slice(0, 4)) {
    const [cpu, memory] = await Promise.all(Object.values(TREND).map(query => kube<any>(k, `${at.path}/api/v1/query_range?${new URLSearchParams({ query, start: String(end - span), end: String(end), step: String(step) })}`).then(r => (r?.data?.result?.[0]?.values ?? []).map(([t, v]: [number, string]) => [t * 1000, Number(v)] as [number, number]).filter((x: [number, number]) => Number.isFinite(x[1])), () => [])))
    if (cpu.length || memory.length) return { cpu, memory }
  }

  return null
}

// ---------- 비용 ----------

export interface Rates { cpuHour: number; memGbHour: number; storageGbMonth: number; currency: string }
export async function costs(k: Kube, rates: Rates) {
  const [pods, pvcs, open] = await Promise.all([items(k, "Pod"), soft(k, "PersistentVolumeClaim"), findService(k, s => /opencost|cost-analyzer/.test(s.metadata.name), [9003])])
  const map = new Map<string, { namespace: string; cpu: number; memory: number; storage: number; monthly: number; measured?: number }>()
  const at = (ns: string) => { if (!map.has(ns)) map.set(ns, { namespace: ns, cpu: 0, memory: 0, storage: 0, monthly: 0 }); return map.get(ns)! }
  for (const p of pods) {
    if (["Succeeded", "Failed"].includes(p.status?.phase)) continue
    const r = podRequests(p)
    const row = at(p.metadata.namespace)
    row.cpu += r.cpu
    row.memory += r.memory
  }
  for (const c of pvcs) at(c.metadata.namespace).storage += quantity(c.status?.capacity?.storage)
  const GB = 1024 ** 3
  for (const r of map.values()) r.monthly = (r.cpu * rates.cpuHour + (r.memory / GB) * rates.memGbHour) * 730 + (r.storage / GB) * rates.storageGbMonth
  if (open) {
    const d = await kube<any>(k, `${open}/allocation/compute?window=30d&aggregate=namespace&accumulate=true`, { timeoutMs: 60_000 }).catch(() => null)
    for (const [ns, v] of Object.entries<any>(d?.data?.[0] ?? {})) if (map.has(ns)) at(ns).measured = Number(v.totalCost) || 0
  }

  return { rates, opencost: [...map.values()].some(r => r.measured !== undefined), rows: [...map.values()].sort((a, b) => b.monthly - a.monthly) }
}

// ---------- 보안 ----------

async function security(k: Kube) {
  const [namespaces, pods, policies, crb, rb, roles] = await Promise.all([items(k, "Namespace"), items(k, "Pod"), soft(k, "NetworkPolicy"), soft(k, "ClusterRoleBinding"), soft(k, "RoleBinding"), soft(k, "ClusterRole")])
  const findings = [...auditPods(pods), ...auditCluster({ namespaces, pods, policies, bindings: [...crb, ...rb], roles })].sort(bySeverity)

  return { findings: findings.slice(0, 2000), total: findings.length, access: accessRows([...crb, ...rb]).filter(r => !/^system:/.test(r.binding) && !/^system:/.test(r.role)) }
}

/** 권한 정책 (CIS 5.1): 사용자가 넣은 권한 가운데 기준에 걸리는 것과 기본 서비스 계정 */
async function rbac(k: Kube) {
  const [clusterRoles, roles, clusterBindings, bindings, accounts, pods] = await Promise.all([soft(k, "ClusterRole"), soft(k, "Role"), soft(k, "ClusterRoleBinding"), soft(k, "RoleBinding"), soft(k, "ServiceAccount"), items(k, "Pod")])

  return rbacCis({ clusterRoles, roles, clusterBindings, bindings, accounts, pods })
}

async function vulnerabilities(k: Kube) {
  const r = await optional(k, "/apis/aquasecurity.github.io/v1alpha1/vulnerabilityreports")

  return { installed: r.state !== "absent", denied: r.state === "denied", images: vulnsByImage(r.items) }
}

async function certificates(k: Kube) {
  const [secrets, managed] = await Promise.all([optional(k, "/api/v1/secrets?fieldSelector=type%3Dkubernetes.io%2Ftls"), optional(k, "/apis/cert-manager.io/v1/certificates")])
  const rows = secrets.items.flatMap(s => { try { return [certView(s.metadata.namespace, s.metadata.name, Buffer.from(s.data?.["tls.crt"] ?? "", "base64").toString("utf8"))] } catch { return [] } }).filter((c): c is CertView => !!c)
  const auto = new Set(managed.items.map(c => `${c.metadata.namespace}/${c.spec?.secretName}`))
  const failing = managed.items.filter(c => condition(c, "Ready")?.status === "False").map(c => ({ namespace: c.metadata.namespace, name: c.metadata.name, message: condition(c, "Ready")?.message ?? "" }))

  return { denied: secrets.state === "denied", certManager: managed.state === "ok", failing, rows: rows.map(c => ({ ...c, auto: auto.has(`${c.namespace}/${c.name}`) })).sort((a, b) => a.daysLeft - b.daysLeft) }
}

// ---------- 배포·백업 도구 ----------

async function inBatches<T, R>(list: T[], size: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = []
  for (let i = 0; i < list.length; i += size) out.push(...await Promise.all(list.slice(i, i + size).map(fn)))

  return out
}

async function helm(k: Kube, q: Query) {
  const ns = nsOf(q)
  const sel = "labelSelector=owner%3Dhelm"
  const name = q.get("name")
  if (name && ns) {
    const rows = (await kubeList(k, `/api/v1/namespaces/${ns}/secrets?${sel}%2Cname%3D${encodeURIComponent(checkName(name))}`)).items.map(decodeRelease).filter(Boolean).sort((a, b) => b.version - a.version)
    if (!rows.length) throw new KubeError("Release not found", 404)

    const made = docs(String(rows[0].manifest ?? ""))
    const running = made.filter(x => ["Deployment", "StatefulSet", "DaemonSet"].includes(x.kind)).slice(0, 40)
    const workloads = (await inBatches(running, 8, async x => {
      const o = await kube<any>(k, resourcePath(ref(x.kind), x.metadata.namespace ?? ns, x.metadata.name)).catch(() => null)
      const v = workloadView(x.kind, o ?? { spec: x.spec })

      return { kind: x.kind as string, name: x.metadata.name as string, want: v.want, ready: v.ready, level: v.level }
    }))

    return { release: releaseView(rows[0]), workloads, notes: String(rows[0].info?.notes ?? "").slice(0, 20_000), history: rows.map(releaseView), resources: made.map(x => String(x.kind)) }
  }
  const meta = await optional(k, `/api/v1${ns ? `/namespaces/${ns}` : ""}/secrets?${sel}`, { accept: META })
  const latest = latestSecrets(meta.items).slice(0, 300)
  const releases = await inBatches(latest, 8, async s => {
    const full = decodeRelease(await kube<any>(k, `/api/v1/namespaces/${s.metadata.namespace}/secrets/${s.metadata.name}`).catch(() => null))

    return full ? releaseView(full) : { name: s.metadata.labels.name, namespace: s.metadata.namespace, revision: Number(s.metadata.labels.version), status: s.metadata.labels.status ?? "", chart: "", chartVersion: "", appVersion: "", updated: s.metadata.creationTimestamp, description: "" }
  })

  return { denied: meta.state === "denied", releases: releases.sort((a, b) => a.name.localeCompare(b.name)) }
}

export const FLUX: Record<string, string> = { Kustomization: "/apis/kustomize.toolkit.fluxcd.io/v1", HelmRelease: "/apis/helm.toolkit.fluxcd.io/v2", GitRepository: "/apis/source.toolkit.fluxcd.io/v1", HelmRepository: "/apis/source.toolkit.fluxcd.io/v1" }
export const fluxPlural = (kind: string) => (kind === "GitRepository" ? "gitrepositories" : kind === "HelmRepository" ? "helmrepositories" : `${kind.toLowerCase()}s`)

async function gitops(k: Kube) {
  const [argo, ...flux] = await Promise.all([optional(k, "/apis/argoproj.io/v1alpha1/applications"), ...Object.entries(FLUX).map(([kind, base]) => optional(k, `${base}/${fluxPlural(kind)}`))])

  return { argo: argo.state !== "absent", flux: flux.some(f => f.state !== "absent"), items: [...argo.items.map(argoItem), ...flux.flatMap((f, i) => f.items.map(o => fluxItem(Object.keys(FLUX)[i], o)))] }
}

const VELERO = "/apis/velero.io/v1"
async function backups(k: Kube) {
  const [b, s, l, r] = await Promise.all(["backups", "schedules", "backupstoragelocations", "restores"].map(x => optional(k, `${VELERO}/${x}`)))

  return {
    installed: b.state !== "absent", denied: b.state === "denied", namespace: l.items[0]?.metadata.namespace ?? b.items[0]?.metadata.namespace ?? "velero",
    backups: b.items.map(veleroBackup).sort((x, y) => y.started.localeCompare(x.started)).slice(0, 500),
    schedules: s.items.map(x => ({ name: x.metadata.name, cron: x.spec?.schedule ?? "", paused: x.spec?.paused === true, last: x.status?.lastBackup ?? "", namespaces: x.spec?.template?.includedNamespaces ?? ["*"], keep: x.spec?.template?.ttl ?? "", errors: x.status?.validationErrors ?? [] })),
    // 키(시크릿)는 읽지 않음: 저장 위치 바꾸기 창이 주소·버킷만 채워 둠
    locations: l.items.map(x => ({ name: x.metadata.name, provider: x.spec?.provider ?? "", bucket: x.spec?.objectStorage?.bucket ?? "", prefix: x.spec?.objectStorage?.prefix ?? "", url: x.spec?.config?.s3Url ?? "", region: x.spec?.config?.region ?? "", insecure: x.spec?.config?.insecureSkipTLSVerify === "true", phase: x.status?.phase ?? "Unknown", message: x.status?.message ?? "", isDefault: x.spec?.default === true })),
    restores: r.items.map(x => ({ name: x.metadata.name, backup: x.spec?.backupName ?? "", phase: x.status?.phase ?? "New", started: x.status?.startTimestamp ?? x.metadata.creationTimestamp, warnings: x.status?.warnings ?? 0, errors: x.status?.errors ?? 0, reason: x.status?.failureReason ?? "" })).sort((x, y) => y.started.localeCompare(x.started)).slice(0, 100),
  }
}

async function namespaces(k: Kube) {
  const [ns, quotas, pods] = await Promise.all([items(k, "Namespace"), soft(k, "ResourceQuota"), soft(k, "Pod")])

  return { rows: ns.map(n => ({
    name: n.metadata.name, phase: n.status?.phase ?? "", createdAt: n.metadata.creationTimestamp, level: n.metadata.labels?.["pod-security.kubernetes.io/enforce"] ?? "", pods: pods.filter(p => p.metadata.namespace === n.metadata.name).length,
    quotas: quotas.filter(q => q.metadata.namespace === n.metadata.name).map(q => ({ name: q.metadata.name, hard: q.status?.hard ?? q.spec?.hard ?? {}, used: q.status?.used ?? {} })),
  })) }
}

/** 네임스페이스(프로젝트) 구성원: 이 네임스페이스의 RoleBinding. MOAVI 가 만든 것만 고칠 수 있음 */
async function members(k: Kube, q: Query) {
  const n = nsOf(q)
  if (!n) throw new KubeError("namespace", 400)
  const [rb, sa] = await Promise.all([optional(k, `/apis/rbac.authorization.k8s.io/v1/namespaces/${n}/rolebindings`), optional(k, "/api/v1/namespaces/moavi-access/serviceaccounts")])

  return {
    rows: rb.items.flatMap(b => (b.subjects ?? []).map((s: any) => ({ kind: s.kind, name: s.kind === "ServiceAccount" && s.namespace === "moavi-access" ? String(s.name).replace(/^u-/, "") : s.kind === "ServiceAccount" ? `${s.namespace}/${s.name}` : s.name, access: s.kind === "ServiceAccount" && s.namespace === "moavi-access", role: b.roleRef?.name ?? "", binding: b.metadata.name, ours: /^moavi-member-(view|edit|admin)$/.test(b.metadata.name) }))),
    accounts: sa.items.filter(s => s.metadata.labels?.["app.kubernetes.io/managed-by"] === "moavi").map(s => String(s.metadata.name).replace(/^u-/, "")),
  }
}

async function kinds(k: Kube) {
  const crds = await optional(k, resourcePath(ref("CustomResourceDefinition")))
  const custom = crds.items.map(c => { const v = (c.spec?.versions ?? []).find((x: any) => x.storage && x.served) ?? (c.spec?.versions ?? []).find((x: any) => x.served); return { key: `${c.spec.names.kind}.${v?.name}.${c.spec.group}`, kind: c.spec.names.kind, group: c.spec.group, namespaced: c.spec.scope === "Namespaced" } }).sort((a, b) => a.group.localeCompare(b.group) || a.kind.localeCompare(b.kind))

  return { builtin: KINDS.map(x => ({ key: x.kind, namespaced: x.namespaced })), custom }
}

export const VIEWS: Record<string, (k: Kube, q: Query) => Promise<unknown>> = {
  overview, list, object, history, metrics, security, rbac, vulnerabilities, certificates, helm, gitops, backups, namespaces, members, kinds, topology,
  apps: async (k, q) => ({ apps: appsOf(await gather(k, nsOf(q))) }),
  graph: async (k, q) => { const ns = nsOf(q); if (!ns) throw new KubeError("Choose a namespace", 400); return graphOf(await gather(k, ns)) },
  events: async (k, q) => { const r = await kubeList(k, resourcePath(ref("Event"), nsOf(q)), 2000); return { events: r.items.map(eventView).sort(newest).slice(0, 1000) } },
}
