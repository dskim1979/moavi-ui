// MOAVI 쿠버네티스 — 바꾸는 작업. 이름마다 입력 모양(zod)과 할 일. 권한·감사 기록은 route 에서
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import yaml from "js-yaml"
import { z } from "zod"

import { kube, KubeError, kubeList, type Kube } from "./client"
import { checkName, known, refFromKey, resourcePath } from "./kinds"
import { cleanObject, hasMask } from "./mask"
import { lineDiff, revisionsOf, toYaml, type DiffLine } from "./relations"
import { FLUX, fluxPlural, resolveKind } from "./views"

const MERGE = "application/merge-patch+json"
const ns = z.string().max(63).regex(/^[a-z0-9]([-a-z0-9]*[a-z0-9])?$/)
const name = z.string().max(253).regex(/^[a-z0-9]([-a-z0-9.]*[a-z0-9])?$/).refine(v => !v.includes(".."))
const anyName = z.string().max(253).regex(/^[A-Za-z0-9]([-A-Za-z0-9.:_]*[A-Za-z0-9])?$/).refine(v => !v.includes(".."))
const path = (kind: string, n?: string | null, x?: string | null) => resourcePath(known(kind)!, n, x)
const patch = (k: Kube, p: string, body: unknown, contentType = MERGE) => kube<any>(k, p, { method: "PATCH", body, contentType })

/** 지우면 클러스터 전체가 멎을 수 있는 네임스페이스 */
export const PROTECTED_NS = new Set(["default", "kube-system", "kube-public", "kube-node-lease"])

interface Action<S extends z.ZodType> { input: S; run: (k: Kube, v: z.infer<S>, ctx: { user: string }) => Promise<unknown>; target: (v: any) => string }
const def = <S extends z.ZodType>(input: S, target: (v: any) => string, run: Action<S>["run"]): Action<S> => ({ input, run, target })
const at = (v: any) => [v.kind, v.ns, v.name].filter(Boolean).join("/")

// ---------- 노드 비우기 ----------

export type DrainSkip = "daemonset" | "static" | "finished"
export function drainPlan(pods: any[]): { evict: any[]; blocked: { pod: string; why: "unmanaged" | "local-data" }[]; skipped: number } {
  const out = { evict: [] as any[], blocked: [] as { pod: string; why: "unmanaged" | "local-data" }[], skipped: 0 }
  for (const p of pods) {
    const owner = (p.metadata.ownerReferences ?? []).find((o: any) => o.controller)
    if (owner?.kind === "DaemonSet" || p.metadata.annotations?.["kubernetes.io/config.mirror"]) { out.skipped++; continue }
    const finished = ["Succeeded", "Failed"].includes(p.status?.phase)
    const id = `${p.metadata.namespace}/${p.metadata.name}`
    if (!finished && !owner) out.blocked.push({ pod: id, why: "unmanaged" })
    else if (!finished && (p.spec?.volumes ?? []).some((v: any) => v.emptyDir)) out.blocked.push({ pod: id, why: "local-data" })
    out.evict.push(p)
  }

  return out
}

/** 한 번의 시도. 남은 파드를 돌려주므로 화면이 다 빌 때까지 다시 부름 (오래 걸리는 요청·서버 재시작에 매이지 않게) */
export async function drain(k: Kube, v: { name: string; force?: boolean }) {
  await patch(k, path("Node", null, v.name), { spec: { unschedulable: true } })
  const pods = (await kubeList(k, `/api/v1/pods?fieldSelector=${encodeURIComponent(`spec.nodeName=${v.name}`)}`)).items
  const plan = drainPlan(pods)
  if (plan.blocked.length && !v.force) return { done: false, needsForce: true, blocked: plan.blocked, remaining: plan.evict.length, waiting: [] }
  const waiting: { pod: string; why: string }[] = []
  for (const p of plan.evict) {
    const id = `${p.metadata.namespace}/${p.metadata.name}`
    if (p.metadata.deletionTimestamp) { waiting.push({ pod: id, why: "Terminating" }); continue }
    try {
      await kube(k, `${path("Pod", p.metadata.namespace, p.metadata.name)}/eviction`, { method: "POST", body: { apiVersion: "policy/v1", kind: "Eviction", metadata: { name: p.metadata.name, namespace: p.metadata.namespace } } })
      waiting.push({ pod: id, why: "Terminating" })
    } catch (e) {
      if (e instanceof KubeError && e.status === 404) continue
      // 429 = 중단 예산(PDB)이 지금은 허락하지 않음
      waiting.push({ pod: id, why: e instanceof KubeError && e.status === 429 ? "PodDisruptionBudget" : String((e as Error).message).slice(0, 200) })
    }
  }

  return { done: waiting.length === 0, needsForce: false, blocked: [], remaining: waiting.length, waiting }
}

