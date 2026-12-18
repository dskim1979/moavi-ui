// MOAVI 쿠버네티스 — 앱의 데이터를 다른 저장소로 옮김 (예: 노드 디스크 → Proxmox 저장소)
//  1 멈추기: 디스크를 쓰는 Deployment·StatefulSet 을 0 대로 (원래 대수는 그 앱에 적어 둠)
//  2 복사: 새 저장소에 같은 크기의 디스크를 만들고 그대로 복사
//  3 바꿔 끼우기: 같은 이름의 디스크 요청을 새 디스크에 다시 묶음 → 앱 설정·Helm 은 그대로
//  4 다시 켜기
//  예전 디스크는 지우지 않고 남겨 둠 (사람이 확인한 뒤 '지우기')
//  바꿔 끼우기 전에 실패하면 새 디스크를 지우고 앱을 다시 켬. 그 뒤에 실패하면 앱을 멈춘 채로 두고, 다시 하면 이어서 함
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { createHash, randomUUID } from "node:crypto"

import yaml from "js-yaml"
import { z } from "zod"

import { audit } from "@/lib/audit"
import { runWithBackgroundTenant } from "@/lib/tenant/background"

import { kube, KubeError, kubeList, type Kube } from "./client"
import { editMove, getCluster, targetOf, type KubeCluster, type MoveJob } from "./store"

const USES = "moavi.io/proxmox-storage"
const MANAGED = "moavi.io/managed"
/** 예전 디스크에 붙는 표시: 어디서 옮겨 갔는지 */
export const MOVED_FROM = "moavi.io/moved-from"
const OLD = "moavi.io/old-disk"
/** 멈추기 전 대수: 앱에 적어 두어 MOAVI 가 다시 시작해도 잃지 않음 */
const BEFORE = "moavi.io/replicas-before-move"
const HELPER = "rancher/mirrored-library-busybox:1.36.1"
const STALL_MS = 90_000
const MIN = 60_000
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

export class MoveError extends Error {
  constructor(public code: string, message = code) { super(message) }
}

const k8sName = z.string().min(1).max(253).regex(/^[a-z0-9]([-a-z0-9.]*[a-z0-9])?$/)
export const moveInput = z.object({ ns: k8sName, claim: k8sName, to: k8sName })
export type MoveInput = z.infer<typeof moveInput>

export const moveStalled = (m: MoveJob, now = Date.now()) => m.status === "running" && now - m.beat > STALL_MS
const merge = (k: Kube, path: string, body: object) => kube<any>(k, path, { method: "PATCH", contentType: "application/merge-patch+json", body })
const missing = (e: unknown) => { if (e instanceof KubeError && e.status === 404) return null; throw e }
const get = (k: Kube, path: string) => kube<any>(k, path).catch(missing)
const drop = (k: Kube, path: string) => kube(k, path, { method: "DELETE" }).catch(missing)
const claimPath = (ns: string, name: string) => `/api/v1/namespaces/${ns}/persistentvolumeclaims/${name}`
const pvPath = (name: string) => `/api/v1/persistentvolumes/${name}`
const appPath = (ns: string, o: { kind: string; name: string }) => `/apis/apps/v1/namespaces/${ns}/${o.kind === "Deployment" ? "deployments" : "statefulsets"}/${o.name}`
/** 복사에 쓰는 임시 디스크·파드의 이름 (63자 안) */
export const tempName = (claim: string) => `moavi-move-${createHash("sha256").update(claim).digest("hex").slice(0, 10)}`

const usesClaim = (spec: any, claim: string) => (spec?.volumes ?? []).some((v: any) => v.persistentVolumeClaim?.claimName === claim)

