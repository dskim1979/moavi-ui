// MOAVI 쿠버네티스 앱 설치 — 차트 버전 비교. 화면과 서버가 함께 씀
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

/** 큰 것부터. 앞선 버전(-rc 등)은 같은 번호의 정식 버전보다 뒤 */
export function byVersion(a: string, b: string): number {
  const cut = (v: string) => { const [, core, pre] = /^v?(\d+\.\d+\.\d+)(?:-([^+]+))?/.exec(v) ?? [, "0.0.0", ""]; return { n: core!.split(".").map(Number), pre: pre ?? "" } }
  const [x, y] = [cut(a), cut(b)]
  for (let i = 0; i < 3; i++) if (x.n[i] !== y.n[i]) return y.n[i] - x.n[i]
  if (!x.pre !== !y.pre) return x.pre ? 1 : -1

  return y.pre.localeCompare(x.pre, undefined, { numeric: true })
}
/** a 가 b 보다 낮은 버전인지 */
export const older = (a: string, b: string) => byVersion(a, b) > 0
