// MOAVI 쿠버네티스 — 보안 점검: 파드 설정, 네트워크 정책이 없는 네임스페이스, 지나친 권한, 취약점 보고 모음 (순수 함수)
//  기준: 파드 보안 표준(baseline·restricted)과 NSA/CISA 강화 지침에서 API 만으로 볼 수 있는 항목. CIS 의 노드 파일 점검은 포함하지 않음
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { podOwner } from "./model"

export type Severity = "high" | "medium" | "low"
export interface Finding { check: string; severity: Severity; namespace: string; target: string; detail: string }

export const CHECKS: Record<string, Severity> = {
  privileged: "high", "host-namespace": "high", "host-path": "high", "dangerous-capability": "high", "cluster-admin": "high", "anonymous-access": "high", "wildcard-role": "medium",
  "run-as-root": "medium", "privilege-escalation": "medium", "no-network-policy": "medium", "pod-security-off": "medium", "default-token": "low", "no-limits": "low", "latest-tag": "low", "writable-root": "low",
}
const SAFE_CAPS = new Set(["AUDIT_WRITE", "CHOWN", "DAC_OVERRIDE", "FOWNER", "FSETID", "KILL", "MKNOD", "NET_BIND_SERVICE", "SETFCAP", "SETGID", "SETPCAP", "SETUID", "SYS_CHROOT"])
export const SYSTEM_NS = /^(kube-system|kube-public|kube-node-lease)$/

export function auditPods(pods: any[]): Finding[] {
  const seen = new Map<string, Finding>()
  for (const p of pods) {
    // MOAVI 가 돌린 CIS 점검(노드 파일을 읽기 전용으로 봄)은 일부러 노드를 보는 것이라 빼 둠
    if (p.metadata?.labels?.["moavi.io/cis"]) continue
    const owner = podOwner(p) ?? { kind: "Pod", name: p.metadata.name }
    const s = p.spec ?? {}
    const pod = s.securityContext ?? {}
    const add = (check: string, detail: string) => {
      const f = { check, severity: CHECKS[check], namespace: p.metadata.namespace, target: `${owner.kind}/${owner.name}`, detail }
      seen.set(JSON.stringify([check, f.namespace, f.target, detail]), f)
    }
    const host = ["hostNetwork", "hostPID", "hostIPC"].filter(x => s[x])
    if (host.length) add("host-namespace", host.join(", "))
    for (const v of s.volumes ?? []) if (v.hostPath) add("host-path", v.hostPath.path)
    if (s.serviceAccountName === "default" && s.automountServiceAccountToken !== false) add("default-token", "default")
    for (const c of [...(s.initContainers ?? []), ...(s.containers ?? [])]) {
      const x = c.securityContext ?? {}
      if (x.privileged) add("privileged", c.name)
      const caps = (x.capabilities?.add ?? []).map((v: string) => v.replace(/^CAP_/, "")).filter((v: string) => !SAFE_CAPS.has(v))
      if (caps.length) add("dangerous-capability", `${c.name}: ${caps.join(", ")}`)
      const uid = x.runAsUser ?? pod.runAsUser
      if (!(x.runAsNonRoot ?? pod.runAsNonRoot) && !(uid > 0)) add("run-as-root", c.name)
      if (x.allowPrivilegeEscalation !== false && !x.privileged) add("privilege-escalation", c.name)
      if (!x.readOnlyRootFilesystem) add("writable-root", c.name)
      if (!c.resources?.limits?.memory) add("no-limits", c.name)
      if (!String(c.image ?? "").includes("@") && /(^[^:]+$|:latest$)/.test(String(c.image ?? "").split("/").pop() ?? "")) add("latest-tag", c.image)
    }
  }

  return [...seen.values()]
}

