// MOAVI 서버 쪽 언어 도우미 — 한국어 기본, 화면 언어(next-intl 쿠키 NEXT_LOCALE)가 en 이면 영문
//
//  - requestIsEnglish(req): 요청의 화면 언어
//  - pick(en)("한국어", "English"): 문구 고르기
//  - bi("한국어", "English"): 두 언어를 함께 가진 오류 (라이브러리에서 throw → API 가 errText 로 요청 언어에 맞춰 응답)
//  - 여러 사용자가 공유하는 캐시에는 { ko, en } 이나 코드처럼 언어 없는 값을 두고, 응답할 때 고름
//
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/ 로 복사합니다. 수정은 moavi/overlay 에서.

export type Bi = { ko: string; en: string }

export function requestIsEnglish(req?: Request | null): boolean {
  if (!req) return false
  const m = /(?:^|;\s*)NEXT_LOCALE=([^;]+)/.exec(req.headers.get("cookie") || "")
  return (m ? decodeURIComponent(m[1]) : "") === "en"
}

export const pick = (en: boolean) => (ko: string, e: string) => (en ? e : ko)

/** 한국어·영문을 함께 가진 오류 */
export class BiError extends Error {
  ko: string
  en: string
  constructor(ko: string, en: string) {
    super(ko)
    this.ko = ko
    this.en = en
  }
}

export const bi = (ko: string, en: string) => new BiError(ko, en)

/** 오류 → 요청 언어의 문구 (BiError 가 아니면 원래 메시지) */
export function errText(e: any, en: boolean): string {
  if (e && typeof e.ko === "string" && typeof e.en === "string") return en ? e.en : e.ko
  return String(e?.message || e)
}

/** { ko, en } → 요청 언어 */
export const biText = (v: Bi | string | null | undefined, en: boolean): string | null =>
  v == null ? null : typeof v === "string" ? v : en ? v.en : v.ko
