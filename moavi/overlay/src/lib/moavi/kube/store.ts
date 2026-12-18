// MOAVI 쿠버네티스 — 등록한 클러스터 (settings 'moavi_kube_clusters', 테넌트마다)
//  접속 정보(서버 인증서·토큰·키)는 통째로 암호화해 저장하고, 화면·로그·감사 기록으로 돌려주지 않음
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import crypto from "node:crypto"

import { decryptSecret, encryptSecret } from "@/lib/crypto/secret"
import { prisma } from "@/lib/db/prisma"

import type { KubeTarget } from "./kubeconfig"
import type { Rates } from "./views"

const KEY = "moavi_kube_clusters"
export const MAX_CLUSTERS = 100

/** 앱의 데이터를 Proxmox 저장소에 두는 연결 (storage.ts). 토큰은 여기에 없음 */
export interface StorageLink {
  connectionId: string
  url: string
  region: string
  user: string
  /** 디스크 이름에 붙는 VM 번호 */
  owner: number
  doing: "setup" | "sync" | "remove"
  status: "running" | "done" | "failed"
  step: string
  error?: { code: string; text: string }
  want?: { classes: { name: string; storage: string; fs: "ext4" | "xfs"; keep: boolean }[]; makeDefault: string | null }
  startedAt: string
  runId: string
  beat: number
}
/** 앱의 데이터를 다른 저장소로 옮기는 일 (move.ts). 한 클러스터에 한 번에 하나 */
export interface MoveJob {
  ns: string
  claim: string
  to: string
  status: "running" | "done" | "failed"
  step: string
  error?: { code: string; text: string }
  /** 복사를 마친 뒤에 적음: 이것이 있으면 다시 할 때 바꿔 끼우기부터 */
  oldPv?: string
  newPv?: string
  /** 지우기 전의 디스크 요청: 같은 이름으로 다시 만들 때 씀 (Helm 표시 등) */
  like?: { labels: Record<string, string>; annotations: Record<string, string>; accessModes: string[]; storage: string }
  owners: { kind: "Deployment" | "StatefulSet"; name: string; replicas: number }[]
  startedAt: string
  runId: string
  beat: number
}
export interface KubeCluster {
  id: string
  name: string
  server: string
  /** 노드가 VM 으로 도는 Proxmox 연결들 (비면 모두에서 찾음) */
  connectionIds: string[]
  /** 파드 터미널·파일 허용 (끄면 권한이 있어도 못 엶) */
  podAccess: boolean
  /** 조회 전용: 권한이 있어도 MOAVI 에서 클러스터를 바꾸거나 파드 안에 들어가지 못함 */
  readOnly?: boolean
  rates?: Rates
  /** 서버가 멈춰 앱이 영향을 받으면: 메일, 클러스터의 이벤트로 남기기 (아코디언의 이벤트 화면에도 보임) */
  notify?: { mail: boolean; event: boolean }
  /** MOAVI 로 설치한 Helm 앱('네임스페이스/이름')의 차트를 가져온 곳: 버전을 올릴 때 다시 씀. 파일로 올린 것은 빈 값 */
  charts?: Record<string, { url: string; chart?: string }>
  storage?: StorageLink
  move?: MoveJob
  secret: string
  createdAt: string
}
/** 단가를 정하지 않으면 0: 실제와 다른 금액을 지어내지 않음 */
export const DEFAULT_RATES: Rates = { cpuHour: 0, memGbHour: 0, storageGbMonth: 0, currency: "KRW" }
export type KubeClusterPublic = Omit<KubeCluster, "secret" | "storage" | "move">

export const publicCluster = ({ secret: _secret, storage: _storage, move: _move, ...rest }: KubeCluster): KubeClusterPublic => rest

async function read(tenantId: string, db: Pick<typeof prisma, "setting"> = prisma): Promise<KubeCluster[]> {
  // getSetting 은 없으면 기본 테넌트 값을 물려줌: 고객에게 제공자 클러스터가 보이면 안 되므로 직접 읽음
  const row = await db.setting.findUnique({ where: { key_tenantId: { key: KEY, tenantId } } })
  const v = row?.value as { clusters?: KubeCluster[] } | null | undefined

  return Array.isArray(v?.clusters) ? v.clusters : []
}

