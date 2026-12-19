// MOAVI 쿠버네티스 — 권한 정책 점검 (CIS 5.1 RBAC·서비스 계정). 순수 함수
//  CIS 5.1 은 노드 파일이 아니라 클러스터에 넣은 권한이 문제라 kube-bench(노드 점검)는 "누가" 문제인지 알려 주지 않음
//  → 역할·연결·서비스 계정·파드를 읽어 항목마다 어느 계정이 어느 연결로 그 권한을 받았는지 짚음
//  쿠버네티스·배포판(k3s·RKE2)이 스스로 만든 것(system: 이름, kube-system 의 서비스 계정, system:masters)은 빼고 사용자가 넣은 것만
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { SYSTEM_NS } from "./posture"

export type RbacId = "5.1.1" | "5.1.2" | "5.1.3" | "5.1.4" | "5.1.5" | "5.1.6" | "5.1.7" | "5.1.8"
export interface RbacItem {
  id: RbacId
  /** 권한을 받은 계정 (User·Group·ServiceAccount ns/이름). 5.1.5·5.1.6 은 서비스 계정·파드 */
  who: string
  kind: string
  /** 권한을 준 연결 (ClusterRoleBinding/이름 · RoleBinding/ns/이름). 5.1.6 은 파드를 만든 것 */
  via: string
  role: string
  /** 권한이 닿는 곳: * 는 클러스터 전체 */
  scope: string
  detail: string
  /** MOAVI 가 클러스터를 관리하려고 쓰는 계정 (지울 대상이 아님) */
  moavi?: boolean
}
/** 기본 서비스 계정 (5.1.5): 토큰이 자동으로 붙는지, 권한을 받았는지 */
export interface DefaultAccount { namespace: string; automount: boolean; bound: boolean; pods: number }
export interface RbacView { items: RbacItem[]; defaults: DefaultAccount[] }

const MOAVI_SA = "kube-system/moavi"
const any = (xs: string[] | undefined, v: string) => (xs ?? []).includes(v) || (xs ?? []).includes("*")

/** 쿠버네티스·배포판이 만든 계정인지 (사용자가 바꿀 것이 아님) */
//  system:masters 는 쿠버네티스가 만든 이름이지만, 사용자가 만든 연결에 들어 있으면 그 자체가 CIS 5.1.7 의 문제
const builtIn = (s: any) => (/^system:/.test(s.name ?? "") && !(s.kind === "Group" && s.name === "system:masters")) || (s.kind === "ServiceAccount" && SYSTEM_NS.test(s.namespace ?? ""))
/** 쿠버네티스가 처음부터 만드는 연결(cluster-admin → system:masters 등)과 배포판이 만든 연결 (k3s-·rke2- 이름에 같은 이름의 사용자) */
const builtInBinding = (b: any) => b.metadata?.labels?.["kubernetes.io/bootstrapping"] === "rbac-defaults" || (b.metadata.name === "cluster-admin" && b.roleRef?.name === "cluster-admin" && !b.metadata.namespace)
  || (/^(k3s|rke2)-/.test(b.metadata.name) && (b.subjects ?? []).length > 0 && (b.subjects ?? []).every((s: any) => s.kind === "User" && /^(k3s|rke2)-/.test(s.name)))
/** MOAVI 가 CIS 노드 점검 때 잠깐 쓰는 공간 */
const MOAVI_NS = /^moavi-cis$/
const label = (s: any) => (s.kind === "ServiceAccount" ? `${s.namespace ?? ""}/${s.name}` : s.name)

