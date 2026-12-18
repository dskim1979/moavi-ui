// @vitest-environment node
// MOAVI 쿠버네티스 데이터 옮기기 — 멈추기·복사·바꿔 끼우기·다시 켜기, 실패하면 되돌리거나 이어서. 클러스터만 가짜
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const h = vi.hoisted(() => ({ rows: {} as any, objs: new Map<string, any>(), audit: vi.fn(), copyFails: false, failClaim: 0 }))
vi.mock("@/lib/db/prisma", () => {
  const setting = { findUnique: async ({ where }: any) => h.rows[where.key_tenantId.key] && { value: structuredClone(h.rows[where.key_tenantId.key]) }, upsert: async ({ where, update }: any) => { h.rows[where.key_tenantId.key] = structuredClone(update.value) } }
  let line: Promise<any> = Promise.resolve()

  return { prisma: { setting, $transaction: (fn: any) => { const run = () => fn({ setting, $executeRaw: async () => 0 }); return (line = line.then(run, run)) } } }
})
vi.mock("@/lib/crypto/secret", () => ({ encryptSecret: (s: string) => s, decryptSecret: (s: string) => s }))
vi.mock("@/lib/audit", () => ({ audit: h.audit }))
vi.mock("./client", () => {
  class KubeError extends Error { constructor(m: string, public status: number) { super(m) } }
  const merge = (a: any, b: any): any => { const o = { ...a }; for (const [k, v] of Object.entries<any>(b)) if (v === null) delete o[k]; else o[k] = v && typeof v === "object" && !Array.isArray(v) ? merge(o[k] ?? {}, v) : v; return o }
  const PV = "/api/v1/persistentvolumes/"
  const uses = (pod: any, ns: string, claim: string) => pod.metadata.namespace === ns && (pod.spec.volumes ?? []).some((v: any) => v.persistentVolumeClaim?.claimName === claim)
  const kube = async (_k: any, url: string, o: any = {}) => {
    const p = url.split("?")[0]
    if (o.method === "DELETE") {
      const was = h.objs.get(p)
      if (!was) throw new KubeError("not found", 404)
      h.objs.delete(p)
      if (p.includes("/persistentvolumeclaims/")) for (const [x, v] of h.objs) if (x.startsWith(PV) && v.spec.claimRef?.uid === was.metadata.uid) { if (v.spec.persistentVolumeReclaimPolicy === "Retain") v.status.phase = "Released"; else h.objs.delete(x) }
      return {}
    }
    if (o.method === "POST") {
      const b = structuredClone(o.body)
      const at = `${p}/${b.metadata.name}`
      if (h.objs.has(at)) throw new KubeError("exists", 409)
      if (b.kind === "PersistentVolumeClaim") {
        if (b.metadata.name === "storage-loki-0" && h.failClaim-- > 0) throw new KubeError("webhook said no", 500)
        b.metadata.uid = `uid-${b.metadata.name}-${Math.random()}`
        const pvName = b.spec.volumeName ?? "pvc-new"
        if (!b.spec.volumeName) h.objs.set(PV + pvName, { metadata: { name: pvName }, spec: { storageClassName: b.spec.storageClassName, persistentVolumeReclaimPolicy: "Delete", capacity: { storage: "10Gi" }, csi: { driver: "csi.proxmox.sinextra.dev" } }, status: {} })
        const pv = h.objs.get(PV + pvName)
        pv.spec.claimRef = { namespace: b.metadata.namespace, name: b.metadata.name, uid: b.metadata.uid }
        pv.status.phase = "Bound"
        b.spec.volumeName = pvName
        b.status = { phase: "Bound", capacity: { storage: "10Gi" } }
      }
      if (b.kind === "Pod") b.status = { phase: h.copyFails ? "Failed" : "Succeeded", ...(h.copyFails ? { containerStatuses: [{ state: { terminated: { reason: "Error" } } }] } : {}) }
      h.objs.set(at, b)
      return b
    }
    if (o.method === "PATCH") {
      if (p.endsWith("/scale")) {
        const app = h.objs.get(p.slice(0, -6))
        app.spec.replicas = o.body.spec.replicas
        app.status = { readyReplicas: app.spec.replicas }
        const ns = app.metadata.namespace
        for (const [x, v] of h.objs) if (x.includes("/pods/") && v.metadata.labels?.app === app.metadata.name) h.objs.delete(x)
        for (let i = 0; i < app.spec.replicas; i++) h.objs.set(`/api/v1/namespaces/${ns}/pods/${app.metadata.name}-${i}`, { metadata: { name: `${app.metadata.name}-${i}`, namespace: ns, labels: { app: app.metadata.name }, ownerReferences: [{ kind: "StatefulSet", name: app.metadata.name, controller: true }] }, spec: { volumes: [{ name: "storage", persistentVolumeClaim: { claimName: `storage-${app.metadata.name}-${i}` } }] } })
        return {}
      }
      const next = merge(h.objs.get(p), o.body)
      h.objs.set(p, next)
      return next
    }
    const v = h.objs.get(p)
    if (!v) throw new KubeError("not found", 404)
    void uses
    return v
  }

  return { KubeError, kube, kubeList: async (_k: any, url: string) => { const p = `${url.split("?")[0]}/`; return { items: [...h.objs].filter(([x]) => x.startsWith(p) && !x.slice(p.length).includes("/")).map(([, v]) => v), truncated: false } } }
})
const real = setTimeout

