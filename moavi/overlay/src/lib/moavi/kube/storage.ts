// MOAVI 쿠버네티스 — 앱의 데이터를 Proxmox 저장소에 둠 (공개 드라이버 proxmox-csi-plugin, Apache-2.0)
//  Proxmox 계정은 클러스터마다 따로 만들고, 이 클러스터의 노드 VM 과 고른 저장소에만 권한을 줌
//  토큰은 클러스터의 시크릿에만 둠: MOAVI 의 기록, Helm 설정값, 로그에는 남지 않음
//  모든 단계는 다시 해도 같은 결과: 실패하면 처음부터 다시 실행
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { createHash, randomUUID } from "node:crypto"
import tls from "node:tls"

import yaml from "js-yaml"
import { z } from "zod"

import { audit } from "@/lib/audit"
import { getConnectionById } from "@/lib/connections/getConnection"
import { pveFetch, type ProxmoxClientOptions } from "@/lib/proxmox/client"
import { runWithBackgroundTenant } from "@/lib/tenant/background"

import { kube, KubeError, kubeList, type Kube } from "./client"
import { isPending, current, upgradeArgs } from "./helm/ops"
import { helm } from "./helm/run"
import { chartFile } from "./helm/source"
import { matchNodes, type NodePlace } from "./placement"
import { findVms } from "./server"
import { editStorage, getCluster, rememberChart, targetOf, type KubeCluster, type StorageLink } from "./store"

export const DRIVER = "csi.proxmox.sinextra.dev"
const CHART = { url: "oci://ghcr.io/sergelogvinov/charts/proxmox-csi-plugin", version: "0.5.17", sha: "69d603228c40afd373d3e553778d1c622946eb7c19b5ace1975b93a72d32184e" }
const NS = "csi-proxmox"
const RELEASE = "proxmox-csi-plugin"
const SECRET = "moavi-proxmox-storage"
const ROLE = "MOAVI-KubeStorage"
const PRIVS = ["Datastore.Allocate", "Datastore.AllocateSpace", "Datastore.Audit", "VM.Audit", "VM.Config.Disk"]
/** 지운 만큼 돌려받을 수 있는 종류 */
const THIN = ["lvmthin", "zfspool", "rbd"]
const TYPES = ["dir", "nfs", "btrfs", "lvm", "lvmthin", "zfspool", "rbd"]
const REGION = "topology.kubernetes.io/region"
const ZONE = "topology.kubernetes.io/zone"
/** 드라이버를 띄울 노드 (이 연결의 VM 인 것만) */
const USES = "moavi.io/proxmox-storage"
/** 우리가 붙인 지역·구역 이름표. 다른 도구가 붙인 것은 바꾸거나 지우지 않음 */
const OWN_REGION = "moavi.io/storage-region"
const OWN_ZONE = "moavi.io/storage-zone"
const MANAGED = "moavi.io/managed"
const DEFAULT_CLASS = "storageclass.kubernetes.io/is-default-class"
const LABEL_VALUE = /^[A-Za-z0-9]([-A-Za-z0-9_.]{0,61}[A-Za-z0-9])?$/
const CLASSES = "/apis/storage.k8s.io/v1/storageclasses"
const STALL_MS = 90_000
const MIN = 60_000
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

export class StorageError extends Error {
  constructor(public code: string, message?: string) { super(message ?? code) }
}

const classInput = z.object({
  name: z.string().max(63).regex(/^[a-z0-9]([-a-z0-9.]*[a-z0-9])?$/), storage: z.string().max(100).regex(/^[A-Za-z][A-Za-z0-9._-]*[A-Za-z0-9]$/),
  fs: z.enum(["ext4", "xfs"]), keep: z.boolean(),
})
export type ClassInput = z.infer<typeof classInput>
export const setupInput = z.object({ connectionId: z.string().min(1).max(100), url: z.string().max(300), classes: z.array(classInput).max(20), makeDefault: z.string().max(63).nullable() })
  .refine(v => new Set(v.classes.map(c => c.name)).size === v.classes.length)
export type SetupInput = z.infer<typeof setupInput>

export const linkStalled = (l: StorageLink, now = Date.now()) => l.status === "running" && now - l.beat > STALL_MS
const apply = (k: Kube, path: string, body: object) => kube<any>(k, `${path}?fieldManager=moavi&force=true`, { method: "PATCH", contentType: "application/apply-patch+yaml", body })
const merge = (k: Kube, path: string, body: object) => kube<any>(k, path, { method: "PATCH", contentType: "application/merge-patch+json", body })
const missing = (e: unknown) => { if (e instanceof KubeError && e.status === 404) return null; throw e }
const drop = (k: Kube, path: string) => kube(k, path, { method: "DELETE" }).catch(missing)

