// MOAVI 쿠버네티스 — 화면에 내보내기 전에 비밀값을 가림. 시크릿은 열쇠 이름만 보이고 값은 어디로도 나가지 않음
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

export const MASK = "••••••"
const LAST_APPLIED = "kubectl.kubernetes.io/last-applied-configuration"

export function cleanObject<T = any>(o: any): T {
  if (!o || typeof o !== "object") return o
  const { managedFields: _m, ...metadata } = o.metadata ?? {}
  const out = { ...o, metadata }
  if (o.kind === "Secret" || (o.type && o.data && !o.spec)) {
    for (const key of ["data", "stringData"]) if (out[key]) out[key] = Object.fromEntries(Object.keys(out[key]).map(k => [k, MASK]))
    // kubectl apply 로 만든 시크릿은 주석에 원래 값이 그대로 들어 있음
    if (metadata.annotations?.[LAST_APPLIED]) out.metadata = { ...metadata, annotations: { ...metadata.annotations, [LAST_APPLIED]: MASK } }
  }

  return out
}

/** 가려진 값이 그대로 들어 있는지 (그대로 적용하면 진짜 비밀값이 '••••••' 로 바뀜) */
export const hasMask = (v: unknown): boolean => typeof v === "string" ? v.includes(MASK) : Array.isArray(v) ? v.some(hasMask) : !!v && typeof v === "object" && Object.values(v).some(hasMask)
