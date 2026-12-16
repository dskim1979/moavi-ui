// MOAVI 쿠버네티스 — 클러스터에 이미 깔린 도구의 상태 읽기: Helm 릴리스, Argo CD·Flux, Velero, 인증서
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { X509Certificate } from "node:crypto"
import { gunzipSync } from "node:zlib"

import { condition, type Level } from "./model"

export interface Release { name: string; namespace: string; revision: number; status: string; chart: string; chartVersion: string; appVersion: string; updated: string; description: string }

/** Helm 3 은 릴리스를 시크릿(type helm.sh/release.v1)에 gzip+base64 로 둠 */
export function decodeRelease(secret: any): any | null {
  try {
    const inner = Buffer.from(Buffer.from(secret.data.release, "base64").toString("utf8"), "base64")
    const json = inner[0] === 0x1f && inner[1] === 0x8b ? gunzipSync(inner, { maxOutputLength: 64 * 1024 * 1024 }) : inner

    return JSON.parse(json.toString("utf8"))
  } catch {
    return null
  }
}

export const releaseView = (r: any): Release => ({
  name: r.name, namespace: r.namespace, revision: r.version, status: r.info?.status ?? "", chart: r.chart?.metadata?.name ?? "", chartVersion: r.chart?.metadata?.version ?? "",
  appVersion: r.chart?.metadata?.appVersion ?? "", updated: r.info?.last_deployed ?? "", description: r.info?.description ?? "",
})

/** 릴리스마다 가장 최근 개정의 시크릿만 (내용은 크므로 목록은 이름표로 고름) */
export function latestSecrets(secrets: any[]): any[] {
  const map = new Map<string, any>()
  for (const s of secrets) {
    const l = s.metadata?.labels ?? {}
    const key = `${s.metadata.namespace}/${l.name}`
    if (!map.has(key) || Number(l.version) > Number(map.get(key).metadata.labels.version)) map.set(key, s)
  }

  return [...map.values()]
}

export interface GitItem { tool: "Argo CD" | "Flux"; kind: string; namespace: string; name: string; level: Level; sync: string; health: string; source: string; revision: string; suspended: boolean; message: string; updated: string }

export function argoItem(a: any): GitItem {
  const src = a.spec?.source ?? a.spec?.sources?.[0] ?? {}
  const [sync, health] = [a.status?.sync?.status ?? "Unknown", a.status?.health?.status ?? "Unknown"]

  return {
    tool: "Argo CD", kind: "Application", namespace: a.metadata.namespace, name: a.metadata.name, sync, health, source: [src.repoURL, src.path ?? src.chart].filter(Boolean).join(" · "), revision: String(a.status?.sync?.revision ?? src.targetRevision ?? "").slice(0, 12),
    level: health === "Degraded" || health === "Missing" ? "bad" : sync !== "Synced" || health !== "Healthy" ? "warn" : "ok", suspended: !a.spec?.syncPolicy?.automated,
    message: a.status?.operationState?.phase === "Failed" || a.status?.operationState?.phase === "Error" ? a.status.operationState.message ?? "" : a.status?.conditions?.[0]?.message ?? "", updated: a.status?.operationState?.finishedAt ?? a.status?.reconciledAt ?? "",
  }
}

export function fluxItem(kind: string, o: any): GitItem {
  const c = condition(o, "Ready")
  const suspended = o.spec?.suspend === true

  return {
    tool: "Flux", kind, namespace: o.metadata.namespace, name: o.metadata.name, suspended, sync: c?.reason ?? "Unknown", health: c?.status === "True" ? "Ready" : c?.status === "False" ? "Not ready" : "Unknown",
    source: [o.spec?.sourceRef?.name ?? o.spec?.chart?.spec?.sourceRef?.name ?? o.spec?.url, o.spec?.path ?? o.spec?.chart?.spec?.chart].filter(Boolean).join(" · "),
    revision: String(o.status?.lastAppliedRevision ?? o.status?.artifact?.revision ?? o.status?.lastAttemptedRevision ?? "").slice(0, 60),
    level: suspended ? "idle" : c?.status === "True" ? "ok" : c?.status === "False" ? "bad" : "warn", message: c?.status === "True" ? "" : c?.message ?? "", updated: c?.lastTransitionTime ?? "",
  }
}

export interface BackupView { name: string; phase: string; level: Level; started: string; finished: string; expires: string; namespaces: string[]; location: string; items: number; warnings: number; errors: number }
export function veleroBackup(b: any): BackupView {
  const phase = b.status?.phase ?? "New"

  return {
    name: b.metadata.name, phase, level: phase === "Completed" ? "ok" : /Fail/.test(phase) ? (phase === "PartiallyFailed" ? "warn" : "bad") : "warn", started: b.status?.startTimestamp ?? "", finished: b.status?.completionTimestamp ?? "",
    expires: b.status?.expiration ?? "", namespaces: b.spec?.includedNamespaces ?? ["*"], location: b.spec?.storageLocation ?? "", items: b.status?.progress?.itemsBackedUp ?? 0, warnings: b.status?.warnings ?? 0, errors: b.status?.errors ?? 0,
  }
}

export interface CertView { namespace: string; name: string; subject: string; names: string[]; issuer: string; notAfter: string; daysLeft: number; level: Level }
const dayLevel = (d: number): Level => (d < 0 || d < 7 ? "bad" : d < 30 ? "warn" : "ok")

export function certView(namespace: string, name: string, pem: string, now = Date.now()): CertView | null {
  try {
    const c = new X509Certificate(pem)
    const end = new Date(c.validTo)
    const daysLeft = Math.floor((end.getTime() - now) / 86_400_000)

    return { namespace, name, subject: c.subject.split("\n").pop() ?? "", names: (c.subjectAltName ?? "").split(", ").filter(s => s.startsWith("DNS:")).map(s => s.slice(4)), issuer: c.issuer.split("\n").find(l => l.startsWith("CN=") || l.startsWith("O=")) ?? "", notAfter: end.toISOString(), daysLeft, level: dayLevel(daysLeft) }
  } catch {
    return null
  }
}