// ---------- Proxmox 쪽 ----------

type Conn = ProxmoxClientOptions
const pve = <T = any>(conn: Conn, path: string, method = "GET", body?: Record<string, string>) => pveFetch<T>(conn, path, { method, ...(body ? { body: new URLSearchParams(body) } : {}) }).catch(e => {
  const text = String((e as Error).message).slice(0, 300)
  throw new StorageError(/\b403\b|permission check failed/i.test(text) ? "pveRights" : "pve", text)
})
const nodePath = (h: string) => `/nodes/${encodeURIComponent(h)}`

export interface StorageOption { name: string; type: string; shared: boolean; hosts: string[]; free: number; total: number }
export interface Options { region: string; storages: StorageOption[]; urls: string[] }

/** 고를 수 있는 저장소와, 클러스터가 Proxmox 를 부를 주소 */
export async function storageOptions(conn: Conn): Promise<Options> {
  const [rows, status] = await Promise.all([pve<any[]>(conn, "/cluster/resources"), pve<any[]>(conn, "/cluster/status")])
  const byName = new Map<string, StorageOption>()
  for (const r of rows ?? []) {
    if (r.type !== "storage" || r.status !== "available" || !TYPES.includes(r.plugintype) || !String(r.content ?? "").split(",").includes("images")) continue
    const cur = byName.get(r.storage) ?? { name: String(r.storage), type: String(r.plugintype), shared: Number(r.shared) === 1, hosts: [], free: Infinity, total: 0 }
    cur.hosts.push(String(r.node))
    cur.free = Math.min(cur.free, Math.max(0, Number(r.maxdisk || 0) - Number(r.disk || 0)))
    cur.total = Math.max(cur.total, Number(r.maxdisk || 0))
    byName.set(cur.name, cur)
  }
  const nodes = (status ?? []).filter(x => x.type === "node")
  const name = String((status ?? []).find(x => x.type === "cluster")?.name ?? nodes[0]?.name ?? "")
  // 모아비가 이 서버 안의 터널로 붙는 주소는 클러스터에서 쓸 수 없음
  const own = (() => { try { const u = new URL(conn.baseUrl); return u.protocol === "https:" && !/^(localhost|127\.|\[::1\])/.test(u.hostname) ? [u.origin] : [] } catch { return [] } })()

  return {
    region: LABEL_VALUE.test(name) ? name : "proxmox", storages: [...byName.values()].sort((a, b) => Number(b.shared) - Number(a.shared) || a.name.localeCompare(b.name)),
    urls: [...new Set([...own, ...nodes.filter(n => n.online === 1 && n.ip).map(n => `https://${String(n.ip).includes(":") ? `[${n.ip}]` : n.ip}:8006`)])],
  }
}

/** 이 인증 기관으로 확인되는지. undefined = 공인 기관 */
function trusts(url: string, ca?: string): Promise<boolean> {
  const u = new URL(url)
  const host = u.hostname.replace(/^\[|\]$/g, "")

  return new Promise((resolve, reject) => {
    const s = tls.connect({ host, port: Number(u.port || 443), ca, timeout: 8000, ...(/^[\d.]+$|:/.test(host) ? {} : { servername: host }) }, () => { s.destroy(); resolve(true) })
    s.on("timeout", () => { s.destroy(); reject(new StorageError("address", url)) })
    s.on("error", (e: NodeJS.ErrnoException) => { s.destroy(); if (/CERT|SIGN|ISSUER|ALTNAME|VERIFY/.test(e.code ?? "")) resolve(false); else reject(new StorageError("address", `${url}: ${e.code ?? e.message}`)) })
  })
}
/** 드라이버가 Proxmox 인증서를 확인할 때 쓸 인증 기관. 확인을 끄는 길은 두지 않음 */
async function authority(conn: Conn, url: string, hosts: string[]): Promise<string> {
  if (await trusts(url)) return ""
  for (const h of hosts) {
    const list = await pve<any[]>(conn, `${nodePath(h)}/certificates/info`).catch(() => [])
    const ca = (list ?? []).find(c => c.filename === "pve-root-ca.pem")?.pem
    if (ca && (await trusts(url, ca))) return ca
  }
  throw new StorageError("certificate", url)
}

const short = (id: string) => id.replace(/-/g, "").slice(0, 12)
export const pveUser = (clusterId: string) => `moavi-k8s-${short(clusterId)}@pve`
/** 디스크 이름에 붙는 VM 번호. 실제 VM 이 이 번호를 쓰면 그 VM 을 지울 때 디스크도 지워지므로, 아무도 쓰지 않을 큰 번호로 클러스터마다 다르게 */
export const ownerOf = (clusterId: string) => 990_000_000 + (parseInt(createHash("sha256").update(clusterId).digest("hex").slice(0, 8), 16) % 9_000_000)

