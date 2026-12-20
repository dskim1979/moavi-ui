// MOAVI 읽기 요청 하나 안에서 같은 확인(로그인 세션 · 테넌트 · 권한)을 한 번만
//  화면을 열 때 요청이 수십 개 몰리는데, 요청마다 같은 확인을 여러 번 되풀이하느라 서버가 밀리던 것을 줄임
//  - 요청이 다르면 늘 새로 확인 — 계정 잠금·세션 끊기·권한 변경은 지금처럼 다음 요청부터 바로 적용
//  - GET·HEAD 만 (proxy.ts 가 READ_HEADER 를 붙임, 밖에서 보낸 값은 지움). 저장·변경 요청은 확인을 되풀이하던 그대로
//  - 오래 이어지는 응답(실시간 스트림)이 옛 결과를 계속 쓰지 않게 REUSE_MS 까지만
//  - 실패는 기억하지 않음
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/ 로 복사합니다. 수정은 moavi/overlay 에서.

export const READ_HEADER = 'x-pxc-read'
export const REUSE_MS = 1000

type Kept = Map<string, { at: number; value: Promise<unknown> }>

// 번들이 나뉘어 모듈이 둘 이상 생겨도 같은 저장소를 쓰게 globalThis 에
const store = ((globalThis as any).__moaviRequestOnce ??= new WeakMap<object, Kept>()) as WeakMap<object, Kept>

/** 이 읽기 요청 안에서 key 를 이미 읽었으면 그 결과, 아니면 read(). 돌려받은 값을 고쳐 쓰지 말 것 */
export async function onceInRead<T>(key: string, read: () => Promise<T>): Promise<T> {
  let h: any
  try {
    const { headers } = await import('next/headers')
    h = await headers()
  } catch {
    return read() // 요청 밖 (예약 작업 등)
  }
  // 요청마다 하나뿐인 객체라 이것으로 요청을 구분
  if (!h || typeof h !== 'object' || h.get?.(READ_HEADER) !== '1') return read()
  let kept = store.get(h)
  if (!kept) store.set(h, (kept = new Map()))
  const hit = kept.get(key)
  if (hit && Date.now() - hit.at < REUSE_MS) return hit.value as Promise<T>
  const value = read()
  const entry = { at: Date.now(), value }
  kept.set(key, entry)
  value.catch(() => { if (kept!.get(key) === entry) kept!.delete(key) })
  return value
}
