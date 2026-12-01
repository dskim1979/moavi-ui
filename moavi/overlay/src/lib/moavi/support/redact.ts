// MOAVI 지원 번들 — 비밀값 가리기
//  키 이름이 비밀번호·토큰·키·비밀·쿠키·인증 정보인 값은 '***' 로, 문자열 안의 토큰·URL 자격 증명도 가림
//  지원 번들(api/v1/moavi/support-bundle)과 로그 버퍼(logRing.ts)가 씀
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/support/ 로 복사합니다. 수정은 moavi/overlay 에서.

const SECRET_KEY = /pass(word)?|secret|token|api[-_]?key|private[-_]?key|keyenc|cookie|authorization|credential|sessionid|totp|enc$/i

/** 문자열 안의 비밀값 (Bearer·PVE 토큰·URL 자격 증명·key=value) */
export function redactText(s: string): string {
  return String(s)
    .replace(/(Bearer\s+)[A-Za-z0-9._~+/=-]+/gi, "$1***")
    .replace(/(PVEAPIToken=|PBSAPIToken=)[^\s"',;]+/gi, "$1***")
    .replace(/([a-z][a-z0-9+.-]*:\/\/)[^/\s:@]+:[^/\s@]+@/gi, "$1***:***@")
    .replace(/\b((?:[A-Z0-9_]*)(?:PASSWORD|SECRET|TOKEN|API_KEY|PRIVATE_KEY|SSHPASS))=(['"])[^'"]*\2/g, "$1=$2***$2")
    .replace(/\b((?:[A-Z0-9_]*)(?:PASSWORD|SECRET|TOKEN|API_KEY|PRIVATE_KEY|SSHPASS))=([^\s"',;]+)/g, "$1=***")
    .replace(/(sshpass\s+-p\s*)(['"]?)[^\s'"]+\2/gi, "$1$2***$2")
    .replace(/\b(password|passwd|pass|pwd|secret|token|apikey|api_key)=([^\s"',;&]+)/gi, "$1=***")
    .replace(/(['"]?(?:password|passwd|secret|token|apiKey|api_key|passwordEnc|tokenEnc)['"]?\s*[:=]\s*)(['"])[^'"]*\2/gi, "$1$2***$2")
}

/** 객체 전체 (키 이름 기준 + 문자열 내용) */
export function redact<T>(v: T, depth = 0): T {
  if (depth > 12 || v == null) return v
  if (typeof v === "string") return redactText(v) as any
  if (Array.isArray(v)) return v.map(x => redact(x, depth + 1)) as any
  if (typeof v === "object") {
    if (v instanceof Date) return v
    const out: Record<string, any> = {}
    for (const [k, x] of Object.entries(v as any)) {
      out[k] = SECRET_KEY.test(k) && x != null && x !== "" && typeof x !== "boolean" && typeof x !== "number" ? "***" : redact(x, depth + 1)
    }
    return out as any
  }
  return v
}
