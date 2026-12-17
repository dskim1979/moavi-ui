// MOAVI 쿠버네티스 — 맨텍 아코디언(Accordion)이 관리하는 클러스터인지 알아봄
//  아코디언이 앱·할당량·네트워크 정책을 관리하므로, 이런 클러스터는 MOAVI 에서 '조회 전용'을 권함
//  근거(공식 매뉴얼): API 그룹 *.accordions.co.kr, 시스템 네임스페이스 acc-system
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { kube, kubeList, type Kube } from "./client"
import { nodeView } from "./model"

export async function isAccordion(k: Kube): Promise<boolean> {
  const [groups, ns] = await Promise.all([
    kube<any>(k, "/apis", { timeoutMs: 6000 }).catch(() => null),
    kube<any>(k, "/api/v1/namespaces/acc-system", { timeoutMs: 6000 }).catch(() => null),
  ])

  return (groups?.groups ?? []).some((g: any) => /(^|\.)accordions\.co\.kr$/.test(String(g?.name))) || ns?.metadata?.name === "acc-system"
}

export interface AccNode { name: string; ip: string; controlPlane: boolean; ready: boolean }
export interface AccBackup { name: string; schedule: string; last: string; ok: string; suspended: boolean }
export interface AccAlert { name: string; severity: string; namespace: string; text: string; since: string }
/** console: 콘솔을 여는 주소들 (실제로 열려 있는 NodePort 로 만듦). alerts 가 null 이면 알림 서버를 읽지 못함 */
export interface AccView { nodes: AccNode[]; consoles: { kind: "host" | "member"; urls: string[] }[]; backups: AccBackup[] | null; alerts: AccAlert[] | null }

const NS = "/api/v1/namespaces/acc-system"
const line = (v: unknown, max: number) => String(v ?? "").slice(0, max)

async function alertsOf(k: Kube, services: any[]): Promise<AccAlert[] | null> {
  const at = services.filter(s => s.metadata.namespace === "acc-system" && /alertmanager/.test(s.metadata.name)).flatMap(s => { const p = (s.spec?.ports ?? []).find((x: any) => /web|http|api/.test(String(x.name)) || x.port === 9093); return p ? [`${NS}/services/${/https/.test(String(p.name)) ? "https:" : "http:"}${s.metadata.name}:${p.port}/proxy`] : [] })
  for (const base of at.slice(0, 3)) {
    const list = await kube<any>(k, `${base}/api/v2/alerts?active=true&silenced=false&inhibited=false`, { timeoutMs: 8000, maxBytes: 4 * 1024 * 1024 }).catch(() => null)
    if (Array.isArray(list)) return list.filter(a => a?.labels?.alertname !== "Watchdog").slice(0, 200).map(a => ({ name: line(a.labels?.alertname, 200), severity: line(a.labels?.severity, 30), namespace: line(a.labels?.namespace, 100), text: line(a.annotations?.summary ?? a.annotations?.description ?? a.annotations?.message, 500), since: line(a.startsAt, 40) }))
  }

  return null
}

export async function accordionView(k: Kube): Promise<AccView> {
  const [nodes, services, jobs] = await Promise.all([kubeList(k, "/api/v1/nodes"), kubeList(k, "/api/v1/services", 5000), kubeList(k, "/apis/batch/v1/namespaces/acc-system/cronjobs").catch(() => null)])
  const list = nodes.items.map((n: any): AccNode => { const v = nodeView(n); return { name: v.name, ip: (n.status?.addresses ?? []).find((a: any) => a.type === "InternalIP")?.address ?? "", controlPlane: v.roles.some(r => r === "control-plane" || r === "etcd"), ready: v.status === "Ready" } })
  const opens = (port: number) => services.items.some((s: any) => (s.spec?.ports ?? []).some((p: any) => p.nodePort === port))
  const urls = (port: number) => list.filter(n => n.ready && n.ip).sort((a, b) => Number(b.controlPlane) - Number(a.controlPlane)).slice(0, 3).map(n => `https://${n.ip.includes(":") ? `[${n.ip}]` : n.ip}:${port}`)

  return {
    nodes: list,
    consoles: [...(opens(30000) ? [{ kind: "host" as const, urls: urls(30000) }] : []), ...(opens(31000) ? [{ kind: "member" as const, urls: urls(31000) }] : [])],
    backups: jobs && jobs.items.filter((j: any) => /backup/.test(j.metadata.name)).map((j: any) => ({ name: j.metadata.name, schedule: line(j.spec?.schedule, 100), last: j.status?.lastScheduleTime ?? "", ok: j.status?.lastSuccessfulTime ?? "", suspended: j.spec?.suspend === true })),
    alerts: await alertsOf(k, services.items),
  }
}
