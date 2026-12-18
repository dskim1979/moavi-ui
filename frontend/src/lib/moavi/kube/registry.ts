// MOAVI 쿠버네티스 — 이미지 저장소 로그인 (Harbor 등 로그인이 필요한 컨테이너 저장소)
//  네임스페이스마다 dockerconfigjson 시크릿 moavi-registry-<이름> 을 두고, 고르면 default 서비스 계정에 붙여 앱 설정을 고치지 않아도 받게 함
//  비밀번호는 클러스터의 시크릿에만 있고 MOAVI 는 보관하지 않으며, 화면에도 돌려주지 않음 (메타데이터만 읽음)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { z } from "zod"

import { kube, KubeError, kubeList, type Kube } from "./client"

const META = "application/json;as=PartialObjectMetadataList;v=v1;g=meta.k8s.io,application/json"
const LABEL = "moavi.io/registry"
const MANAGED = { "app.kubernetes.io/managed-by": "moavi" }
const ns = z.string().max(63).regex(/^[a-z0-9]([-a-z0-9]*[a-z0-9])?$/)
const name = z.string().min(1).max(40).regex(/^[a-z0-9]([-a-z0-9]*[a-z0-9])?$/)

export const registryInput = z.object({
  name,
  // 주소만 (https:// 없이). 예: harbor.example.com, 10.0.0.5:5000, ghcr.io
  server: z.string().max(253).regex(/^[a-zA-Z0-9]([-a-zA-Z0-9.]*[a-zA-Z0-9])?(:\d{1,5})?(\/[-a-zA-Z0-9._/]*)?$/, "server"),
  user: z.string().min(1).max(200).regex(/^[^\s:]+$/, "user"),
  password: z.string().min(1).max(4096),
  namespaces: z.array(ns).min(1).max(100),
  attach: z.boolean(),
})
export const registryRemove = z.object({ name, namespaces: z.array(ns).max(100).optional() })
export type RegistryInput = z.infer<typeof registryInput>

const secretName = (n: string) => `moavi-registry-${n}`
const gone = (e: unknown) => { if (!(e instanceof KubeError && e.status === 404)) throw e }

/** dockerconfigjson: 같은 형식을 docker login 이 만듦 */
export function dockerConfig(v: Pick<RegistryInput, "server" | "user" | "password">) {
  const auth = Buffer.from(`${v.user}:${v.password}`).toString("base64")

  return Buffer.from(JSON.stringify({ auths: { [v.server]: { username: v.user, password: v.password, auth } } })).toString("base64")
}

async function setAttached(k: Kube, n: string, secret: string, on: boolean) {
  const p = `/api/v1/namespaces/${n}/serviceaccounts/default`
  const sa = await kube<any>(k, p).catch(e => { gone(e); return null })
  if (!sa) return
  const now: { name: string }[] = sa.imagePullSecrets ?? []
  const has = now.some(x => x.name === secret)
  if (has === on) return
  const next = on ? [...now, { name: secret }] : now.filter(x => x.name !== secret)
  await kube(k, p, { method: "PATCH", contentType: "application/merge-patch+json", body: { metadata: { resourceVersion: sa.metadata.resourceVersion }, imagePullSecrets: next } })
}

export async function applyRegistry(k: Kube, v: RegistryInput) {
  const secret = secretName(v.name)
  for (const n of v.namespaces) {
    await kube(k, `/api/v1/namespaces/${n}/secrets/${secret}?fieldManager=moavi&force=true`, { method: "PATCH", contentType: "application/apply-patch+yaml", body: {
      apiVersion: "v1", kind: "Secret", type: "kubernetes.io/dockerconfigjson",
      metadata: { name: secret, namespace: n, labels: { ...MANAGED, [LABEL]: v.name }, annotations: { "moavi.io/registry-server": v.server, "moavi.io/registry-user": v.user } },
      data: { ".dockerconfigjson": dockerConfig(v) },
    } })
    await setAttached(k, n, secret, v.attach)
  }

  return { ok: true }
}

export async function removeRegistry(k: Kube, v: z.infer<typeof registryRemove>) {
  const secret = secretName(v.name)
  const where = v.namespaces ?? (await kubeList(k, `/api/v1/secrets?labelSelector=${encodeURIComponent(`${LABEL}=${v.name}`)}`, 2000, { accept: META })).items.map(s => String(s.metadata.namespace))
  for (const n of where) {
    await setAttached(k, n, secret, false)
    await kube(k, `/api/v1/namespaces/${n}/secrets/${secret}`, { method: "DELETE" }).catch(gone)
  }

  return { ok: true }
}

export interface RegistryRow { name: string; server: string; user: string; namespaces: { ns: string; attached: boolean; updated: string }[] }

export async function registryView(k: Kube): Promise<{ registries: RegistryRow[] }> {
  const [secrets, sas] = await Promise.all([
    kubeList(k, `/api/v1/secrets?labelSelector=${encodeURIComponent(LABEL)}`, 2000, { accept: META }),
    kubeList(k, "/api/v1/serviceaccounts?fieldSelector=metadata.name%3Ddefault", 2000),
  ])
  const pulls = new Map(sas.items.map(s => [String(s.metadata.namespace), new Set((s.imagePullSecrets ?? []).map((x: any) => x.name))]))
  const rows = new Map<string, RegistryRow>()
  for (const s of secrets.items) {
    const id = String(s.metadata.labels?.[LABEL] ?? "")
    const a = s.metadata.annotations ?? {}
    const row = rows.get(id) ?? { name: id, server: String(a["moavi.io/registry-server"] ?? ""), user: String(a["moavi.io/registry-user"] ?? ""), namespaces: [] }
    row.namespaces.push({ ns: String(s.metadata.namespace), attached: !!pulls.get(String(s.metadata.namespace))?.has(s.metadata.name), updated: String(s.metadata.managedFields?.at(-1)?.time ?? s.metadata.creationTimestamp ?? "") })
    rows.set(id, row)
  }

  return { registries: [...rows.values()].map(r => ({ ...r, namespaces: r.namespaces.sort((a, b) => a.ns.localeCompare(b.ns)) })).sort((a, b) => a.name.localeCompare(b.name)) }
}
