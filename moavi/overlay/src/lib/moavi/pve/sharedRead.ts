// src/lib/moavi/pve/sharedRead.ts
// 같은 PVE 읽기를 여러 화면(브라우저·탭·사용자)이 동시에·연달아 부를 때 PVE 에는 한 번만 보냄.
//
// TTA GS 시험(2026-12-14 11:08~11:14, GS-DC)에서 노드 뷰가 로딩에서 멈춘 원인 중 하나: 노드·VM 상세는 브라우저마다
// 5초마다 status 를 다시 읽고, 같은 화면을 두 곳에서 열면 PVE 호출도 두 배가 됨. 이 모듈은 서버(Next 프로세스) 안에서
//  · 진행 중인 같은 읽기가 있으면 그 답을 같이 기다리고 (in-flight 합치기)
//  · 끝난 답은 ttlMs 동안 다시 씀 (짧은 캐시)
// 실패한 답은 캐시하지 않음 (다음 호출이 다시 시도). 권한 확인은 부르는 쪽이 먼저 하고, 여기에는 PVE 의 원래 답만 둠.
// 쓰기 뒤에는 invalidateSharedPveRead(접두어)로 지움.

/** 읽기별 공유 시간 (ms) */
export const SHARE_TTL = {
  /** 노드·VM status — 화면이 5초마다 읽음. 실시간 값이라 짧게 */
  liveStatus: 3_000,
  /** 노드 업데이트 목록 (apt/update, pvedaemon 을 씀) — 새로 고침(POST)하면 지움 */
  apt: 120_000,
  /** 노드 구독 정보 — 바꾸면(POST·PUT·DELETE) 지움 */
  subscription: 300_000,
  /** 클러스터 요약 (/cluster 라우트, PVE 호출 5~6개) */
  cluster: 15_000,
  /** VM 추세(rrddata) — 1분 해상도 */
  rrd: 60_000,
} as const

type Entry = { at: number; value?: unknown; pending?: Promise<unknown> }

const STORE_KEY = '__moavi_pve_shared_read__' as const
const TEST_CACHE_KEY = '__moavi_pve_shared_read_test_cache__' as const
/** 이보다 오래된 항목은 새 항목을 넣을 때 치움 (메모리 상한) */
const PRUNE_AFTER_MS = 10 * 60_000
const PRUNE_AT_SIZE = 500

function store(): Map<string, Entry> {
  const g = globalThis as any

  if (!g[STORE_KEY]) g[STORE_KEY] = new Map<string, Entry>()

  return g[STORE_KEY]
}

function prune(map: Map<string, Entry>, now: number) {
  if (map.size < PRUNE_AT_SIZE) return
  for (const [k, e] of map) if (!e.pending && now - e.at > PRUNE_AFTER_MS) map.delete(k)
}

/**
 * key 로 PVE 읽기를 합침. key 에는 연결 id 와 PVE 경로(필요하면 보기 범위)를 넣을 것.
 * ttlMs 0 이면 진행 중 합치기만 함.
 */
export async function sharedPveRead<T>(key: string, ttlMs: number, read: () => Promise<T>, now: () => number = Date.now): Promise<T> {
  const map = store()

  // 시험(vitest)에서는 끝난 답을 다시 쓰지 않음: upstream 라우트 시험은 같은 키(c1/nodes/pve1/…)로 시험마다 PVE 흉내를 바꿈.
  // 이 모듈의 시험만 enableSharedReadCacheInTests() 로 켬
  if (process.env.VITEST && !(globalThis as any)[TEST_CACHE_KEY]) ttlMs = 0
  const hit = map.get(key)

  if (hit) {
    if (hit.pending) return hit.pending as Promise<T>
    if (now() - hit.at < ttlMs) return hit.value as T
  }

  const entry: Entry = { at: now() }
  const pending = (async () => read())()

  entry.pending = pending
  map.set(key, entry)
  prune(map, entry.at)

  try {
    const value = await pending

    // 그 사이 지워졌거나(쓰기) 다른 읽기로 바뀌었으면 저장하지 않음
    if (map.get(key) === entry) {
      entry.value = value
      entry.at = now()
      entry.pending = undefined
    }

    return value
  } catch (e) {
    if (map.get(key) === entry) map.delete(key)
    throw e
  }
}

/** 이 접두어로 시작하는 항목을 모두 지움 (쓰기·작업 뒤) */
export function invalidateSharedPveRead(prefix: string) {
  const map = store()

  for (const k of [...map.keys()]) if (k.startsWith(prefix)) map.delete(k)
}

type NodeRouteCtx = { params: Promise<{ id: string; node: string }> }

/**
 * 노드 라우트의 쓰기 처리기를 감쌈: 끝나면(성공·실패 모두) 그 노드의 `suffix` 공유 읽기를 지움.
 * 예) invalidatingNodeRead('subscription', handlePost) → `${id}/nodes/${node}/subscription` 로 시작하는 항목
 */
export function invalidatingNodeRead<R>(suffix: string, handler: (req: Request, ctx: NodeRouteCtx) => Promise<R>) {
  return async (req: Request, ctx: NodeRouteCtx): Promise<R> => {
    try {
      return await handler(req, ctx)
    } finally {
      const params = await ctx.params.catch(() => null)

      if (params) invalidateSharedPveRead(`${params.id}/nodes/${params.node}/${suffix}`)
    }
  }
}

/** 시험용: 모두 지움 */
export function resetSharedPveRead() {
  store().clear()
}

/** 시험용: vitest 안에서도 끝난 답을 다시 씀 (이 모듈 시험) */
export function enableSharedReadCacheInTests(on: boolean) {
  ;(globalThis as any)[TEST_CACHE_KEY] = on
}