async function grant(conn: Conn, user: string, paths: string[]) {
  const want = new Set(paths)
  const now = ((await pve<any[]>(conn, "/access/acl")) ?? []).filter(a => a.type === "user" && a.ugid === user)
  for (const a of now) if (a.roleid !== ROLE || !want.has(a.path)) await pve(conn, "/access/acl", "PUT", { path: a.path, users: user, roles: a.roleid, delete: "1" })
  for (const path of want) if (!now.some(a => a.path === path && a.roleid === ROLE)) await pve(conn, "/access/acl", "PUT", { path, users: user, roles: ROLE, propagate: "0" })
}
async function account(conn: Conn, user: string, note: string) {
  const role = ((await pve<any[]>(conn, "/access/roles")) ?? []).find(r => r.roleid === ROLE)
  const same = role && String(role.privs ?? "").split(",").filter(Boolean).sort().join() === PRIVS.join()
  if (!role) await pve(conn, "/access/roles", "POST", { roleid: ROLE, privs: PRIVS.join(",") })
  else if (!same) await pve(conn, `/access/roles/${ROLE}`, "PUT", { privs: PRIVS.join(",") })
  if (!((await pve<any[]>(conn, "/access/users")) ?? []).some(u => u.userid === user)) await pve(conn, "/access/users", "POST", { userid: user, comment: note })
}
/** 값은 만들 때 한 번만 알려 주므로, 잃었으면 지우고 새로 만듦 */
async function newToken(conn: Conn, user: string): Promise<string> {
  const at = `/access/users/${encodeURIComponent(user)}/token`
  if (((await pve<any[]>(conn, at)) ?? []).some(t => t.tokenid === "csi")) await pve(conn, `${at}/csi`, "DELETE")
  const r = await pve<any>(conn, `${at}/csi`, "POST", { privsep: "0" })
  if (!r?.value) throw new StorageError("pve", "No token")

  return String(r.value)
}

// ---------- 클러스터 쪽 ----------

/** 이 연결의 VM 인 노드 */
async function placesOf(cluster: KubeCluster, k: Kube, connectionId: string): Promise<{ raw: any[]; here: NodePlace[]; others: string[] }> {
  const raw = (await kubeList(k, "/api/v1/nodes")).items
  const { vms, unreadable } = await findVms({ ...cluster, connectionIds: [connectionId] }, raw)
  if (unreadable.length) throw new StorageError("pve", unreadable.join(", "))
  const all = matchNodes(raw, [], vms)
  const here = all.filter(p => p.vm)

  return { raw, here, others: all.filter(p => !p.vm).map(p => p.node) }
}

/** 이미 붙은 지역 이름이 있으면 그대로 씀 (드라이버는 같은 이름이기만 하면 됨) */
export function regionOf(nodes: any[], wanted: string): string {
  const now = [...new Set(nodes.map(n => n.metadata?.labels?.[REGION]).filter(Boolean))] as string[]
  if (now.length > 1) throw new StorageError("regions", now.join(", "))

  return now[0] ?? wanted
}
/** 노드에 붙일 이름표. 바꿀 것이 없으면 null */
export function labelsFor(node: any, region: string, zone: string): { labels: Record<string, string>; annotations: Record<string, string>; moved: boolean } | null {
  const l = node.metadata?.labels ?? {}
  const a = node.metadata?.annotations ?? {}
  if (l[ZONE] && l[ZONE] !== zone && a[OWN_ZONE] !== l[ZONE]) throw new StorageError("zoneTaken", `${node.metadata.name}: ${l[ZONE]} ≠ ${zone}`)
  if (l[REGION] && l[REGION] !== region) throw new StorageError("regions", `${node.metadata.name}: ${l[REGION]} ≠ ${region}`)
  if (l[REGION] === region && l[ZONE] === zone && l[USES] === "true") return null

  return {
    labels: { [REGION]: region, [ZONE]: zone, [USES]: "true" }, moved: !!l[ZONE] && l[ZONE] !== zone,
    annotations: { ...(l[REGION] ? {} : { [OWN_REGION]: region }), ...(l[ZONE] === zone ? {} : { [OWN_ZONE]: zone }) },
  }
}

