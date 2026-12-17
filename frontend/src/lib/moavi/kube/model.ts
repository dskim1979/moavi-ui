// MOAVI 쿠버네티스 — 자원 JSON 을 사람이 볼 상태로 (순수 함수)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

export type Level = "ok" | "warn" | "bad" | "idle"

const SUFFIX: Record<string, number> = {
  "": 1, n: 1e-9, u: 1e-6, m: 1e-3, k: 1e3, M: 1e6, G: 1e9, T: 1e12, P: 1e15, E: 1e18,
  Ki: 1024, Mi: 1024 ** 2, Gi: 1024 ** 3, Ti: 1024 ** 4, Pi: 1024 ** 5, Ei: 1024 ** 6,
}

/** '250m' → 0.25, '1Gi' → 1073741824. 읽을 수 없으면 0 */
export function quantity(v: unknown): number {
  const m = /^([+-]?\d*\.?\d+(?:[eE][+-]?\d+)?)(Ki|Mi|Gi|Ti|Pi|Ei|[numkMGTPE]?)$/.exec(String(v ?? "").trim())

  return m ? Number(m[1]) * SUFFIX[m[2]] : 0
}

export const condition = (o: any, type: string) => (o?.status?.conditions ?? []).find((c: any) => c?.type === type)

export interface PodView { phase: string; level: Level; ready: string; restarts: number }

/** 파드 상태 한 마디: 컨테이너가 기다리거나 끝난 이유가 있으면 그것이 먼저 */
export function podView(p: any): PodView {
  const st = p?.status ?? {}
  const regular: any[] = st.containerStatuses ?? []
  const init: any[] = st.initContainerStatuses ?? []
  const total = p?.spec?.containers?.length ?? regular.length
  const ready = regular.filter(c => c.ready).length
  const restarts = [...regular, ...init].reduce((n, c) => n + (c.restartCount || 0), 0)
  const sidecars = new Set((p?.spec?.initContainers ?? []).filter((c: any) => c.restartPolicy === "Always").map((c: any) => c.name))
  let phase = st.reason || st.phase || "Unknown"
  const stuckInit = init.find(c => !sidecars.has(c.name) && (c.state?.terminated ? c.state.terminated.exitCode !== 0 : true))

  if (st.phase === "Pending" && stuckInit) {
    const why = stuckInit.state?.waiting?.reason || stuckInit.state?.terminated?.reason
    phase = why && why !== "PodInitializing" ? `Init:${why}` : `Init:${init.filter(c => c.state?.terminated?.exitCode === 0).length}/${init.length}`
  } else {
    for (const c of regular) {
      const why = c.state?.waiting?.reason || (c.state?.terminated ? c.state.terminated.reason || `ExitCode:${c.state.terminated.exitCode}` : "")
      if (why && !(why === "Completed" && ready > 0)) phase = why
    }
  }
  if (p?.metadata?.deletionTimestamp) phase = st.reason === "NodeLost" ? "Unknown" : "Terminating"
  const done = phase === "Succeeded" || phase === "Completed"
  const level: Level = done ? "idle"
    : phase === "Running" ? (ready === total ? "ok" : "warn")
      : /^(Pending|ContainerCreating|PodInitializing|Terminating|Init:\d+\/\d+)$/.test(phase) ? "warn" : "bad"

  return { phase, level, ready: `${ready}/${total}`, restarts }
}

export interface NodeView { name: string; level: Level; status: string; roles: string[]; version: string; ip: string; uuid: string; cpu: number; memory: number; pods: number; pressures: string[]; unschedulable: boolean; os: string; runtime: string }

export function nodeView(n: any): NodeView {
  const labels = n?.metadata?.labels ?? {}
  const roles = Object.keys(labels).flatMap(k => (k.startsWith("node-role.kubernetes.io/") ? [k.slice(24)] : [])).filter(Boolean).map(r => (r === "master" ? "control-plane" : r))
  const ready = condition(n, "Ready")?.status
  const pressures = ["MemoryPressure", "DiskPressure", "PIDPressure", "NetworkUnavailable"].filter(t => condition(n, t)?.status === "True")
  const unschedulable = n?.spec?.unschedulable === true
  const info = n?.status?.nodeInfo ?? {}

  return {
    name: n?.metadata?.name ?? "", roles: [...new Set(roles)], unschedulable, pressures,
    status: ready === "True" ? "Ready" : ready === "False" ? "NotReady" : "Unknown",
    level: ready !== "True" ? "bad" : pressures.length || unschedulable ? "warn" : "ok",
    version: info.kubeletVersion ?? "", os: info.osImage ?? "", runtime: info.containerRuntimeVersion ?? "", uuid: String(info.systemUUID ?? "").toLowerCase(),
    ip: (n?.status?.addresses ?? []).find((a: any) => a.type === "InternalIP")?.address ?? "",
    cpu: quantity(n?.status?.allocatable?.cpu), memory: quantity(n?.status?.allocatable?.memory), pods: quantity(n?.status?.allocatable?.pods),
  }
}

