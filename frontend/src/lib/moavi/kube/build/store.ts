// MOAVI 쿠버네티스 만들기 — 진행 기록 (settings 'moavi_kube_builds', 테넌트마다)
//  만든 뒤에도 남김: 작업 노드를 더할 때 같은 설정·노드 접속 키를 씀. 키와 토큰은 암호화하고 화면·로그로 내보내지 않음
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { decryptSecret, encryptSecret } from "@/lib/crypto/secret"
import { prisma } from "@/lib/db/prisma"

import type { BackupPlan, PublicPlan } from "./care-plan"
import type { BuildInput, Mirror, Tokens } from "./plan"

const KEY = "moavi_kube_builds"
/** 이만큼 소식이 없으면 멈춘 것으로 봄 (MOAVI 를 다시 시작한 경우) */
export const STALL_MS = 90_000
const MAX_LOG = 300

export const STEPS = ["image", "vms", "boot", "first", "servers", "workers", "ready", "register"] as const
export type Step = (typeof STEPS)[number]
/** vm: VM 을 켬 · boot: 접속됨 · joined: k3s 설치됨 · ready: 클러스터가 정상으로 봄 */
export type NodeState = "wait" | "vm" | "boot" | "joined" | "ready"
/** apps: 다 만든 뒤 설치할 앱과 설정값 (비밀번호가 들어 있음). 설치를 시작하면 지움 */
export interface BuildSecret { key: string; publicKey: string; tokens: Tokens; apps?: { chart: string; values: string }[]; mirror?: Mirror; plan?: BackupPlan }
/** 다 만든 클러스터를 손보는 일. done 은 끝난 부분 (이어서 할 때 건너뜀) */
export type Job = { done: string[] } & (
  | { kind: "remove"; node: string; force: boolean; deleteVm: boolean }
  | { kind: "upgrade"; to: string }
  | { kind: "backup" }
  | { kind: "restore"; snapshot: string }
  /** 자동 복구: 응답하지 않는 작업 노드의 VM 을 지우고 같은 설정으로 다시 만듦 */
  | { kind: "replace"; node: string }
  /** 외부 주소 풀 (MetalLB). 처음이면 servicelb 를 끔 */
  | { kind: "lb"; from: string; to: string }
  /** CIS 점검에서 실패한 관리 노드 설정 고치기 (harden.ts) */
  | { kind: "harden" }
)
/** 자동 복구 (Tanzu 의 MachineHealthCheck 와 같은 일). 작업 노드만 */
export interface Heal {
  on: boolean
  /** 이만큼(분) 계속 응답이 없으면 VM 을 다시 시작하고, 다시 이만큼 지나도 그러면 바꿈 */
  minutes: number
  /** 노드마다 VM 을 다시 시작한 때 (ms) */
  restarted?: Record<string, number>
  last?: { at: string; node: string; did: "restart" | "replace" | "hold"; why?: string }
}
export interface Build {
  id: string
  input: BuildInput
  status: "running" | "failed" | "done"
  step: Step
  /** nic: 네트워크 장치 이름 (아코디언용 서버만) */
  nodes: Record<string, { state: NodeState; hostKey?: string; nic?: string }>
  log: { at: string; step: Step; node?: string; text?: string }[]
  error?: { code: string; node?: string; text: string }
  /** 첫 관리 노드에 깔린 버전: 나머지 노드도 같은 것으로 */
  version?: string
  clusterId?: string
  job?: Job
  /** 정해 둔 etcd 자동 백업 (정하지 않았으면 k3s 기본값: 12시간마다 5개) */
  backup?: PublicPlan
  heal?: Heal
  /** 서비스에 나눠 줄 외부 주소 범위 */
  lb?: { from: string; to: string }
  secret: string
  createdAt: string
  /** 이번 실행을 시작한 때 (이어서 하기·노드 더하기마다 새로) */
  startedAt?: string
  beat: number
  /** 지금 진행하는 실행. 다른 실행이 이어받으면 앞의 것은 스스로 그만둠 */
  runId: string
}
export type BuildPublic = Omit<Build, "secret" | "beat" | "runId"> & { stalled: boolean }

export class BuildError extends Error {
  constructor(public code: string, message?: string, public node?: string) { super(message ?? code) }
}

export const isStalled = (b: Build, now = Date.now()) => b.status === "running" && now - b.beat > STALL_MS
export function publicBuild(b: Build): BuildPublic {
  const { secret: _s, beat: _b, runId: _r, ...rest } = b

  return { ...rest, nodes: Object.fromEntries(Object.entries(b.nodes).map(([k, v]) => [k, { state: v.state, ...(v.nic ? { nic: v.nic } : {}) }])), stalled: isStalled(b) }
}
/** 오류 문구에 토큰·키가 섞여 나가지 않게 가리고, 끝부분만 */
export function clean(text: string, secrets: string[]): string {
  let t = text
  for (const s of secrets) if (s) t = t.split(s).join("***")

  return t.replace(/-----BEGIN[\s\S]*?(-----END[^\n]*|$)/g, "***").trim().slice(-600)
}
export const sealSecret = (s: BuildSecret) => encryptSecret(JSON.stringify(s))
export const secretOf = (b: Build): BuildSecret => JSON.parse(decryptSecret(b.secret))