export const driverConfig = (o: { url: string; user: string; token: string; region: string; owner: number; ca: boolean }) => yaml.dump({
  features: { controllerVmID: o.owner }, clusters: [{ url: `${o.url}/api2/json`, insecure: false, ...(o.ca ? { ca_file: "/etc/moavi-ca/ca.pem" } : {}), token_id: `${o.user}!csi`, token_secret: o.token, region: o.region }],
})
export const driverValues = (ca: boolean, stamp: string) => yaml.dump({
  existingConfigSecret: SECRET, existingConfigSecretKey: "config.yaml", podAnnotations: { "moavi.io/config": stamp },
  tolerations: ["control-plane", "master"].map(r => ({ key: `node-role.kubernetes.io/${r}`, operator: "Exists", effect: "NoSchedule" })),
  // 작업 노드가 바뀌어도 자리를 지키게 관리 노드를 먼저. 관리 노드의 이름표 값은 배포판마다 달라 있는지만 봄
  affinity: { nodeAffinity: { preferredDuringSchedulingIgnoredDuringExecution: [{ weight: 100, preference: { matchExpressions: [{ key: "node-role.kubernetes.io/control-plane", operator: "Exists" }] } }] } },
  node: { nodeSelector: { [USES]: "true" }, tolerations: [{ operator: "Exists", effect: "NoSchedule" }, { operator: "Exists", effect: "NoExecute" }] },
  ...(ca ? { extraVolumes: [{ name: "moavi-ca", secret: { secretName: SECRET, items: [{ key: "ca.pem", path: "ca.pem" }] } }], extraVolumeMounts: [{ name: "moavi-ca", mountPath: "/etc/moavi-ca", readOnly: true }] } : {}),
})
export const classBody = (c: ClassInput, thin: boolean, check = false) => ({
  apiVersion: "storage.k8s.io/v1", kind: "StorageClass", metadata: { name: c.name, labels: { [MANAGED]: check ? "check" : "true" } }, provisioner: DRIVER,
  parameters: { storage: c.storage, "csi.storage.k8s.io/fstype": c.fs, ...(thin ? { discard: "on" } : {}) }, ...(thin ? { mountOptions: ["discard"] } : {}), reclaimPolicy: c.keep ? "Retain" : "Delete", allowVolumeExpansion: true, volumeBindingMode: "WaitForFirstConsumer",
})

export interface ClassRow { name: string; driver: string; storage: string; fs: string; keep: boolean; isDefault: boolean; ours: boolean; used: number }
export interface DiskRow { claim: string; volume: string; size: string; class: string; node: string; state: string }
export interface StorageView {
  link: (Omit<StorageLink, "runId" | "beat" | "want"> & { stalled: boolean }) | null
  classes: ClassRow[]; disks: DiskRow[]; foreign: boolean
  nodes: { name: string; ready: boolean; uses: boolean; zone: string }[]
}
const defaulted = (c: any) => c.metadata?.annotations?.[DEFAULT_CLASS] === "true"

export async function storageView(cluster: KubeCluster, k: Kube): Promise<StorageView> {
  const [classes, pvs, csi, att, nodes] = await Promise.all([CLASSES, "/api/v1/persistentvolumes", "/apis/storage.k8s.io/v1/csinodes", "/apis/storage.k8s.io/v1/volumeattachments", "/api/v1/nodes"].map(async p => (await kubeList(k, p)).items))
  const ready = new Set(csi.filter(n => (n.spec?.drivers ?? []).some((d: any) => d.name === DRIVER)).map(n => n.metadata.name))
  const on = new Map(att.filter(a => a.spec?.attacher === DRIVER).map(a => [a.spec.source?.persistentVolumeName, a.spec.nodeName]))
  const l = cluster.storage
  const pub = l && (({ runId: _r, beat: _b, want: _w, ...rest }) => rest)(l)

  return {
    link: pub ? { ...pub, stalled: linkStalled(l!) } : null, foreign: !l && ready.size > 0,
    classes: classes.filter(c => c.metadata.labels?.[MANAGED] !== "check").map(c => ({
      name: c.metadata.name, driver: c.provisioner, storage: c.parameters?.storage ?? "", fs: c.parameters?.["csi.storage.k8s.io/fstype"] ?? "", keep: c.reclaimPolicy === "Retain",
      isDefault: defaulted(c), ours: c.provisioner === DRIVER && c.metadata.labels?.[MANAGED] === "true", used: pvs.filter(p => p.spec?.storageClassName === c.metadata.name).length,
    })),
    disks: pvs.filter(p => p.spec?.csi?.driver === DRIVER).map(p => ({
      claim: p.spec.claimRef ? `${p.spec.claimRef.namespace}/${p.spec.claimRef.name}` : "", volume: p.metadata.name, size: p.spec.capacity?.storage ?? "", class: p.spec.storageClassName ?? "", node: on.get(p.metadata.name) ?? "", state: p.status?.phase ?? "",
    })),
    nodes: nodes.map(n => ({ name: n.metadata.name, ready: ready.has(n.metadata.name), uses: n.metadata.labels?.[USES] === "true", zone: n.metadata.labels?.[ZONE] ?? "" })),
  }
}

