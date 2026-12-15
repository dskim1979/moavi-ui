// MOAVI 국가용 ③ — 다른 서버로 보내는 주소(웹훅·AI·연결)는 https 만. 같은 서버 안(127.0.0.1·::1·localhost)만 http 허용
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/peertls/ 로 복사합니다. 수정은 moavi/overlay 에서.

const LOOPBACK = new Set(["127.0.0.1", "::1", "[::1]", "localhost"])

/** 평문(http 등) 주소면 거절 문구, 괜찮으면 null. 주소가 아니거나 비어 있으면 null (원래 검사가 처리) */
export function plaintextUrlRefusal(input: unknown, opts: { allowLoopback?: boolean; what?: string } = {}): string | null {
  if (typeof input !== "string" || !input.trim()) return null
  let u: URL
  try {
    u = new URL(input.trim())
  } catch {
    return null
  }
  if (u.protocol === "https:") return null
  if (opts.allowLoopback && u.protocol === "http:" && LOOPBACK.has(u.hostname.toLowerCase())) return null
  const what = opts.what ?? "주소"
  return `${what}는 https:// 만 쓸 수 있습니다 (평문 전송 금지) — ${u.protocol}// 는 저장하지 않습니다 / Only https:// is allowed`
}

/** 객체 안의 url·webhook_url·endpoint 같은 주소 칸을 모두 확인 (알림 채널 설정처럼 종류마다 칸 이름이 다를 때) */
export function plaintextUrlInObject(body: unknown, what?: string): string | null {
  const seen = new Set<unknown>()
  const walk = (v: unknown, depth: number): string | null => {
    if (!v || typeof v !== "object" || depth > 4 || seen.has(v)) return null
    seen.add(v)
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
      if (typeof x === "string" && /(^|_)(url|endpoint|webhook)(_url)?$/i.test(k) && /^[a-z][a-z0-9+.-]*:\/\//i.test(x.trim())) {
        const r = plaintextUrlRefusal(x, { what })
        if (r) return r
      } else if (typeof x === "object") {
        const r = walk(x, depth + 1)
        if (r) return r
      }
    }
    return null
  }
  return walk(body, 0)
}
