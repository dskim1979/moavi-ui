// MOAVI: 로그인 화면에 보일 오류 문구 고르기 (국가용 1.5.2 — 실패한 까닭을 알리지 않음)
//  정해 둔 코드만 그 문구로, 나머지(서버가 준 영어 문구·모르는 코드)는 모두 같은 문구로. 실제 까닭은 감사 로그(login_failed)에 있음
//  주소창의 ?error= 에 아무 글이나 넣어 로그인 화면에 띄우는 것도 막음
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/auth/ 로 복사합니다. 수정은 moavi/overlay 에서.

const KNOWN: Record<string, string> = {
  OidcLinkRefused: "auth.oidcLinkRefused",
  OidcGroupRequired: "auth.oidcGroupRequired",
  OidcEmailMissing: "auth.oidcEmailMissing",
  AccessDenied: "auth.accessDenied",
}

/** 받은 오류 → 화면 문구의 키 */
export function loginErrorKey(raw: string | null | undefined): string {
  const s = String(raw || "")

  if (Object.hasOwn(KNOWN, s)) return KNOWN[s]
  // 접속 허용 IP (lib/moavi/auth/national.ts 의 IP_DENIED_MESSAGE) — 계정과 상관없이 비밀번호를 확인하기 전에 거절한 것
  if (s.includes("Access from this IP address is not allowed")) return "auth.ipNotAllowed"

  return "auth.signInFailed"
}