/** 기본 저장소는 하나만: 둘이면 나중에 만든 것이 쓰여 헷갈림 */
export async function makeDefault(k: Kube, name: string) {
  const list = (await kubeList(k, CLASSES)).items
  if (!list.some(c => c.metadata.name === name)) throw new StorageError("noClass", name)
  for (const c of list) if (c.metadata.name !== name && defaulted(c)) await merge(k, `${CLASSES}/${c.metadata.name}`, { metadata: { annotations: { [DEFAULT_CLASS]: "false" } } })
  await merge(k, `${CLASSES}/${name}`, { metadata: { annotations: { [DEFAULT_CLASS]: "true" } } })
}

export async function dropClass(cluster: KubeCluster, k: Kube, name: string) {
  const [c, pvs, pvcs] = await Promise.all([kube<any>(k, `${CLASSES}/${name}`).catch(missing), kubeList(k, "/api/v1/persistentvolumes"), kubeList(k, "/api/v1/persistentvolumeclaims")])
  if (!c || c.metadata.labels?.[MANAGED] !== "true") throw new StorageError("noClass", name)
  const uses = [...pvs.items, ...pvcs.items].filter(p => p.spec?.storageClassName === name)
  if (uses.length) throw new StorageError("inUse", uses.map(p => p.metadata.name).slice(0, 5).join(", "))
  await drop(k, `${CLASSES}/${name}`)
  const l = cluster.storage
  const left = (await kubeList(k, CLASSES)).items.filter(x => x.provisioner === DRIVER).map(x => x.parameters?.storage)
  // 더는 쓰지 않는 저장소의 권한은 거둠
  if (l && !left.includes(c.parameters?.storage)) await pve(await getConnectionById(l.connectionId), "/access/acl", "PUT", { path: `/storage/${c.parameters.storage}`, users: l.user, roles: ROLE, delete: "1" })
}

/** 고른 것이 맞는지. 맡기 전에 봄 (시작한 뒤에 알면 늦음) */
export async function setupProblem(cluster: KubeCluster, k: Kube, v: SetupInput): Promise<{ user: string; region: string }> {
  const l = cluster.storage
  if (l && l.connectionId !== v.connectionId) throw new StorageError("otherConnection")
  const conn = await getConnectionById(v.connectionId)
  const [o, p, classes] = await Promise.all([storageOptions(conn), placesOf(cluster, k, v.connectionId), kubeList(k, CLASSES)])
  if (!o.urls.includes(v.url)) throw new StorageError("address", v.url)
  if (!p.here.length) throw new StorageError("noNodes")
  if (!l && (await kube(k, `/apis/storage.k8s.io/v1/csidrivers/${DRIVER}`).catch(missing))) throw new StorageError("foreign")
  for (const c of v.classes) {
    const s = o.storages.find(x => x.name === c.storage)
    if (!s) throw new StorageError("noStorage", c.storage)
    if (!p.here.some(x => s.hosts.includes(x.vm!.host))) throw new StorageError("notThere", c.storage)
    const same = classes.items.find(x => x.metadata.name === c.name)
    if (same && (same.metadata.labels?.[MANAGED] !== "true" || same.parameters?.storage !== c.storage || same.parameters?.["csi.storage.k8s.io/fstype"] !== c.fs || (same.reclaimPolicy === "Retain") !== c.keep)) throw new StorageError("className", c.name)
  }
  if (!l && !v.classes.length) throw new StorageError("noStorage")
  if (v.makeDefault && ![...v.classes.map(c => c.name), ...classes.items.map(c => c.metadata.name)].includes(v.makeDefault)) throw new StorageError("noClass", v.makeDefault)
  const raw = p.raw.filter(n => p.here.some(x => x.node === n.metadata.name))
  const region = l?.region ?? regionOf(raw, o.region)
  for (const x of p.here) {
    labelsFor(raw.find(n => n.metadata.name === x.node), region, x.vm!.host)
    const cfg = await pve<any>(conn, `${nodePath(x.vm!.host)}/qemu/${x.vm!.vmid}/config`)
    if (!String(cfg?.scsihw ?? "").startsWith("virtio-scsi")) throw new StorageError("scsi", `${x.node} (VM ${x.vm!.vmid})`)
  }

  return { user: pveUser(cluster.id), region }
}

// ---------- 실행 ----------

