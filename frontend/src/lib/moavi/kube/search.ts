// MOAVI 쿠버네티스 — 모든 클러스터에서 찾기
//  이름의 일부, 이름표(key=value), 이미지(image:nginx) 로 찾음. 클러스터마다 동시에, 닿지 않는 클러스터는 따로 알림
//  이름과 상태만 돌려줌 (시크릿의 값 등 내용은 읽지 않음)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { kubeList, type Kube } from "./client"
import { targetOf, type KubeCluster } from "./store"

export const MAX_HITS = 300
const KINDS = [
  { kind: "Deployment", path: "/apis/apps/v1/deployments" }, { kind: "StatefulSet", path: "/apis/apps/v1/statefulsets" }, { kind: "DaemonSet", path: "/apis/apps/v1/daemonsets" },
  { kind: "CronJob", path: "/apis/batch/v1/cronjobs" }, { kind: "Pod", path: "/api/v1/pods" }, { kind: "Service", path: "/api/v1/services" },
  { kind: "Ingress", path: "/apis/networking.k8s.io/v1/ingresses" }, { kind: "PersistentVolumeClaim", path: "/api/v1/persistentvolumeclaims" },
  { kind: "ConfigMap", path: "/api/v1/configmaps" }, { kind: "Namespace", path: "/api/v1/namespaces" }, { kind: "Node", path: "/api/v1/nodes" },
]
const IMAGED = new Set(["Deployment", "StatefulSet", "DaemonSet", "CronJob", "Pod"])
const LABEL = /^([a-z0-9A-Z]([-a-zA-Z0-9_./]*[a-zA-Z0-9])?)=([-A-Za-z0-9_.]{0,63})$/

export type Query = { by: "name"; text: string } | { by: "label"; selector: string } | { by: "image"; text: string }
export function parseQuery(q: string): Query | null {
  const s = q.trim()
  if (s.length < 2 || s.length > 100) return null
  if (s.startsWith("image:")) { const text = s.slice(6).trim().toLowerCase(); return text.length >= 2 ? { by: "image", text } : null }
  if (s.includes("=")) return LABEL.test(s) ? { by: "label", selector: s } : null

  return { by: "name", text: s.toLowerCase() }
}

export interface Hit { clusterId: string; cluster: string; kind: string; namespace: string; name: string; state: string; level: "ok" | "warn" | "bad" | "idle" }
const podSpec = (kind: string, o: any) => (kind === "Pod" ? o.spec : kind === "CronJob" ? o.spec?.jobTemplate?.spec?.template?.spec : o.spec?.template?.spec)
const images = (kind: string, o: any): string[] => { const s = podSpec(kind, o); return [...(s?.containers ?? []), ...(s?.initContainers ?? [])].map((c: any) => String(c.image ?? "")) }

export function stateOf(kind: string, o: any): Pick<Hit, "state" | "level"> {
  if (kind === "Pod") { const p = String(o.status?.phase ?? ""); return { state: p, level: p === "Running" || p === "Succeeded" ? "ok" : p === "Pending" ? "warn" : "bad" } }
  if (kind === "Node") { const r = (o.status?.conditions ?? []).some((c: any) => c.type === "Ready" && c.status === "True"); return { state: r ? "Ready" : "NotReady", level: r ? "ok" : "bad" } }
  if (kind === "Deployment" || kind === "StatefulSet") { const want = Number(o.spec?.replicas ?? 1); const got = Number(o.status?.readyReplicas ?? 0); return { state: `${got}/${want}`, level: got >= want ? "ok" : got ? "warn" : want ? "bad" : "idle" } }
  if (kind === "DaemonSet") { const want = Number(o.status?.desiredNumberScheduled ?? 0); const got = Number(o.status?.numberReady ?? 0); return { state: `${got}/${want}`, level: got >= want ? "ok" : "warn" } }
  if (kind === "PersistentVolumeClaim") { const p = String(o.status?.phase ?? ""); return { state: p, level: p === "Bound" ? "ok" : "warn" } }
  if (kind === "Service") return { state: String(o.spec?.type ?? ""), level: "idle" }

  return { state: "", level: "idle" }
}

export function matches(q: Query, kind: string, o: any): boolean {
  if (q.by === "name") return String(o.metadata?.name ?? "").toLowerCase().includes(q.text)
  if (q.by === "image") return IMAGED.has(kind) && images(kind, o).some(i => i.toLowerCase().includes(q.text))

  return true
}

export async function searchCluster(c: KubeCluster, q: Query): Promise<Hit[]> {
  const k: Kube = { id: c.id, target: targetOf(c) }
  const kinds = q.by === "image" ? KINDS.filter(x => IMAGED.has(x.kind)) : KINDS
  const sel = q.by === "label" ? `?labelSelector=${encodeURIComponent(q.selector)}` : ""
  const lists = await Promise.all(kinds.map(async x => ({ kind: x.kind, items: (await kubeList(k, `${x.path}${sel}`, 3000, { timeoutMs: 10_000 }).catch(e => { if ((e as { status?: number }).status === 403 || (e as { status?: number }).status === 404) return { items: [] }; throw e })).items })))
  // 앱이 만든 파드는 앱 이름으로 이미 나옴: 이름으로 찾을 때만 함께 보임
  return lists.flatMap(({ kind, items }) => items.filter(o => matches(q, kind, o) && !(q.by !== "name" && kind === "Pod" && o.metadata?.ownerReferences?.length)).map(o => ({ clusterId: c.id, cluster: c.name, kind, namespace: String(o.metadata?.namespace ?? ""), name: String(o.metadata?.name ?? ""), ...stateOf(kind, o) })))
}

export async function searchAll(clusters: KubeCluster[], q: Query): Promise<{ hits: Hit[]; more: boolean; unreachable: string[] }> {
  const unreachable: string[] = []
  const all = (await Promise.all(clusters.map(c => searchCluster(c, q).catch(() => { unreachable.push(c.name); return [] as Hit[] })))).flat()
  // 이름이 그대로 맞는 것, 앱, 파드 순
  const rank = (h: Hit) => (q.by === "name" && h.name.toLowerCase() === q.text ? 0 : 1) * 100 + KINDS.findIndex(x => x.kind === h.kind)
  all.sort((a, b) => rank(a) - rank(b) || a.cluster.localeCompare(b.cluster) || a.namespace.localeCompare(b.namespace) || a.name.localeCompare(b.name))

  return { hits: all.slice(0, MAX_HITS), more: all.length > MAX_HITS, unreachable: unreachable.sort() }
}