import { dropOld, moveProblem, moveView, startMove } from "./move"
import { getCluster } from "./store"

const ID = "4a646f34-41f6-473f-9e92-1177b21b721f"
const NS = "/api/v1/namespaces/logging"
const STS = "/apis/apps/v1/namespaces/logging/statefulsets/loki"
const CLAIM = `${NS}/persistentvolumeclaims/storage-loki-0`
const OLD = "/api/v1/persistentvolumes/pvc-old"
const k: any = { id: ID, target: {} }
const cluster = async () => (await getCluster("t", ID))!
const v = { ns: "logging", claim: "storage-loki-0", to: "proxmox-local-lvm" }
async function go(input: typeof v | null = v) {
  const c = await cluster()
  const jobs: (() => Promise<void>)[] = []
  await startMove("t", c, input, fn => { jobs.push(fn) }, input ? await moveProblem(c, k, input) : undefined)
  await jobs[0]()

  return (await cluster()).move!
}

beforeEach(() => {
  Object.assign(h, { copyFails: false, failClaim: 0, objs: new Map(), rows: { moavi_kube_clusters: { clusters: [{ id: ID, name: "prod", server: "", connectionIds: ["c"], podAccess: false, secret: "{}", createdAt: "", storage: { status: "done" } }] } } })
  h.objs.set("/api/v1/nodes/w1", { metadata: { name: "w1", labels: { "moavi.io/proxmox-storage": "true" } } })
  h.objs.set("/apis/storage.k8s.io/v1/storageclasses/proxmox-local-lvm", { metadata: { name: "proxmox-local-lvm", labels: { "moavi.io/managed": "true" } }, provisioner: "csi.proxmox.sinextra.dev", reclaimPolicy: "Delete" })
  h.objs.set("/apis/storage.k8s.io/v1/storageclasses/local-path", { metadata: { name: "local-path" }, provisioner: "rancher.io/local-path" })
  h.objs.set(STS, { metadata: { name: "loki", namespace: "logging" }, spec: { replicas: 1, volumeClaimTemplates: [{ metadata: { name: "storage" } }] }, status: { readyReplicas: 1 } })
  h.objs.set(`${NS}/pods/loki-0`, { metadata: { name: "loki-0", namespace: "logging", labels: { app: "loki" }, ownerReferences: [{ kind: "StatefulSet", name: "loki", controller: true }] }, spec: { volumes: [{ name: "storage", persistentVolumeClaim: { claimName: "storage-loki-0" } }] } })
  h.objs.set(CLAIM, { metadata: { name: "storage-loki-0", namespace: "logging", uid: "uid-old", labels: { app: "loki" }, annotations: { "meta.helm.sh/release-name": "loki", "pv.kubernetes.io/bind-completed": "yes", "volume.kubernetes.io/selected-node": "w1" } }, spec: { storageClassName: "local-path", volumeName: "pvc-old", accessModes: ["ReadWriteOnce"], resources: { requests: { storage: "10Gi" } } }, status: { phase: "Bound", capacity: { storage: "10Gi" } } })
  h.objs.set(OLD, { metadata: { name: "pvc-old" }, spec: { storageClassName: "local-path", persistentVolumeReclaimPolicy: "Delete", capacity: { storage: "10Gi" }, claimRef: { namespace: "logging", name: "storage-loki-0", uid: "uid-old" }, nodeAffinity: { required: { nodeSelectorTerms: [{ matchExpressions: [{ key: "kubernetes.io/hostname", operator: "In", values: ["w1"] }] }] } } }, status: { phase: "Bound" } })
  h.audit.mockClear()
  vi.stubGlobal("setTimeout", (fn: any, ms: number, ...a: any[]) => real(fn, Math.min(ms, 1), ...a))
})
afterEach(() => { vi.unstubAllGlobals() })

