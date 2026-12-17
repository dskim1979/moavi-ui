// MOAVI 쿠버네티스 앱 설치 — 미리 보기: 무엇이 생기고 바뀌고 없어지는지, 먼저 알아야 할 것은 무엇인지 (순수 함수)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import yaml from "js-yaml"

import { cleanObject, MASK } from "../mask"
import { auditPods } from "../posture"
import { lineDiff, toYaml, type DiffLine } from "../relations"

// ---------- 설정값 속 비밀 ----------

const SECRET_KEY = /(pass(word|wd|phrase)?|secret|token|credentials?|(api|private|access|secret|encryption|license)_?-?key)$/i
const NOT_SECRET = /^(existing|use|create|enable|auto|mount)/i
/** 이름과 상관없이 안의 글이 모두 비밀인 묶음 (velero 의 credentials.secretContents 등) */
const SECRET_BOX = /^(secretContents|stringData)$/
const hidden = (key: string, v: unknown, box: boolean) => typeof v === "string" && v !== "" && (box || (SECRET_KEY.test(key) && !NOT_SECRET.test(key)))

/** 화면에 보낼 때 비밀로 보이는 값을 가림 */
export function maskValues(v: any, key = "", box = false): any {
  if (Array.isArray(v)) return v.map(x => maskValues(x, key, box))
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, maskValues(x, k, box || SECRET_BOX.test(key))]))

  return hidden(key, v, box || SECRET_BOX.test(key)) ? MASK : v
}
/** 가린 채로 돌아온 값은 지금 쓰는 값으로 되살림 */
export function unmaskValues(v: any, old: any): any {
  if (v === MASK) return old ?? MASK
  if (Array.isArray(v)) return v.map((x, i) => unmaskValues(x, Array.isArray(old) ? old[i] : undefined))
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, unmaskValues(x, old && typeof old === "object" && Object.hasOwn(old, k) ? old[k] : undefined)]))

  return v
}
/** 오류 문구에서 지울 비밀값들. 여러 줄짜리는 줄마다의 값도 */
export function secretsIn(v: any, key = "", box = false): string[] {
  if (Array.isArray(v)) return v.flatMap(x => secretsIn(x, key, box))
  if (v && typeof v === "object") return Object.entries(v).flatMap(([k, x]) => secretsIn(x, k, box || SECRET_BOX.test(key)))
  if (!hidden(key, v, box || SECRET_BOX.test(key)) || v.length <= 3) return []

  return v.includes("\n") ? [v, ...v.split("\n").map((l: string) => l.slice(l.indexOf("=") + 1).trim()).filter((x: string) => x.length > 7)] : [v]
}

// ---------- 미리 보기 ----------

/** 매니페스트 → 객체들. 읽을 수 없는 조각은 건너뜀 (helm 이 이미 확인한 것) */
export function docs(text: string): any[] {
  return text.split(/^---[ \t]*$/m).flatMap(part => { try { const o: any = yaml.load(part); return o?.kind === "List" ? o.items ?? [] : o?.kind && o.metadata?.name ? [o] : [] } catch { return [] } })
}

/** 클러스터가 모른다고 한 종류가 모두 이 차트가 가져오는 것인지 */
export function broughtBy(crds: string, error: string): boolean {
  const brought = new Set(docs(crds).map(x => x.spec?.names?.kind))
  const missing = [...error.matchAll(/no matches for kind "([^"]+)"/g)].map(m => m[1])

  return missing.length > 0 && missing.every(x => brought.has(x))
}

const WIDE = new Set(["ClusterRole", "ClusterRoleBinding", "CustomResourceDefinition", "ValidatingWebhookConfiguration", "MutatingWebhookConfiguration", "APIService", "Namespace", "PriorityClass", "StorageClass", "PersistentVolume", "IngressClass", "CSIDriver", "ValidatingAdmissionPolicy", "ValidatingAdmissionPolicyBinding"])
const templateOf = (o: any) => (o.kind === "Pod" ? o : o.kind === "CronJob" ? o.spec?.jobTemplate?.spec?.template : o.spec?.template?.spec?.containers ? o.spec.template : null)

export type Change = "add" | "change" | "remove" | "same"
export interface PlanRow { kind: string; name: string; namespace: string; change: Change; hook?: boolean; diff?: DiffLine[] }
export type Warn = "cluster-admin" | "wildcard-role" | "privileged" | "host-namespace" | "host-path" | "dangerous-capability" | "webhook"
export interface Plan {
  rows: PlanRow[]
  open: { kind: string; name: string; detail: string }[]
  disks: { name: string; size: string; storageClass: string; each: boolean }[]
  images: string[]
  warnings: { code: Warn; target: string; detail: string }[]
  crds: number
  /** 차트의 crds 폴더에 든 종류: helm 은 처음 설치할 때만 넣고 버전을 올릴 때는 건드리지 않음 */
  crdsLeft: number
}

