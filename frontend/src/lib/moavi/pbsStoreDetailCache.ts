// MOAVI: PBS 데이터스토어 상세(status?verbose=true + GC) 캐시
//  verbose 상태는 PBS 가 저장소의 백업 그룹·스냅샷을 훑어 세므로 저장소가 크면 수 초씩 걸림.
//  백업 화면은 같은 상세를 대시보드와 기존 화면이 동시에 부르고, 1분마다 다시 부름 → 한 번 읽은 값을 나눠 씀.
//  - FRESH_MS 안: 저장된 값을 그대로
//  - KEEP_MS 안: 저장된 값을 바로 주고 뒤에서 새로 읽음 (화면이 기다리지 않음)
//  - 그 밖(처음·오래됨): 읽을 때까지 기다림. 같은 키를 동시에 부르면 한 번만 읽음
//  읽기 실패는 저장하지 않음 (예전 값이 있으면 그 값을 계속 줌)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/ 로 복사하고 datastores 라우트가 씁니다. 수정은 moavi/overlay 에서.

export const FRESH_MS = 60_000
export const KEEP_MS = 30 * 60_000

interface Entry {
  at: number
  value?: unknown
  pending?: Promise<unknown>
}

function store(): Map<string, Entry> {
  const g = globalThis as any

  if (!g.__moaviPbsStoreDetail) g.__moaviPbsStoreDetail = new Map<string, Entry>()

  return g.__moaviPbsStoreDetail
}

function refresh<T>(key: string, load: () => Promise<T>, now: () => number): Promise<T> {
  const cache = store()
  const entry = cache.get(key)
  const pending = load()
    .then(value => {
      cache.set(key, { at: now(), value })

      return value
    })
    .finally(() => {
      const current = cache.get(key)

      if (current?.pending === pending) {
        const { pending: _done, ...rest } = current

        if ('value' in rest) cache.set(key, rest as Entry)
        else cache.delete(key)
      }
    })

  cache.set(key, { ...(entry || { at: 0 }), pending })

  return pending
}

/** key 는 `<PBS 연결 id>|<데이터스토어>` */
export async function moaviStoreDetail<T>(key: string, load: () => Promise<T>, now: () => number = Date.now): Promise<T> {
  const entry = store().get(key)
  const age = entry && 'value' in entry ? now() - entry.at : Infinity

  if (age < FRESH_MS) return entry!.value as T
  if (age < KEEP_MS) {
    if (!entry!.pending) refresh(key, load, now).catch(() => undefined)

    return entry!.value as T
  }
  if (entry?.pending) return entry.pending as Promise<T>

  return refresh(key, load, now)
}

/** 시험용 */
export function clearStoreDetailCache(): void {
  store().clear()
}