describe("moving app data", () => {
  it("moves the data under the same claim name and keeps the old disk", async () => {
    const m = await go()
    expect(m).toMatchObject({ status: "done", oldPv: "pvc-old", newPv: "pvc-new", owners: [{ kind: "StatefulSet", name: "loki", replicas: 1 }] })
    const claim = h.objs.get(CLAIM)
    expect(claim.spec).toMatchObject({ storageClassName: "proxmox-local-lvm", volumeName: "pvc-new" })
    // Helm 표시는 그대로, 예전 묶음 표시는 버림
    expect(claim.metadata.annotations).toEqual({ "meta.helm.sh/release-name": "loki" })
    expect(claim.metadata.labels).toEqual({ app: "loki" })
    const old = h.objs.get(OLD)
    expect(old.spec.persistentVolumeReclaimPolicy).toBe("Retain")
    expect(old.metadata.labels["moavi.io/old-disk"]).toBe("true")
    expect(old.metadata.annotations["moavi.io/moved-from"]).toBe("logging/storage-loki-0")
    // 새 디스크는 저장소 종류의 규칙으로 돌아감
    expect(h.objs.get("/api/v1/persistentvolumes/pvc-new").spec.persistentVolumeReclaimPolicy).toBe("Delete")
    const sts = h.objs.get(STS)
    expect(sts.spec.replicas).toBe(1)
    expect(sts.metadata.annotations?.["moavi.io/replicas-before-move"]).toBeUndefined()
    expect([...h.objs.keys()].some(x => x.includes("moavi-move-"))).toBe(false)
    expect(h.audit).toHaveBeenCalledWith(expect.objectContaining({ status: "success" }))
    const view = await moveView(await cluster(), k, "csi.proxmox.sinextra.dev")
    expect(view.claims).toEqual([])
    expect(view.old).toEqual([{ name: "pvc-old", from: "logging/storage-loki-0", size: "10Gi", class: "local-path", state: "Released" }])
  })

  it("puts the app back on its old disk when the copy fails", async () => {
    h.copyFails = true
    const m = await go()
    expect(m).toMatchObject({ status: "failed", error: { code: "copy" } })
    expect(m.newPv).toBeUndefined()
    expect(h.objs.get(CLAIM).spec.volumeName).toBe("pvc-old")
    expect(h.objs.get(STS).spec.replicas).toBe(1)
    expect([...h.objs.keys()].some(x => x.includes("moavi-move-"))).toBe(false)
    h.copyFails = false
    expect(await go(null)).toMatchObject({ status: "done", newPv: "pvc-new" })
  })

  it("keeps the app stopped after a failed swap, and continues from there", async () => {
    h.failClaim = 1
    const m = await go()
    expect(m).toMatchObject({ status: "failed", step: "swap", newPv: "pvc-new" })
    expect(h.objs.get(STS).spec.replicas).toBe(0)
    expect(h.objs.get(STS).metadata.annotations["moavi.io/replicas-before-move"]).toBe("1")
    const again = await go(null)
    expect(again).toMatchObject({ status: "done" })
    expect(h.objs.get(CLAIM).spec.volumeName).toBe("pvc-new")
    expect(h.objs.get(STS).spec.replicas).toBe(1)
  })

  it("refuses what it cannot move safely", async () => {
    const c = await cluster()
    await expect(moveProblem(c, k, { ...v, to: "local-path" })).rejects.toMatchObject({ code: "noClass" })
    h.objs.get(STS).metadata.ownerReferences = [{ kind: "Prometheus", name: "p", controller: true }]
    await expect(moveProblem(c, k, v)).rejects.toMatchObject({ code: "managed" })
    delete h.objs.get(STS).metadata.ownerReferences
    h.objs.set(`${NS}/pods/debug`, { metadata: { name: "debug", namespace: "logging" }, spec: { volumes: [{ persistentVolumeClaim: { claimName: "storage-loki-0" } }] } })
    await expect(moveProblem(c, k, v)).rejects.toMatchObject({ code: "otherUser" })
    h.objs.delete(`${NS}/pods/debug`)
    h.objs.get("/api/v1/nodes/w1").metadata.labels = {}
    await expect(moveProblem(c, k, v)).rejects.toMatchObject({ code: "nodeOff" })
  })

  it("deletes an old disk only when nothing uses it", async () => {
    await expect(dropOld(await cluster(), k, "pvc-old")).rejects.toMatchObject({ code: "noOld" })
    await go()
    await dropOld(await cluster(), k, "pvc-old")
    expect(h.objs.get(OLD).spec.persistentVolumeReclaimPolicy).toBe("Delete")
    await expect(dropOld(await cluster(), k, "pvc-new")).rejects.toMatchObject({ code: "noOld" })
  })
})