// ---------- YAML 적용 ----------

export interface Applied { target: string; result: "created" | "changed" | "unchanged" | "failed"; diff: DiffLine[]; error?: string; code?: string; conflict?: boolean; warnings?: string[] }

export function parseManifests(text: string): any[] {
  let docs: any[]
  try {
    docs = yaml.loadAll(text, null, { schema: yaml.JSON_SCHEMA }) as any[]
  } catch (e: any) {
    throw new KubeError(`YAML: ${String(e?.reason ?? "invalid")}${e?.mark ? ` (line ${e.mark.line + 1})` : ""}`, 400, "apply.yaml")
  }
  const all = docs.filter(Boolean).flatMap(d => (d?.kind === "List" && Array.isArray(d.items) ? d.items : [d]))
  if (!all.length) throw new KubeError("There is nothing to apply", 400, "apply.empty")
  if (all.length > 200) throw new KubeError("Apply 200 objects at most at a time", 400, "apply.tooMany")
  for (const d of all) if (typeof d !== "object" || !d.kind || !d.apiVersion || !d.metadata?.name) throw new KubeError("Each object needs apiVersion, kind and metadata.name", 400, "apply.incomplete")

  return all
}

/** resourceVersion 이 있으면 화면에서 연 것을 고친 것: 통째로 바꿈(PUT, 그 사이 바뀌었으면 거부). 없으면 server-side apply */
async function applyOne(k: Kube, d: any, defaultNs: string, dryRun: boolean, force: boolean): Promise<Applied> {
  const [group, version] = String(d.apiVersion).includes("/") ? String(d.apiVersion).split("/") : ["", String(d.apiVersion)]
  let target = `${d.kind}/${d.metadata.name}`
  try {
    if (hasMask(d)) throw new KubeError("The masked values of a Secret cannot be applied: change them with 'Set key'", 400, "apply.masked")
    const r = await resolveKind(k, known(d.kind)?.group === group && known(d.kind)?.version === version ? known(d.kind)! : group ? refFromKey(`${d.kind}.${version}.${group}`) : await coreKind(k, d.kind))
    const n = r.namespaced ? checkName(d.metadata.namespace || defaultNs, "namespace") : null
    target = [d.kind, n, d.metadata.name].filter(Boolean).join("/")
    const p = resourcePath(r, n, d.metadata.name)
    const before = await kube<any>(k, p).catch(e => { if (e instanceof KubeError && e.status === 404) return null; throw e })
    const doc = { ...d, metadata: { ...d.metadata, ...(n ? { namespace: n } : {}) } }
    const params = new URLSearchParams({ fieldManager: "moavi", ...(dryRun ? { dryRun: "All" } : {}) })
    const replace = !!d.metadata.resourceVersion
    if (!replace && force) params.set("force", "true")
    const warnings: string[] = []
    const onWarning = (w: string[]) => warnings.push(...w)
    const after = replace
      ? await kube<any>(k, `${p}?${params}`, { method: "PUT", body: doc, onWarning })
      : await kube<any>(k, `${p}?${params}`, { method: "PATCH", body: doc, contentType: "application/apply-patch+yaml", onWarning })
    const view = (o: any) => { const { status: _s, ...c } = cleanObject(o); const { resourceVersion: _r, generation: _g, uid: _u, creationTimestamp: _t, ...metadata } = c.metadata; return toYaml({ ...c, metadata }) }
    const diff = lineDiff(before ? view({ kind: d.kind, ...before }) : "", view({ kind: d.kind, ...after }))

    return { target, result: !before ? "created" : diff.length || (d.kind === "Secret" && before.metadata.resourceVersion !== after.metadata.resourceVersion) ? "changed" : "unchanged", diff, ...(warnings.length ? { warnings } : {}) }
  } catch (e) {
    return { target, result: "failed", diff: [], error: (e as Error).message, ...(e instanceof KubeError && e.reason ? { code: e.reason } : {}), ...(e instanceof KubeError && e.status === 409 ? { conflict: true } : {}) }
  }
}