/** 읽고-고쳐-쓰기를 한 줄로 (동시에 두 개를 등록해도 하나가 사라지지 않게) */
async function change<R>(tenantId: string, fn: (list: KubeCluster[]) => { list: KubeCluster[]; result: R }): Promise<R> {
  return prisma.$transaction(async tx => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${KEY + tenantId}))`
    const { list, result } = fn(await read(tenantId, tx as any))
    const value = { clusters: list } as any
    await tx.setting.upsert({ where: { key_tenantId: { key: KEY, tenantId } }, create: { key: KEY, tenantId, value }, update: { value } })

    return result
  })
}

export const listClusters = (tenantId: string) => read(tenantId)
export const getCluster = async (tenantId: string, id: string) => (await read(tenantId)).find(c => c.id === id) ?? null
export const targetOf = (c: KubeCluster): KubeTarget => JSON.parse(decryptSecret(c.secret))

export class KubeStoreError extends Error {
  constructor(public code: "name" | "limit" | "missing") { super(code) }
}

export async function addCluster(tenantId: string, input: { name: string; connectionIds?: string[]; readOnly?: boolean }, target: KubeTarget): Promise<KubeCluster> {
  return change(tenantId, list => {
    if (list.length >= MAX_CLUSTERS) throw new KubeStoreError("limit")
    if (list.some(c => c.name === input.name)) throw new KubeStoreError("name")
    const c: KubeCluster = {
      id: crypto.randomUUID(), name: input.name, server: target.server, connectionIds: input.connectionIds ?? [],
      podAccess: false, readOnly: input.readOnly ?? false, secret: encryptSecret(JSON.stringify(target)), createdAt: new Date().toISOString(),
    }

    return { list: [...list, c], result: c }
  })
}

export async function updateCluster(tenantId: string, id: string, patch: Partial<Pick<KubeCluster, "name" | "connectionIds" | "podAccess" | "readOnly" | "rates" | "notify">>, target?: KubeTarget): Promise<KubeCluster> {
  return change(tenantId, list => {
    const cur = list.find(c => c.id === id)
    if (!cur) throw new KubeStoreError("missing")
    if (patch.name && list.some(c => c.id !== id && c.name === patch.name)) throw new KubeStoreError("name")
    const next = { ...cur, ...patch, ...(target ? { server: target.server, secret: encryptSecret(JSON.stringify(target)) } : {}) }

    return { list: list.map(c => (c.id === id ? next : c)), result: next }
  })
}

/** 설치한 Helm 앱의 출처를 적거나(source) 지움(null) */
export async function rememberChart(tenantId: string, id: string, release: string, source: { url: string; chart?: string } | null): Promise<void> {
  await change(tenantId, list => ({
    list: list.map(c => { if (c.id !== id) return c; const { [release]: _old, ...rest } = c.charts ?? {}; return { ...c, charts: source ? { ...rest, [release]: source } : rest } }), result: null,
  }))
}

/** 저장소 연결의 기록을 고침. null 이면 지움 */
export async function editStorage(tenantId: string, id: string, edit: (l: StorageLink | undefined) => StorageLink | null): Promise<void> {
  await change(tenantId, list => {
    const cur = list.find(c => c.id === id)
    if (!cur) throw new KubeStoreError("missing")
    const { storage: old, ...rest } = cur
    const next = edit(old)

    return { list: list.map(c => (c.id === id ? { ...rest, ...(next ? { storage: next } : {}) } : c)), result: null }
  })
}

/** 옮기기의 기록을 고침. null 이면 지움 */
export async function editMove(tenantId: string, id: string, edit: (m: MoveJob | undefined) => MoveJob | null): Promise<void> {
  await change(tenantId, list => {
    const cur = list.find(c => c.id === id)
    if (!cur) throw new KubeStoreError("missing")
    const { move: old, ...rest } = cur
    const next = edit(old)

    return { list: list.map(c => (c.id === id ? { ...rest, ...(next ? { move: next } : {}) } : c)), result: null }
  })
}

export async function removeCluster(tenantId: string, id: string): Promise<KubeCluster | null> {
  return change(tenantId, list => ({ list: list.filter(c => c.id !== id), result: list.find(c => c.id === id) ?? null }))
}