export interface WorkloadView { want: number; ready: number; level: Level; note: string }

export function workloadView(kind: string, o: any): WorkloadView {
  const s = o?.status ?? {}
  if (kind === "DaemonSet") {
    const [want, ready] = [s.desiredNumberScheduled ?? 0, s.numberReady ?? 0]

    return { want, ready, level: ready >= want ? "ok" : ready ? "warn" : "bad", note: "" }
  }
  if (kind === "Job") {
    const want = o?.spec?.completions ?? 1
    const failed = condition(o, "Failed")?.status === "True"

    return { want, ready: s.succeeded ?? 0, level: failed ? "bad" : condition(o, "Complete")?.status === "True" ? "idle" : "ok", note: failed ? condition(o, "Failed")?.reason ?? "Failed" : "" }
  }
  if (kind === "CronJob") return { want: 0, ready: (s.active ?? []).length, level: o?.spec?.suspend ? "idle" : "ok", note: o?.spec?.suspend ? "Suspended" : o?.spec?.schedule ?? "" }
  const want = o?.spec?.replicas ?? 1
  const ready = s.readyReplicas ?? 0
  const stuck = condition(o, "Progressing")?.reason === "ProgressDeadlineExceeded"

  return { want, ready, level: want === 0 ? "idle" : stuck || ready === 0 ? "bad" : ready < want ? "warn" : "ok", note: stuck ? "ProgressDeadlineExceeded" : "" }
}

export const podOwner = (p: any): { kind: string; name: string } | null => {
  const o = (p?.metadata?.ownerReferences ?? []).find((r: any) => r.controller) ?? p?.metadata?.ownerReferences?.[0]
  if (!o) return null
  const hash = p?.metadata?.labels?.["pod-template-hash"]

  // ReplicaSet 은 사람이 만든 것이 아님: 이름에서 해시를 떼면 Deployment
  return o.kind === "ReplicaSet" && hash && o.name.endsWith(`-${hash}`) ? { kind: "Deployment", name: o.name.slice(0, -hash.length - 1) } : { kind: o.kind, name: o.name }
}

export function podRequests(p: any): { cpu: number; memory: number } {
  const sum = (list: any[], key: string) => (list ?? []).reduce((n, c) => n + quantity(c?.resources?.requests?.[key]), 0)
  const peak = (key: string) => Math.max(0, ...(p?.spec?.initContainers ?? []).filter((c: any) => c.restartPolicy !== "Always").map((c: any) => quantity(c?.resources?.requests?.[key])))
  const side = (key: string) => sum((p?.spec?.initContainers ?? []).filter((c: any) => c.restartPolicy === "Always"), key)

  return { cpu: Math.max(sum(p?.spec?.containers, "cpu") + side("cpu"), peak("cpu")), memory: Math.max(sum(p?.spec?.containers, "memory") + side("memory"), peak("memory")) }
}

export interface Problem { level: "warn" | "bad"; kind: string; namespace?: string; name: string; reason: string; message?: string; since?: string; count?: number; node?: string; container?: string; restarts?: number; owner?: { kind: string; name: string } }