async function read(tenantId: string, db: Pick<typeof prisma, "setting"> = prisma): Promise<Build[]> {
  const row = await db.setting.findUnique({ where: { key_tenantId: { key: KEY, tenantId } } })
  const v = row?.value as { builds?: Build[] } | null | undefined

  return Array.isArray(v?.builds) ? v.builds : []
}

async function change<R>(tenantId: string, fn: (list: Build[]) => { list: Build[]; result: R }): Promise<R> {
  return prisma.$transaction(async tx => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${KEY + tenantId}))`
    const { list, result } = fn(await read(tenantId, tx as any))
    const value = JSON.parse(JSON.stringify({ builds: list }))
    await tx.setting.upsert({ where: { key_tenantId: { key: KEY, tenantId } }, create: { key: KEY, tenantId, value }, update: { value } })

    return result
  })
}

export const listBuilds = (tenantId: string) => read(tenantId)
export const getBuild = async (tenantId: string, id: string) => (await read(tenantId)).find(b => b.id === id) ?? null

/** live: 지금 등록된 클러스터. 등록을 지운 클러스터의 끝난 기록은 이름을 붙잡고 있지 않게 함께 치움 */
export async function addBuild(tenantId: string, b: Build, live: string[] = []): Promise<Build> {
  return change(tenantId, all => {
    const list = all.filter(x => x.status !== "done" || !!x.input.purpose || (x.clusterId && live.includes(x.clusterId)))
    if (list.some(x => x.input.name === b.input.name)) throw new BuildError("name")
    const taken = new Set(list.filter(x => x.status !== "done" && x.input.connectionId === b.input.connectionId).flatMap(x => x.input.nodes.map(n => n.vmid)))
    if (b.input.nodes.some(n => taken.has(n.vmid))) throw new BuildError("vmidUsed")

    return { list: [...list, b], result: b }
  })
}

/** 실행을 맡음: 이미 진행 중이면 거절. edit 로 노드를 더하면서 맡을 수도 있음 */
export async function claimBuild(tenantId: string, id: string, runId: string, edit?: (b: Build) => Build): Promise<Build> {
  return change(tenantId, list => {
    const cur = list.find(b => b.id === id)
    if (!cur) throw new BuildError("missing")
    if (cur.status === "running" && !isStalled(cur)) throw new BuildError("busy")
    const { error: _e, ...kept } = edit ? edit(cur) : cur
    const next: Build = { ...kept, status: "running", runId, startedAt: new Date().toISOString(), beat: Date.now() }

    return { list: list.map(b => (b.id === id ? next : b)), result: next }
  })
}

/** 진행하는 실행만 고칠 수 있음. 이어받은 실행이 있거나 기록이 지워졌으면 그만두게 함 */
export async function saveBuild(tenantId: string, id: string, runId: string, edit: (b: Build) => Build): Promise<Build> {
  return change(tenantId, list => {
    const cur = list.find(b => b.id === id)
    if (!cur || cur.runId !== runId) throw new BuildError("takenOver")
    const next = { ...edit(cur), beat: Date.now() }
    next.log = next.log.slice(-MAX_LOG)

    return { list: list.map(b => (b.id === id ? next : b)), result: next }
  })
}

/** 진행 중인 일과 상관없는 부분(자동 복구 설정·기록)만 고침 */
export async function editHeal(tenantId: string, id: string, edit: (h: Heal | undefined, b: Build) => Heal | undefined): Promise<Build> {
  return change(tenantId, list => {
    const cur = list.find(b => b.id === id)
    if (!cur) throw new BuildError("missing")
    const next = { ...cur, heal: edit(cur.heal, cur) }

    return { list: list.map(b => (b.id === id ? next : b)), result: next }
  })
}

/** 하다 만 일을 그만둠: 클러스터와 기록은 남김 */
export async function dismissJob(tenantId: string, id: string): Promise<Build> {
  return change(tenantId, list => {
    const cur = list.find(b => b.id === id)
    if (!cur?.job) throw new BuildError("missing")
    if (cur.status === "running" && !isStalled(cur)) throw new BuildError("busy")
    const { job: _j, error: _e, ...kept } = cur
    const { plan: _p, ...secret } = secretOf(cur)
    const next: Build = { ...kept, status: "done", runId: crypto.randomUUID(), secret: sealSecret(secret) }

    return { list: list.map(b => (b.id === id ? next : b)), result: next }
  })
}

export async function dropBuild(tenantId: string, id: string): Promise<Build | null> {
  return change(tenantId, list => {
    const cur = list.find(b => b.id === id) ?? null
    if (cur?.status === "running" && !isStalled(cur)) throw new BuildError("busy")

    return { list: list.filter(b => b.id !== id), result: cur }
  })
}