async function coreKind(k: Kube, kind: string) {
  const hit = ((await kube<any>(k, "/api/v1")).resources ?? []).find((x: any) => x.kind === kind && !x.name.includes("/"))
  if (!hit) throw new KubeError(`The cluster has no ${kind} in v1`, 404)

  return { kind, group: "", version: "v1", plural: hit.name as string, namespaced: !!hit.namespaced }
}

// ---------- 개인 접속 ----------

const ACCESS_NS = "moavi-access"
const MANAGED = { "app.kubernetes.io/managed-by": "moavi" }
const ensure = (k: Kube, p: string, body: unknown) => kube(k, p, { method: "POST", body }).catch(e => { if (!(e instanceof KubeError && e.status === 409)) throw e })

async function issueAccess(k: Kube, v: { name: string; role: string; ns?: string | null; hours: number }, ctx: { user: string }) {
  await ensure(k, path("Namespace"), { apiVersion: "v1", kind: "Namespace", metadata: { name: ACCESS_NS, labels: MANAGED } })
  const sa = `u-${v.name}`
  const annotations = { "moavi.io/issued-by": ctx.user, "moavi.io/role": v.role, "moavi.io/scope": v.ns || "*", "moavi.io/expires": new Date(Date.now() + v.hours * 3600_000).toISOString() }
  try {
    await kube(k, path("ServiceAccount", ACCESS_NS), { method: "POST", body: { apiVersion: "v1", kind: "ServiceAccount", metadata: { name: sa, labels: MANAGED, annotations }, automountServiceAccountToken: false } })
  } catch (e) {
    if (e instanceof KubeError && e.status === 409) throw new KubeError("An access with this name exists: revoke it first", 409)
    throw e
  }
  const bind = v.ns ? "RoleBinding" : "ClusterRoleBinding"
  try {
    await kube(k, path(bind, v.ns), { method: "POST", body: { apiVersion: "rbac.authorization.k8s.io/v1", kind: bind, metadata: { name: `moavi-access-${v.name}`, labels: MANAGED }, roleRef: { apiGroup: "rbac.authorization.k8s.io", kind: "ClusterRole", name: v.role }, subjects: [{ kind: "ServiceAccount", name: sa, namespace: ACCESS_NS }] } })
    const t = await kube<any>(k, `${path("ServiceAccount", ACCESS_NS, sa)}/token`, { method: "POST", body: { apiVersion: "authentication.k8s.io/v1", kind: "TokenRequest", spec: { expirationSeconds: v.hours * 3600 } } })
    const cluster: Record<string, unknown> = { server: k.target.server }
    if (k.target.ca) cluster["certificate-authority-data"] = Buffer.from(k.target.ca).toString("base64")
    if (k.target.tlsServerName) cluster["tls-server-name"] = k.target.tlsServerName

    return {
      expires: t.status.expirationTimestamp,
      kubeconfig: toYaml({ apiVersion: "v1", kind: "Config", "current-context": v.name, clusters: [{ name: "cluster", cluster }], users: [{ name: v.name, user: { token: t.status.token } }], contexts: [{ name: v.name, context: { cluster: "cluster", user: v.name, ...(v.ns ? { namespace: v.ns } : {}) } }] }),
    }
  } catch (e) {
    await revokeAccess(k, { name: v.name }).catch(() => undefined)
    throw e
  }
}

