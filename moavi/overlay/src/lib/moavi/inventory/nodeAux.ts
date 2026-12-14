// src/lib/moavi/inventory/nodeAux.ts
// 노드 뷰(인벤토리에서 노드 선택)를 받은 것부터 그리게 함.
//
// TTA GS 시험(2026-12-14 11:08~11:14, GS-DC)에서 노드를 누르면 로딩 바만 6분가량 보였음. 노드 상세는 응답 7개
// (노드 목록, status, resources, version, subscription, apt, maintenance)를 모두 받은 뒤, 클러스터 이름을 얻으려고
// /cluster 라우트(PVE 호출 5~6개를 차례로, Ceph 상태 포함)까지 기다린 다음에야 그려졌고, 화면 쪽 시간 제한이 없었음.
// PVE 가 바쁠 때 apt(업데이트 목록)·Ceph 같은 느린 답 하나가 화면 전체를 붙잡았음.
//
// 여기서는 화면에 꼭 필요한 답(노드 목록·status·resources)과 부가 정보(버전·구독·업데이트·유지보수·클러스터 이름)를 나눔:
//  · 모든 요청에 각자 시간 제한 (moaviSignal)
//  · 부가 정보는 NODE_AUX_GRACE_MS 안에 오면 같이 그리고, 늦으면 먼저 그린 뒤 도착할 때 채움 (moaviNodeLate·moaviAwaitLate)

import type { DetailsPayload } from '@/app/(dashboard)/infrastructure/inventory/types'

/** 노드 목록 (서버에서 30초 캐시) */
export const NODE_LIST_TIMEOUT_MS = 15_000
/** 꼭 필요한 답: 노드 status·resources (PVE 기본 8초 + 다른 노드로 우회 여유) */
export const NODE_ESSENTIAL_TIMEOUT_MS = 12_000
/** 부가 정보 한 건 */
export const NODE_AUX_TIMEOUT_MS = 10_000
/** 꼭 필요한 답이 온 뒤 부가 정보를 같이 그리려고 더 기다리는 시간 */
export const NODE_AUX_GRACE_MS = 1_500
/** 5초 실시간 폴링 한 번 (다음 폴링 전에 끊어 요청이 쌓이지 않게) */
export const LIVE_POLL_TIMEOUT_MS = 4_500

/** 부르는 쪽 취소 신호와 시간 제한을 합친 신호 */
export function moaviSignal(signal: AbortSignal | undefined, ms: number): AbortSignal {
  const timeout = AbortSignal.timeout(ms)

  return signal ? AbortSignal.any([signal, timeout]) : timeout
}

export type NodeAux = {
  versionData: any
  subscriptionData: any
  updatesData: any[]
  maintenanceValue: string | undefined
  /** 클러스터가 아니면 null, 클러스터인데 읽지 못하면 'Cluster' (원래 화면과 같음) */
  clusterName: string | null
}

function unwrap(input: any): any {
  let cur = input

  while (cur && typeof cur === 'object' && 'data' in cur) cur = cur.data

  return cur
}

async function readJson(url: string, signal: AbortSignal | undefined, ms: number): Promise<any | undefined> {
  try {
    const res = await fetch(url, { cache: 'no-store', signal: moaviSignal(signal, ms) })

    if (!res.ok) return undefined

    return await res.json()
  } catch {
    return undefined
  }
}

/** 부가 정보 — 각자 시간 제한, 실패해도 던지지 않음 */
export async function fetchNodeAux(connId: string, node: string, signal: AbortSignal | undefined, isCluster: boolean): Promise<NodeAux> {
  const c = encodeURIComponent(connId)
  const n = encodeURIComponent(node)
  const [version, subscription, apt, maintenance, cluster] = await Promise.all([
    readJson(`/api/v1/connections/${c}/version`, signal, NODE_AUX_TIMEOUT_MS),
    readJson(`/api/v1/connections/${c}/nodes/${n}/subscription`, signal, NODE_AUX_TIMEOUT_MS),
    readJson(`/api/v1/connections/${c}/nodes/${n}/apt`, signal, NODE_AUX_TIMEOUT_MS),
    readJson(`/api/v1/connections/${c}/nodes/${n}/maintenance`, signal, NODE_AUX_TIMEOUT_MS),
    isCluster ? readJson(`/api/v1/connections/${c}/cluster`, signal, NODE_AUX_TIMEOUT_MS) : Promise.resolve(undefined),
  ])

  return {
    versionData: version === undefined ? null : (unwrap(version) ?? null),
    subscriptionData: subscription?.data || null,
    updatesData: Array.isArray(apt?.data) ? apt.data : [],
    maintenanceValue: maintenance?.data?.maintenance || undefined,
    clusterName: isCluster ? (cluster?.data?.name || 'Cluster') : null,
  }
}

/** ms 안에 끝나면 그 값, 아니면 null (원래 약속은 그대로 진행) */
export function withinGrace<T>(p: Promise<T>, ms: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<null>(resolve => { timer = setTimeout(() => resolve(null), ms) })

  return Promise.race([p, late]).finally(() => clearTimeout(timer))
}

function versionOf(versionData: any): string | null {
  const raw = versionData?.version ?? null

  if (!raw) return null
  const s = String(raw)

  return s.includes('/') ? (s.split('/')[1] || s) : s
}

/** 늦게 온 부가 정보를 이미 그린 노드 상세에 채움 */
export function applyNodeAux(prev: DetailsPayload, aux: NodeAux): DetailsPayload {
  const hostInfo: any = prev.hostInfo ?? {}

  return {
    ...prev,
    hostInfo: {
      ...hostInfo,
      updates: aux.updatesData,
      subscription: aux.subscriptionData,
      maintenance: aux.maintenanceValue,
      pveVersion: hostInfo.pveVersion ?? versionOf(aux.versionData),
    },
    clusterName: aux.clusterName,
  }
}

const late = new WeakMap<object, Promise<NodeAux>>()

/** 부가 정보가 아직이면(pending) 그 약속을 상세에 붙여 둠 — 화면 훅이 moaviAwaitLate 로 받아 채움 */
export function moaviNodeLate(pending: Promise<NodeAux> | null, payload: DetailsPayload): DetailsPayload {
  if (pending) late.set(payload, pending)

  return payload
}

/** 상세를 그린 뒤 부르면, 늦은 부가 정보가 오면 (아직 같은 선택일 때) 채움 */
export function moaviAwaitLate(
  payload: object | null | undefined,
  isCurrent: () => boolean,
  setData: (update: (prev: DetailsPayload | null) => DetailsPayload | null) => void,
) {
  const pending = payload ? late.get(payload) : undefined

  if (!pending) return
  void pending.then(aux => {
    if (!isCurrent()) return
    setData(prev => (prev && prev.kindLabel === 'HOST' ? applyNodeAux(prev, aux) : prev))
  }).catch(() => undefined)
}