export function planOf(o: { namespace: string; manifest: string; hooks?: string[]; crds?: string; previous?: string }): Plan {
  const key = (x: any) => `${x.kind}/${WIDE.has(x.kind) ? "" : x.metadata.namespace ?? o.namespace}/${x.metadata.name}`
  const now = docs(o.manifest)
  const hooks = (o.hooks ?? []).flatMap(docs)
  const before = new Map(docs(o.previous ?? "").map(x => [key(x), x]))
  const upgrade = o.previous !== undefined
  let room = 3000
  const row = (x: any, change: Change, diff?: DiffLine[]): PlanRow => ({ kind: x.kind, name: x.metadata.name, namespace: WIDE.has(x.kind) ? "" : x.metadata.namespace ?? o.namespace, change, ...(diff?.length ? { diff } : {}) })
  const rows = now.map(x => {
    const old = before.get(key(x))
    if (!upgrade || !old) return row(x, "add")
    before.delete(key(x))
    if (toYaml(old) === toYaml(x)) return row(x, "same")
    // 시크릿은 값을 가린 채로 비교하므로, 값만 바뀌었으면 '바뀜'만 나오고 내용은 비어 있음
    const diff = lineDiff(toYaml(cleanObject(old)), toYaml(cleanObject(x))).slice(0, Math.max(0, Math.min(400, room)))
    room -= diff.length

    return row(x, "change", diff)
  })
  for (const x of before.values()) rows.push(row(x, "remove"))
  const crds = docs(o.crds ?? "")

  const all = [...now, ...hooks]
  const pods = all.flatMap(x => { const t = templateOf(x); return t ? [{ metadata: { name: x.metadata.name, namespace: x.metadata.namespace ?? o.namespace, ownerReferences: [{ kind: x.kind, name: x.metadata.name, controller: true }] }, spec: t.spec ?? {} }] : [] })
  const strong = new Set<string>(["privileged", "host-namespace", "host-path", "dangerous-capability"])
  const warnings: Plan["warnings"] = auditPods(pods).filter(f => strong.has(f.check)).map(f => ({ code: f.check as Warn, target: f.target, detail: f.detail }))
  for (const x of all) {
    if (x.kind === "ClusterRoleBinding" && x.roleRef?.name === "cluster-admin") warnings.unshift({ code: "cluster-admin", target: `${x.kind}/${x.metadata.name}`, detail: (x.subjects ?? []).map((s: any) => s.name).join(", ") })
    if (x.kind === "ClusterRole" && (x.rules ?? []).some((r: any) => r.verbs?.includes("*") && r.resources?.includes("*") && r.apiGroups?.includes("*"))) warnings.unshift({ code: "wildcard-role", target: `${x.kind}/${x.metadata.name}`, detail: "" })
    if (/WebhookConfiguration$/.test(x.kind) && (x.webhooks ?? []).some((w: any) => (w.failurePolicy ?? "Fail") === "Fail")) warnings.push({ code: "webhook", target: `${x.kind}/${x.metadata.name}`, detail: "" })
  }

  return {
    rows: [...rows, ...hooks.map(x => ({ ...row(x, "add"), hook: true }))], crds: (upgrade ? 0 : crds.length) + rows.filter(x => x.kind === "CustomResourceDefinition" && x.change === "add").length, crdsLeft: upgrade ? crds.length : 0, warnings: warnings.slice(0, 100),
    open: now.flatMap(x => x.kind === "Service" && ["LoadBalancer", "NodePort"].includes(x.spec?.type) ? [{ kind: x.spec.type, name: x.metadata.name, detail: (x.spec.ports ?? []).map((p: any) => p.nodePort ?? p.port).join(", ") }] : x.kind === "Ingress" || x.kind === "HTTPRoute" ? [{ kind: x.kind, name: x.metadata.name, detail: [...(x.spec?.hostnames ?? []), ...(x.spec?.rules ?? []).map((r: any) => r.host)].filter(Boolean).join(", ") }] : []),
    disks: now.flatMap(x => { const of = (c: any, each: boolean) => ({ name: c.metadata?.name ?? "", size: String(c.spec?.resources?.requests?.storage ?? ""), storageClass: c.spec?.storageClassName ?? "", each }); return x.kind === "PersistentVolumeClaim" ? [of(x, false)] : x.kind === "StatefulSet" ? (x.spec?.volumeClaimTemplates ?? []).map((c: any) => of(c, true)) : [] }),
    images: [...new Set(pods.flatMap(p => [...(p.spec.initContainers ?? []), ...(p.spec.containers ?? [])].map((c: any) => String(c.image ?? ""))).filter(Boolean))].sort(),
  }
}

/** 삭제하면 없어지는 것과 남는 것 */
export function removalOf(manifest: string, namespace: string): { rows: PlanRow[]; kept: PlanRow[]; crds: string[]; disks: string[] } {
  const all = docs(manifest)
  const row = (x: any): PlanRow => ({ kind: x.kind, name: x.metadata.name, namespace: WIDE.has(x.kind) ? "" : x.metadata.namespace ?? namespace, change: "remove" })
  const keep = (x: any) => x.metadata.annotations?.["helm.sh/resource-policy"] === "keep"
  const gone = all.filter(x => !keep(x))

  return { rows: gone.map(row), kept: all.filter(keep).map(row), crds: gone.filter(x => x.kind === "CustomResourceDefinition").map(x => x.metadata.name), disks: gone.filter(x => x.kind === "PersistentVolumeClaim").map(x => x.metadata.name) }
}