/** 계정을 지우면 이미 나간 토큰도 바로 쓸 수 없음 */
async function revokeAccess(k: Kube, v: { name: string }) {
  const gone = (p: string) => kube(k, p, { method: "DELETE" }).catch(e => { if (!(e instanceof KubeError && e.status === 404)) throw e })
  await gone(path("ServiceAccount", ACCESS_NS, `u-${v.name}`))
  await gone(path("ClusterRoleBinding", null, `moavi-access-${v.name}`))
  const rb = (await kubeList(k, `${path("RoleBinding")}?labelSelector=${encodeURIComponent("app.kubernetes.io/managed-by=moavi")}`)).items.filter(b => b.metadata.name === `moavi-access-${v.name}`)
  for (const b of rb) await gone(path("RoleBinding", b.metadata.namespace, b.metadata.name))

  return { ok: true }
}

export async function listAccess(k: Kube) {
  const rows = await kubeList(k, `${path("ServiceAccount", ACCESS_NS)}?labelSelector=${encodeURIComponent("app.kubernetes.io/managed-by=moavi")}`)

  return rows.items.map(s => { const a = s.metadata.annotations ?? {}; return { name: s.metadata.name.replace(/^u-/, ""), role: a["moavi.io/role"] ?? "", scope: a["moavi.io/scope"] ?? "", expires: a["moavi.io/expires"] ?? "", by: a["moavi.io/issued-by"] ?? "" } })
}

// ---------- 목록 ----------

const scaled = z.enum(["Deployment", "StatefulSet", "ReplicaSet"])
const rolled = z.enum(["Deployment", "StatefulSet", "DaemonSet"])
const amount = z.string().max(30).regex(/^\d+(\.\d+)?(m|k|M|G|T|Ki|Mi|Gi|Ti)?$/)
const PSS = z.enum(["", "privileged", "baseline", "restricted"])
const pss = (level: string) => ({ "pod-security.kubernetes.io/enforce": level || null, "pod-security.kubernetes.io/warn": level || null })

// ---------- Velero 저장 위치 ----------

/** 키는 Velero 의 AWS 자격 파일에 그대로 들어가므로 줄바꿈·공백 없이 */
const s3Key = z.string().min(1).max(256).regex(/^[A-Za-z0-9+/=_.:@-]+$/)
export const locationInput = z.object({
  home: ns, name: z.string().max(63).regex(/^[a-z0-9]([-a-z0-9]*[a-z0-9])?$/).default("default"),
  url: z.string().max(300).regex(/^https?:\/\/[A-Za-z0-9.-]+(:\d{1,5})?(\/[A-Za-z0-9._~/-]*)?$/),
  bucket: z.string().min(3).max(63).regex(/^[a-z0-9][a-z0-9.-]*[a-z0-9]$/), prefix: z.string().max(200).regex(/^[A-Za-z0-9._-]+(\/[A-Za-z0-9._-]+)*$/).optional(),
  region: z.string().max(50).regex(/^[a-z0-9-]+$/).default("us-east-1"), insecure: z.boolean().default(false),
  /** 비우면 이미 넣어 둔 키를 그대로 씀 (주소·버킷만 바꿀 때) */
  access: s3Key.optional(), secret: s3Key.optional(),
})
export const locationSecret = (name: string) => `moavi-velero-${name}`.slice(0, 63)