export type Doing = StorageLink["doing"]
export async function startStorage(tenantId: string, cluster: KubeCluster, doing: Doing, after: (fn: () => Promise<void>) => void, setup?: SetupInput & { user: string; region: string }): Promise<void> {
  const runId = randomUUID()
  await editStorage(tenantId, cluster.id, l => {
    if (l?.status === "running" && !linkStalled(l)) throw new StorageError("busy")
    if (!l && !setup) throw new StorageError("noLink")
    const base = setup ? { connectionId: setup.connectionId, url: setup.url, region: setup.region, user: setup.user, owner: l?.owner ?? ownerOf(cluster.id), want: { classes: setup.classes, makeDefault: setup.makeDefault } } : l!
    const { error: _e, ...kept } = base as StorageLink

    return { ...kept, doing, status: "running", step: "pve", runId, beat: Date.now(), startedAt: new Date().toISOString() }
  })
  after(() => runWithBackgroundTenant(tenantId, () => runStorage(tenantId, cluster.id, runId)))
}

/** 노드를 더했거나 VM 이 다른 서버로 옮겨 갔을 때: 권한과 이름표를 지금에 맞춤 */
export async function syncAfterNodes(tenantId: string, clusterId: string): Promise<void> {
  const cluster = await getCluster(tenantId, clusterId)
  if (cluster?.storage?.status === "done" && !cluster.readOnly) await startStorage(tenantId, cluster, "sync", fn => { void fn() })
}