export function auditCluster(d: { namespaces: any[]; pods: any[]; policies: any[]; bindings: any[]; roles: any[] }): Finding[] {
  const out: Finding[] = []
  const add = (check: string, namespace: string, target: string, detail: string) => out.push({ check, severity: CHECKS[check], namespace, target, detail })
  const covered = new Set(d.policies.map(p => p.metadata.namespace))
  // MOAVI 가 일부러 돌리는 CIS 점검 파드만 있는 공간은 빼고 (그 공간은 노드를 읽느라 privileged)
  const busy = new Set(d.pods.filter(p => !p.metadata?.labels?.["moavi.io/cis"]).map(p => p.metadata.namespace))
  for (const n of d.namespaces) {
    const name = n.metadata.name
    if (SYSTEM_NS.test(name) || !busy.has(name)) continue
    if (!covered.has(name)) add("no-network-policy", name, `Namespace/${name}`, "")
    const level = n.metadata.labels?.["pod-security.kubernetes.io/enforce"]
    if (!level || level === "privileged") add("pod-security-off", name, `Namespace/${name}`, level ?? "")
  }
  const wide = new Set(d.roles.filter(r => (r.rules ?? []).some((x: any) => x.verbs?.includes("*") && x.resources?.includes("*") && x.apiGroups?.includes("*"))).map(r => r.metadata.name))
  for (const b of d.bindings) {
    const people = (b.subjects ?? []).map((s: any) => ({ ...s, label: `${s.kind} ${s.namespace ? `${s.namespace}/` : ""}${s.name}` }))
    const anon = people.filter((s: any) => /^system:(anonymous|unauthenticated)$/.test(s.name))
    if (anon.length && !/^system:(public-info-viewer|discovery|basic-user)$/.test(b.roleRef.name)) add("anonymous-access", b.metadata.namespace ?? "", `${b.kind ?? "ClusterRoleBinding"}/${b.metadata.name}`, b.roleRef.name)
    const real = people.filter((s: any) => !(s.kind === "Group" && s.name === "system:masters") && !(s.namespace === "kube-system"))
    if (b.metadata.namespace || !real.length) continue
    if (b.roleRef.name === "cluster-admin") add("cluster-admin", "", `ClusterRoleBinding/${b.metadata.name}`, real.map((s: any) => s.label).join(", "))
    else if (wide.has(b.roleRef.name)) add("wildcard-role", "", `ClusterRoleBinding/${b.metadata.name}`, `${b.roleRef.name}: ${real.map((s: any) => s.label).join(", ")}`)
  }

  return out
}

const RANK: Record<Severity, number> = { high: 0, medium: 1, low: 2 }
export const bySeverity = (a: Finding, b: Finding) => RANK[a.severity] - RANK[b.severity] || a.check.localeCompare(b.check) || a.namespace.localeCompare(b.namespace) || a.target.localeCompare(b.target)

export interface ImageVulns { image: string; critical: number; high: number; medium: number; low: number; workloads: string[]; scannedAt: string; top: { id: string; severity: string; pkg: string; installed: string; fixed: string; title: string; url: string }[] }

/** Trivy Operator 의 VulnerabilityReport 를 이미지마다 한 줄로 */
export function vulnsByImage(reports: any[]): ImageVulns[] {
  const map = new Map<string, ImageVulns>()
  for (const r of reports) {
    const a = r.report?.artifact ?? {}
    const image = `${r.report?.registry?.server ? `${r.report.registry.server}/` : ""}${a.repository ?? "?"}${a.tag ? `:${a.tag}` : a.digest ? `@${a.digest}` : ""}`
    const l = r.metadata?.labels ?? {}
    const where = `${r.metadata?.namespace}/${l["trivy-operator.resource.name"] ?? r.metadata?.name}`
    const hit = map.get(image)
    if (hit) { if (!hit.workloads.includes(where)) hit.workloads.push(where); continue }
    const s = r.report?.summary ?? {}
    const order = ["CRITICAL", "HIGH", "MEDIUM", "LOW"]
    map.set(image, {
      image, critical: s.criticalCount ?? 0, high: s.highCount ?? 0, medium: s.mediumCount ?? 0, low: s.lowCount ?? 0, workloads: [where], scannedAt: r.report?.updateTimestamp ?? "",
      top: [...(r.report?.vulnerabilities ?? [])].sort((x: any, y: any) => order.indexOf(x.severity) - order.indexOf(y.severity)).slice(0, 50)
        .map((v: any) => ({ id: v.vulnerabilityID, severity: v.severity, pkg: v.resource, installed: v.installedVersion, fixed: v.fixedVersion ?? "", title: v.title ?? "", url: /^https:\/\//.test(v.primaryLink ?? "") ? v.primaryLink : "" })),
    })
  }

  return [...map.values()].sort((x, y) => y.critical - x.critical || y.high - x.high || y.medium - x.medium)
}

export interface AccessRow { who: string; kind: string; role: string; scope: string; binding: string }
export const accessRows = (bindings: any[]): AccessRow[] => bindings.flatMap(b => (b.subjects ?? []).map((s: any) => ({
  who: `${s.namespace ? `${s.namespace}/` : ""}${s.name}`, kind: s.kind, role: b.roleRef?.name ?? "", scope: b.metadata?.namespace ?? "*", binding: b.metadata?.name ?? "",
})))