/** 저장 위치와 그 키(시크릿)를 만들거나 바꿈. 기본 저장 위치로 두어 '백업 만들기'가 바로 이곳에 담게 함 */
async function setLocation(k: Kube, v: z.infer<typeof locationInput>) {
  const sec = locationSecret(v.name)
  const base = `/apis/velero.io/v1/namespaces/${v.home}/backupstoragelocations`
  const had = await kube<any>(k, `${base}/${v.name}`).catch(e => { if (e instanceof KubeError && e.status === 404) return null; throw e })
  if (!had && !(v.access && v.secret)) throw new KubeError("Enter the access key and the secret key", 400)
  if (!!v.access !== !!v.secret) throw new KubeError("Enter both keys, or neither to keep the current ones", 400)
  if (v.access && v.secret) {
    const cloud = `[default]\naws_access_key_id=${v.access}\naws_secret_access_key=${v.secret}\n`
    const body = { apiVersion: "v1", kind: "Secret", metadata: { name: sec, namespace: v.home, labels: MANAGED }, type: "Opaque", stringData: { cloud } }
    await kube(k, `/api/v1/namespaces/${v.home}/secrets`, { method: "POST", body }).catch(async e => {
      if (!(e instanceof KubeError && e.status === 409)) throw e
      await patch(k, `/api/v1/namespaces/${v.home}/secrets/${sec}`, { stringData: { cloud } })
    })
  }
  const spec = {
    provider: "aws", default: true, credential: { name: sec, key: "cloud" },
    objectStorage: { bucket: v.bucket, ...(v.prefix ? { prefix: v.prefix } : {}) },
    config: { region: v.region, s3ForcePathStyle: "true", s3Url: v.url, checksumAlgorithm: "", ...(v.insecure ? { insecureSkipTLSVerify: "true" } : {}) },
  }
  if (had) {
    // 병합 패치는 config 의 빠진 키를 지우지 않으므로 통째로 바꿈
    return kube(k, `${base}/${v.name}`, { method: "PUT", body: { ...had, metadata: { ...had.metadata, labels: { ...had.metadata?.labels, ...MANAGED } }, spec: { ...had.spec, ...spec, objectStorage: spec.objectStorage, config: spec.config } } })
  }

  return kube(k, base, { method: "POST", body: { apiVersion: "velero.io/v1", kind: "BackupStorageLocation", metadata: { name: v.name, namespace: v.home, labels: MANAGED }, spec } })
}