export async function runStorage(tenantId: string, clusterId: string, runId: string): Promise<void> {
  let takenOver = false
  const save = (edit: (l: StorageLink) => StorageLink | null = l => l) => editStorage(tenantId, clusterId, l => {
    if (!l || l.runId !== runId) { takenOver = true; throw new StorageError("takenOver") }
    const next = edit(l)

    return next && { ...next, beat: Date.now() }
  })
  const step = async (name: string) => { if (takenOver) throw new StorageError("takenOver"); await save(l => ({ ...l, step: name })) }
  const beat = setInterval(() => { save().catch(() => undefined) }, 20_000)
  let token = ""
  let l: StorageLink | undefined
  let name = ""
  try {
    const cluster = await getCluster(tenantId, clusterId)
    l = cluster?.storage
    if (!cluster || !l || l.runId !== runId) return
    name = cluster.name
    const k: Kube = { id: cluster.id, target: targetOf(cluster) }
    const conn = await getConnectionById(l.connectionId)
    if (l.doing === "remove") await disconnect(tenantId, cluster, k, conn, l, step)
    else {
      const want = l.want ?? { classes: [], makeDefault: null }
      const { raw, here } = await placesOf(cluster, k, l.connectionId)
      if (!here.length) throw new StorageError("noNodes")
      const mine = (await kubeList(k, CLASSES)).items.filter(c => c.provisioner === DRIVER).map(c => String(c.parameters?.storage ?? ""))

      await account(conn, l.user, `MOAVI: Kubernetes ${cluster.name}`)
      await grant(conn, l.user, [...here.map(p => `/vms/${p.vm!.vmid}`), ...new Set([...mine, ...want.classes.map(c => c.storage)].filter(Boolean))].map(p => (p.startsWith("/") ? p : `/storage/${p}`)))

      await step("nodes")
      const moved: string[] = []
      for (const p of here) {
        const ch = labelsFor(raw.find(n => n.metadata.name === p.node), l.region, p.vm!.host)
        if (!ch) continue
        await merge(k, `/api/v1/nodes/${p.node}`, { metadata: { labels: ch.labels, annotations: ch.annotations } })
        if (ch.moved) moved.push(p.node)
      }
      // 드라이버는 뜰 때만 노드의 자리를 읽음
      if (moved.length) for (const pod of (await kubeList(k, `/api/v1/namespaces/${NS}/pods`)).items) if (moved.includes(pod.spec?.nodeName) && (pod.metadata.ownerReferences ?? []).some((o: any) => o.kind === "DaemonSet")) await drop(k, `/api/v1/namespaces/${NS}/pods/${pod.metadata.name}`)

      if (l.doing === "setup") {
        await step("install")
        const ca = await authority(conn, l.url, [...new Set(here.map(p => p.vm!.host))])
        const old = await kube<any>(k, `/api/v1/namespaces/${NS}/secrets/${SECRET}`).catch(missing)
        const was: any = old?.data?.["config.yaml"] ? yaml.load(Buffer.from(old.data["config.yaml"], "base64").toString("utf8")) : null
        token = was?.clusters?.[0]?.token_id === `${l.user}!csi` ? String(was.clusters[0].token_secret ?? "") : ""
        const works = token && (await pveFetch({ ...conn, id: undefined, apiToken: `${l.user}!csi=${token}` }, "/version").then(() => true, () => false))
        if (!works) token = await newToken(conn, l.user)
        const config = driverConfig({ ...l, token, ca: !!ca })
        await apply(k, `/api/v1/namespaces/${NS}`, { apiVersion: "v1", kind: "Namespace", metadata: { name: NS, labels: { "pod-security.kubernetes.io/enforce": "privileged", [MANAGED]: "true" } } })
        await apply(k, `/api/v1/namespaces/${NS}/secrets/${SECRET}`, { apiVersion: "v1", kind: "Secret", type: "Opaque", metadata: { name: SECRET, namespace: NS, labels: { [MANAGED]: "true" } }, data: { "config.yaml": Buffer.from(config).toString("base64"), "ca.pem": Buffer.from(ca).toString("base64") } })
        const now = await current(k, NS, RELEASE)
        // MOAVI 가 다시 시작되어 첫 설치가 끊긴 것: helm 은 그 위에 설치하지 못함
        if (isPending(now) && now.version === 1) await helm(k, ["uninstall", RELEASE, "-n", NS, "--timeout", "2m"], {}, 3 * MIN)
        const { data, sha } = await chartFile({ from: "oci", url: CHART.url, version: CHART.version })
        if (sha !== CHART.sha) throw new StorageError("chart", sha)
        await rememberChart(tenantId, cluster.id, `${NS}/${RELEASE}`, { url: CHART.url })
        await helm(k, [...upgradeArgs({ ns: NS, release: RELEASE, upgrade: false }), "--wait", "--timeout", "8m", "--history-max", "5", "-o", "json", "--hide-notes"], { chart: data, values: driverValues(!!ca, createHash("sha256").update(config + ca).digest("hex").slice(0, 16)) }, 10 * MIN)
      }

      await step("driver")
      for (const until = Date.now() + 4 * MIN; ;) {
        const on = new Set((await kubeList(k, "/apis/storage.k8s.io/v1/csinodes")).items.filter(n => (n.spec?.drivers ?? []).some((d: any) => d.name === DRIVER)).map(n => n.metadata.name))
        const left = here.filter(p => p.ready && !on.has(p.node))
        if (!left.length) break
        if (Date.now() > until || takenOver) throw new StorageError("driver", left.map(p => p.node).join(", "))
        await sleep(4000)
      }

      if (l.doing === "setup") {
        await step("check")
        const thin = new Set((await storageOptions(conn)).storages.filter(s => THIN.includes(s.type)).map(s => s.name))
        // 정말 되는지: 저장소마다 1 GB 디스크를 만들어 붙이고 지움. 되는 것을 본 뒤에만 앱이 고를 수 있게 함
        for (const s of new Set(want.classes.map(c => c.storage))) await tryDisk(k, want.classes.find(c => c.storage === s)!, thin.has(s), () => takenOver)
        await step("classes")
        for (const c of want.classes) await apply(k, `${CLASSES}/${c.name}`, classBody(c, thin.has(c.storage)))
        if (want.makeDefault) await makeDefault(k, want.makeDefault)
      }
      await save(({ want: _w, error: _e, ...x }) => ({ ...x, status: "done", step: "" }))
    }
    await audit({ action: l.doing === "remove" ? "delete" : "update", category: "kubernetes", resourceType: "kube_storage", resourceId: clusterId, resourceName: name, details: { doing: l.doing, user: l.user, classes: l.want?.classes.map(c => `${c.name}=${c.storage}`) }, status: "success" })
  } catch (e) {
    if (takenOver) return
    const x = e as { code?: string; message?: string }
    const text = String(x.message ?? e).split(token || "\0").join("***").slice(0, 800)
    const code = e instanceof StorageError ? e.code : e instanceof KubeError ? "cluster" : (e as Error).constructor?.name === "HelmError" ? "helm" : "failed"
    await save(y => ({ ...y, status: "failed", error: { code, text } })).catch(() => undefined)
    await audit({ action: "update", category: "kubernetes", resourceType: "kube_storage", resourceId: clusterId, resourceName: name, details: { doing: l?.doing, code }, status: "failure", errorMessage: text.slice(0, 500) })
  } finally { clearInterval(beat) }
}