/** 이 디스크를 쓰는 앱. 멈출 수 없는 것(다른 관리 프로그램이 돌리는 것, 홀로 뜬 파드)이 있으면 옮기지 않음 */
export async function ownersOf(k: Kube, ns: string, claim: string): Promise<MoveJob["owners"]> {
  const base = `/apis/apps/v1/namespaces/${ns}`
  const [deps, sets, rss, pods] = await Promise.all([`${base}/deployments`, `${base}/statefulsets`, `${base}/replicasets`, `/api/v1/namespaces/${ns}/pods`].map(async p => (await kubeList(k, p)).items))
  const found: (MoveJob["owners"][number] & { boss?: string })[] = []
  const boss = (x: any) => (x.metadata.ownerReferences ?? []).find((o: any) => o.controller)
  const count = (x: any) => Number(x.metadata.annotations?.[BEFORE] ?? x.spec?.replicas ?? 1)
  for (const d of deps) if (usesClaim(d.spec?.template?.spec, claim)) found.push({ kind: "Deployment", name: d.metadata.name, replicas: count(d), boss: boss(d)?.kind })
  for (const s of sets) {
    const fromTemplate = (s.spec?.volumeClaimTemplates ?? []).some((t: any) => new RegExp(`^${t.metadata?.name}-${s.metadata.name}-\\d+$`).test(claim))
    if (fromTemplate || usesClaim(s.spec?.template?.spec, claim)) found.push({ kind: "StatefulSet", name: s.metadata.name, replicas: count(s), boss: boss(s)?.kind })
  }
  const held = found.find(f => f.boss)
  if (held) throw new MoveError("managed", `${held.kind}/${held.name} ← ${held.boss}`)
  // 파드마다 위로 따라가 위에서 찾은 앱이 아니면 멈출 수 없음
  const rsOwner = new Map(rss.map(r => [r.metadata.name, boss(r)]))
  for (const p of pods) {
    if (!usesClaim(p.spec, claim)) continue
    const o = boss(p)
    const top = o?.kind === "ReplicaSet" ? rsOwner.get(o.name) : o
    if (!top || !found.some(f => f.kind === top.kind && f.name === top.name)) throw new MoveError("otherUser", `${p.metadata.name}${o ? ` ← ${o.kind}` : ""}`)
  }

  return found.map(({ boss: _b, ...f }) => f)
}

/** 옮기기 전에 봄: 시작한 뒤에 알면 늦음 */
export async function moveProblem(cluster: KubeCluster, k: Kube, v: MoveInput): Promise<MoveJob["owners"]> {
  if (cluster.storage?.status !== "done") throw new MoveError("noLink")
  const [pvc, cls] = await Promise.all([get(k, claimPath(v.ns, v.claim)), get(k, `/apis/storage.k8s.io/v1/storageclasses/${v.to}`)])
  if (!pvc || pvc.status?.phase !== "Bound") throw new MoveError("noClaim", `${v.ns}/${v.claim}`)
  if (!cls || cls.metadata.labels?.[MANAGED] !== "true") throw new MoveError("noClass", v.to)
  if (pvc.spec?.storageClassName === v.to) throw new MoveError("same", v.to)
  if (pvc.spec?.volumeMode === "Block") throw new MoveError("block")
  if ((pvc.spec?.accessModes ?? []).some((m: string) => m !== "ReadWriteOnce" && m !== "ReadWriteOncePod")) throw new MoveError("shared", (pvc.spec.accessModes ?? []).join(", "))
  // 노드 디스크(local-path 등)는 그 노드에서만 읽힘: 그 노드에 드라이버가 있어야 복사할 수 있음
  const pv = await get(k, `/api/v1/persistentvolumes/${pvc.spec.volumeName}`)
  const hosts: string[] = (pv?.spec?.nodeAffinity?.required?.nodeSelectorTerms ?? []).flatMap((t: any) => (t.matchExpressions ?? []).filter((e: any) => e.key === "kubernetes.io/hostname").flatMap((e: any) => e.values ?? []))
  if (hosts.length) {
    const nodes = (await kubeList(k, "/api/v1/nodes")).items
    if (!nodes.some(n => hosts.includes(n.metadata.name) && n.metadata.labels?.[USES] === "true")) throw new MoveError("nodeOff", hosts.join(", "))
  }
  const owners = await ownersOf(k, v.ns, v.claim)
  if (!owners.length) throw new MoveError("noOwner")

  return owners
}

export async function startMove(tenantId: string, cluster: KubeCluster, v: MoveInput | null, after: (fn: () => Promise<void>) => void, owners?: MoveJob["owners"]): Promise<void> {
  const runId = randomUUID()
  await editMove(tenantId, cluster.id, m => {
    if (m?.status === "running" && !moveStalled(m)) throw new MoveError("busy")
    // 다시 하기: 같은 내용을, 끝낸 단계는 넘기고
    if (!v) { if (!m || m.status === "done") throw new MoveError("noMove"); const { error: _e, ...kept } = m; return { ...kept, status: "running", step: m.newPv ? "swap" : "stop", runId, beat: Date.now() } }

    return { ...v, owners: owners ?? [], status: "running", step: "stop", runId, beat: Date.now(), startedAt: new Date().toISOString() }
  })
  after(() => runWithBackgroundTenant(tenantId, () => runMove(tenantId, cluster.id, runId)))
}

async function until(what: () => Promise<boolean>, ms: number, stop: () => boolean, fail: () => Promise<MoveError> | MoveError) {
  for (const end = Date.now() + ms; ;) {
    if (await what()) return
    if (Date.now() > end || stop()) throw await fail()
    await sleep(3000)
  }
}