export function rbacCis(d: { clusterRoles: any[]; roles: any[]; clusterBindings: any[]; bindings: any[]; accounts: any[]; pods: any[] }): RbacView {
  const items: RbacItem[] = []
  const roleOf = (ref: any, ns?: string) => (ref?.kind === "ClusterRole" ? d.clusterRoles.find(r => r.metadata.name === ref.name) : d.roles.find(r => r.metadata.name === ref?.name && r.metadata.namespace === ns))
  const all = [...d.clusterBindings.map(b => ({ b, ns: undefined as string | undefined })), ...d.bindings.map(b => ({ b, ns: b.metadata.namespace as string }))]

  for (const { b, ns } of all) {
    // 쿠버네티스가 만든 연결 (system:…) 은 건너뜀
    if (/^system:/.test(b.metadata.name) || /^system:/.test(b.roleRef?.name ?? "") || builtInBinding(b)) continue
    const role = roleOf(b.roleRef, ns)
    const rules: any[] = role?.rules ?? []
    const via = ns ? `RoleBinding/${ns}/${b.metadata.name}` : `ClusterRoleBinding/${b.metadata.name}`
    const scope = ns ?? "*"
    for (const s of b.subjects ?? []) {
      if (builtIn(s) && label(s) !== MOAVI_SA) continue
      const base = { who: label(s), kind: s.kind, via, role: `${b.roleRef?.kind ?? ""}/${b.roleRef?.name ?? ""}`, scope, ...(label(s) === MOAVI_SA ? { moavi: true } : {}) }
      if (s.kind === "Group" && s.name === "system:masters") items.push({ id: "5.1.7", ...base, detail: "system:masters" })
      if (b.roleRef?.name === "cluster-admin") { items.push({ id: "5.1.1", ...base, detail: "cluster-admin" }); continue }
      if (!rules.length) continue
      const secrets = rules.filter(r => any(r.apiGroups, "") && any(r.resources, "secrets") && ["get", "list", "watch"].some(v => any(r.verbs, v)))
      if (secrets.length) items.push({ id: "5.1.2", ...base, detail: [...new Set(secrets.flatMap(r => (r.verbs ?? []) as string[]))].join(", ") })
      const wild = rules.filter(r => [r.verbs, r.resources, r.apiGroups].some((x: string[] | undefined) => (x ?? []).includes("*")))
      if (wild.length) items.push({ id: "5.1.3", ...base, detail: wild.map(r => `${(r.apiGroups ?? []).join(",") || "core"} · ${(r.resources ?? []).join(",")} · ${(r.verbs ?? []).join(",")}`).slice(0, 3).join(" / ") })
      if (rules.some(r => any(r.apiGroups, "") && any(r.resources, "pods") && any(r.verbs, "create"))) items.push({ id: "5.1.4", ...base, detail: "pods: create" })
      const risky = ["bind", "escalate", "impersonate"].filter(v => rules.some(r => (r.verbs ?? []).includes(v)))
      if (risky.length) items.push({ id: "5.1.8", ...base, detail: risky.join(", ") })
    }
  }

  // 5.1.5: 기본 서비스 계정. 토큰이 저절로 붙지 않게 하고(automountServiceAccountToken: false), 권한을 주지 않는 것이 기준
  const boundAccounts = new Set(all.flatMap(({ b }) => (b.subjects ?? []).filter((s: any) => s.kind === "ServiceAccount").map((s: any) => `${s.namespace}/${s.name}`)))
  const defaults: DefaultAccount[] = d.accounts.filter(a => a.metadata.name === "default" && !SYSTEM_NS.test(a.metadata.namespace) && !MOAVI_NS.test(a.metadata.namespace)).map(a => {
    const ns = a.metadata.namespace

    return { namespace: ns, automount: a.automountServiceAccountToken !== false, bound: boundAccounts.has(`${ns}/default`), pods: d.pods.filter(p => p.metadata.namespace === ns && (p.spec?.serviceAccountName ?? "default") === "default").length }
  }).sort((x, y) => x.namespace.localeCompare(y.namespace))
  for (const a of defaults) if (a.automount || a.bound) items.push({ id: "5.1.5", who: `${a.namespace}/default`, kind: "ServiceAccount", via: "", role: "", scope: a.namespace, detail: [a.automount ? "automount" : "", a.bound ? "bound" : ""].filter(Boolean).join(", ") })

  // 5.1.6: 토큰이 붙었는데 그 계정에 아무 권한이 없는 파드 → API 를 쓰지 않으니 토큰이 필요 없음 (만든 것마다 한 줄)
  const accounts = new Map(d.accounts.map(a => [`${a.metadata.namespace}/${a.metadata.name}`, a]))
  const seen = new Set<string>()
  for (const p of d.pods) {
    const ns = p.metadata.namespace
    if (SYSTEM_NS.test(ns) || MOAVI_NS.test(ns) || ["Succeeded", "Failed"].includes(p.status?.phase)) continue
    const sa = p.spec?.serviceAccountName ?? "default"
    const mounts = p.spec?.automountServiceAccountToken ?? accounts.get(`${ns}/${sa}`)?.automountServiceAccountToken ?? true
    if (!mounts || boundAccounts.has(`${ns}/${sa}`)) continue
    const owner = p.metadata.ownerReferences?.[0]
    const via = owner ? `${owner.kind}/${owner.name}` : `Pod/${p.metadata.name}`
    if (seen.has(`${ns}/${via}`)) continue
    seen.add(`${ns}/${via}`)
    items.push({ id: "5.1.6", who: `${ns}/${sa}`, kind: "ServiceAccount", via: `${ns}/${via}`, role: "", scope: ns, detail: "" })
  }

  return { items, defaults }
}

/** 기본 서비스 계정의 토큰을 꺼도 되는 네임스페이스: 아직 켜져 있고, 그 계정에 권한이 없어 API 를 쓰지 않는 곳 */
export const safeToTurnOff = (v: RbacView) => v.defaults.filter(a => a.automount && !a.bound).map(a => a.namespace)
