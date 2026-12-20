// MOAVI 직전 값 먼저 — 느린 서버에서 읽은 것을 기억해 두었다가 바로 주고, 새 값은 뒤에서 읽음
//  같은 것을 동시에 두 번 읽지 않음. 새로 읽은 결과가 실패면 실패로 바뀜 (끊긴 서버를 옛 값으로 가리지 않음)
//  너무 오래된 값(MAX_STALE_MS)은 쓰지 않고 새로 읽을 때까지 기다림
//  권한으로 거르기 전의 원자료만 넣을 것 — 여러 사용자가 같이 씀
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/ 로 복사합니다. 수정은 moavi/overlay 에서.

export const MAX_STALE_MS = 10 * 60_000

export type QuickEntry<T> = { at: number; key: string; value?: T; error?: string; pending?: Promise<T>
  /** 잊기(forget) 뒤에도 값이 실제로 언제 것인지 */
  shownAt?: number }

export class QuickStore<T> {
  constructor(private ttlMs: number, private entries: Map<string, QuickEntry<T>> = new Map()) {}

  private start(id: string, key: string, read: () => Promise<T>): Promise<T> {
    const prev = this.entries.get(id)
    const e: QuickEntry<T> = prev?.key === key ? { at: prev.at, shownAt: prev.shownAt, key, value: prev.value, error: prev.error } : { at: 0, key }
    // 읽는 사이에 잊기(forget)가 있었으면 그 결과는 기억하지 않음
    const keep = (r: { value?: T; error?: string }) => { if (this.entries.get(id) === e) this.entries.set(id, { at: Date.now(), key, ...r }) }
    const pending = Promise.resolve().then(read).then(
      value => { keep({ value }); return value },
      err => { const error = err instanceof Error ? err.message : String(err); keep({ error }); throw new Error(error) },
    )
    pending.catch(() => {})
    e.pending = pending
    this.entries.set(id, e)
    return pending
  }

  /** 새 값 (기억한 것이 ttl 안이면 그것). force 면 늘 새로 */
  async get(id: string, key: string, read: () => Promise<T>, force = false): Promise<T> {
    const hit = this.entries.get(id)
    if (hit?.key === key) {
      if (hit.pending) return hit.pending
      if (!force && Date.now() - hit.at < this.ttlMs) {
        if (hit.error !== undefined) throw new Error(hit.error)
        return hit.value as T
      }
    }
    return this.start(id, key, read)
  }

  /**
   * 화면용 — 기억한 값이 있으면 바로. 처음이면 waitMs 까지만 기다림
   *  refreshing: 뒤에서 새로 읽는 중 (잠시 뒤 다시 물으면 새 값). value·error 가 모두 없으면 아직 한 번도 못 읽은 것
   */
  async quick(id: string, key: string, read: () => Promise<T>, waitMs = Infinity): Promise<{ value?: T; error?: string; at?: number; refreshing: boolean }> {
    const now = Date.now()
    let hit = this.entries.get(id)
    if (hit?.key !== key) hit = undefined
    const known = hit && (hit.value !== undefined || hit.error !== undefined)
    if (hit && known && !hit.pending && now - hit.at < this.ttlMs) return { value: hit.value, error: hit.error, at: hit.at, refreshing: false }
    const pending = hit?.pending ?? this.start(id, key, read)
    const shownAt = hit ? hit.shownAt ?? hit.at : 0
    if (hit && known && now - shownAt < MAX_STALE_MS) return { value: hit.value, error: hit.error, at: shownAt, refreshing: true }
    const done = pending.then(value => ({ value, at: Date.now(), refreshing: false }), e => ({ error: (e as Error).message, at: Date.now(), refreshing: false }))
    if (!Number.isFinite(waitMs)) return done
    let timer: ReturnType<typeof setTimeout> | undefined
    const late = new Promise<{ refreshing: boolean }>(r => { timer = setTimeout(() => r({ refreshing: true }), waitMs) })
    return Promise.race([done, late]).finally(() => clearTimeout(timer))
  }

  /** 바뀐 것이 있으니 다음에는 새로 읽음 — 그동안 화면은 직전 값을 보이다 새 값으로 바뀜 */
  forget(id: string) {
    const hit = this.entries.get(id)
    if (hit) this.entries.set(id, { at: 0, shownAt: hit.shownAt ?? hit.at, key: hit.key, value: hit.value, error: hit.error })
  }
}
