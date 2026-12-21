// MOAVI: 암호키 생성·암호 연산 실패를 감사 기록으로 (국가용 7.1.1)
//  키 모듈은 동기 함수이고 요청 앞단(proxy)에서도 쓰여 DB·감사 모듈을 직접 부르지 않음
//  → 여기서는 메모리에 모아 두고, 시작 훅이 붙인 기록 함수(cryptoAudit.ts)로 넘김. 상태는 globalThis (모듈이 따로 묶여도 같은 값)
//  풀기(decrypt)는 가진 키가 모두 맞지 않을 때만 부름 (키 교체 중 앞 키가 안 맞는 것은 실패가 아님)
//  같은 종류는 10분에 한 번 — 그 사이 횟수는 다음 기록의 repeated 로. 값·키는 넣지 않음
//  엔진(moavi-backend engine/src/core/cryptoAudit.ts)과 같은 동작
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/keys/ 로 복사합니다. 수정은 moavi/overlay 에서.

export interface CryptoFailure {
  action: "crypto_failure" | "key_generation_failure"
  /** encrypt · decrypt · key_load · 만들던 키 이름 */
  operation: string
  error: string
  at: Date
  /** 지난 기록 뒤로 같은 실패가 더 있었던 횟수 */
  repeated: number
}

type Sink = (f: CryptoFailure) => void
type State = { seen: Map<string, { at: number; more: number }>; queue: CryptoFailure[]; sink: Sink | null }

const EVERY_MS = 10 * 60_000
const QUEUE_MAX = 100

function state(): State {
  const g = globalThis as any

  g.__moaviCryptoFailures ??= { seen: new Map(), queue: [], sink: null }

  return g.__moaviCryptoFailures
}

/** 실패를 적음 — 예외를 내지 않음 (부른 쪽이 원래 오류를 그대로 던짐) */
export function noteCryptoFailure(operation: string, error: unknown, action: CryptoFailure["action"] = "crypto_failure", now = Date.now()): void {
  const s = state()
  const k = `${action}|${operation}`
  const last = s.seen.get(k)

  if (last && now - last.at < EVERY_MS) {
    last.more++

    return
  }
  s.seen.set(k, { at: now, more: 0 })
  const text = String((error as any)?.message || error).replace(/[\r\n]+/g, " ").slice(0, 200)
  const f: CryptoFailure = { action, operation, error: text, at: new Date(now), repeated: last?.more ?? 0 }

  if (s.sink) {
    try {
      s.sink(f)
    } catch {}

    return
  }
  if (s.queue.length < QUEUE_MAX) s.queue.push(f)
}

/** 기록 함수를 붙임 — 그전에 모인 것도 넘김 */
export function setCryptoFailureSink(sink: Sink | null): void {
  const s = state()

  s.sink = sink
  if (sink) for (const f of s.queue.splice(0)) sink(f)
}