async function tryDisk(k: Kube, c: ClassInput, thin: boolean, stop: () => boolean): Promise<void> {
  const id = `moavi-check-${c.storage.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 30)}`.replace(/-+$/, "")
  const pod = `/api/v1/namespaces/${NS}/pods/${id}`
  const pvc = `/api/v1/namespaces/${NS}/persistentvolumeclaims/${id}`
  const clear = async () => {
    await drop(k, `${pod}?gracePeriodSeconds=1`)
    await drop(k, pvc)
    for (const until = Date.now() + 3 * MIN; ;) {
      const left = (await kubeList(k, "/api/v1/persistentvolumes")).items.filter(p => p.spec?.storageClassName === id)
      if (!left.length && !(await kube(k, pvc).catch(missing))) break
      if (Date.now() > until || stop()) throw new StorageError("checkLeft", left.map(p => p.spec?.csi?.volumeHandle ?? p.metadata.name).join(", "))
      await sleep(3000)
    }
    await drop(k, `${CLASSES}/${id}`)
  }
  await clear()
  await apply(k, `${CLASSES}/${id}`, classBody({ ...c, name: id, keep: false }, thin, true))
  await apply(k, pvc, { apiVersion: "v1", kind: "PersistentVolumeClaim", metadata: { name: id, namespace: NS, labels: { [MANAGED]: "check" } }, spec: { storageClassName: id, accessModes: ["ReadWriteOnce"], resources: { requests: { storage: "1Gi" } } } })
  await apply(k, pod, { apiVersion: "v1", kind: "Pod", metadata: { name: id, namespace: NS, labels: { [MANAGED]: "check" } }, spec: { restartPolicy: "Never", terminationGracePeriodSeconds: 1, nodeSelector: { [USES]: "true" }, tolerations: [{ operator: "Exists", effect: "NoSchedule" }], containers: [{ name: "check", image: "registry.k8s.io/pause:3.10", volumeMounts: [{ name: "data", mountPath: "/data" }] }], volumes: [{ name: "data", persistentVolumeClaim: { claimName: id } }] } })
  let problem: StorageError | null = null
  for (const until = Date.now() + 5 * MIN; ;) {
    if ((await kube<any>(k, pod))?.status?.phase === "Running") break
    if (Date.now() > until || stop()) {
      const events = (await kubeList(k, `/api/v1/namespaces/${NS}/events?fieldSelector=${encodeURIComponent(`involvedObject.name=${id},type=Warning`)}`)).items
      problem = new StorageError("check", `${c.storage}: ${events.map(e => e.message).slice(-2).join(" / ") || "timeout"}`)
      break
    }
    await sleep(3000)
  }
  // 시험이 실패했으면 그 이유가 더 중요함
  await clear().catch(e => { if (!problem) throw e })
  if (problem) throw problem
}

async function disconnect(tenantId: string, cluster: KubeCluster, k: Kube, conn: Conn, l: StorageLink, step: (s: string) => Promise<void>): Promise<void> {
  await assertUnused(k)
  await step("uninstall")
  for (const c of (await kubeList(k, CLASSES)).items) if (c.provisioner === DRIVER && c.metadata.labels?.[MANAGED]) await drop(k, `${CLASSES}/${c.metadata.name}`)
  if (await current(k, NS, RELEASE)) await helm(k, ["uninstall", RELEASE, "-n", NS, "--wait", "--timeout", "5m"], {}, 6 * MIN)
  await rememberChart(tenantId, cluster.id, `${NS}/${RELEASE}`, null)
  const ns = await kube<any>(k, `/api/v1/namespaces/${NS}`).catch(missing)
  if (ns?.metadata?.labels?.[MANAGED] === "true") await drop(k, `/api/v1/namespaces/${NS}`)
  for (const n of (await kubeList(k, "/api/v1/nodes")).items) {
    const a = n.metadata.annotations ?? {}
    if (n.metadata.labels?.[USES]) await merge(k, `/api/v1/nodes/${n.metadata.name}`, { metadata: { labels: { [USES]: null, ...(a[OWN_REGION] ? { [REGION]: null } : {}), ...(a[OWN_ZONE] ? { [ZONE]: null } : {}) }, annotations: { [OWN_REGION]: null, [OWN_ZONE]: null } } })
  }
  await step("pve")
  if (((await pve<any[]>(conn, "/access/users")) ?? []).some(u => u.userid === l.user)) await pve(conn, `/access/users/${encodeURIComponent(l.user)}`, "DELETE")
  await editStorage(tenantId, cluster.id, x => (x?.runId === l.runId ? null : x ?? null))
}

/** 이 저장소의 디스크가 하나라도 있으면 끊지 않음: 드라이버가 없으면 앱이 데이터를 열지 못함 */
export async function assertUnused(k: Kube) {
  const left = (await kubeList(k, "/api/v1/persistentvolumes")).items.filter(p => p.spec?.csi?.driver === DRIVER)
  if (left.length) throw new StorageError("inUse", left.map(p => (p.spec.claimRef ? `${p.spec.claimRef.namespace}/${p.spec.claimRef.name}` : p.metadata.name)).slice(0, 5).join(", "))
}