/** 지금 손봐야 할 것: 노드 → 워크로드 → 주인이 멀쩡한 파드는 빼고 → 디스크. 같은 워크로드의 파드는 한 줄로 */
export function findProblems(d: { nodes: any[]; pods: any[]; workloads: { kind: string; item: any }[]; pvcs: any[]; now?: number }): Problem[] {
  const now = d.now ?? Date.now()
  const old = (t?: string, sec = 300) => !!t && now - Date.parse(t) > sec * 1000
  const out: Problem[] = []
  for (const n of d.nodes) {
    const v = nodeView(n)
    if (v.status !== "Ready") out.push({ level: "bad", kind: "Node", name: v.name, reason: v.status, message: condition(n, "Ready")?.message, since: condition(n, "Ready")?.lastTransitionTime })
    for (const p of v.pressures) out.push({ level: "bad", kind: "Node", name: v.name, reason: p, message: condition(n, p)?.message, since: condition(n, p)?.lastTransitionTime })
  }
  for (const { kind, item } of d.workloads) {
    const v = workloadView(kind, item)
    if ((v.level === "bad" || v.level === "warn") && (kind === "Job" || old(item.metadata?.creationTimestamp)))
      out.push({ level: v.level, kind, namespace: item.metadata?.namespace, name: item.metadata?.name, reason: v.note || `${v.ready}/${v.want}`, message: condition(item, "Available")?.message })
  }
  const groups = new Map<string, Problem>()
  for (const p of d.pods) {
    const v = podView(p)
    const bad = v.level === "bad" || (v.level === "warn" && old(p.metadata?.deletionTimestamp ?? p.metadata?.creationTimestamp, 600))
    if (!bad) continue
    const owner = podOwner(p)
    const key = JSON.stringify([p.metadata?.namespace, owner?.kind ?? "Pod", owner?.name ?? p.metadata?.name, v.phase])
    const hit = groups.get(key)
    if (hit) hit.count = (hit.count ?? 1) + 1
    else {
      const c = (p.status?.containerStatuses ?? []).find((x: any) => x.state?.waiting?.message || x.lastState?.terminated)
      groups.set(key, {
        level: v.level === "bad" ? "bad" : "warn", kind: "Pod", namespace: p.metadata?.namespace, name: p.metadata?.name, reason: v.phase, count: 1, since: p.status?.startTime, node: p.spec?.nodeName, restarts: v.restarts, ...(owner ? { owner } : {}),
        container: ((p.status?.containerStatuses ?? []).find((x: any) => !x.ready) ?? p.spec?.containers?.[0])?.name,
        message: c?.state?.waiting?.message || (c?.lastState?.terminated ? `${c.lastState.terminated.reason ?? "Exit"} (${c.lastState.terminated.exitCode})` : condition(p, "PodScheduled")?.message),
      })
    }
  }
  // 파드가 이유를 말해 주면 그 워크로드의 '0/1' 은 같은 문제라 뺌
  const told = new Set([...groups.values()].flatMap(g => (g.owner ? [`${g.owner.kind}/${g.namespace}/${g.owner.name}`] : [])))
  const kept = out.filter(o => !told.has(`${o.kind}/${o.namespace}/${o.name}`))
  out.splice(0, out.length, ...kept, ...groups.values())
  for (const c of d.pvcs) if (c.status?.phase === "Lost" || (c.status?.phase === "Pending" && old(c.metadata?.creationTimestamp)))
    out.push({ level: c.status.phase === "Lost" ? "bad" : "warn", kind: "PersistentVolumeClaim", namespace: c.metadata?.namespace, name: c.metadata?.name, reason: c.status.phase, since: c.metadata?.creationTimestamp })

  return out.sort((a, b) => (a.level === b.level ? 0 : a.level === "bad" ? -1 : 1))
}

export interface AppUse { kind: string; namespace: string; name: string; want: number; at: { node: string; ok: number; bad: number }[] }

/** 앱(파드의 주인)마다 어느 노드에서 몇 개가 정상·문제인지. 끝난 파드는 빼고, workloads 를 주면 파드가 하나도 없는 것도 넣음 */
export function appUse(pods: any[], workloads: { kind: string; item: any }[] = []): AppUse[] {
  const apps = new Map<string, AppUse>()
  const app = (kind: string, namespace: string, name: string) => {
    const key = `${kind}/${namespace}/${name}`
    const hit = apps.get(key) ?? { kind, namespace, name, want: 0, at: [] }
    apps.set(key, hit)

    return hit
  }
  for (const { kind, item } of workloads) if (["Deployment", "StatefulSet", "DaemonSet"].includes(kind)) { const { want } = workloadView(kind, item); if (want > 0) app(kind, item.metadata?.namespace ?? "", item.metadata?.name ?? "").want = want }
  for (const p of pods) {
    const { level } = podView(p)
    if (level === "idle") continue
    const node = p.spec?.nodeName ?? ""
    const name = p.metadata?.name ?? ""
    const o = podOwner(p)
    // 노드가 직접 띄우는 파드(kube-apiserver-<노드>)는 노드 이름을 떼어 하나로
    const a = o?.kind === "Node" ? app("Static", p.metadata?.namespace ?? "", name.endsWith(`-${node}`) ? name.slice(0, -node.length - 1) : name) : app(o?.kind ?? "Pod", p.metadata?.namespace ?? "", o?.name ?? name)
    let at = a.at.find(x => x.node === node)
    if (!at) a.at.push(at = { node, ok: 0, bad: 0 })
    at[level === "ok" ? "ok" : "bad"]++
  }

  return [...apps.values()]
}
