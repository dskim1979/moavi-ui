// MOAVI 쿠버네티스 — 맨텍 아코디언(Accordion)이 관리하는 클러스터인지 알아봄
//  아코디언이 앱·할당량·네트워크 정책을 관리하므로, 이런 클러스터는 MOAVI 에서 '조회 전용'을 권함
//  근거(공식 매뉴얼): API 그룹 *.accordions.co.kr, 시스템 네임스페이스 acc-system
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { kube, type Kube } from "./client"

export async function isAccordion(k: Kube): Promise<boolean> {
  const [groups, ns] = await Promise.all([
    kube<any>(k, "/apis", { timeoutMs: 6000 }).catch(() => null),
    kube<any>(k, "/api/v1/namespaces/acc-system", { timeoutMs: 6000 }).catch(() => null),
  ])

  return (groups?.groups ?? []).some((g: any) => /(^|\.)accordions\.co\.kr$/.test(String(g?.name))) || ns?.metadata?.name === "acc-system"
}