export const ACTIONS = {
  restart: def(z.object({ kind: rolled, ns, name }), at, (k, v) => patch(k, path(v.kind, v.ns, v.name), { spec: { template: { metadata: { annotations: { "kubectl.kubernetes.io/restartedAt": new Date().toISOString() } } } } })),
  scale: def(z.object({ kind: scaled, ns, name, replicas: z.number().int().min(0).max(1000) }), v => `${at(v)} → ${v.replicas}`, (k, v) => patch(k, `${path(v.kind, v.ns, v.name)}/scale`, { spec: { replicas: v.replicas } })),
  rollback: def(z.object({ kind: rolled, ns, name, revision: z.number().int().min(1) }), v => `${at(v)} → r${v.revision}`, async (k, v) => {
    const p = path(v.kind, v.ns, v.name)
    const w = await kube<any>(k, p)
    const rows = (await kubeList(k, v.kind === "Deployment" ? path("ReplicaSet", v.ns) : `/apis/apps/v1/namespaces/${v.ns}/controllerrevisions`)).items
    const r = revisionsOf(v.kind, w, rows).find(x => x.revision === v.revision)
    if (!r) throw new KubeError("This revision no longer exists", 404)
    if (r.current) throw new KubeError("This revision is the current one", 409)

    // resourceVersion 을 검사로 넣어, 보는 사이 바뀐 배포를 덮어쓰지 않음
    return patch(k, p, [{ op: "test", path: "/metadata/resourceVersion", value: w.metadata.resourceVersion }, { op: "replace", path: "/spec/template", value: r.template }], "application/json-patch+json")
  }),
  suspend: def(z.object({ kind: z.enum(["CronJob", "Job"]), ns, name, on: z.boolean() }), v => `${at(v)} ${v.on ? "suspend" : "resume"}`, (k, v) => patch(k, path(v.kind, v.ns, v.name), { spec: { suspend: v.on } })),
  runNow: def(z.object({ ns, name }), v => `CronJob/${at(v)}`, async (k, v) => {
    const c = await kube<any>(k, path("CronJob", v.ns, v.name))

    return kube(k, path("Job", v.ns), { method: "POST", body: { apiVersion: "batch/v1", kind: "Job", metadata: { ...c.spec.jobTemplate.metadata, name: `${v.name.slice(0, 40).replace(/[-.]+$/, "")}-${Date.now().toString(36)}`, annotations: { ...c.spec.jobTemplate.metadata?.annotations, "cronjob.kubernetes.io/instantiate": "manual" }, ownerReferences: [{ apiVersion: "batch/v1", kind: "CronJob", name: c.metadata.name, uid: c.metadata.uid, controller: true }] }, spec: c.spec.jobTemplate.spec } })
  }),
  remove: def(z.object({ kind: z.string().max(400), ns: ns.nullish(), name: anyName }), at, async (k, v) => {
    if (v.kind === "Namespace" && PROTECTED_NS.has(v.name)) throw new KubeError("This namespace belongs to the cluster itself and cannot be deleted here", 409)
    const r = await resolveKind(k, refFromKey(v.kind))
    if (r.namespaced && !v.ns) throw new KubeError("A namespace is required", 400)

    return kube(k, resourcePath(r, v.ns, v.name), { method: "DELETE", body: { apiVersion: "v1", kind: "DeleteOptions", propagationPolicy: "Background" } })
  }),
  /** CIS 5.1.5: 네임스페이스의 기본 서비스 계정에 토큰이 저절로 붙지 않게. 이미 도는 파드는 그대로, 새로 뜨는 파드부터 */
  defaultToken: def(z.object({ namespaces: z.array(ns).min(1).max(200) }), v => `ServiceAccount/default automount off: ${v.namespaces.join(", ")}`.slice(0, 300), async (k, v) => {
    for (const n of v.namespaces) await patch(k, path("ServiceAccount", n, "default"), { automountServiceAccountToken: false })

    return { ok: true }
  }),
  cordon: def(z.object({ name, on: z.boolean() }), v => `Node/${v.name} ${v.on ? "cordon" : "uncordon"}`, (k, v) => patch(k, path("Node", null, v.name), { spec: { unschedulable: v.on ? true : null } })),
  drain: def(z.object({ name, force: z.boolean().optional() }), v => `Node/${v.name} drain`, drain),
  apply: def(z.object({ yaml: z.string().min(1).max(1024 * 1024), ns: ns.nullish(), dryRun: z.boolean(), force: z.boolean().optional() }), () => "YAML", async (k, v) => {
    const results: Applied[] = []
    // 하나씩 차례로: 네임스페이스·CRD 가 앞에 있으면 뒤의 것이 그것을 씀
    for (const d of parseManifests(v.yaml)) results.push(await applyOne(k, d, v.ns || "default", v.dryRun, !!v.force))

    return { results }
  }),
  secretKey: def(z.object({ ns, name, key: z.string().min(1).max(253).regex(/^[-._a-zA-Z0-9]+$/), value: z.string().max(512 * 1024).nullable() }), v => `Secret/${at(v)} ${v.key}`, (k, v) => patch(k, path("Secret", v.ns, v.name), { data: { [v.key]: v.value === null ? null : Buffer.from(v.value).toString("base64") } })),
  namespace: def(z.object({ name: ns, level: PSS, quota: z.object({ cpu: amount.or(z.literal("")), memory: amount.or(z.literal("")), pods: z.string().regex(/^\d{0,6}$/), storage: amount.or(z.literal("")) }).partial().optional(), create: z.boolean() }), v => `Namespace/${v.name}`, async (k, v) => {
    if (v.create) await kube(k, path("Namespace"), { method: "POST", body: { apiVersion: "v1", kind: "Namespace", metadata: { name: v.name, labels: { ...(v.level ? pss(v.level) : {}), ...MANAGED } } } })
    else await patch(k, path("Namespace", null, v.name), { metadata: { labels: pss(v.level) } })
    if (!v.quota) return { ok: true }
    const q = v.quota
    const hard = Object.fromEntries(Object.entries({ "requests.cpu": q.cpu, "requests.memory": q.memory, pods: q.pods, "requests.storage": q.storage }).filter(([, x]) => x))
    const p = path("ResourceQuota", v.name)
    if (Object.keys(hard).length) await kube(k, `${p}/moavi-quota?fieldManager=moavi&force=true`, { method: "PATCH", contentType: "application/apply-patch+yaml", body: { apiVersion: "v1", kind: "ResourceQuota", metadata: { name: "moavi-quota", namespace: v.name, labels: MANAGED }, spec: { hard } } })
    else await kube(k, `${p}/moavi-quota`, { method: "DELETE" }).catch(e => { if (!(e instanceof KubeError && e.status === 404)) throw e })

    return { ok: true }
  }),
  /** 구성원 더하기·빼기: 역할마다 RoleBinding 하나 (moavi-member-view·edit·admin) */
  member: def(z.object({ ns, kind: z.enum(["User", "Group", "Access"]), who: z.string().min(1).max(200).regex(/^[A-Za-z0-9@._:-]+$/), role: z.enum(["view", "edit", "admin"]), on: z.boolean() }), v => `Namespace/${v.ns} ${v.on ? "+" : "-"}${v.kind} ${v.who} (${v.role})`, async (k, v) => {
    const p = `${path("RoleBinding", v.ns)}/moavi-member-${v.role}`
    const subject = v.kind === "Access" ? { kind: "ServiceAccount", name: `u-${v.who}`, namespace: ACCESS_NS } : { kind: v.kind, name: v.who, apiGroup: "rbac.authorization.k8s.io" }
    const same = (s: any) => s.kind === subject.kind && s.name === subject.name && (s.namespace ?? "") === ((subject as { namespace?: string }).namespace ?? "")
    const now = await kube<any>(k, p).catch(e => { if (e instanceof KubeError && e.status === 404) return null; throw e })
    const subjects = [...(now?.subjects ?? []).filter((s: any) => !same(s)), ...(v.on ? [subject] : [])]
    if (!subjects.length) return now ? kube(k, p, { method: "DELETE" }) : { ok: true }
    const body = { apiVersion: "rbac.authorization.k8s.io/v1", kind: "RoleBinding", metadata: { name: `moavi-member-${v.role}`, namespace: v.ns, labels: MANAGED }, roleRef: { apiGroup: "rbac.authorization.k8s.io", kind: "ClusterRole", name: v.role }, subjects }
    // resourceVersion 을 함께 보내 그사이 다른 사람이 바꾼 것을 덮지 않음
    return now ? kube(k, p, { method: "PUT", body: { ...body, metadata: { ...body.metadata, resourceVersion: now.metadata.resourceVersion } } }) : kube(k, path("RoleBinding", v.ns), { method: "POST", body })
  }),
  isolate: def(z.object({ ns, on: z.boolean() }), v => `Namespace/${v.ns} ${v.on ? "isolate" : "open"}`, async (k, v) => {
    const p = `${path("NetworkPolicy", v.ns)}/moavi-isolate`
    if (!v.on) return kube(k, p, { method: "DELETE" })

    // 같은 네임스페이스에서 오는 것만 받음 (나가는 것은 막지 않음 — DNS 가 끊기지 않게)
    return kube(k, `${p}?fieldManager=moavi&force=true`, { method: "PATCH", contentType: "application/apply-patch+yaml", body: { apiVersion: "networking.k8s.io/v1", kind: "NetworkPolicy", metadata: { name: "moavi-isolate", namespace: v.ns, labels: MANAGED }, spec: { podSelector: {}, policyTypes: ["Ingress"], ingress: [{ from: [{ podSelector: {} }] }] } } })
  }),
  gitSync: def(z.object({ tool: z.enum(["Argo CD", "Flux"]), kind: z.string(), ns, name }), v => `${v.tool} ${at(v)}`, (k, v) => {
    if (v.tool === "Argo CD") return patch(k, `/apis/argoproj.io/v1alpha1/namespaces/${v.ns}/applications/${v.name}`, { operation: { initiatedBy: { username: "moavi" }, sync: {} } })

    return patch(k, fluxPath(v), { metadata: { annotations: { "reconcile.fluxcd.io/requestedAt": new Date().toISOString() } } })
  }),
  gitSuspend: def(z.object({ kind: z.string(), ns, name, on: z.boolean() }), v => `Flux ${at(v)} ${v.on ? "suspend" : "resume"}`, (k, v) => patch(k, fluxPath(v), { spec: { suspend: v.on } })),
  backup: def(z.object({ home: ns, name, namespaces: z.array(ns).max(200), days: z.number().int().min(1).max(3650), cron: z.string().max(100).regex(/^(@(hourly|daily|weekly|monthly)|(\S+ ){4}\S+)$/).optional() }), v => `Velero ${v.cron ? "Schedule" : "Backup"}/${v.name}`, (k, v) => {
    const spec = { ttl: `${v.days * 24}h0m0s`, includedNamespaces: v.namespaces.length ? v.namespaces : ["*"] }

    return kube(k, `/apis/velero.io/v1/namespaces/${v.home}/${v.cron ? "schedules" : "backups"}`, { method: "POST", body: { apiVersion: "velero.io/v1", kind: v.cron ? "Schedule" : "Backup", metadata: { name: v.name, namespace: v.home, labels: MANAGED }, spec: v.cron ? { schedule: v.cron, template: spec } : spec } })
  }),
  restore: def(z.object({ home: ns, backup: name, namespaces: z.array(ns).max(200), into: ns.optional() }), v => `Velero Restore ← ${v.backup}${v.into ? ` → ${v.into}` : ""}`, (k, v) => {
    if (v.into && v.namespaces.length !== 1) throw new KubeError("Choose one namespace to restore under another name", 400)

    return kube(k, `/apis/velero.io/v1/namespaces/${v.home}/restores`, { method: "POST", body: { apiVersion: "velero.io/v1", kind: "Restore", metadata: { name: `${v.backup.slice(0, 40).replace(/[-.]+$/, "")}-${Date.now().toString(36)}`, namespace: v.home, labels: MANAGED }, spec: { backupName: v.backup, ...(v.namespaces.length ? { includedNamespaces: v.namespaces } : {}), ...(v.into ? { namespaceMapping: { [v.namespaces[0]]: v.into } } : {}) } } })
  }),
  backupDelete: def(z.object({ home: ns, name, schedule: z.boolean() }), v => `Velero ${v.schedule ? "Schedule" : "Backup"}/${v.name}`, (k, v) => v.schedule
    ? kube(k, `/apis/velero.io/v1/namespaces/${v.home}/schedules/${v.name}`, { method: "DELETE" })
    // 백업 자원만 지우면 저장소의 파일이 남아 다시 나타남: 지우기 요청을 만들어 Velero 가 함께 지우게
    : kube(k, `/apis/velero.io/v1/namespaces/${v.home}/deletebackuprequests`, { method: "POST", body: { apiVersion: "velero.io/v1", kind: "DeleteBackupRequest", metadata: { generateName: "moavi-", namespace: v.home }, spec: { backupName: v.name } } })),
  backupLocation: def(locationInput, v => `Velero BackupStorageLocation/${v.name} → ${v.url} ${v.bucket}`, setLocation),
  accessIssue: def(z.object({ name: z.string().max(40).regex(/^[a-z0-9]([-a-z0-9]*[a-z0-9])?$/), role: z.enum(["view", "edit", "admin"]), ns: ns.nullish(), hours: z.number().int().min(1).max(720) }), v => `Access ${v.name}: ${v.role} @ ${v.ns || "*"} (${v.hours}h)`, issueAccess),
  accessRevoke: def(z.object({ name: z.string().max(40).regex(/^[a-z0-9]([-a-z0-9]*[a-z0-9])?$/) }), v => `Access ${v.name}`, revokeAccess),
}

export type ActionName = keyof typeof ACTIONS

const fluxPath = (v: { kind: string; ns: string; name: string }) => {
  if (!Object.hasOwn(FLUX, v.kind)) throw new KubeError("Unknown Flux kind", 400)

  return `${FLUX[v.kind]}/namespaces/${v.ns}/${fluxPlural(v.kind)}/${v.name}`
}