async function scale(k: Kube, ns: string, o: MoveJob["owners"][number], replicas: number, keep: boolean) {
  await merge(k, appPath(ns, o), { metadata: { annotations: { [BEFORE]: keep ? String(o.replicas) : null } } })
  await merge(k, `${appPath(ns, o)}/scale`, { spec: { replicas } })
}

/** k3s 가 노드 디스크를 다룰 때 쓰는 이미지: 인터넷이 없는 곳에도 이미 있음 */
async function helperImage(k: Kube): Promise<string> {
  const cm = await get(k, "/api/v1/namespaces/kube-system/configmaps/local-path-config").catch(() => null)
  try {
    const pod: any = yaml.load(String(cm?.data?.["helperPod.yaml"] ?? ""))
    const image = pod?.spec?.containers?.[0]?.image

    return typeof image === "string" && image ? image : HELPER
  } catch { return HELPER }
}

export async function runMove(tenantId: string, clusterId: string, runId: string): Promise<void> {
  let takenOver = false
  const save = (edit: (m: MoveJob) => MoveJob = m => m) => editMove(tenantId, clusterId, m => {
    if (!m || m.runId !== runId) { takenOver = true; throw new MoveError("takenOver") }

    return { ...edit(m), beat: Date.now() }
  })
  const step = async (name: string) => { if (takenOver) throw new MoveError("takenOver"); await save(m => ({ ...m, step: name })) }
  const stop = () => takenOver
  const beat = setInterval(() => { save().catch(() => undefined) }, 20_000)
  let m: MoveJob | undefined
  let name = ""
  let swapped = false
  const temp = { pvc: "", pod: "" }
  let k: Kube | undefined
  try {
    const cluster = await getCluster(tenantId, clusterId)
    m = cluster?.move
    if (!cluster || !m || m.runId !== runId) return
    name = cluster.name
    k = { id: cluster.id, target: targetOf(cluster) }
    const { ns, claim, to } = m
    const t = tempName(claim)
    temp.pvc = claimPath(ns, t)
    temp.pod = `/api/v1/namespaces/${ns}/pods/${t}`
    swapped = !!m.newPv

    if (!swapped) {
      // 처음이거나 복사 전에 실패한 것: 앱을 다시 찾음 (멈춘 앱은 적어 둔 대수로 나옴)
      const owners = await ownersOf(k, ns, claim)
      if (!owners.length) throw new MoveError("noOwner")
      await save(x => ({ ...x, owners }))
      for (const o of owners) await scale(k, ns, o, 0, true)
      const kk = k
      await until(async () => !(await kubeList(kk, `/api/v1/namespaces/${ns}/pods`)).items.some(p => usesClaim(p.spec, claim)), 5 * MIN, stop, () => new MoveError("stopApp", owners.map(o => o.name).join(", ")))

      await step("copy")
      const old = await kube<any>(k, claimPath(ns, claim))
      await drop(k, `${temp.pod}?gracePeriodSeconds=1`)
      await kube(k, `/api/v1/namespaces/${ns}/persistentvolumeclaims`, { method: "POST", body: { apiVersion: "v1", kind: "PersistentVolumeClaim", metadata: { name: t, namespace: ns, labels: { [MANAGED]: "move" } }, spec: { storageClassName: to, accessModes: ["ReadWriteOnce"], resources: { requests: { storage: old.spec.resources?.requests?.storage ?? old.status?.capacity?.storage } } } } })
        .catch(e => { if (!(e instanceof KubeError && e.status === 409)) throw e })
      await kube(k, `/api/v1/namespaces/${ns}/pods`, {
        method: "POST", body: {
          apiVersion: "v1", kind: "Pod", metadata: { name: t, namespace: ns, labels: { [MANAGED]: "move" } },
          spec: {
            restartPolicy: "Never", terminationGracePeriodSeconds: 1, nodeSelector: { [USES]: "true" }, tolerations: [{ operator: "Exists", effect: "NoSchedule" }],
            securityContext: { runAsUser: 0, runAsGroup: 0 },
            containers: [{ name: "copy", image: await helperImage(k), command: ["sh", "-c", "cp -a /from/. /to/ && sync && echo copied"], volumeMounts: [{ name: "from", mountPath: "/from", readOnly: true }, { name: "to", mountPath: "/to" }] }],
            volumes: [{ name: "from", persistentVolumeClaim: { claimName: claim, readOnly: true } }, { name: "to", persistentVolumeClaim: { claimName: t } }],
          },
        },
      })
      const kk2 = k
      const begun = Date.now()
      // 크기에 따라 오래 걸릴 수 있음: 1시간까지. 자리를 못 잡는 것은 3분이면 앎
      await until(async () => {
        const p = await get(kk2, temp.pod)
        if (p?.status?.phase === "Failed") throw new MoveError("copy", p.status?.containerStatuses?.[0]?.state?.terminated?.reason ?? "Failed")
        const placed = (p?.status?.conditions ?? []).find((c: any) => c.type === "PodScheduled")
        if (placed?.status === "False" && Date.now() - begun > 3 * MIN) throw new MoveError("copy", String(placed.message ?? "Unschedulable"))

        return p?.status?.phase === "Succeeded"
      }, 60 * MIN, stop, async () => {
        const ev = (await kubeList(kk2, `/api/v1/namespaces/${ns}/events?fieldSelector=${encodeURIComponent(`involvedObject.name=${t},type=Warning`)}`)).items

        return new MoveError("copy", ev.map(e => e.message).slice(-2).join(" / ") || "timeout")
      })
      await drop(k, `${temp.pod}?gracePeriodSeconds=1`)
      const fresh = await kube<any>(k, temp.pvc)
      // 여기부터는 되돌리지 않고 앞으로만: 다시 하면 바꿔 끼우기부터
      const keep = (o: Record<string, string> | undefined) => Object.fromEntries(Object.entries(o ?? {}).filter(([key]) => !/^(pv\.kubernetes\.io|volume\.beta\.kubernetes\.io|volume\.kubernetes\.io|kubectl\.kubernetes\.io)\//.test(key)))
      const done = { oldPv: old.spec.volumeName, newPv: fresh.spec.volumeName, like: { labels: keep(old.metadata.labels), annotations: keep(old.metadata.annotations), accessModes: old.spec.accessModes ?? ["ReadWriteOnce"], storage: String(fresh.status?.capacity?.storage ?? old.spec.resources?.requests?.storage) } }
      await save(x => ({ ...x, ...done }))
      m = { ...m, ...done }
      swapped = true
    }

    await step("swap")
    const oldPv = m.oldPv!
    const newPv = m.newPv!
    // 두 디스크 모두 요청이 지워져도 남게
    await merge(k, pvPath(newPv), { spec: { persistentVolumeReclaimPolicy: "Retain" } })
    const was = await get(k, pvPath(oldPv))
    if (was) await merge(k, pvPath(oldPv), { metadata: { labels: { [OLD]: "true" }, annotations: { [MOVED_FROM]: `${ns}/${claim}` } }, spec: { persistentVolumeReclaimPolicy: "Retain" } })
    const kk = k
    await drop(k, temp.pvc)
    await until(async () => !(await get(kk, temp.pvc)), 2 * MIN, stop, () => new MoveError("swap", t))

    const cur = await get(k, claimPath(ns, claim))
    if (cur && cur.spec?.volumeName !== newPv) {
      await drop(k, claimPath(ns, claim))
      await until(async () => !(await get(kk, claimPath(ns, claim))), 2 * MIN, stop, () => new MoveError("swap", claim))
    }
    if (!cur || cur.spec?.volumeName !== newPv) {
      // 새 디스크를 이 이름에만 묶이게 맡아 둠
      await merge(k, pvPath(newPv), { spec: { claimRef: { apiVersion: "v1", kind: "PersistentVolumeClaim", namespace: ns, name: claim, uid: null, resourceVersion: null } } })
      const like = m.like
      await kube(k, `/api/v1/namespaces/${ns}/persistentvolumeclaims`, {
        method: "POST", body: {
          apiVersion: "v1", kind: "PersistentVolumeClaim",
          metadata: { name: claim, namespace: ns, labels: like?.labels ?? {}, annotations: like?.annotations ?? {} },
          spec: { storageClassName: to, volumeName: newPv, accessModes: like?.accessModes ?? ["ReadWriteOnce"], resources: { requests: { storage: like?.storage ?? (await kube<any>(k, pvPath(newPv))).spec.capacity.storage } } },
        },
      }).catch(e => { if (!(e instanceof KubeError && e.status === 409)) throw e })
    }
    await until(async () => (await get(kk, claimPath(ns, claim)))?.status?.phase === "Bound", 2 * MIN, stop, () => new MoveError("swap", claim))
    const cls = await get(k, `/apis/storage.k8s.io/v1/storageclasses/${to}`)
    await merge(k, pvPath(newPv), { spec: { persistentVolumeReclaimPolicy: cls?.reclaimPolicy ?? "Delete" } })

    await step("start")
    for (const o of m.owners) await scale(k, ns, o, o.replicas, false)
    const owners = m.owners
    await until(async () => {
      for (const o of owners) { const a = await get(kk, appPath(ns, o)); if (!a || (a.status?.readyReplicas ?? 0) < o.replicas) return false }

      return true
    }, 10 * MIN, stop, () => new MoveError("startApp", owners.map(o => o.name).join(", ")))

    await save(({ error: _e, ...x }) => ({ ...x, status: "done", step: "" }))
    await audit({ action: "update", category: "kubernetes", resourceType: "kube_storage", resourceId: clusterId, resourceName: name, details: { op: "move", claim: `${ns}/${claim}`, to, oldPv, newPv }, status: "success" })
  } catch (e) {
    if (takenOver) return
    // 바꿔 끼우기 전: 새 디스크를 지우고 앱을 원래대로. 뒤: 디스크 요청이 비어 있을 수 있어 앱을 멈춘 채로 둠
    if (!swapped && k && m) {
      const kk = k
      await drop(kk, `${temp.pod}?gracePeriodSeconds=1`).catch(() => undefined)
      await drop(kk, temp.pvc).catch(() => undefined)
      for (const o of m.owners) await scale(kk, m.ns, o, o.replicas, false).catch(() => undefined)
    }
    const x = e as { message?: string }
    const code = e instanceof MoveError ? e.code : e instanceof KubeError ? "cluster" : "failed"
    const text = String(x.message ?? e).slice(0, 800)
    await save(y => ({ ...y, status: "failed", error: { code, text } })).catch(() => undefined)
    await audit({ action: "update", category: "kubernetes", resourceType: "kube_storage", resourceId: clusterId, resourceName: name, details: { op: "move", claim: m ? `${m.ns}/${m.claim}` : "", code }, status: "failure", errorMessage: text.slice(0, 500) })
  } finally { clearInterval(beat) }
}

// ---------- 화면 ----------

export interface MoveView {
  /** 옮길 수 있는 디스크: Proxmox 저장소가 아닌 곳에 있는 것 */
  claims: { ns: string; name: string; size: string; class: string }[]
  /** 옮기고 남겨 둔 예전 디스크 */
  old: { name: string; from: string; size: string; class: string; state: string }[]
  move: (Omit<MoveJob, "runId" | "beat" | "like"> & { stalled: boolean }) | null
}

export async function moveView(cluster: KubeCluster, k: Kube, driver: string): Promise<MoveView> {
  const [classes, pvcs, pvs] = await Promise.all(["/apis/storage.k8s.io/v1/storageclasses", "/api/v1/persistentvolumeclaims", "/api/v1/persistentvolumes"].map(async p => (await kubeList(k, p)).items))
  const ours = new Set(classes.filter(c => c.provisioner === driver).map(c => c.metadata.name))
  const m = cluster.move
  const pub = m && (({ runId: _r, beat: _b, like: _l, ...rest }) => rest)(m)

  return {
    claims: pvcs.filter(c => c.status?.phase === "Bound" && !ours.has(c.spec?.storageClassName) && !c.metadata.labels?.[MANAGED] && c.spec?.volumeMode !== "Block")
      .map(c => ({ ns: c.metadata.namespace, name: c.metadata.name, size: String(c.status?.capacity?.storage ?? c.spec?.resources?.requests?.storage ?? ""), class: c.spec?.storageClassName ?? "" })),
    old: pvs.filter(p => p.metadata.labels?.[OLD] === "true").map(p => ({ name: p.metadata.name, from: p.metadata.annotations?.[MOVED_FROM] ?? "", size: p.spec?.capacity?.storage ?? "", class: p.spec?.storageClassName ?? "", state: p.status?.phase ?? "" })),
    move: pub ? { ...pub, stalled: moveStalled(m!) } : null,
  }
}

/** 예전 디스크 지우기: 다시 묶이지 않은 것만. 지우는 일은 그 디스크를 만든 프로그램이 함 */
export async function dropOld(cluster: KubeCluster, k: Kube, name: string): Promise<void> {
  const pv = await get(k, pvPath(name))
  if (!pv || pv.metadata.labels?.[OLD] !== "true") throw new MoveError("noOld", name)
  if (pv.status?.phase === "Bound") throw new MoveError("oldInUse", name)
  const m = cluster.move
  if (m && m.status !== "done" && m.oldPv === name) throw new MoveError("busy")
  await merge(k, pvPath(name), { spec: { persistentVolumeReclaimPolicy: "Delete" } })
}
