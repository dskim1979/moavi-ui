// MOAVI 쿠버네티스 — 화면에서 다루는 자원 종류. 여기 없는 종류(사용자 정의 자원 포함)는 API 서버에 물어 찾음
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { KubeError } from "./client"

export interface KindRef { kind: string; group: string; version: string; plural: string; namespaced: boolean }
export type Area = "workloads" | "network" | "storage" | "config" | "access" | "cluster"

const k = (kind: string, group: string, version: string, plural: string, namespaced = true): KindRef => ({ kind, group, version, plural, namespaced })

export const AREAS: Record<Area, KindRef[]> = {
  workloads: [k("Pod", "", "v1", "pods"), k("Deployment", "apps", "v1", "deployments"), k("StatefulSet", "apps", "v1", "statefulsets"), k("DaemonSet", "apps", "v1", "daemonsets"), k("ReplicaSet", "apps", "v1", "replicasets"), k("Job", "batch", "v1", "jobs"), k("CronJob", "batch", "v1", "cronjobs"), k("HorizontalPodAutoscaler", "autoscaling", "v2", "horizontalpodautoscalers"), k("PodDisruptionBudget", "policy", "v1", "poddisruptionbudgets")],
  network: [k("Service", "", "v1", "services"), k("Ingress", "networking.k8s.io", "v1", "ingresses"), k("IngressClass", "networking.k8s.io", "v1", "ingressclasses", false), k("NetworkPolicy", "networking.k8s.io", "v1", "networkpolicies"), k("EndpointSlice", "discovery.k8s.io", "v1", "endpointslices")],
  storage: [k("PersistentVolumeClaim", "", "v1", "persistentvolumeclaims"), k("PersistentVolume", "", "v1", "persistentvolumes", false), k("StorageClass", "storage.k8s.io", "v1", "storageclasses", false), k("VolumeAttachment", "storage.k8s.io", "v1", "volumeattachments", false)],
  config: [k("ConfigMap", "", "v1", "configmaps"), k("Secret", "", "v1", "secrets"), k("ResourceQuota", "", "v1", "resourcequotas"), k("LimitRange", "", "v1", "limitranges"), k("PriorityClass", "scheduling.k8s.io", "v1", "priorityclasses", false)],
  access: [k("ServiceAccount", "", "v1", "serviceaccounts"), k("Role", "rbac.authorization.k8s.io", "v1", "roles"), k("RoleBinding", "rbac.authorization.k8s.io", "v1", "rolebindings"), k("ClusterRole", "rbac.authorization.k8s.io", "v1", "clusterroles", false), k("ClusterRoleBinding", "rbac.authorization.k8s.io", "v1", "clusterrolebindings", false)],
  cluster: [k("Node", "", "v1", "nodes", false), k("Namespace", "", "v1", "namespaces", false), k("Event", "", "v1", "events"), k("CustomResourceDefinition", "apiextensions.k8s.io", "v1", "customresourcedefinitions", false)],
}
export const KINDS = Object.values(AREAS).flat()
export const known = (kind: string) => KINDS.find(x => x.kind === kind)

const NAME = /^[a-z0-9]([-a-z0-9.]{0,251}[a-z0-9])?$/
/** RBAC 이름(system:node 등)은 ':' 를 씀 */
const RBAC_NAME = /^[A-Za-z0-9]([-A-Za-z0-9.:_]{0,251}[A-Za-z0-9])?$/

export function checkName(v: unknown, what = "name", rbac = false): string {
  if (typeof v !== "string" || !(rbac ? RBAC_NAME : NAME).test(v) || v.includes("..")) throw new KubeError(`Invalid ${what}`, 400)

  return v
}

export const basePath = (r: Pick<KindRef, "group" | "version">) => (r.group ? `/apis/${r.group}/${r.version}` : `/api/${r.version}`)

export function resourcePath(r: KindRef, namespace?: string | null, name?: string | null): string {
  const ns = r.namespaced && namespace ? `/namespaces/${encodeURIComponent(checkName(namespace, "namespace"))}` : ""
  const n = name ? `/${encodeURIComponent(checkName(name, "name", r.group === "rbac.authorization.k8s.io"))}` : ""

  return `${basePath(r)}${ns}/${r.plural}${n}`
}

/** 'kind.version.group' 또는 목록에 있는 kind 이름 → 종류 (나머지는 discovery 로) */
export function refFromKey(key: string): KindRef | { kind: string; group: string; version: string } {
  const hit = known(key)
  if (hit) return hit
  const m = /^([A-Za-z][A-Za-z0-9]{0,62})\.(v[a-z0-9]{1,20})\.([a-z0-9.-]{1,253})$/.exec(key)
  if (!m || m[3].includes("..")) throw new KubeError("Unknown kind", 400)

  return { kind: m[1], version: m[2], group: m[3] }
}
export const keyOfRef = (r: { kind: string; version: string; group: string }) => {
  const hit = known(r.kind)

  return hit && hit.group === r.group ? r.kind : `${r.kind}.${r.version}.${r.group}`
}
